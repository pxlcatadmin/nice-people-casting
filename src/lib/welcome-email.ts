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

// The team's copy: a short to-do on top, then the exact email the talent got.
export function buildTeamCopyEmail(opts: {
  name: string;
  email: string;
  phone?: string;
  instagram?: string;
  welcomeHtml: string;
  welcomeSent: boolean;
}): string {
  const row = (label: string, value?: string) =>
    value && value.trim()
      ? `<tr><td style="padding: 3px 12px 3px 0; color: #6b7280; font-size: 13px;">${label}</td><td style="padding: 3px 0; color: #111; font-size: 13px;">${escapeHtml(value.trim())}</td></tr>`
      : "";
  const status = opts.welcomeSent
    ? `This is a copy of the welcome email sent to ${escapeHtml(opts.name)}.`
    : `The welcome email to ${escapeHtml(opts.name)} did NOT send. Please email them yourself. The email we tried to send is below.`;
  return `
    <div style="font-family: ${FONT}; max-width: 520px; margin: 0 auto; padding: 20px;">
      <div style="background: #f4f4f5; border-radius: 10px; padding: 14px 16px; margin-bottom: 8px;">
        <p style="font-size: 14px; color: #111; font-weight: 700; margin: 0 0 6px;">To do: set up their WhatsApp group</p>
        <p style="font-size: 13px; color: #444; line-height: 1.5; margin: 0 0 8px;">${status}</p>
        <table style="border-collapse: collapse;">
          ${row("Name", opts.name)}
          ${row("Phone", opts.phone)}
          ${row("Email", opts.email)}
          ${row("Instagram", opts.instagram)}
        </table>
      </div>
    </div>
    <div style="border-top: 1px solid #e5e7eb;"></div>
    ${opts.welcomeHtml}
  `;
}
