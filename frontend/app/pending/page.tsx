"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { homePath, useAuth } from "@/lib/auth";

export default function PendingPage() {
  const { user, loading, logout, refresh } = useAuth();
  const router = useRouter();
  const [checking, setChecking] = React.useState(false);

  React.useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (homePath(user) !== "/pending") router.replace(homePath(user));
  }, [loading, user, router]);

  async function recheck() {
    setChecking(true);
    try {
      await refresh();
    } finally {
      setChecking(false);
    }
  }

  return (
    <StatusScreen
      title="Waiting for approval"
      body={`${user?.company?.name || "Your company"} is registered and waiting for a platform admin to approve the workspace.`}
      action={
        <Button variant="primary" onClick={() => void recheck()} disabled={checking}>
          {checking ? "Checking…" : "Re-check approval"}
        </Button>
      }
      onSignOut={async () => {
        await logout();
        router.push("/login");
      }}
    />
  );
}

export function StatusScreen({
  title,
  body,
  action,
  onSignOut,
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
  onSignOut: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-white p-6 text-center shadow-l1">
        <h1 className="font-display text-[22px] font-semibold text-ink">{title}</h1>
        <p className="mt-2 text-[14px] leading-6 text-muted">{body}</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {action}
          <Button variant="secondary" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </div>
    </div>
  );
}
