import nodemailer from "nodemailer";
import { join } from "node:path";

const EMAIL_LOGO_CID = "ai-we-connect-logo";

function mailer() {
  const smtpUser = process.env.SMTP_USER?.trim();
  const smtpPass = process.env.SMTP_PASSWORD?.trim();
  const gmailUser = process.env.GMAIL_USER?.trim();
  const gmailPass = process.env.GMAIL_PASSWORD?.trim();
  const user = smtpUser || gmailUser;
  const pass = smtpPass || gmailPass;

  if (!user || !pass) {
    throw new Error("Email credentials are not configured. Set SMTP_USER/SMTP_PASSWORD or GMAIL_USER/GMAIL_PASSWORD.");
  }

  if (!smtpUser && gmailUser) {
    return nodemailer.createTransport({
      service: "gmail",
      auth: { user, pass },
    });
  }

  const port = Number(process.env.SMTP_PORT || 465);

  return nodemailer.createTransport({
    host: process.env.SMTP_HOST || "mail.privateemail.com",
    port,
    secure: process.env.SMTP_SECURE
      ? process.env.SMTP_SECURE === "true"
      : port === 465,
    auth: { user, pass },
  });
}

export async function sendMail(to: string, subject: string, text: string, html?: string) {
  const sender = process.env.EMAIL_FROM || process.env.SMTP_USER || process.env.GMAIL_USER || "support@aiweconnect.com";
  const senderName = process.env.EMAIL_FROM_NAME || "AI We Connect";

  await mailer().sendMail({
    from: `${senderName} <${sender}>`,
    to,
    subject,
    text,
    ...(html ? {
      html,
      attachments: [{
        filename: "ai-we-connect-logo.png",
        path: join(process.cwd(), "public", "logomax.png"),
        cid: EMAIL_LOGO_CID,
        contentDisposition: "inline" as const,
      }],
    } : {}),
  });
}
