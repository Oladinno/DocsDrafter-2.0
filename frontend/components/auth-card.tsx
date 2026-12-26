"use client";

import { Eye, EyeOff, Sparkles } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/input";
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

  React.useEffect(() => {
    if (!loading && user) router.replace(homePath(user));
  }, [loading, user, router]);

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
    } finally {
      setBusy(false);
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
            {isLogin ? "Sign in to DocsDrafter" : "Register your company"}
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
                type="email"
                required
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="you@company.com"
                autoComplete="email"
              />
            </Field>

            <Field
              label="Password"
              hint={isLogin ? undefined : "at least 8 characters"}
            >
              <div className="relative">
                <Input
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
            <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
              {error}
            </p>
          ) : null}

          <Button
            type="submit"
            variant="primary"
            className="mt-4 w-full"
            size="lg"
            disabled={busy}
          >
            {busy ? "Please wait…" : isLogin ? "Sign in" : "Register company"}
          </Button>

          {isLogin && (
            <div className="mt-3 text-center">
              <button
                type="button"
                onClick={async () => {
                  const target = window.prompt("Enter your account email for password reset:");
                  if (!target?.trim()) return;
                  try {
                    const res = await fetch("/api/auth/forgot-password", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ email: target.trim() }),
                    });
                    const data = await res.json().catch(() => ({}));
                    alert(data.message || "If an account exists, reset instructions have been sent.");
                  } catch {
                    alert("Could not submit password reset request.");
                  }
                }}
                className="text-[12.5px] font-medium text-brand hover:underline"
              >
                Forgot password?
              </button>
            </div>
          )}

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
      </div>
    </div>
  );
}
