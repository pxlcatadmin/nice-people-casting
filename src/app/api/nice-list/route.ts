import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

const EMAIL_FROM = process.env.EMAIL_FROM || "Nice People <hello@nicepeople.au>";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "info@nicepeople.au";

const TALENT_TYPES = ["model", "creator", "actor", "other"];
const PREFERRED_DAYS = ["weekday", "weekend", "either"];
const REPRESENTED = ["yes", "no"];

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function oneOf(value: unknown, allowed: string[]): string {
  return typeof value === "string" && allowed.includes(value) ? value : "";
}

function esc(value: string): string {
  if (!value) return "—";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding: 6px 12px 6px 0; vertical-align: top; color: #6b7280; font-size: 13px; white-space: nowrap;">${label}</td>
    <td style="padding: 6px 0; vertical-align: top; color: #111827; font-size: 13px;">${esc(value)}</td>
  </tr>`;
}

function invalid(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return invalid("Couldn't read what was sent. Try again.");
    }

    // Honeypot. The field is hidden from people, so only a bot fills it.
    // Answer as if it worked and save nothing.
    if (text(body.company, 200)) {
      return NextResponse.json({ success: true });
    }

    const entry = {
      email: text(body.email, 200).toLowerCase(),
      first_name: text(body.first_name, 80),
      last_name: text(body.last_name, 80),
      city: text(body.city, 120),
      talent_types: Array.isArray(body.talent_types)
        ? TALENT_TYPES.filter((t) => body.talent_types.includes(t))
        : [],
      represented: oneOf(body.represented, REPRESENTED),
      instagram: text(body.instagram, 80).replace(/^@+/, ""),
      tiktok: text(body.tiktok, 80).replace(/^@+/, ""),
      preferred_days: oneOf(body.preferred_days, PREFERRED_DAYS),
      is_adult: body.is_adult === true,
      source: text(body.source, 40),
    };

    if (!entry.first_name) return invalid("Please add your first name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email)) {
      return invalid("Please enter a valid email address.");
    }
    if (!entry.city) return invalid("Please tell us your city or suburb.");
    if (entry.talent_types.length === 0) {
      return invalid("Please pick at least one that describes you.");
    }
    if (!entry.is_adult) {
      return invalid("This one is for people 18 and over.");
    }

    // One row per email: putting your name down twice updates the first entry.
    const { error: saveError } = await supabase
      .from("nice_list")
      .upsert(
        { ...entry, updated_at: new Date().toISOString() },
        { onConflict: "email" }
      );

    if (saveError) {
      console.error("[nice-list] Save failed:", JSON.stringify(saveError));

      // Nobody's interest should be lost to a database problem. If the row
      // could not be saved, email the details to the team instead. Only if
      // that also fails does the person see an error.
      const name = `${entry.first_name} ${entry.last_name}`.trim();
      const { error: sendError } = await resend.emails.send({
        from: EMAIL_FROM,
        to: ADMIN_EMAIL,
        replyTo: entry.email,
        subject: `Nice List entry NOT saved - ${name}`,
        html: `
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 640px; padding: 24px; color: #111827;">
            <p style="font-size: 14px; margin: 0 0 12px;">
              ${esc(name)} put their name down on the Nice List, but it could not be saved to the database. Their details are below so nothing is lost.
            </p>
            <table style="border-collapse: collapse;">
              ${row("Name", name)}
              ${row("Email", entry.email)}
              ${row("City", entry.city)}
              ${row("They are", entry.talent_types.join(", "))}
              ${row("With an agency", entry.represented)}
              ${row("Instagram", entry.instagram)}
              ${row("TikTok", entry.tiktok)}
              ${row("Suits them", entry.preferred_days)}
              ${row("Came from", entry.source)}
            </table>
          </div>
        `,
      });

      if (sendError) {
        console.error("[nice-list] Fallback email REJECTED by Resend:", JSON.stringify(sendError));
        return NextResponse.json(
          { error: "We couldn't save that. Please try again." },
          { status: 500 }
        );
      }
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[nice-list] Unexpected error:", error);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
