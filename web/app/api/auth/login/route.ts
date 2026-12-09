// POST /api/auth/login {email, password, lang}: check the password, then the phone code step (lib/mfa.ts).
import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { checkPassword, cleanEmail, tooManyAttempts, recordFailedAttempt } from "@/lib/passwords";
import { secondStep } from "@/lib/mfa";
import { siteOrigin } from "@/lib/origin";

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null);
  const email = cleanEmail(b?.email);
  if (!email || typeof b?.password !== "string") return Response.json({ error: "wrong" }, { status: 400 });
  if (await tooManyAttempts(email)) return Response.json({ error: "slow_down" }, { status: 429 });

  const [u] = await query<{ user_id: number; password_hash: string | null; google_sub: string | null }>(
`SELECT u.user_id, u.password_hash, u.google_sub
FROM users u
WHERE lower(u.email) = $1`, [email]);
  const ok = await checkPassword(b.password, u?.password_hash ?? null);
  if (!ok) {
    await recordFailedAttempt(email);
    // A Google-only account: say so instead of "wrong password"
    return Response.json({ error: u && !u.password_hash && u.google_sub ? "use_google" : "wrong" }, { status: 401 });
  }
  return secondStep(u!.user_id, typeof b?.lang === "string" ? b.lang : "en", siteOrigin(req).startsWith("https:"));
}
