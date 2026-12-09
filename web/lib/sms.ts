// lib/sms.ts: six-digit sign-in codes by text message, through Twilio Verify (Twilio makes, sends and checks the code;
// we never see or store it). Needs TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and TWILIO_VERIFY_SID.
// Without those keys the phone step is skipped (lib/mfa.ts), so email + password alone signs people in.
import { createHash, randomInt } from "node:crypto";

const env = () => ({
  sid: process.env.TWILIO_ACCOUNT_SID,
  token: process.env.TWILIO_AUTH_TOKEN,
  service: process.env.TWILIO_VERIFY_SID,
});
export const smsReady = () => { const e = env(); return !!(e.sid && e.token && e.service); };
const devMode = () => !smsReady() && process.env.NODE_ENV !== "production";

async function twilio(path: string, form: Record<string, string>) {
  const e = env();
  const r = await fetch(`https://verify.twilio.com/v2/Services/${e.service}/${path}`, {
    method: "POST",
    headers: {
      Authorization: `Basic ${Buffer.from(`${e.sid}:${e.token}`).toString("base64")}`,
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams(form),
  });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) console.error("twilio", path, r.status, body?.code, body?.message);
  return { ok: r.ok, body };
}

const hashCode = (phone: string, code: string) => createHash("sha256").update(`${phone}:${code}`).digest("hex");

// Sends a code. Returns false if it couldn't be sent; `dev` is set only in local dev mode.
export async function sendCode(phone: string, lang: string): Promise<{ ok: boolean; dev?: string }> {
  if (devMode()) {
    const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
    console.log(`\n[Continuity dev] sign-in code for ${phone}: ${code}\n`);
    return { ok: true, dev: hashCode(phone, code) };
  }
  if (!smsReady()) return { ok: false };
  const { ok } = await twilio("Verifications", { To: phone, Channel: "sms", Locale: lang === "zh" ? "zh-CN" : lang });
  return { ok };
}

export async function checkCode(phone: string, code: string, dev?: string) {
  if (!/^\d{6}$/.test(code)) return false;
  if (devMode()) return !!dev && dev === hashCode(phone, code);
  const { ok, body } = await twilio("VerificationCheck", { To: phone, Code: code });
  return ok && body?.status === "approved";
}

// "•••• 0100" so the screen can say where the code went without showing the whole number
export const maskPhone = (phone: string) => `•••• ${phone.slice(-4)}`;
