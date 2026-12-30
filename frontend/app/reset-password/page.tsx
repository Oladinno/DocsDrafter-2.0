"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiPost } from "@/lib/api";

export default function ResetPasswordPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-muted">
          Loading…
        </div>
      }
    >
      <ResetPasswordForm />
    </React.Suspense>
  );
}

function ResetPasswordForm() {
  const params = useSearchParams();
  const [token, setToken] = React.useState(params.get("token") ?? "");
  const [password, setPassword] = React.useState("");
  const [confirmPassword, setConfirmPassword] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [done, setDone] = React.useState(false);
  const [submitting, setSubmitting] = React.useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError("Password must be at least 8 characters.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      await apiPost("/api/auth/reset-password", {
        token: token.trim(),
        new_password: password,
      });
      setDone(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reset your password");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <Card className="w-full max-w-md p-6">
        <h1 className="font-display text-[22px] font-semibold text-ink">Set a new password</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Enter the reset token from your email and choose a new password.
        </p>

        {done ? (
          <div className="mt-4 space-y-3">
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-emerald-800">
              Password updated. You can sign in now.
            </div>
            <div className="flex flex-wrap gap-3 text-[13px] font-medium">
              <Link href="/portal/login" className="text-brand hover:underline">
                Staff sign in
              </Link>
              <Link href="/login" className="text-brand hover:underline">
                HR workspace sign in
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            {error ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <Field label="Reset token">
              <Input
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste the token from your reset link"
              />
            </Field>
            <Field label="New password">
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
                autoComplete="new-password"
              />
            </Field>
            <Field label="Confirm password">
              <Input
                type="password"
                required
                minLength={8}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                autoComplete="new-password"
              />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              {submitting ? "Saving…" : "Save new password"}
            </Button>
          </form>
        )}

        <p className="mt-4 text-center text-[12.5px] text-muted">
          <Link href="/portal/login" className="font-medium text-brand hover:underline">
            Back to staff sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
