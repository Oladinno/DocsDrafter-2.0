"use client";

import { Building2, Loader2, Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User } from "@/lib/types";

export default function EmptyWorkspacePage() {
  const { user, loading, refresh } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = React.useState("");
  const [industry, setIndustry] = React.useState("");
  const [submitting, setSubmitting] = React.useState(false);

  React.useEffect(() => {
    if (loading || !user) return;
    if (user.company) {
      router.replace("/dashboard");
    }
  }, [user, loading, router]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || submitting) return;
    setSubmitting(true);
    try {
      await apiPost<User>("/api/companies", {
        name: name.trim(),
        industry: industry.trim(),
      });
      await refresh();
      toast.success("Company created");
      router.replace("/dashboard");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create company");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto flex max-w-md flex-col items-center justify-center py-16">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-lavender text-brand">
          <Building2 size={28} />
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold text-ink text-center">
          Create Your First Company
        </h1>
        <p className="mt-2 text-center text-sm text-muted">
          You don&apos;t have any active company workspace yet. Create one below to start
          managing employees, departments, recruitment, and policies.
        </p>

        <form
          onSubmit={(e) => void handleCreate(e)}
          className="mt-6 w-full space-y-4 rounded-2xl border border-line bg-white p-6 shadow-xs"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-ink">
              Company Name
            </label>
            <input
              type="text"
              required
              minLength={2}
              maxLength={160}
              placeholder="e.g. Acme Technologies"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-ink">
              Industry (optional)
            </label>
            <input
              type="text"
              maxLength={80}
              placeholder="e.g. Software, Healthcare"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink placeholder:text-subtle focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
            />
          </div>
          <Button type="submit" disabled={submitting} className="w-full gap-1.5">
            {submitting ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
            {submitting ? "Creating…" : "Create Company"}
          </Button>
        </form>
      </div>
    </AppShell>
  );
}
