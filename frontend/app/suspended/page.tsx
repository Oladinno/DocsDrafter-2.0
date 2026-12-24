"use client";

import { useRouter } from "next/navigation";
import * as React from "react";

import { StatusScreen } from "@/app/pending/page";
import { homePath, useAuth } from "@/lib/auth";

export default function SuspendedPage() {
  const { user, loading, logout } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (loading) return;
    if (!user) router.replace("/login");
    else if (homePath(user) !== "/suspended") router.replace(homePath(user));
  }, [loading, user, router]);

  return (
    <StatusScreen
      title="Workspace suspended"
      body={`${user?.company?.name || "This company"} is suspended. Contact the platform admin to restore access.`}
      onSignOut={async () => {
        await logout();
        router.push("/login");
      }}
    />
  );
}
