"use client";

import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, Sparkles, X } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
import { apiPost } from "@/lib/api";
import { homePath, useAuth } from "@/lib/auth";

export default function PortalLoginPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-muted">
          Loading…
        </div>
      }
    >
      <PortalLoginForm />
    </React.Suspense>
  );
}

function PortalLoginForm() {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const params = useSearchParams();
  const activated = params.get("activated") === "1";

  const [email, setEmail] = React.useState("");
  const [password, setPassword] = React.useState("");
  const [showPassword, setShowPassword] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);

  const [resetOpen, setResetOpen] = React.useState(false);
  const [resetEmail, setResetEmail] = React.useState("");
  const [resetBusy, setResetBusy] = React.useState(false);
  const [resetError, setResetError] = React.useState<string | null>(null);
  const [resetMessage, setResetMessage] = React.useState<string | null>(null);
  const [resetLink, setResetLink] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (loading || !user) return;
    router.replace(user.role === "employee" ? "/portal" : "/dashboard");
  }, [loading, user, router]);

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const next = await login(email, password);
      router.replace(next.role === "employee" ? "/portal" : homePath(next));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in");
      setBusy(false);
    }
  }

  function openReset() {
    setResetEmail(email.trim());
    setResetError(null);
    setResetMessage(null);
    setResetLink(null);
    setResetOpen(true);
  }

  async function submitReset(event: React.FormEvent) {
    event.preventDefault();
    setResetError(null);
    setResetBusy(true);
    try {
      const res = await apiPost<{ message: string; reset_url?: string }>(
        "/api/auth/forgot-password",
        { email: resetEmail.trim() },
      );
      setResetMessage(res.message);
      setResetLink(res.reset_url || null);
    } catch (err) {
      setResetError(err instanceof Error ? err.message : "Could not submit the reset request");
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
            Staff Portal
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            Sign in with the account you created from your invitation.
          </p>
        </div>

        {activated ? (
          <p
            role="status"
            className="mb-3 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800"
          >
            <CheckCircle2 size={14} className="shrink-0" />
            Account ready. Sign in.
          </p>
        ) : null}

        <form
          onSubmit={onSubmit}
          className="rounded-xl border border-line bg-white p-5 shadow-l1"
          aria-busy={busy}
        >
          <div className="space-y-4">
            <Field label="Email">
              <Input
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
                aria-invalid={Boolean(error)}
              />
            </Field>
            <Field label="Password">
              <div className="relative">
                <Input
                  type={showPassword ? "text" : "password"}
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  placeholder="••••••••"
                  autoComplete="current-password"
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
            </Field>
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

          <Button type="submit" variant="primary" className="mt-4 w-full" size="lg" disabled={busy}>
            {busy ? (
              <>
                <Loader2 size={14} className="animate-spin" />
                Please wait…
              </>
            ) : (
              "Sign in"
            )}
          </Button>

          <div className="mt-3 text-center">
            <button
              type="button"
              onClick={openReset}
              className="text-[12.5px] font-medium text-brand hover:underline"
            >
              Forgot password?
            </button>
          </div>
        </form>

        <p className="mt-4 text-center text-[12.5px] text-muted">
          Work in HR too?{" "}
          <Link href="/login" className="font-medium text-brand hover:underline">
            Sign in to the HR workspace
          </Link>
        </p>
      </div>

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
              Enter your account email and we will send a reset link.
            </p>

            {resetMessage ? (
              <div className="mt-4 space-y-3">
                <p
                  role="status"
                  className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800"
                >
                  {resetMessage}
                </p>
                {resetLink ? (
                  <p className="text-[12.5px] text-muted">
                    Email is not configured here, so use this link directly:{" "}
                    <a href={resetLink} className="font-medium break-all text-brand hover:underline">
                      Set a new password
                    </a>
                  </p>
                ) : null}
                <div className="flex justify-end">
                  <Button type="button" variant="secondary" onClick={() => setResetOpen(false)}>
                    Close
                  </Button>
                </div>
              </div>
            ) : (
              <form className="mt-4 space-y-3" onSubmit={submitReset}>
                <Field label="Account email">
                  <Input
                    type="email"
                    required
                    value={resetEmail}
                    onChange={(event) => setResetEmail(event.target.value)}
                    placeholder="you@company.com"
                    autoComplete="email"
                  />
                </Field>
                {resetError ? (
                  <p role="alert" className="text-[12.5px] text-danger">
                    {resetError}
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
  );
}
