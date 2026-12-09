// POST /api/auth/forgot {email, lang}: email a link to set a new password. Always answers ok, so it never reveals
// whether an email has an account.
import { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { cleanEmail, makeToken } from "@/lib/passwords";
import { siteOrigin } from "@/lib/origin";
import { sendEmail } from "@/lib/notify";
import { copyFor, isLang } from "@/lib/copy";

export async function POST(req: NextRequest) {
  const b = await req.json().catch(() => null);
  const email = cleanEmail(b?.email);
  if (email) {
    const [u] = await query<{ user_id: number }>(
`SELECT u.user_id
FROM users u
WHERE lower(u.email) = $1`, [email]);
    if (u) {
      const A = copyFor(isLang(b?.lang) ? b.lang : "en").signin;
      const token = await makeToken(u.user_id, "reset", 1);
      await sendEmail(email, { title: A.resetSubject, body: A.resetBody, url: `${siteOrigin(req)}/reset?token=${token}` }, A.emailFooter).catch(() => false);
    }
  }
  return Response.json({ ok: true });
}
