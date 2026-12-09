// lib/mfa.ts: the phone-code step after an email + password. With Twilio set up, nobody gets a session cookie from a
// password alone: they get a 10-minute "half signed in" cookie, then a full session once the text-message code checks out.
import { NextResponse } from "next/server";
import { query } from "./db";
import { mfaCookie, MFA_COOKIE, sessionCookie } from "./session";
import { sendCode, maskPhone, smsReady } from "./sms";

// After the password (or a reset link): text a code to their saved phone, or ask for a phone if they have none yet.
// The phone step is on only once the Twilio keys are set (lib/sms.ts); until then the password signs them in.
export async function secondStep(userId: number, lang: string, secure: boolean) {
  if (!smsReady()) return signedIn(userId, secure);
  const [u] = await query<{ mfa_phone: string | null; mfa_phone_verified_at: string | null }>(
`SELECT u.mfa_phone, u.mfa_phone_verified_at
FROM users u
WHERE u.user_id = $1`, [userId]);
  if (u?.mfa_phone && u.mfa_phone_verified_at) {
    const sent = await sendCode(u.mfa_phone, lang);
    if (!sent.ok) return Response.json({ error: "sms_failed" }, { status: 502 });
    const res = NextResponse.json({ ok: true, step: "code", to: maskPhone(u.mfa_phone) });
    res.cookies.set(mfaCookie({ uid: userId, phone: u.mfa_phone, dev: sent.dev }, secure));
    return res;
  }
  const res = NextResponse.json({ ok: true, step: "phone" });
  res.cookies.set(mfaCookie({ uid: userId }, secure));
  return res;
}

// Code confirmed: save the phone (first time) and hand over the real session
export async function finishSignIn(userId: number, phone: string, secure: boolean) {
  await query(
`UPDATE users
SET mfa_phone = $2, mfa_phone_verified_at = coalesce(mfa_phone_verified_at, now())
WHERE user_id = $1`, [userId, phone]);
  return signedIn(userId, secure);
}

async function signedIn(userId: number, secure: boolean) {
  const [u] = await query<{ insurance_plan: string | null }>(
`SELECT u.insurance_plan
FROM users u
WHERE u.user_id = $1`, [userId]);
  const res = NextResponse.json({ ok: true, step: "done", next: u?.insurance_plan ? "/" : "/onboarding" });
  res.cookies.set(sessionCookie(userId, secure));
  res.cookies.delete(MFA_COOKIE);
  return res;
}
