"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiPost } from "@/lib/api";

export default function ActivateAccountPage() {
  return (
    <React.Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-canvas text-sm text-muted">
          Loading…
        </div>
      }
    >
      <ActivateForm />
    </React.Suspense>
  );
}

function ActivateForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [token, setToken] = React.useState(params.get("token") ?? "");
  const [name, setName] = React.useState("");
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
      await apiPost("/api/onboarding/activate", {
        token: token.trim(),
        password,
        name: name.trim() || undefined,
      });
      setDone(true);
      setTimeout(() => router.push("/login"), 1500);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not activate account");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <Card className="w-full max-w-md p-6">
        <h1 className="font-display text-[22px] font-semibold text-ink">Activate your account</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Set your password to complete onboarding and access your workspace.
        </p>

        {done ? (
          <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-[13px] text-emerald-800">
            Account activated! Redirecting to sign in…
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            {error ? (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
                {error}
              </p>
            ) : null}
            <Field label="Invitation token">
              <Input
                required
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste your invitation token"
              />
            </Field>
            <Field label="Full name (optional)">
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your full name"
              />
            </Field>
            <Field label="Password">
              <Input
                type="password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="At least 8 characters"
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
              />
            </Field>
            <Button type="submit" variant="primary" className="w-full" disabled={submitting}>
              {submitting ? "Activating…" : "Activate account"}
            </Button>
          </form>
        )}

        <p className="mt-4 text-center text-[12.5px] text-muted">
          Already activated?{" "}
          <Link href="/login" className="font-medium text-brand hover:underline">
            Sign in
          </Link>
        </p>
      </Card>
    </div>
  );
}
