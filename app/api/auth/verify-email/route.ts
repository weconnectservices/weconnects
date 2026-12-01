import { randomUUID } from "node:crypto";
import { db } from "@/lib/database";
import { sendMail } from "@/lib/email";
import { bpoEmailVerifiedEmail } from "@/lib/email-templates";
import { readBpoRegistrationToken } from "@/lib/bpo-registration-token";

export async function POST(request: Request) {
  try {
    const { email, otp, verificationToken } = await request.json();
    const normalizedEmail = String(email).trim().toLowerCase();
    const pending = readBpoRegistrationToken(String(verificationToken || ""));
    if (!pending || pending.email !== normalizedEmail || pending.verificationCode !== String(otp).trim()) {
      return Response.json({ message: "Invalid or expired OTP. Submit the registration form again for a new code." }, { status: 400 });
    }
    const pool = await db();
    const client = await pool.connect();
    let user: { name: string; username: string } | undefined;
    try {
      await client.query("BEGIN");
      const conflict = await client.query(
        "SELECT LOWER(username)=LOWER($1) AS username_taken, LOWER(email)=LOWER($2) AS email_taken FROM agents WHERE LOWER(username)=LOWER($1) OR LOWER(email)=LOWER($2) LIMIT 1",
        [pending.username, pending.email],
      );
      if (conflict.rows[0]?.username_taken || conflict.rows[0]?.email_taken) {
        await client.query("ROLLBACK");
        return Response.json({ message: conflict.rows[0]?.email_taken ? "An account with this email already exists." : "This username was claimed. Please register again with another username." }, { status: 409 });
      }
      await client.query(
        `INSERT INTO agents
          (id,name,username,email,phone,password_hash,gender,accent,role,status,email_verified,approved_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'BPO','APPROVED',TRUE,NOW())`,
        [randomUUID(), pending.name, pending.username, pending.email, pending.phone, pending.passwordHash, pending.gender, pending.accent],
      );
      await client.query("COMMIT");
      user = { name: pending.name, username: pending.username };
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
    const emailContent = bpoEmailVerifiedEmail({ name: user.name });
    try {
      await sendMail(normalizedEmail, emailContent.subject, emailContent.text, emailContent.html);
    } catch (mailError) {
      console.error("BPO verification confirmation email error:", mailError);
    }
    return Response.json({ message: "Email verified successfully." });
  } catch {
    return Response.json({ message: "Unable to verify email right now." }, { status: 503 });
  }
}
