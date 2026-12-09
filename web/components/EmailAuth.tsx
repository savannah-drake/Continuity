"use client";
// components/EmailAuth.tsx: pieces shared by the email sign-in screens (/signin and /reset):
// the header with the mascot, a password box with Show, and the phone-code steps that finish every email sign-in.
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCopy, useLang } from "@/lib/i18n";
import { formatPhone } from "@/lib/format";
import { DisplayTitle, Scallop, inputClass } from "@/components/ui";
import { ArrowIcon } from "@/components/icons";

export const bigInkBtn = "flex h-14 w-full items-center justify-center gap-2 rounded-full bg-navy text-[16px] font-bold text-white transition hover:brightness-110 disabled:opacity-60";
export const bigOutlineBtn = "flex h-14 w-full items-center justify-center gap-2.5 rounded-full border-[1.5px] border-navy bg-white text-[16px] font-bold text-navy transition hover:bg-mist disabled:opacity-60";
export const pillLink = "inline-flex h-9 items-center self-start rounded-full border-[1.5px] border-navy bg-white px-3.5 text-[13px] font-bold text-navy hover:bg-mist";
export const authInput = `${inputClass} h-[52px] rounded-[18px]`;

export function AuthShell({ back, title, sub, children }: { back: { href?: string; onClick?: () => void }; title: string; sub?: string; children: ReactNode }) {
  const S = useCopy().signin;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-[18px] bg-canvas px-[26px] pb-8 pt-11">
      {back.href
        ? <Link href={back.href} className={pillLink}>{S.back}</Link>
        : <button type="button" onClick={back.onClick} className={pillLink}>{S.back}</button>}
      <div className="flex items-center gap-3.5">
        <Scallop size={74} tone="lavender">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/mascot-lavender.png" alt="" className="h-[54px] w-[54px] object-contain" />
        </Scallop>
        <DisplayTitle text={title} size="text-[34px]" />
      </div>
      {sub && <p className="-mt-1 text-[15px] leading-relaxed text-muted">{sub}</p>}
      {children}
    </main>
  );
}

export function PasswordInput({ value, onChange, autoComplete }: { value: string; onChange: (v: string) => void; autoComplete: string }) {
  const S = useCopy().signin;
  const [shown, setShown] = useState(false);
  return (
    <span className="relative block">
      <input type={shown ? "text" : "password"} required value={value} onChange={(e) => onChange(e.target.value)}
        autoComplete={autoComplete} className={`${authInput} pr-16`} />
      <button type="button" onClick={() => setShown(!shown)} className="absolute right-4 top-1/2 -translate-y-1/2 text-[13px] font-bold text-navy">
        {shown ? S.hide : S.show}
      </button>
    </span>
  );
}

export function ErrorLine({ code }: { code: string | null }) {
  const E = useCopy().signin.errors as Record<string, string>;
  if (!code) return null;
  return <p role="alert" className="text-[14px] font-semibold text-coral">{E[code] ?? E.generic}</p>;
}

export function Label({ text, children }: { text: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-navy">{text}</span>
      {children}
    </label>
  );
}

// POST JSON, give back {ok, data, error}
export async function post(url: string, body: object) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, data, error: r.ok ? null : (data?.error as string) ?? "generic" };
  } catch {
    return { ok: false, data: {}, error: "generic" };
  }
}

export type Step = { step: "phone" } | { step: "code"; to: string };

// The second step: add a phone (first time), then type the code we texted
export function PhoneSteps({ start, onBack }: { start: Step; onBack: () => void }) {
  const S = useCopy().signin;
  const lang = useLang();
  const router = useRouter();
  const [step, setStep] = useState<Step>(start);
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  async function send(again = false) {
    setBusy(true); setError(null); setNote(null);
    const r = await post("/api/auth/phone/send", { phone: step.step === "phone" ? phone : undefined, lang });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setStep({ step: "code", to: r.data.to });
    if (again) setNote(S.sentAgain);
  }
  async function check(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true); setError(null); setNote(null);
    const r = await post("/api/auth/phone/check", { code });
    if (!r.ok) { setBusy(false); return setError(r.error); }
    router.replace(r.data.next ?? "/");
  }

  if (step.step === "phone") {
    return (
      <AuthShell back={{ onClick: onBack }} title={S.phoneTitle} sub={S.phoneSub}>
        <form onSubmit={(e) => { e.preventDefault(); send(); }} className="flex flex-col gap-3.5">
          <Label text={S.phoneLabel}>
            <input type="tel" inputMode="tel" autoComplete="tel-national" required value={phone}
              onChange={(e) => setPhone(formatPhone(e.target.value))} placeholder="(404) 555-0100" className={authInput} />
          </Label>
          <p className="text-[12px] leading-relaxed text-muted">{S.smsNote}</p>
          <ErrorLine code={error} />
          <button disabled={busy} className={bigInkBtn}>{S.sendCode}<ArrowIcon /></button>
        </form>
      </AuthShell>
    );
  }
  return (
    <AuthShell back={{ onClick: onBack }} title={S.codeTitle} sub={S.codeSub.replace("{to}", step.to)}>
      <form onSubmit={check} className="flex flex-col gap-3.5">
        <Label text={S.codeLabel}>
          <input inputMode="numeric" autoComplete="one-time-code" pattern="\d{6}" maxLength={6} required autoFocus value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
            className={`${authInput} text-center font-display text-[24px] tracking-[0.4em]`} />
        </Label>
        <ErrorLine code={error} />
        {note && <p className="text-[14px] font-semibold text-navy">{note}</p>}
        <button disabled={busy || code.length !== 6} className={bigInkBtn}>{S.verify}<ArrowIcon /></button>
        <button type="button" disabled={busy} onClick={() => send(true)} className={pillLink}>{S.resend}</button>
      </form>
    </AuthShell>
  );
}
