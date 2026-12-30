"use client";

import { AlertCircle, Eye, EyeOff, Loader2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { apiPost } from "@/lib/api";
import { homePath, useAuth } from "@/lib/auth";

export function AuthCard({
  mode,
}: {
  mode: "login" | "register";
}) {
  const { login, register, user, loading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [capsLock, setCapsLock] = React.useState(false);
  const [name, setName] = React.useState("");
  const [companyName, setCompanyName] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  // Password-reset flow
  const [resetOpen, setResetOpen] = React.useState(false);
  const [resetSent, setResetSent] = React.useState(false);
  const [resetLink, setResetLink] = React.useState<string | null>(null);
  const [resetBusy, setResetBusy] = React.useState(false);

  const emailRef = React.useRef<HTMLInputElement | null>(null);
  const passwordRef = React.useRef<HTMLInputElement | null>(null);

  React.useEffect(() => {
    if (!loading && user) router.replace(homePath(user));
  }, [loading, user, router]);

  React.useEffect(() => {
    if (!resetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setResetOpen(false);
        setResetSent(false);
      }
    };
    document.addEventListener("keydown", onKey);
    const frame = window.requestAnimationFrame(() => emailRef.current?.focus());
    return () => {
      document.removeEventListener("keydown", onKey);
      window.cancelAnimationFrame(frame);
    };
  }, [resetOpen]);

  const isLogin = mode === "login";

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    if (!isLogin && password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setBusy(true);
    try {
      const next = isLogin
        ? await login(email, password)
        : await register(email, password, name, companyName);
      router.replace(homePath(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
      setBusy(false);
    }
  }

  async function submitReset() {
    if (!email.trim()) {
      setError("Enter the email address for your account first.");
      return;
    }
    setResetBusy(true);
    setError(null);
    setResetLink(null);
    try {
      const res = await apiPost<{ message: string; reset_url?: string }>(
        "/api/auth/forgot-password",
        { email: email.trim() },
      );
      setResetLink(res.reset_url || null);
      setResetSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit password reset request.");
    } finally {
      setResetBusy(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-[420px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-white shadow-l1">
            <Sparkles size={18} />
          </span>
          <h1 className="mt-3 font-display text-[28px] font-semibold leading-9 tracking-tight text-ink">
            {isLogin ? "Sign in to HRPilot" : "Register your company"}
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            {isLogin
              ? "Open your company workspace."
              : "Create a workspace. A platform admin approves it before HR tools unlock."}
          </p>
        </div>

        <form
          onSubmit={onSubmit}
          className="rounded-xl border border-line bg-white p-5 shadow-l1"
          aria-busy={busy}
        >
          <div className="space-y-4">
            {!isLogin ? (
              <>
                <Field label="Company name">
                  <Input
                    required
                    minLength={2}
                    value={companyName}
                    onChange={(event) => setCompanyName(event.target.value)}
                    placeholder="Northwind Labs"
                    autoComplete="organization"
                  />
                </Field>
                <Field label="Your name">
                  <Input
                    required
                    minLength={2}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Ada Lovelace"
                    autoComplete="name"
                  />
                </Field>
              </>
            ) : null}

            <Field label="Email">
              <Input
                ref={emailRef}
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                aria-invalid={Boolean(error)}
              />
            </Field>

            <Field
              label="Password"
              hint={isLogin ? undefined : "at least 8 characters"}
            >
              <div className="relative">
                <Input
                  ref={passwordRef}
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={isLogin ? 1 : 8}
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  onKeyUp={(event) => setCapsLock(event.getModifierState("CapsLock"))}
                  placeholder="••••••••"
                  autoComplete={isLogin ? "current-password" : "new-password"}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Hide password" : "Show password"}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-subtle hover:text-ink"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
              {capsLock ? (
                <p className="mt-1 text-[11.5px] text-amber-700">Caps Lock is on.</p>
              ) : null}
              {!isLogin && password.length > 0 ? (
                <p className="mt-1 text-[11.5px] text-muted">
                  Strength:{" "}
                  <span className="font-medium text-ink">
                    {password.length >= 12 && /[A-Z]/.test(password) && /\d/.test(password)
                      ? "Strong"
                      : password.length >= 8
                        ? "Fair"
                        : "Too short"}
                  </span>
                </p>
              ) : null}
            </Field>

            {!isLogin ? (
              <Field label="Confirm password">
                <Input
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="new-password"
                />
              </Field>
            ) : null}
          </div>

          {error ? (
            <p
              role="alert"
              className="mt-3 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger"
            >
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
              <span>{error}</span>
            </p>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            className="mt-4 w-full"
            size="lg"
            disabled={busy}
          >
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Please wait…
              </>
            ) : isLogin ? (
              "Sign in"
            ) : (
              "Register company"
            )}
          </Button>

          {isLogin ? (
            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={() => {
                  setResetOpen(true);
                  setResetSent(false);
                  setResetLink(null);
                  setError(null);
                }}
                className="text-[12.5px] font-medium text-brand hover:underline"
              >
                Forgot password?
              </button>
            </div>
          ) : null}

          <p className="mt-4 text-center text-[13px] text-muted">
            {isLogin ? "No account yet?" : "Already have an account?"}{" "}
            <Link
              href={isLogin ? "/register" : "/login"}
              className="font-medium text-brand hover:underline"
            >
              {isLogin ? "Create one" : "Sign in"}
            </Link>
          </p>
        </form>

        {/* Password reset */}
        {resetOpen ? (
          <div
            className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-ink/25 px-4 py-10"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) setResetOpen(false);
            }}
            role="dialog"
            aria-modal="true"
            aria-label="Reset password"
          >
            <div className="w-full max-w-sm animate-in rounded-xl border border-line bg-white p-5 shadow-l3">
              <div className="flex items-start justify-between">
                <h2 className="font-display text-[16px] font-semibold text-ink">
                  Reset your password
                </h2>
                <button
                  type="button"
                  onClick={() => setResetOpen(false)}
                  aria-label="Close"
                  className="flex h-11 w-11 items-center justify-center rounded-md text-subtle hover:bg-canvas hover:text-ink sm:h-8 sm:w-8"
                >
                  <X size={16} />
                </button>
              </div>
              <p className="mt-1 text-[13px] text-muted">
                Enter your account email and we will send a reset link. If an account
                exists, instructions arrive shortly.
              </p>
              {resetSent ? (
                <div className="mt-4 space-y-3">
                  <p
                    role="status"
                    className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800"
                  >
                    If that email has an account, reset instructions are on the way.
                    Check your inbox (and spam folder).
                  </p>
                  {resetLink ? (
                    <p className="text-[12.5px] text-muted">
                      Email is not configured here, so use this link directly:{" "}
                      <a href={resetLink} className="font-medium break-all text-brand hover:underline">
                        Set a new password
                      </a>
                    </p>
                  ) : null}
                </div>
              ) : (
                <form
                  className="mt-4 space-y-3"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void submitReset();
                  }}
                >
                  <Field label="Account email">
                    <Input
                      ref={emailRef}
                      type="email"
                      required
                      value={email}
                      onChange={(event) => setEmail(event.target.value)}
                      placeholder="you@company.com"
                      autoComplete="email"
                    />
                  </Field>
                  {error ? (
                    <p role="alert" className="text-[12.5px] text-danger">
                      {error}
                    </p>
                  ) : null}
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={() => setResetOpen(false)}
                      disabled={resetBusy}
                    >
                      Cancel
                    </Button>
                    <Button type="submit" disabled={resetBusy}>
                      {resetBusy ? (
                        <>
                          <Loader2 size={14} className="animate-spin" />
                          Sending…
                        </>
                      ) : (
                        "Send reset link"
                      )}
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}