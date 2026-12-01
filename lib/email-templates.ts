function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, character => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;" })[character] || character);
}

export function formatCredits(value: number) {
  return `$${Number(value || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function creditLoadedEmail({ name, amount, balance, loadedAt }: { name: string; amount: number; balance: number; loadedAt: Date }) {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.aiweconnect.com").replace(/\/$/, "");
  const safeName = escapeHtml(name);
  const amountLabel = formatCredits(amount);
  const balanceLabel = formatCredits(balance);
  const timeLabel = new Intl.DateTimeFormat("en-PK", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Karachi" }).format(loadedAt);
  const subject = `${amountLabel} credits added to your AI We Connect account`;
  const text = `Hi ${name},\n\n${amountLabel} credits have been added to your BPO account.\n\nAvailable balance: ${balanceLabel}\nAdded on: ${timeLabel} (PKT)\n\nAll balances are displayed in $.\n\nOpen your workspace: ${siteUrl}/bpo\n\nAI We Connect`;
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#29324b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f6fb;padding:32px 14px"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;background:#ffffff;border:1px solid #e4e8f1;border-radius:18px;overflow:hidden;box-shadow:0 12px 35px rgba(35,46,82,.08)">
      <tr><td style="padding:24px 30px;border-bottom:1px solid #edf0f5;background:#ffffff">
        <img src="cid:ai-we-connect-logo" width="150" alt="AI We Connect" style="display:block;width:150px;max-width:100%;height:auto;border:0" />
      </td></tr>
      <tr><td style="padding:34px 30px 12px">
        <div style="display:inline-block;padding:7px 11px;border-radius:999px;background:#e9f8f1;color:#14845f;font-size:11px;font-weight:700;letter-spacing:.3px">CREDIT SUCCESSFULLY LOADED</div>
        <h1 style="margin:18px 0 10px;color:#202a45;font-size:26px;line-height:1.25">Your balance is ready</h1>
        <p style="margin:0;color:#707a91;font-size:14px;line-height:1.7">Hi ${safeName}, an administrator has added credits to your BPO account.</p>
      </td></tr>
      <tr><td style="padding:18px 30px">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e4e7fb;border-radius:14px;background:#f7f7ff">
          <tr><td style="padding:21px 22px;border-bottom:1px solid #e4e7f5;color:#747e96;font-size:12px">Credits added</td><td align="right" style="padding:21px 22px;border-bottom:1px solid #e4e7f5;color:#5965e8;font-size:24px;font-weight:800">${amountLabel}</td></tr>
          <tr><td style="padding:17px 22px;color:#747e96;font-size:12px">Available balance</td><td align="right" style="padding:17px 22px;color:#28324d;font-size:16px;font-weight:800">${balanceLabel}</td></tr>
        </table>
      </td></tr>
      <tr><td style="padding:4px 30px 26px">
        <p style="margin:0 0 18px;color:#929aad;font-size:11px;line-height:1.6">Added on ${timeLabel} (PKT). All balances are displayed in <strong style="color:#69738b">$</strong>.</p>
        <a href="${siteUrl}/bpo" style="display:inline-block;padding:13px 19px;border-radius:9px;background:#f3152f;color:#ffffff;font-size:13px;font-weight:700;text-decoration:none">Open BPO workspace</a>
      </td></tr>
      <tr><td style="padding:20px 30px;background:#202a45;color:#aeb6ca;font-size:10px;line-height:1.6">This is an automated account notification from AI We Connect. If you were not expecting this credit, please contact your workspace administrator.</td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject, text, html };
}

export function creditReducedEmail({ name, amount, balance, adjustedAt }: { name: string; amount: number; balance: number; adjustedAt: Date }) {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.aiweconnect.com").replace(/\/$/, "");
  const safeName = escapeHtml(name);
  const amountLabel = formatCredits(amount);
  const balanceLabel = formatCredits(balance);
  const timeLabel = new Intl.DateTimeFormat("en-PK", { dateStyle: "long", timeStyle: "short", timeZone: "Asia/Karachi" }).format(adjustedAt);
  const subject = `${amountLabel} credit adjustment on your AI We Connect account`;
  const text = `Hi ${name},\n\nAn administrator corrected your BPO credit balance by removing ${amountLabel}.\n\nAvailable balance: ${balanceLabel}\nAdjusted on: ${timeLabel} (PKT)\n\nAll balances are displayed in $.\n\nOpen your workspace: ${siteUrl}/bpo\n\nAI We Connect`;
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#29324b"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 14px;background:#f4f6fb"><tr><td align="center"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;overflow:hidden;border:1px solid #e4e8f1;border-radius:18px;background:#fff"><tr><td style="padding:24px 30px;border-bottom:1px solid #edf0f5"><img src="cid:ai-we-connect-logo" width="150" alt="AI We Connect" style="display:block;width:150px;max-width:100%;height:auto;border:0" /></td></tr><tr><td style="padding:32px 30px 12px"><div style="display:inline-block;padding:7px 11px;border-radius:999px;background:#fff1f2;color:#bd4b57;font-size:11px;font-weight:700">CREDIT BALANCE ADJUSTED</div><h1 style="margin:18px 0 10px;color:#202a45;font-size:25px">Your balance was corrected</h1><p style="margin:0;color:#707a91;font-size:14px;line-height:1.7">Hi ${safeName}, an administrator corrected credits previously added to your BPO account.</p></td></tr><tr><td style="padding:18px 30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #f0dfe2;border-radius:14px;background:#fff8f8"><tr><td style="padding:21px 22px;border-bottom:1px solid #f0dfe2;color:#747e96;font-size:12px">Credits removed</td><td align="right" style="padding:21px 22px;border-bottom:1px solid #f0dfe2;color:#c34d59;font-size:23px;font-weight:800">${amountLabel}</td></tr><tr><td style="padding:17px 22px;color:#747e96;font-size:12px">Available balance</td><td align="right" style="padding:17px 22px;color:#28324d;font-size:16px;font-weight:800">${balanceLabel}</td></tr></table></td></tr><tr><td style="padding:4px 30px 27px"><p style="margin:0 0 18px;color:#929aad;font-size:11px;line-height:1.6">Adjusted on ${timeLabel} (PKT). All balances are displayed in <strong style="color:#69738b">$</strong>.</p><a href="${siteUrl}/bpo" style="display:inline-block;padding:13px 19px;border-radius:9px;background:#f3152f;color:#fff;font-size:13px;font-weight:700;text-decoration:none">Open BPO workspace</a></td></tr><tr><td style="padding:20px 30px;background:#202a45;color:#aeb6ca;font-size:10px;line-height:1.6">If you have a question about this adjustment, please contact your workspace administrator.</td></tr></table></td></tr></table></body></html>`;
  return { subject, text, html };
}

