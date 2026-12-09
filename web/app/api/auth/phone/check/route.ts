// POST /api/auth/phone/check {code}: the six-digit code from the text. Right code → fully signed in.
import { NextRequest } from "next/server";
import { readMfaValue, MFA_COOKIE } from "@/lib/session";
import { checkCode } from "@/lib/sms";
import { finishSignIn } from "@/lib/mfa";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/passwords";
import { siteOrigin } from "@/lib/origin";

export async function POST(req: NextRequest) {
  const mfa = readMfaValue(req.cookies.get(MFA_COOKIE)?.value);
  if (!mfa?.phone) return Response.json({ error: "start_over" }, { status: 401 });
  const b = await req.json().catch(() => null);
  const code = String(b?.code ?? "").replace(/\D/g, "");

  const key = `code:${mfa.uid}`;
  if (await tooManyAttempts(key, 5)) return Response.json({ error: "slow_down" }, { status: 429 });
  if (!(await checkCode(mfa.phone, code, mfa.dev))) {
    await recordFailedAttempt(key);
    return Response.json({ error: "wrong_code" }, { status: 401 });
  }
  return finishSignIn(mfa.uid, mfa.phone, siteOrigin(req).startsWith("https:"));
}
