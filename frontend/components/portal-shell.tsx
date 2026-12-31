"use client";

import {
  Calendar,
  ClipboardCheck,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Sparkles,
  User as UserIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/portal", label: "Home", icon: LayoutDashboard },
  { href: "/profile", label: "Profile", icon: UserIcon },
  { href: "/leave", label: "Leave", icon: Calendar },
  { href: "/portal/onboarding", label: "Onboarding", icon: ClipboardCheck },
  { href: "/repository", label: "Documents", icon: FolderOpen },
];

export function PortalShell({ children }: { children: React.ReactNode }) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/portal/login");
      return;
    }
    if (user.role !== "employee") {
      router.replace("/dashboard");
    }
  }, [loading, user, router]);

  if (loading || !user || user.role !== "employee") {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-brand" />
          Loading staff portal…
        </div>
      </div>
    );
  }

  const isActive = (href: string) =>
    href === "/portal" ? pathname === "/portal" : pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-20 border-b border-line bg-white">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <Link href="/portal" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-white">
              <Sparkles size={16} />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-[14px] font-semibold tracking-tight text-ink">
                HRPilot Staff Portal
              </span>
              <span className="text-[11px] text-muted">{user.company?.name || "Staff"}</span>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <span className="hidden font-display text-[13px] font-medium text-ink sm:inline">
              {user.name || user.email}
            </span>
            <Button
              type="button"
              variant="secondary"
              size="compact"
              onClick={async () => {
                await logout();
                router.replace("/portal/login");
              }}
            >
              <LogOut size={14} /> Sign out
            </Button>
          </div>
        </div>

        <nav
          aria-label="Staff portal navigation"
          className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-1 px-4 pb-2 sm:px-6"
        >
          {NAV_ITEMS.map((item) => {
            const active = isActive(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-display text-[13px] font-medium transition-colors",
                  active
                    ? "bg-lavender text-brand"
                    : "text-muted hover:bg-canvas hover:text-ink",
                )}
              >
                <item.icon size={14} />
                {item.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 p-4 sm:p-6">{children}</main>
    </div>
  );
}
