import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

const EMAIL_FROM = process.env.EMAIL_FROM || "Nice People <hello@nicepeople.au>";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "info@nicepeople.au";

// The "General" segment in Resend. It is the newsletter list: send newsletters to it.
const NEWSLETTER_SEGMENT = "8cd02f66-d567-4655-9fe2-2d0266d23bfe";

// The form lives on the link in bio page, which is a different site from this app.
const ALLOWED_ORIGINS = [
  "https://linktree.nicepeople.au",
  "https://nice-people-links.vercel.app",
  "https://nicepeople.au",
  "https://www.nicepeople.au",
];

const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";

// Same look as the workshop emails (see api/nice-list).
const CONFIRMATION = `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff"><tr>
<td align="center" style="padding:44px 22px 40px;">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:0 auto;">
<tr><td align="left" style="padding:0 0 32px;font-family:${FONT};font-size:28px;line-height:1.04;font-weight:500;letter-spacing:-0.025em;color:#3d3d3d;">You're on the list</td></tr>
<tr><td align="left" style="font-family:${FONT};font-size:14.5px;line-height:1.45;color:#3d3d3d;">
<p style="margin:0 0 14px;">Thanks for signing up to the Nice People newsletter. We'll send you updates on events, workshops, interviews and casting opportunities.</p>
<p style="margin:0 0 14px;">Wasn't you, or changed your mind? Just reply and we'll take you off.</p>
<p style="margin:0;">Thanks heaps,<br>Nice People</p>
</td></tr>
<tr><td align="left" style="padding:40px 0 0;"><img src="https://ci3.googleusercontent.com/mail-sig/AIorK4z97CWGE-7T8ZVJpB7JrIYBD_3_cyMi4dJW25CURGcR7bF26gv8RUzIwd8hQ0drNElQ2TuSZS8BaqcM" width="420" height="113" alt="Nice People, Talent &amp; Casting. Phone +61 423 979 333. Email info@nicepeople.au. Website www.nicepeople.au" style="display:block;width:100%;max-width:420px;height:auto;border:0;outline:none;"></td></tr>
<tr><td align="left" style="padding:20px 0 0;font-family:monospace;font-size:x-small;line-height:1.6;color:#222222;"><a href="https://www.instagram.com/nicepeopleau/" style="color:#1155cc;">Instagram</a> | <a href="https://nicepeople.au/" style="color:#1155cc;">Website</a> | <a href="https://paper.nicepeople.au/" style="color:#1155cc;">Nice Paper</a></td></tr>
</table>
</td></tr></table>
</body></html>`;

function cors(request: NextRequest): Record<string, string> {
  const origin = request.headers.get("origin") || "";
  if (!ALLOWED_ORIGINS.includes(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST",
    "Access-Control-Allow-Headers": "Content-Type",
    Vary: "Origin",
  };
}

/** Puts the email on the Resend list. "already" means it was there before. */
async function addToResend(email: string): Promise<"added" | "already" | "failed"> {
  const found = await resend.contacts.get({ email });
  if (found.error && found.error.name !== "not_found") {
    console.error("[newsletter] Resend lookup failed:", JSON.stringify(found.error));
    return "failed";
  }

  if (found.error) {
    const { error } = await resend.contacts.create({ email, segments: [{ id: NEWSLETTER_SEGMENT }] });
    if (error) console.error("[newsletter] Resend create failed:", JSON.stringify(error));
    return error ? "failed" : "added";
  }

  const segments = await resend.contacts.segments.list({ email });
  if (segments.data?.data.some((s) => s.id === NEWSLETTER_SEGMENT)) return "already";
  const { error } = await resend.contacts.segments.add({ email, segmentId: NEWSLETTER_SEGMENT });
  if (error) console.error("[newsletter] Resend add failed:", JSON.stringify(error));
  return error ? "failed" : "added";
}

export async function OPTIONS(request: NextRequest) {
  return new NextResponse(null, { status: 204, headers: cors(request) });
}

export async function POST(request: NextRequest) {
  const headers = cors(request);
  const reply = (body: object, status = 200) => NextResponse.json(body, { status, headers });

  try {
    const body = await request.json().catch(() => null);
    const field = (key: string, max: number) =>
      typeof body?.[key] === "string" ? body[key].trim().slice(0, max) : "";

    // Honeypot. The field is hidden from people, so only a bot fills it.
    // Answer as if it worked and save nothing.
    if (field("company", 200)) return reply({ success: true });

    const email = field("email", 200).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return reply({ error: "That email doesn't look right." }, 400);
    }

    const { data: inserted, error: saveError } = await supabase
      .from("newsletter")
      .upsert({ email, source: field("source", 40) }, { onConflict: "email", ignoreDuplicates: true })
      .select("id");
    if (saveError) console.error("[newsletter] Save failed:", JSON.stringify(saveError));

    const listed = await addToResend(email);

    // Neither place took it, so email it to the team rather than lose it.
    if (saveError && listed === "failed") {
      const { error } = await resend.emails.send({
        from: EMAIL_FROM,
        to: ADMIN_EMAIL,
        replyTo: email,
        subject: "Newsletter sign-up NOT saved",
        text: `${email} signed up to the newsletter, but it could not be saved. Please add them by hand.`,
      });
      if (error) {
        console.error("[newsletter] Team email failed:", JSON.stringify(error));
        return reply({ error: "Something went wrong. Try again in a minute." }, 500);
      }
    }

    // Confirm once per person. Signing up again must not send another email,
    // or the form could be used to fill someone's inbox.
    const isNew = saveError ? listed === "added" : inserted.length > 0 && listed !== "already";
    if (isNew) {
      const { error } = await resend.emails.send({
        from: EMAIL_FROM,
        to: email,
        replyTo: ADMIN_EMAIL,
        subject: "You're on the list",
        html: CONFIRMATION,
      });
      if (error) console.error("[newsletter] Confirmation email failed:", JSON.stringify(error));
    }

    return reply({ success: true });
  } catch (error) {
    console.error("[newsletter] Unexpected error:", error);
    return reply({ error: "Something went wrong. Try again in a minute." }, 500);
  }
}