type NoticeDetail = { label: string; value: string; emphasize?: boolean };

type BrandedNoticeOptions = {
  subject: string;
  name: string;
  badge: string;
  title: string;
  message: string;
  details?: NoticeDetail[];
  note?: string;
  actionLabel?: string;
  actionPath?: string;
  tone?: "purple" | "green" | "orange" | "red";
};

const noticeTones = {
  purple: { accent: "#f3152f", soft: "#fff0f3", border: "#ffd5dd" },
  green: { accent: "#14845f", soft: "#eaf8f2", border: "#d6efe5" },
  orange: { accent: "#a96510", soft: "#fff6e7", border: "#f4e2bd" },
  red: { accent: "#bd4b57", soft: "#fff1f2", border: "#f0dadd" },
} as const;

function pakistanTime(value: Date) {
  return new Intl.DateTimeFormat("en-PK", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: "Asia/Karachi",
  }).format(value);
}

function brandedNoticeEmail(options: BrandedNoticeOptions) {
  const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL || "https://www.aiweconnect.com").replace(/\/$/, "");
  const tone = noticeTones[options.tone || "purple"];
  const details = options.details || [];
  const actionUrl = `${siteUrl}${options.actionPath || "/bpo"}`;
  const detailText = details.map(detail => `${detail.label}: ${detail.value}`).join("\n");
  const text = `Hi ${options.name},\n\n${options.message}${detailText ? `\n\n${detailText}` : ""}${options.note ? `\n\n${options.note}` : ""}${options.actionLabel ? `\n\n${options.actionLabel}: ${actionUrl}` : ""}\n\nAI We Connect`;
  const detailRows = details.map((detail, index) => `<tr><td style="padding:16px 20px;${index < details.length - 1 ? `border-bottom:1px solid ${tone.border};` : ""}color:#747e96;font-size:12px">${escapeHtml(detail.label)}</td><td align="right" style="padding:16px 20px;${index < details.length - 1 ? `border-bottom:1px solid ${tone.border};` : ""}color:${detail.emphasize ? tone.accent : "#28324d"};font-size:${detail.emphasize ? "19px" : "13px"};font-weight:800">${escapeHtml(detail.value)}</td></tr>`).join("");
  const html = `<!doctype html>
<html><body style="margin:0;padding:0;background:#f4f6fb;font-family:Arial,Helvetica,sans-serif;color:#29324b">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 14px;background:#f4f6fb"><tr><td align="center">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:580px;overflow:hidden;border:1px solid #e4e8f1;border-radius:18px;background:#fff;box-shadow:0 12px 35px rgba(35,46,82,.08)">
      <tr><td style="padding:24px 30px;border-bottom:1px solid #edf0f5"><img src="cid:ai-we-connect-logo" width="150" alt="AI We Connect" style="display:block;width:150px;max-width:100%;height:auto;border:0" /></td></tr>
      <tr><td style="padding:32px 30px 12px"><div style="display:inline-block;padding:7px 11px;border-radius:999px;background:${tone.soft};color:${tone.accent};font-size:11px;font-weight:800;letter-spacing:.35px">${escapeHtml(options.badge)}</div><h1 style="margin:18px 0 10px;color:#202a45;font-size:25px;line-height:1.25">${escapeHtml(options.title)}</h1><p style="margin:0;color:#707a91;font-size:14px;line-height:1.7">Hi ${escapeHtml(options.name)}, ${escapeHtml(options.message)}</p></td></tr>
      ${detailRows ? `<tr><td style="padding:18px 30px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid ${tone.border};border-radius:14px;background:${tone.soft}">${detailRows}</table></td></tr>` : ""}
      <tr><td style="padding:8px 30px 28px">${options.note ? `<p style="margin:0 0 18px;color:#8b94a8;font-size:11px;line-height:1.65">${escapeHtml(options.note)}</p>` : ""}${options.actionLabel ? `<a href="${actionUrl}" style="display:inline-block;padding:13px 19px;border-radius:9px;background:${tone.accent};color:#fff;font-size:13px;font-weight:700;text-decoration:none">${escapeHtml(options.actionLabel)}</a>` : ""}</td></tr>
      <tr><td style="padding:20px 30px;background:#202a45;color:#aeb6ca;font-size:10px;line-height:1.6">This is an automated account notification from AI We Connect. If you did not expect this activity, please contact your workspace administrator.</td></tr>
    </table>
  </td></tr></table>
</body></html>`;
  return { subject: options.subject, text, html };
}

