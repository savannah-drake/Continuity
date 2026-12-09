// app/signin/page.tsx: sign in or create an account with email and password (?mode=create opens Create account),
// then a code texted to their phone. "Forgot password?" emails a reset link.
"use client";
import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCopy, useLang } from "@/lib/i18n";
import { ArrowIcon, GoogleMark } from "@/components/icons";
import { AuthShell, PasswordInput, PhoneSteps, ErrorLine, Label, post, authInput, bigInkBtn, bigOutlineBtn, pillLink, type Step } from "@/components/EmailAuth";

export default function SignInPage() {
  return <Suspense fallback={null}><SignIn /></Suspense>;
}

function SignIn() {
  const COPY = useCopy();
  const S = COPY.signin;
  const lang = useLang();
  const params = useSearchParams();
  const [mode, setMode] = useState<"in" | "create" | "forgot">(params.get("mode") === "create" ? "create" : "in");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [linkSent, setLinkSent] = useState(false);
  const [second, setSecond] = useState<Step | null>(null);

  if (second) return <PhoneSteps start={second} onBack={() => { setSecond(null); setPassword(""); }} />;

  async function submit(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = mode === "create"
      ? await post("/api/auth/signup", { name, email, password, lang })
      : await post("/api/auth/login", { email, password, lang });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.step === "done") return window.location.assign(r.data.next ?? "/");
    setSecond(r.data.step === "code" ? { step: "code", to: r.data.to } : { step: "phone" });
  }

  async function sendReset(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await post("/api/auth/forgot", { email, lang });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    setLinkSent(true);
  }

  if (mode === "forgot") {
    return (
      <AuthShell back={{ onClick: () => { setMode("in"); setLinkSent(false); } }} title={S.forgotTitle} sub={S.forgotSub}>
        {linkSent
          ? <p className="rounded-[18px] bg-mint px-4 py-3.5 text-[15px] font-semibold text-navy">{S.linkSent}</p>
          : (
            <form onSubmit={sendReset} className="flex flex-col gap-3.5">
              <Label text={S.email}>
                <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={authInput} />
              </Label>
              <ErrorLine code={error} />
              <button disabled={busy} className={bigInkBtn}>{S.sendLink}<ArrowIcon /></button>
            </form>
          )}
      </AuthShell>
    );
  }

  const creating = mode === "create";
  const tab = (on: boolean) => `flex h-11 flex-1 items-center justify-center rounded-full text-[15px] font-bold ${on ? "bg-navy text-white" : "text-navy"}`;
  return (
    <AuthShell back={{ href: "/" }} title={creating ? S.createTitle : S.welcomeBack}>
      <div className="flex rounded-[26px] bg-white p-1">
        <button type="button" onClick={() => { setMode("in"); setError(null); }} className={tab(!creating)}>{S.tabSignIn}</button>
        <button type="button" onClick={() => { setMode("create"); setError(null); }} className={tab(creating)}>{S.tabCreate}</button>
      </div>

      <form onSubmit={submit} className="flex flex-col gap-3.5">
        {creating && (
          <Label text={S.name}>
            <input autoComplete="given-name" value={name} onChange={(e) => setName(e.target.value)} className={authInput} />
          </Label>
        )}
        <Label text={S.email}>
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={authInput} />
        </Label>
        <Label text={S.password}>
          <PasswordInput value={password} onChange={setPassword} autoComplete={creating ? "new-password" : "current-password"} />
        </Label>
        {creating
          ? <p className="-mt-1 text-[12px] leading-relaxed text-muted">{S.passwordHelp}</p>
          : <button type="button" onClick={() => { setMode("forgot"); setError(null); }} className={pillLink}>{S.forgot}</button>}
        <ErrorLine code={error} />
        <button disabled={busy} className={bigInkBtn}>{creating ? S.createBtn : S.signInBtn}<ArrowIcon /></button>
      </form>

      <div className="flex items-center gap-3 text-[13px] text-muted">
        <span className="h-px flex-1 bg-line" />{S.orWord}<span className="h-px flex-1 bg-line" />
      </div>
      <a href="/api/auth/google" className={bigOutlineBtn}>
        <span className="flex h-6 w-6 items-center justify-center"><GoogleMark /></span>{COPY.auth.google}
      </a>

      <p className="mt-auto pt-4 text-center text-[12px] text-muted">
        {S.agree} <Link href="/terms" className="underline">{COPY.profile.termsLink}</Link> {S.andWord}{" "}
        <Link href="/privacy" className="underline">{COPY.profile.privacyLink}</Link>.
      </p>
    </AuthShell>
  );
}
