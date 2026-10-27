"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, KeyRound, Lock, Mail, ShieldCheck } from "lucide-react";
import AuthLayout from "@/app/components/AuthLayout";
import { BackupCodes, CodeInput, SetupQr } from "@/app/components/TwoFactor";
import { Button, Input } from "@/app/components/ui";
import { api } from "@/app/lib/api";

type Step = "password" | "verify" | "setup" | "codes";
type LoginAnswer = { success: boolean; message?: string; twoFactor?: "verify" | "setup"; challenge?: string; backupCodes?: string[]; backupCodesLeft?: number };

/** POST that returns the whole JSON body (the challenge and backup codes sit next to `data`). */
async function post(url: string, body: unknown): Promise<LoginAnswer & { data?: { qr: string; secret: string } }> {
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || json.success === false) throw new Error(json.message || "Something went wrong. Please try again.");
  return json;
}

export default function LoginPage() {
  const router = useRouter();
  const [form, setForm] = useState({ email: "", password: "" });
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [needsSetup, setNeedsSetup] = useState(false);

  // two-step sign-in
  const [step, setStep] = useState<Step>("password");
  const [challenge, setChallenge] = useState("");
  const [code, setCode] = useState("");
  const [useBackup, setUseBackup] = useState(false);
  const [setup, setSetup] = useState<{ qr: string; secret: string } | null>(null);
  const [backupCodes, setBackupCodes] = useState<string[]>([]);

  useEffect(() => {
    api<{ needsSetup: boolean }>("/api/register")
      .then((d) => setNeedsSetup(d.needsSetup))
      .catch(() => {});
  }, []);

  const enter = () => {
    router.replace("/dashboard");
    router.refresh();
  };

  const run = async (fn: () => Promise<void>) => {
    setLoading(true);
    setError("");
    try {
      await fn();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const submitPassword = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const answer = await post("/api/login", form);
      if (!answer.twoFactor) return enter();
      setChallenge(answer.challenge!);
      setCode("");
      if (answer.twoFactor === "verify") return setStep("verify");
      // the studio requires two-step sign-in for this role → set it up now
      const qr = await post("/api/login/2fa", { challenge: answer.challenge, action: "setup" });
      setSetup(qr.data!);
      setStep("setup");
    });
  };

  const submitCode = (e: React.FormEvent) => {
    e.preventDefault();
    run(async () => {
      const answer = await post("/api/login/2fa", { challenge, code });
      if (answer.backupCodes?.length) {
        setBackupCodes(answer.backupCodes);
        return setStep("codes");
      }
      if (answer.backupCodesLeft !== undefined && answer.backupCodesLeft <= 2) {
        alert(`Only ${answer.backupCodesLeft} backup code(s) left — make new ones in My profile.`);
      }
      enter();
    });
  };

  const back = () => {
    setStep("password");
    setError("");
    setCode("");
    setUseBackup(false);
  };

  if (step === "verify") {
    return (
      <AuthLayout title="Two-step sign-in" subtitle={useBackup ? "Enter one of your backup codes" : "Enter the 6-digit code from your authenticator app"}>
        <form onSubmit={submitCode} className="space-y-4">
          {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}
          {useBackup ? (
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
              <Input value={code} onChange={(e) => setCode(e.target.value)} placeholder="xxxx-xxxx" autoComplete="off" autoCapitalize="none" className="pl-11 font-mono tracking-wider" autoFocus />
            </div>
          ) : (
            <CodeInput value={code} onChange={setCode} />
          )}
          <Button type="submit" size="lg" loading={loading} className="w-full" disabled={useBackup ? code.trim().length < 8 : code.length !== 6}>
            Verify
          </Button>
          <div className="flex justify-between text-sm">
            <button type="button" onClick={back} className="font-semibold text-slate-500">
              ← Back
            </button>
            <button
              type="button"
              onClick={() => {
                setUseBackup((v) => !v);
                setCode("");
                setError("");
              }}
              className="font-semibold text-brand-600"
            >
              {useBackup ? "Use the app code" : "Lost your phone? Use a backup code"}
            </button>
          </div>
        </form>
      </AuthLayout>
    );
  }

  if (step === "setup" && setup) {
    return (
      <AuthLayout title="Set up two-step sign-in" subtitle="The studio requires it for your account">
        <form onSubmit={submitCode} className="space-y-4">
          {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}
          <SetupQr qr={setup.qr} secret={setup.secret} />
          <CodeInput value={code} onChange={setCode} />
          <Button type="submit" size="lg" loading={loading} className="w-full" disabled={code.length !== 6} icon={<ShieldCheck className="size-5" />}>
            Turn on and sign in
          </Button>
          <button type="button" onClick={back} className="w-full text-center text-sm font-semibold text-slate-500">
            ← Back
          </button>
        </form>
      </AuthLayout>
    );
  }

  if (step === "codes") {
    return (
      <AuthLayout title="Save your backup codes" subtitle="Two-step sign-in is on">
        <div className="space-y-4">
          <BackupCodes codes={backupCodes} />
          <Button size="lg" className="w-full" onClick={enter}>
            I&apos;ve saved them — continue
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Log in" subtitle="Good to see you again — sign in to your studio.">
      <form onSubmit={submitPassword} className="space-y-4">
        {error && <div className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-600">{error}</div>}

        <div className="relative">
          <Mail className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <Input
            type="email"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            placeholder="Email"
            className="pl-11"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
            required
          />
        </div>

        <div className="relative">
          <Lock className="pointer-events-none absolute left-3.5 top-1/2 size-5 -translate-y-1/2 text-slate-400" />
          <Input
            type={showPw ? "text" : "password"}
            autoComplete="current-password"
            placeholder="Password"
            className="px-11"
            value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })}
            required
          />
          <button
            type="button"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? "Hide password" : "Show password"}
            className="absolute right-2 top-1/2 flex size-9 -translate-y-1/2 items-center justify-center rounded-full text-slate-400"
          >
            {showPw ? <EyeOff className="size-5" /> : <Eye className="size-5" />}
          </button>
        </div>

        <Button type="submit" size="lg" loading={loading} className="w-full">
          {loading ? "Signing in…" : "Sign in"}
        </Button>

        {needsSetup ? (
          <p className="text-center text-sm text-slate-600">
            First time here?{" "}
            <Link href="/setup" className="font-semibold text-brand-600">
              Set up your studio
            </Link>
          </p>
        ) : (
          <p className="text-center text-xs text-slate-400">Forgot your password? Ask the studio owner to reset it.</p>
        )}
      </form>
    </AuthLayout>
  );
}