export function bpoVerificationEmail({ name, code, expiresInMinutes = 10 }: { name: string; code: string; expiresInMinutes?: number }) {
  return brandedNoticeEmail({
    subject: `${code} is your AI We Connect verification code`,
    name,
    badge: "EMAIL VERIFICATION",
    title: "Verify your BPO account",
    message: "use the one-time code below to verify your email address.",
    details: [{ label: "Verification code", value: code, emphasize: true }, { label: "Expires in", value: `${expiresInMinutes} minutes` }],
    note: "Never share this code with anyone. AI We Connect support will never ask you for it.",
    tone: "purple",
  });
}

export function bpoRegistrationEmail({ name, email }: { name: string; email: string }) {
  return brandedNoticeEmail({
    subject: "Your AI We Connect BPO registration was received",
    name,
    badge: "REGISTRATION RECEIVED",
    title: "Welcome to AI We Connect",
    message: "your BPO registration has been received successfully. Verify your email to activate access to the workspace.",
    details: [{ label: "Account type", value: "BPO workspace" }, { label: "Next step", value: "Verify email" }],
    actionLabel: "Open verification page",
    actionPath: `/bpo/register?verify=1&email=${encodeURIComponent(email)}`,
    tone: "purple",
  });
}

export function bpoEmailVerifiedEmail({ name }: { name: string }) {
  return brandedNoticeEmail({
    subject: "Your AI We Connect email is verified",
    name,
    badge: "EMAIL VERIFIED",
    title: "Your BPO workspace is ready",
    message: "your email address has been verified successfully. You can now sign in to your BPO workspace.",
    details: [{ label: "Account status", value: "Active", emphasize: true }],
    actionLabel: "Sign in to BPO",
    actionPath: "/bpo/login",
    tone: "green",
  });
}

