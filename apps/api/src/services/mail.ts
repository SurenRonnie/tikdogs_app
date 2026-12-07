import nodemailer from "nodemailer";
import { config } from "../config";

/**
 * Outgoing email (password reset codes) over any SMTP server.
 * Free options: Gmail/Google Workspace with an App Password (smtp.gmail.com:465), Brevo, Resend, Zoho.
 * Without SMTP settings, "Forgot password" is hidden in the app and the endpoint answers 503.
 */
export const mailEnabled = () => !!(config.SMTP_HOST && config.SMTP_USER && config.SMTP_PASS);

let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
function getTransport() {
  transport ??= nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_PORT === 465,
    auth: { user: config.SMTP_USER, pass: config.SMTP_PASS },
  });
  return transport;
}

export async function sendResetCode(to: string, code: string) {
  if (!mailEnabled()) {
    // Development without SMTP: show the code in the API log instead
    if (config.NODE_ENV !== "production") console.log(`[mail] (no SMTP) password reset code for ${to}: ${code}`);
    return;
  }
  await getTransport().sendMail({
    from: config.MAIL_FROM ?? config.SMTP_USER,
    to,
    subject: `${code} is your TikDogs password reset code`,
    text: `Your TikDogs password reset code is ${code}.\n\nIt expires in 15 minutes. If you didn't ask to reset your password, you can ignore this email.`,
    html: `<div style="font-family:system-ui,sans-serif;max-width:480px;margin:auto;padding:24px">
<h2 style="margin:0 0 12px">Reset your TikDogs password 🐾</h2>
<p>Use this code in the app:</p>
<p style="font-size:32px;font-weight:800;letter-spacing:8px;margin:16px 0">${code}</p>
<p style="color:#666">It expires in 15 minutes. If you didn't ask to reset your password, you can ignore this email.</p>
</div>`,
  });
}
