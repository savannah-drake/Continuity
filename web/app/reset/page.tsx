// app/reset/page.tsx: the "set a new password" link from the Forgot password email, then the phone code.
"use client";
import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useCopy, useLang } from "@/lib/i18n";
import { ArrowIcon } from "@/components/icons";
import { AuthShell, PasswordInput, PhoneSteps, ErrorLine, Label, post, bigInkBtn, type Step } from "@/components/EmailAuth";

export default function ResetPage() {
  return <Suspense fallback={null}><Reset /></Suspense>;
}

function Reset() {
  const S = useCopy().signin;
  const lang = useLang();
  const token = useSearchParams().get("token") ?? "";
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(token ? null : "link_expired");
  const [second, setSecond] = useState<Step | null>(null);

  if (second) return <PhoneSteps start={second} onBack={() => (window.location.href = "/signin")} />;

  async function save(e: { preventDefault(): void }) {
    e.preventDefault();
    setBusy(true); setError(null);
    const r = await post("/api/auth/reset", { token, password, lang });
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (r.data.step === "done") return window.location.assign(r.data.next ?? "/");
    setSecond(r.data.step === "code" ? { step: "code", to: r.data.to } : { step: "phone" });
  }

  return (
    <AuthShell back={{ href: "/signin" }} title={S.resetTitle}>
      <form onSubmit={save} className="flex flex-col gap-3.5">
        <Label text={S.newPassword}>
          <PasswordInput value={password} onChange={setPassword} autoComplete="new-password" />
        </Label>
        <p className="-mt-1 text-[12px] text-muted">{S.errors.too_short}</p>
        <ErrorLine code={error} />
        <button disabled={busy || !token} className={bigInkBtn}>{S.save}<ArrowIcon /></button>
      </form>
    </AuthShell>
  );
}
