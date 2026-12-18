import { EMAIL_SIGNATURE } from "@/lib/email-signature";

// Welcome email for talent who finish the registration (onboarding) form,
// plus the copy the team gets so they know to set up the WhatsApp group.

export const WELCOME_SUBJECT = "Welcome to Nice People - here's how it works";

function escapeHtml(v: string): string {
  return v
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const P = `font-size: 15px; color: #444; line-height: 1.6; margin: 0 0 14px;`;
const H = `font-size: 15px; color: #111; font-weight: 700; margin: 26px 0 8px;`;
const LI = `margin: 0 0 8px;`;

export function buildWelcomeEmail(firstName: string | undefined): string {
  const name = firstName && firstName.trim() ? escapeHtml(firstName.trim()) : "there";
  return `
    <div style="font-family: ${FONT}; max-width: 520px; margin: 0 auto; padding: 32px 20px;">
      <p style="${P}">Hey ${name},</p>
      <p style="${P}">You're officially on the roster. Welcome to the team!</p>
      <p style="${P}">Here's what happens next and how things work from here.</p>

      <p style="${H}">Your WhatsApp group</p>
      <p style="${P}">In the next few days we'll set up a WhatsApp group with you and your agents. That's where everything happens - jobs, test shoots, questions, the lot. Keep your notifications on, because castings often move fast and a quick reply can be the difference between getting the job or not.</p>

      <p style="${H}">Your profile</p>
      <p style="${P}">We'll build your profile on the website from the photos you uploaded. If you want to add or swap anything, just send it through the group.</p>

      <p style="${H}">What to expect</p>
      <p style="${P}">It depends a bit on where you're at. If you're newer to modelling, the early focus will be test shoots and building out your portfolio so you've got strong material to put in front of clients. If you're more experienced, we'll be putting you forward for jobs as they come through.</p>
      <p style="${P}">Either way, there's no set number of jobs we can promise - it comes down to what clients are casting for and who fits. What we can promise is that we'll be honest with you, we'll push for you when you're right for something, and we'll never pressure you into anything you're not comfortable with.</p>

      <p style="${H}">A few things that help</p>
      <ul style="font-size: 15px; color: #444; line-height: 1.6; margin: 0 0 14px; padding-left: 20px;">
        <li style="${LI}">Keep your availability up to date with us, especially around travel or busy periods.</li>
        <li style="${LI}">Let us know when you've done work outside of us - new photos help your profile.</li>
        <li style="${LI}">If anything about a job doesn't feel right, say so. We've got your back.</li>
      </ul>

      <p style="${P}">That's it. Really glad to have you with us.</p>
      <p style="${P}">Cheers,<br>The Nice People team</p>
      ${EMAIL_SIGNATURE}
    </div>
  `;
}

// The team's email: what happened, then what we have to do. Short on purpose:
// the full registration details go in the separate "New talent registration"
// email.
export function buildTeamTodoEmail(opts: {
  name: string;
  email: string;
  phone?: string;
  instagram?: string;
  experienceLevel?: string;
  digiCount: number;
  portfolioCount: number;
  agreementUrl?: string | null;
  welcomeSent: boolean;
  completedAt?: Date;
}): string {
  const safe = (v?: string | null) => (v && v.trim() ? escapeHtml(v.trim()) : "");
  const name = safe(opts.name) || "Someone";
  const when = (opts.completedAt || new Date()).toLocaleString("en-AU", {
    timeZone: "Australia/Melbourne",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });

  const experience =
    opts.experienceLevel === "experienced"
      ? "Experienced"
      : opts.experienceLevel === "some"
        ? "Some experience"
        : "New to modelling";
  const isNew = opts.experienceLevel !== "experienced";

  const row = (label: string, value: string) =>
    value
      ? `<tr><td style="padding: 3px 14px 3px 0; color: #6b7280; font-size: 13px; vertical-align: top;">${label}</td><td style="padding: 3px 0; color: #111; font-size: 13px;">${value}</td></tr>`
      : "";

  const photos = `${opts.digiCount} digi${opts.digiCount === 1 ? "" : "s"}, ${opts.portfolioCount} portfolio`;

  const happened = [
    `${name} signed the talent agreement and finished onboarding (${escapeHtml(when)}).`,
    opts.welcomeSent
      ? `Their welcome email went out to ${safe(opts.email)}.`
      : `<strong>Their welcome email did NOT send.</strong>`,
  ];

  const todos: string[] = [];
  if (!opts.welcomeSent) {
    todos.push(`Email ${name} yourself to welcome them, because the automatic email failed.`);
  }
  todos.push(
    `Make their WhatsApp group (them plus the agents)${opts.phone ? `. Their number: <strong>${safe(opts.phone)}</strong>` : ""}.`,
    `Build their website profile from the photos they uploaded (${photos}). <a href="https://casting.nicepeople.au/admin/website" style="color: #111;">Website board</a>`,
    !isNew
      ? `They're experienced, so start putting them forward for jobs.`
      : opts.experienceLevel === "some"
        ? `They have some experience, so line up test shoots to build their portfolio before putting them forward.`
        : `They're new to modelling, so start lining up test shoots to build their portfolio.`
  );

  const P = "font-size: 14px; color: #333; line-height: 1.55; margin: 0 0 6px;";
  const H = "font-size: 13px; color: #111; font-weight: 700; margin: 20px 0 8px; text-transform: uppercase; letter-spacing: 0.04em;";

  return `
    <div style="font-family: ${FONT}; max-width: 520px; margin: 0 auto; padding: 24px 20px; color: #111;">
      <p style="${H} margin-top: 0;">What happened</p>
      ${happened.map((l) => `<p style="${P}">${l}</p>`).join("")}

      <p style="${H}">What we need to do</p>
      <ol style="font-size: 14px; color: #333; line-height: 1.55; margin: 0; padding-left: 20px;">
        ${todos.map((t) => `<li style="margin: 0 0 8px;">${t}</li>`).join("")}
      </ol>

      <p style="${H}">Their details</p>
      <table style="border-collapse: collapse;">
        ${row("Name", name)}
        ${row("Phone", safe(opts.phone))}
        ${row("Email", safe(opts.email))}
        ${row("Instagram", safe(opts.instagram))}
        ${row("Experience", experience)}
        ${row("Photos", photos)}
        ${opts.agreementUrl ? row("Agreement", `<a href="${escapeHtml(opts.agreementUrl)}" style="color: #111;">Signed PDF</a>`) : ""}
      </table>

      <p style="font-size: 12px; color: #9ca3af; margin: 20px 0 0;">Full registration details are in the "New talent registration" email. <a href="https://casting.nicepeople.au/admin" style="color: #9ca3af;">Open admin</a></p>
    </div>
  `;
}
