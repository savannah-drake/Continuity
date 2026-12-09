// POST /api/auth/reset {token, password, lang}: set a new password from the emailed link, then the phone code step.
import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { hashPassword, passwordProblem, useToken } from "@/lib/passwords";
import { secondStep } from "@/lib/mfa";
import { siteOrigin } from "@/lib/origin";

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null);
  const problem = passwordProblem(b?.password);
  if (problem) return Response.json({ error: problem }, { status: 400 });
  const userId = await useToken(String(b?.token ?? ""), "reset");
  if (!userId) return Response.json({ error: "link_expired" }, { status: 400 });
  // The link went to their inbox, so the email is confirmed too
  await query(
`UPDATE users
SET password_hash = $2, email_verified_at = coalesce(email_verified_at, now())
WHERE user_id = $1`, [userId, await hashPassword(b.password)]);
  return secondStep(userId, typeof b?.lang === "string" ? b.lang : "en", siteOrigin(req).startsWith("https:"));
}
