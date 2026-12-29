"use client";

import { Building2, Plus } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";

export default function EmptyWorkspacePage() {
  const { user, loading } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (loading || !user) return;
    if (user.company) {
      router.replace("/dashboard");
    }
  }, [user, loading, router]);

  return (
    <AppShell>
      <div className="mx-auto flex max-w-lg flex-col items-center justify-center py-20 text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-lavender text-brand">
          <Building2 size={28} />
        </div>
        <h1 className="mt-5 font-display text-2xl font-semibold text-ink">
          No Active Company Workspace
        </h1>
        <p className="mt-2 text-sm text-muted">
          You don&apos;t have any companies yet. Create your first company to start managing
          employees, departments, recruitment, and policies.
        </p>
        <div className="mt-6 flex items-center gap-3">
          <Link href="/company">
            <Button className="gap-1.5">
              <Plus size={16} /> Create Your First Company
            </Button>
          </Link>
        </div>
      </div>
    </AppShell>
  );
}
