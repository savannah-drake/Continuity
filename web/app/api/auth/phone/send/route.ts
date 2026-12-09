// POST /api/auth/phone/send {phone?, lang}: text a sign-in code. Only works while half signed in (right password).
// Someone who already confirmed a phone always gets the code there; the number in the request is ignored, so a
// stolen password can't be used to move the code to another phone.
import { NextRequest, NextResponse } from "next/server";
import { query } from "@/lib/db";
import { readMfaValue, mfaCookie, MFA_COOKIE } from "@/lib/session";
import { sendCode, maskPhone } from "@/lib/sms";
import { tooManyAttempts, recordFailedAttempt } from "@/lib/passwords";
import { phoneE164 } from "@/lib/format";
import { siteOrigin } from "@/lib/origin";

export async function POST(req: NextRequest) {
  const mfa = readMfaValue(req.cookies.get(MFA_COOKIE)?.value);
  if (!mfa) return Response.json({ error: "start_over" }, { status: 401 });
  const b = await req.json().catch(() => null);

  const [u] = await query<{ mfa_phone: string | null; mfa_phone_verified_at: string | null }>(
`SELECT u.mfa_phone, u.mfa_phone_verified_at
FROM users u
WHERE u.user_id = $1`, [mfa.uid]);
  let phone = u?.mfa_phone_verified_at ? u.mfa_phone : null;
  if (!phone) phone = typeof b?.phone === "string" && b.phone.trim() ? phoneE164(b.phone) : mfa.phone ?? null;
  if (!phone || !/^\+1\d{10}$/.test(phone)) return Response.json({ error: "bad_phone" }, { status: 400 });

  // At most 5 texts per account every 15 minutes
  const key = `sms:${mfa.uid}`;
  if (await tooManyAttempts(key, 5)) return Response.json({ error: "slow_down" }, { status: 429 });
  await recordFailedAttempt(key);

  const sent = await sendCode(phone, typeof b?.lang === "string" ? b.lang : "en");
  if (!sent.ok) return Response.json({ error: "sms_failed" }, { status: 502 });
  const res = NextResponse.json({ ok: true, step: "code", to: maskPhone(phone) });
  res.cookies.set(mfaCookie({ uid: mfa.uid, phone, dev: sent.dev }, siteOrigin(req).startsWith("https:")));
  return res;
}
