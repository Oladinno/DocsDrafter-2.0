"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { homePath, useAuth } from "@/lib/auth";

export default function PendingPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (homePath(user) !== "/pending") router.replace(homePath(user));
  }, [loading, user, router]);

  return (
    <StatusScreen
      title="Waiting for approval"
      body={`${user?.company?.name || "Your company"} is registered and waiting for a platform admin to approve the workspace.`}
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
  onSignOut,
}: {
  title: string;
  body: string;
  onSignOut: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <div className="w-full max-w-md rounded-xl border border-line bg-white p-6 text-center shadow-l1">
        <h1 className="font-display text-[22px] font-semibold text-ink">{title}</h1>
        <p className="mt-2 text-[14px] leading-6 text-muted">{body}</p>
        <Button className="mt-5" onClick={onSignOut}>
          Sign out
        </Button>
      </div>
    </div>
  );
}
