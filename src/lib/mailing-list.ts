import { Resend } from "resend";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";

/**
 * The newsletter list.
 *
 * Supabase (table master_database) holds everyone who has given us their email.
 * Database triggers fill it, whichever form they used: see
 * supabase-migration-master-database.sql. This file copies those people onto
 * the newsletter list in Resend, which is what a newsletter is sent to.
 *
 * Two rules:
 *  - Someone who has unsubscribed, in either place, is never put back.
 *  - Someone is put on the Resend list once (synced_at). After that, taking
 *    them off in Resend sticks.
 */

const resend = new Resend(process.env.RESEND_API_KEY);

// The "General" segment in Resend. Send newsletters to it.
export const NEWSLETTER_SEGMENT = "8cd02f66-d567-4655-9fe2-2d0266d23bfe";

type Result = "added" | "already" | "unsubscribed" | "failed";

const now = () => new Date().toISOString();
const isTestAddress = (email: string) => /@(resend\.dev|example\.com)$/.test(email);

function logError(what: string, error: unknown) {
  console.error(`[mailing-list] ${what}:`, JSON.stringify(error));
}

async function markUnsubscribed(email: string) {
  const { error } = await supabase
    .from("master_database")
    .update({ status: "unsubscribed", unsubscribed_at: now() })
    .eq("email", email)
    .eq("status", "subscribed");
  if (error) logError("Could not record an unsubscribe", error);
}

async function markSynced(emails: string[]) {
  for (let i = 0; i < emails.length; i += 100) {
    const { error } = await supabase
      .from("master_database")
      .update({ synced_at: now() })
      .in("email", emails.slice(i, i + 100))
      .is("synced_at", null);
    if (error) logError("Could not record who was added", error);
  }
}

/** Puts one person on the newsletter list, straight after they fill in a form. */
export async function addToNewsletter(rawEmail: string): Promise<Result> {
  const email = rawEmail.trim().toLowerCase();

  const { data: person, error: lookupError } = await supabase
    .from("master_database")
    .select("first_name, last_name, status")
    .eq("email", email)
    .maybeSingle();
  // Carry on without it: Resend keeps its own record of who unsubscribed.
  if (lookupError) logError("Master database lookup failed", lookupError);
  if (person?.status === "unsubscribed") return "unsubscribed";

  const found = await resend.contacts.get({ email });
  if (found.error && found.error.name !== "not_found") {
    logError("Resend lookup failed", found.error);
    return "failed";
  }
  if (found.data?.unsubscribed) {
    await markUnsubscribed(email);
    return "unsubscribed";
  }

  let result: Result = "added";
  if (found.data) {
    const segments = await resend.contacts.segments.list({ email });
    if (segments.data?.data.some((s) => s.id === NEWSLETTER_SEGMENT)) result = "already";
  }
  if (result === "added") {
    const error = await putOnList(email, Boolean(found.data), person?.first_name, person?.last_name);
    if (error) return "failed";
  }
  await markSynced([email]);
  return result;
}

async function putOnList(email: string, exists: boolean, firstName?: string, lastName?: string) {
  const { error } = exists
    ? await resend.contacts.segments.add({ email, segmentId: NEWSLETTER_SEGMENT })
    : await resend.contacts.create({
        email,
        firstName: firstName || undefined,
        lastName: lastName || undefined,
        segments: [{ id: NEWSLETTER_SEGMENT }],
      });
  if (error) logError("Resend add failed", error);
  return error;
}

type ResendContact = { id: string; email: string; first_name: string | null; last_name: string | null; unsubscribed: boolean };

/** Every contact in Resend, or in one list. Throws rather than return part of it. */
async function listResend(segmentId?: string): Promise<ResendContact[]> {
  const all: ResendContact[] = [];
  let after: string | undefined;
  for (;;) {
    const { data, error } = await resend.contacts.list({ segmentId, limit: 100, ...(after ? { after } : {}) });
    if (error) throw new Error(`Resend list failed: ${JSON.stringify(error)}`);
    all.push(...data.data);
    if (!data.has_more || !data.data.length) return all;
    after = data.data[data.data.length - 1].id;
    await pause();
  }
}

type Person = { email: string; first_name: string; last_name: string; status: string; synced_at: string | null };

async function listMaster(): Promise<Person[]> {
  const all: Person[] = [];
  const size = 1000; // Supabase never returns more than this at once
  for (let from = 0; ; from += size) {
    const { data, error } = await supabase
      .from("master_database")
      .select("email, first_name, last_name, status, synced_at")
      .order("email")
      .range(from, from + size - 1);
    if (error) throw new Error(`Master database read failed: ${JSON.stringify(error)}`);
    all.push(...data);
    if (data.length < size) return all;
  }
}

// Resend allows 10 requests a second across the whole account, and the forms
// need some of those for their own emails.
const pause = () => new Promise((resolve) => setTimeout(resolve, 200));

/**
 * The daily check. Brings unsubscribes back from Resend, then adds anyone in
 * the master database who isn't on the newsletter list yet: people from forms
 * that don't run through this app, or who failed to add the first time.
 */
export async function syncNewsletter(deadline: number) {
  const contacts = await listResend();
  const onList = new Set((await listResend(NEWSLETTER_SEGMENT)).map((c) => c.email.toLowerCase()));
  const inResend = new Map(contacts.map((c) => [c.email.toLowerCase(), c]));
  const master = new Map((await listMaster()).map((p) => [p.email, p]));

  // 1. People in Resend that the master database hasn't heard of.
  const missing = [...inResend].filter(([email]) => !master.has(email) && !isTestAddress(email));
  if (missing.length) {
    const rows = missing.map(([email, c]) => ({
      email,
      first_name: c.first_name || "",
      last_name: c.last_name || "",
      status: c.unsubscribed ? "unsubscribed" : "subscribed",
      unsubscribed_at: c.unsubscribed ? now() : null,
      sources: ["resend"],
      synced_at: onList.has(email) ? now() : null,
    }));
    const { error } = await supabase
      .from("master_database")
      .upsert(rows, { onConflict: "email", ignoreDuplicates: true });
    if (error) throw new Error(`Master database save failed: ${JSON.stringify(error)}`);
    for (const row of rows) master.set(row.email, row);
  }

  // 2. Unsubscribes, both ways.
  let unsubscribed = 0;
  for (const person of master.values()) {
    const contact = inResend.get(person.email);
    if (!contact || contact.unsubscribed === (person.status === "unsubscribed")) continue;
    if (contact.unsubscribed) {
      await markUnsubscribed(person.email);
      person.status = "unsubscribed";
    } else {
      const { error } = await resend.contacts.update({ email: person.email, unsubscribed: true });
      if (error) logError("Resend unsubscribe failed", error);
      await pause();
    }
    unsubscribed++;
  }

  // 3. New people.
  const waiting = [...master.values()].filter((p) => p.status === "subscribed" && !p.synced_at);
  await markSynced(waiting.filter((p) => onList.has(p.email)).map((p) => p.email));

  let added = 0;
  let failed = 0;
  let left = 0;
  let problem = "";
  for (const p of waiting) {
    if (onList.has(p.email)) continue;
    if (Date.now() > deadline) {
      left++;
      continue;
    }
    const error = await putOnList(p.email, inResend.has(p.email), p.first_name, p.last_name);
    if (error) {
      failed++;
      problem = error.message;
    } else {
      added++;
      await markSynced([p.email]);
    }
    await pause();
  }

  return { added, unsubscribed, failed, left, problem };
}
