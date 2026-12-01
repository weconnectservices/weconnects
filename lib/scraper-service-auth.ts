import { createHmac, timingSafeEqual } from "node:crypto";

export type ScraperServiceClaims = { owner: string; exp: number };

function encode(value: string) {
  return Buffer.from(value).toString("base64url");
}

export function createScraperServiceToken(owner: string, secret: string, lifetimeSeconds = 6 * 60 * 60) {
  const payload = encode(JSON.stringify({ owner, exp: Math.floor(Date.now() / 1000) + lifetimeSeconds }));
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyScraperServiceToken(token: string, secret: string): ScraperServiceClaims | null {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  let supplied: Buffer;
  try { supplied = Buffer.from(signature, "base64url"); } catch { return null; }
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Partial<ScraperServiceClaims>;
    if (typeof claims.owner !== "string" || !claims.owner || typeof claims.exp !== "number" || claims.exp < Date.now() / 1000) return null;
    return claims as ScraperServiceClaims;
  } catch { return null; }
}
