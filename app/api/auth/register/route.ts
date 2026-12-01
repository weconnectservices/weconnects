import { randomUUID } from "node:crypto";
import { hash } from "bcryptjs";
import { z } from "zod";
import { db } from "@/lib/database";
import { sendMail } from "@/lib/email";
import { bpoVerificationEmail } from "@/lib/email-templates";
import { createBpoRegistrationToken } from "@/lib/bpo-registration-token";

const schema = z.object({
  portal: z.enum(["agent", "bpo"]).default("agent"),
  name: z.string().trim().min(2).max(80),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9._@+-]{3,80}$/),
  email: z.string().trim().email().max(254).optional().or(z.literal("")),
  phone: z.string().trim().min(7).max(40).optional().or(z.literal("")),
  gender: z.enum(["MALE", "FEMALE", "OTHER"]).optional(),
  accent: z.string().trim().min(2).max(80).optional(),
  password: z.string().min(8).max(128),
  confirmPassword: z.string().optional(),
  confirmed: z.literal(true).optional(),
}).refine(data => data.portal === "agent" || data.password === data.confirmPassword, {
  message: "Passwords do not match.",
  path: ["confirmPassword"],
}).refine(data => data.portal !== "bpo" || Boolean(data.email), {
  message: "Email is required for a BPO account.",
  path: ["email"],
});

export async function POST(request: Request) {
  try {
    const parsed = schema.safeParse(await request.json());
    if (!parsed.success) return Response.json({ message: parsed.error.issues[0]?.message || "Please complete all required fields correctly." }, { status: 400 });

    const data = parsed.data;
    const client = await db();
    const existing = await client.query(
      "SELECT LOWER(username)=LOWER($1) AS username_taken, ($2<>'' AND LOWER(email)=LOWER($2)) AS email_taken FROM agents WHERE LOWER(username)=LOWER($1) OR ($2<>'' AND LOWER(email)=LOWER($2)) LIMIT 1",
      [data.username, data.email || ""],
    );
    if (existing.rows[0]?.username_taken) return Response.json({ message: "This username is already in use." }, { status: 409 });
    if (existing.rows[0]?.email_taken) return Response.json({ message: "An account with this email already exists." }, { status: 409 });

    const isBpo = data.portal === "bpo";
    const code = String(Math.floor(100000 + Math.random() * 900000));
    const passwordHash = await hash(data.password, 12);

    if (isBpo) {
      const email = data.email!.toLowerCase();
      const verificationToken = createBpoRegistrationToken({
        name: data.name,
        username: data.username,
        email,
        phone: data.phone || null,
        passwordHash,
        gender: data.gender || "OTHER",
        accent: data.accent || "Professional",
        verificationCode: code,
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
      const verification = bpoVerificationEmail({ name: data.name, code });
      try {
        await sendMail(email, verification.subject, verification.text, verification.html);
      } catch (mailError) {
        console.error("Registration email error:", mailError);
        return Response.json({ message: "We could not send the OTP. Please submit the form again to retry." }, { status: 502 });
      }
      return Response.json({
        message: "OTP sent to your email. Your account will be created only after verification.",
        verificationToken,
        verificationEmail: email,
      }, { status: 201 });
    } else {
      await client.query(
        "INSERT INTO agents (id,name,username,email,phone,password_hash,gender,accent,role,status,email_verified) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'AGENT','PENDING',TRUE)",
        [randomUUID(), data.name, data.username, data.email || null, data.phone || null, passwordHash, data.gender || "OTHER", data.accent || "Professional"],
      );
    }

    return Response.json({ message: "Registration received. Your account is pending admin approval." }, { status: 201 });
  } catch (error) {
    console.error("BPO registration error:", error);
    return Response.json({ message: "Unable to create account right now." }, { status: 503 });
  }
}
