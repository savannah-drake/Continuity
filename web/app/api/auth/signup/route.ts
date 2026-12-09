// POST /api/auth/signup {name, email, password, lang}: create an account without Google, email a confirm link,
// then the phone code step (lib/mfa.ts) before they're signed in.
import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, cleanEmail, passwordProblem, makeToken } from "@/lib/passwords";
import { secondStep } from "@/lib/mfa";
import { siteOrigin } from "@/lib/origin";
import { sendEmail } from "@/lib/notify";
import { copyFor, isLang } from "@/lib/copy";

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null);
  const email = cleanEmail(b?.email);
  const name = typeof b?.name === "string" ? b.name.trim().slice(0, 60) : "";
  const problem = passwordProblem(b?.password);
  if (!email) return Response.json({ error: "bad_email" }, { status: 400 });
  if (problem) return Response.json({ error: problem }, { status: 400 });

  const [existing] = await query<{ user_id: number; google_sub: string | null }>(
`SELECT u.user_id, u.google_sub
FROM users u
WHERE lower(u.email) = $1`, [email]);
  // Never attach a password to someone else's account; point them to the right way in instead
  if (existing) return Response.json({ error: existing.google_sub ? "use_google" : "email_taken" }, { status: 409 });

  const [u] = await query<{ user_id: number }>(
`INSERT INTO users (email, display_name, password_hash)
VALUES ($1, $2, $3)
RETURNING user_id`, [email, name || null, await hashPassword(b.password)]);

  const origin = siteOrigin(req);
  const lang = isLang(b?.lang) ? b.lang : "en";
  const A = copyFor(lang).signin;
  const token = await makeToken(u.user_id, "verify", 72);
  await sendEmail(email, { title: A.verifySubject, body: A.verifyBody, url: `${origin}/api/auth/verify?token=${token}` }, A.emailFooter).catch(() => false);

  return secondStep(u.user_id, lang, origin.startsWith("https:"));
}
