// lib/passwords.ts: email + password accounts. Passwords are hashed with scrypt (Node's built-in crypto);
// reset and confirm links carry a random token, and only its SHA-256 is stored.
import { scrypt, randomBytes, timingSafeEqual, createHash } from "node:crypto";
import { query } from "./db";

const scryptAsync = (pw: string, salt: Buffer, len: number) =>
  new Promise<Buffer>((ok, fail) => scrypt(pw, salt, len, { N: 16384, r: 8, p: 1 }, (e, key) => (e ? fail(e) : ok(key))));

export async function hashPassword(pw: string) {
  const salt = randomBytes(16);
  const key = await scryptAsync(pw, salt, 64);
  return `scrypt$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function checkPassword(pw: string, stored: string | null) {
  if (!stored?.startsWith("scrypt$")) {
    await scryptAsync(pw, randomBytes(16), 64); // same work either way, so timing doesn't reveal accounts
    return false;
  }
  const [, salt, key] = stored.split("$");
  const want = Buffer.from(key, "base64");
  const got = await scryptAsync(pw, Buffer.from(salt, "base64"), want.length);
  return timingSafeEqual(got, want);
}

export const cleanEmail = (v: unknown) => {
  const e = typeof v === "string" ? v.trim().toLowerCase().slice(0, 160) : "";
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
};
export const passwordProblem = (pw: unknown) =>
  typeof pw !== "string" || pw.length < 8 ? "too_short" : pw.length > 200 ? "too_long" : null;

// Too many failed sign-ins for this email (or texts / code tries for this account) in the last 15 minutes?
export async function tooManyAttempts(email: string, limit = 8) {
  const [r] = await query<{ n: number }>(
`SELECT count(*)::int AS n
FROM auth_attempts a
WHERE a.email = $1
AND a.attempted_at > now() - interval '15 minutes'`, [email]);
  return (r?.n ?? 0) >= limit;
}
export async function recordFailedAttempt(email: string) {
  await query(
`INSERT INTO auth_attempts (email)
VALUES ($1)`, [email]);
  await query(
`DELETE FROM auth_attempts
WHERE attempted_at < now() - interval '1 day'`);
}

const sha = (t: string) => createHash("sha256").update(t).digest("hex");

export async function makeToken(userId: number, purpose: "reset" | "verify", hours: number) {
  const token = randomBytes(32).toString("base64url");
  await query(
`INSERT INTO auth_tokens (token_hash, user_id, purpose, expires_at)
VALUES ($1, $2, $3, now() + make_interval(hours => $4))`, [sha(token), userId, purpose, hours]);
  return token;
}

// Uses up a token and returns its user, or null if it's wrong, used or expired
export async function useToken(token: string, purpose: "reset" | "verify") {
  const [r] = await query<{ user_id: number }>(
`UPDATE auth_tokens
SET used_at = now()
WHERE token_hash = $1
AND purpose = $2
AND used_at IS NULL
AND expires_at > now()
RETURNING user_id`, [sha(String(token)), purpose]);
  return r?.user_id ?? null;
}
