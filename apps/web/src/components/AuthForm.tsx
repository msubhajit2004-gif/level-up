"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { validateSignIn, validateSignUp, type FieldError } from "@levelup/shared";
import { createClient } from "@/lib/supabase/client";
import { DEMO_EMAIL, DEMO_PASSWORD } from "@/demo/client";
import { isSupabaseConfigured } from "@/lib/supabase/env";

export function AuthForm({ mode, notice }: { mode: "login" | "signup"; notice?: string }) {
  const router = useRouter();
  const isSignup = mode === "signup";
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<FieldError[]>([]);
  const [formError, setFormError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const fieldError = (f: string) => errors.find((e) => e.field === f)?.message;

  async function signInSample() {
    setFormError(null);
    setBusy(true);
    try {
      const { error } = await createClient().auth.signInWithPassword({ email: DEMO_EMAIL, password: DEMO_PASSWORD });
      if (error) throw error;
      router.replace("/dashboard");
      router.refresh();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    setInfo(null);
    const found = isSignup
      ? validateSignUp({ email, password, displayName })
      : validateSignIn({ email, password });
    setErrors(found);
    if (found.length) return;

    setBusy(true);
    const supabase = createClient();
    try {
      if (isSignup) {
        const { data, error } = await supabase.auth.signUp({
          email: email.trim(),
          password,
          options: {
            data: { display_name: displayName.trim() },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        });
        if (error) throw error;
        if (data.session) {
          router.replace("/dashboard");
          router.refresh();
        } else {
          setInfo("Account created. Check your email to confirm, then sign in.");
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
        if (error) throw error;
        router.replace("/dashboard");
        router.refresh();
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main id="main" className="flex min-h-screen items-center justify-center px-4">
      <form onSubmit={onSubmit} noValidate className="glass animate-fade-up w-full max-w-md space-y-5 p-8">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">
            LEVEL <span className="text-brand-400">UP</span>
          </h1>
          <p className="mt-1 text-sm text-white/65">{isSignup ? "Create your account" : "Welcome back"}</p>
        </div>

        {!isSupabaseConfigured && (
          <div className="rounded-xl border border-brand-500/40 bg-brand-500/10 p-3 text-sm text-brand-100" data-testid="demo-notice">
            <p className="font-semibold">Demo mode: preview without a backend</p>
            <p className="mt-1 text-white/80">
              This sign-in is <strong>demo authentication, not real security</strong>. Accounts and data are stored only in this browser and
              nothing is sent anywhere. Use the sample account (<code>{DEMO_EMAIL}</code> / <code>{DEMO_PASSWORD}</code>) or create your own.
            </p>
            <button
              type="button"
              className="btn-ghost mt-2 w-full"
              disabled={busy}
              onClick={() => void signInSample()}
            >
              Use the sample account
            </button>
          </div>
        )}

        {notice && (
          <p className="rounded-xl border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-200" role="alert">
            {notice}
          </p>
        )}

        {isSignup && (
          <label className="block space-y-1">
            <span className="text-xs text-white/70">Display name</span>
            <input className="input" value={displayName} onChange={(e) => setDisplayName(e.target.value)} autoComplete="nickname" />
            {fieldError("displayName") && <span className="text-xs text-red-300">{fieldError("displayName")}</span>}
          </label>
        )}
        <label className="block space-y-1">
          <span className="text-xs text-white/70">Email</span>
          <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          {fieldError("email") && <span className="text-xs text-red-300">{fieldError("email")}</span>}
        </label>
        <label className="block space-y-1">
          <span className="text-xs text-white/70">Password</span>
          <input
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete={isSignup ? "new-password" : "current-password"}
          />
          {fieldError("password") && <span className="text-xs text-red-300">{fieldError("password")}</span>}
        </label>

        {formError && <p className="text-sm text-red-300" role="alert">{formError}</p>}
        {info && <p className="text-sm text-brand-300">{info}</p>}

        <button className="btn w-full" disabled={busy}>
          {busy ? "Please wait…" : isSignup ? "Create account" : "Sign in"}
        </button>

        <p className="text-center text-sm text-white/65">
          {isSignup ? "Already have an account?" : "New here?"}{" "}
          <Link className="text-brand-400 hover:underline" href={isSignup ? "/login" : "/signup"}>
            {isSignup ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </form>
    </main>
  );
}
