import { after, NextRequest, NextResponse } from "next/server";
import { addToNewsletter } from "@/lib/mailing-list";
import { supabaseAdmin as supabase } from "@/lib/supabase-server";
import { Resend } from "resend";

const resend = new Resend(process.env.RESEND_API_KEY);

const EMAIL_FROM = process.env.EMAIL_FROM || "Nice People <hello@nicepeople.au>";
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || "info@nicepeople.au";

const FONT = "'Helvetica Neue',Helvetica,Arial,sans-serif";

// The real Nice People signature: the image from the info@ mailbox, then the
// row of links. Not lib/email-signature.ts, which rebuilds it differently.
const SIGNATURE = `
<tr><td align="left" style="padding:40px 0 0;"><img src="https://ci3.googleusercontent.com/mail-sig/AIorK4z97CWGE-7T8ZVJpB7JrIYBD_3_cyMi4dJW25CURGcR7bF26gv8RUzIwd8hQ0drNElQ2TuSZS8BaqcM" width="420" height="113" alt="Nice People, Talent &amp; Casting. Phone +61 423 979 333. Email info@nicepeople.au. Website www.nicepeople.au" style="display:block;width:100%;max-width:420px;height:auto;border:0;outline:none;"></td></tr>
<tr><td align="left" style="padding:20px 0 0;font-family:monospace;font-size:x-small;line-height:1.6;color:#222222;"><a href="https://www.instagram.com/nicepeopleau/" style="color:#1155cc;">Instagram</a> | <a href="https://nicepeople.au/" style="color:#1155cc;">Website</a> | <a href="https://paper.nicepeople.au/" style="color:#1155cc;">Nice Paper</a></td></tr>`;

function text(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function esc(value: string): string {
  if (!value) return "—";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function row(label: string, value: string): string {
  return `<tr>
    <td style="padding:5px 16px 5px 0;vertical-align:top;color:#888888;font-size:13px;white-space:nowrap;font-family:${FONT};">${label}</td>
    <td style="padding:5px 0;vertical-align:top;color:#3d3d3d;font-size:13px;font-family:${FONT};">${esc(value)}</td>
  </tr>`;
}

// Same look as the workshop announcement: one centred column, left-aligned text.
function layout(inner: string): string {
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="color-scheme" content="light only"></head>
<body style="margin:0;padding:0;background-color:#ffffff;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#ffffff"><tr>
<td align="center" style="padding:44px 22px 40px;">
<table role="presentation" align="center" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:480px;margin:0 auto;">
${inner}
${SIGNATURE}
</table>
</td></tr></table>
</body></html>`;
}

const HEADING = (words: string) =>
  `<tr><td align="left" style="padding:0 0 32px;font-family:${FONT};font-size:28px;line-height:1.04;font-weight:500;letter-spacing:-0.025em;color:#3d3d3d;">${words}</td></tr>`;

const BODY = (html: string) =>
  `<tr><td align="left" style="font-family:${FONT};font-size:14.5px;line-height:1.45;color:#3d3d3d;">${html}</td></tr>`;

const P = (html: string, last = false) => `<p style="margin:0 0 ${last ? 0 : 14}px;">${html}</p>`;

function invalid(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

type Entry = {
  email: string;
  phone: string;
  first_name: string;
  last_name: string;
  city: string;
  talent_types: string[];
  represented: string;
  instagram: string;
  tiktok: string;
  preferred_days: string;
  is_adult: boolean;
  source: string;
};

function teamEmail(entry: Entry, saved: boolean) {
  const name = `${entry.first_name} ${entry.last_name}`.trim();
  const note = saved
    ? `${esc(name)} put their name down for the workshop.`
    : `${esc(name)} put their name down for the workshop, but it <strong>could not be saved to the database</strong>. Their details are below so nothing is lost.`;
  return {
    subject: saved ? `Workshop: ${name} put their name down` : `Workshop sign-up NOT saved: ${name}`,
    html: layout(`
${BODY(P(note))}
<tr><td align="left" style="padding:16px 0 0;"><table cellpadding="0" cellspacing="0" border="0">
  ${row("Name", name)}
  ${row("Email", entry.email)}
  ${row("Phone", entry.phone)}
  ${row("Came from", entry.source)}
</table></td></tr>`),
  };
}

function personEmail(entry: Entry) {
  return {
    subject: "Your name's down",
    html: layout(`
${HEADING("Your name's down")}
${BODY(
  P(`Hey ${esc(entry.first_name)},`) +
    P("Thanks for putting your name down for our model + creator workshop in Melbourne, March 2027.") +
    P("We'll reach out personally in the new year with more details and next steps. Nothing to pay yet.") +
    P("Thanks heaps,<br>Nice People", true)
)}`),
  };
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

    // The form asks for one name; the table keeps first and last apart.
    const fullName = text(body.name, 160) || `${text(body.first_name, 80)} ${text(body.last_name, 80)}`.trim();
    const [first, ...rest] = fullName.split(/\s+/);

    const entry: Entry = {
      email: text(body.email, 200).toLowerCase(),
      phone: text(body.phone, 40),
      first_name: first || "",
      last_name: rest.join(" "),
      city: "",
      talent_types: [],
      represented: "",
      instagram: "",
      tiktok: "",
      preferred_days: "",
      is_adult: false,
      source: text(body.source, 40),
    };

    if (!entry.first_name) return invalid("Please add your name.");
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(entry.email)) {
      return invalid("Please enter a valid email address.");
    }
    if (entry.phone.replace(/\D/g, "").length < 8) {
      return invalid("Please enter your phone number.");
    }

    // One row per email: putting your name down twice updates the first entry.
    const row = { ...entry, updated_at: new Date().toISOString() };
    let { error: saveError } = await supabase
      .from("nice_list")
      .upsert(row, { onConflict: "email" });
    // Until the phone column is added, save without it. The phone still
    // reaches the team in the email below, so nobody's number is lost.
    if (saveError && /phone/i.test(saveError.message || "")) {
      const { phone: _phone, ...withoutPhone } = row;
      void _phone;
      ({ error: saveError } = await supabase
        .from("nice_list")
        .upsert(withoutPhone, { onConflict: "email" }));
    }
    const saved = !saveError;
    if (saveError) console.error("[nice-list] Save failed:", JSON.stringify(saveError));

    // Tell the team. If the row could not be saved, this email is the only
    // record, so only then does a failed send become the person's problem.
    const team = teamEmail(entry, saved);
    const { error: teamError } = await resend.emails.send({
      from: EMAIL_FROM,
      to: ADMIN_EMAIL,
      replyTo: entry.email,
      subject: team.subject,
      html: team.html,
    });
    if (teamError) {
      console.error("[nice-list] Team email failed:", JSON.stringify(teamError));
      if (!saved) {
        return NextResponse.json(
          { error: "We couldn't save that. Please try again." },
          { status: 500 }
        );
      }
    }

    // Confirm to the person. A failure here is logged, not shown: they're on the list.
    const person = personEmail(entry);
    const { error: personError } = await resend.emails.send({
      from: EMAIL_FROM,
      to: entry.email,
      replyTo: ADMIN_EMAIL,
      subject: person.subject,
      html: person.html,
    });
    if (personError) {
      console.error("[nice-list] Confirmation email failed:", JSON.stringify(personError));
    }

    after(() => addToNewsletter(entry.email));

    return NextResponse.json({ success: true });
  } catch (error) {
    console.error("[nice-list] Unexpected error:", error);
    return NextResponse.json(
      { error: "Something went wrong. Please try again." },
      { status: 500 }
    );
  }
}
