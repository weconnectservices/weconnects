import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

export type PendingBpoRegistration = {
  name: string;
  username: string;
  email: string;
  phone: string | null;
  passwordHash: string;
  gender: "MALE" | "FEMALE" | "OTHER";
  accent: string;
  verificationCode: string;
  expiresAt: number;
};

function encryptionKey() {
  const secret = process.env.AUTH_SECRET || process.env.SMTP_PASSWORD || process.env.DATABASE_URL;
  if (!secret) throw new Error("AUTH_SECRET must be configured for BPO email verification.");
  return createHash("sha256").update(secret).digest();
}

export function createBpoRegistrationToken(payload: PendingBpoRegistration) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), ciphertext].map(value => value.toString("base64url")).join(".");
}

export function readBpoRegistrationToken(token: string) {
  try {
    const [iv, tag, ciphertext] = token.split(".");
    if (!iv || !tag || !ciphertext) return null;
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    const value = Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
    const payload = JSON.parse(value) as PendingBpoRegistration;
    if (!payload.email || !payload.username || !payload.passwordHash || payload.expiresAt <= Date.now()) return null;
    return payload;
  } catch {
    return null;
  }
}