export function twoFactorStatusEmail({ name, enabled, changedAt }: { name: string; enabled: boolean; changedAt: Date }) {
  return brandedNoticeEmail({
    subject: `AI We Connect two-factor authentication ${enabled ? "enabled" : "disabled"}`,
    name,
    badge: "SECURITY UPDATE",
    title: `Two-factor authentication ${enabled ? "enabled" : "disabled"}`,
    message: `two-factor authentication was ${enabled ? "enabled on" : "disabled for"} your BPO account.`,
    details: [{ label: "Security status", value: enabled ? "2FA enabled" : "2FA disabled", emphasize: true }, { label: "Changed on", value: `${pakistanTime(changedAt)} PKT` }],
    note: enabled ? "Your account now requires an authenticator code when you sign in." : "Your account will no longer request an authenticator code when you sign in.",
    actionLabel: "Review account settings",
    actionPath: "/bpo",
    tone: enabled ? "green" : "orange",
  });
}

export function bpoFilesUploadedEmail({ name, script, leads, uploadedAt }: { name: string; script: { name: string; size: string; format: string }; leads: { name: string; size: string; format: string }; uploadedAt: Date }) {
  return brandedNoticeEmail({
    subject: "Your BPO files were uploaded successfully",
    name,
    badge: "UPLOAD COMPLETE",
    title: "Your calling files are ready",
    message: "your agent script and leads sheet were uploaded and saved to your BPO workspace.",
    details: [
      { label: "Agent script", value: `${script.name} (${script.size}, ${script.format})` },
      { label: "Leads sheet", value: `${leads.name} (${leads.size}, ${leads.format})` },
      { label: "Uploaded on", value: `${pakistanTime(uploadedAt)} PKT` },
    ],
    actionLabel: "Open BPO workspace",
    actionPath: "/bpo",
    tone: "green",
  });
}

export function bpoBlockedEmail({ name, reason, blockedAt }: { name: string; reason: string; blockedAt: Date }) {
  return brandedNoticeEmail({
    subject: "Your AI We Connect BPO account was blocked",
    name,
    badge: "ACCOUNT BLOCKED",
    title: "Access to your BPO account is paused",
    message: "an administrator has blocked access to your BPO workspace.",
    details: [{ label: "Reason", value: reason }, { label: "Blocked on", value: `${pakistanTime(blockedAt)} PKT` }],
    note: "If you believe this was a mistake, please contact your workspace administrator or support team.",
    tone: "red",
  });
}

export function bpoApprovedEmail({ name, approvedAt }: { name: string; approvedAt: Date }) {
  return brandedNoticeEmail({
    subject: "Your AI We Connect BPO account is active again",
    name,
    badge: "ACCESS RESTORED",
    title: "Your BPO account has been approved",
    message: "an administrator restored access to your BPO workspace. You can sign in and continue working.",
    details: [{ label: "Account status", value: "Approved", emphasize: true }, { label: "Restored on", value: `${pakistanTime(approvedAt)} PKT` }],
    actionLabel: "Sign in to BPO",
    actionPath: "/bpo/login",
    tone: "green",
  });
}

export function bpoDeletedEmail({ name, deletedAt }: { name: string; deletedAt: Date }) {
  return brandedNoticeEmail({
    subject: "Your AI We Connect BPO account was deleted",
    name,
    badge: "ACCOUNT DELETED",
    title: "Your BPO account has been removed",
    message: "an administrator deleted your BPO account and workspace access is no longer available.",
    details: [{ label: "Deleted on", value: `${pakistanTime(deletedAt)} PKT` }],
    note: "If you believe this was a mistake, please contact the AI We Connect support team.",
    tone: "red",
  });
}
