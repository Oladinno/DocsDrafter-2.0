"use client";

import {
  Activity,
  Briefcase,
  Building2,
  FileText,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Search,
  Sparkles,
  Users,
} from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { homePath, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function AppShell({
  children,
  search,
  actions,
}: {
  children: React.ReactNode;
  search?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  const { user, loading, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();

  React.useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    const home = homePath(user);
    if (user.role === "super_admin" && !pathname?.startsWith("/platform")) {
      router.replace("/platform");
      return;
    }
    if (user.role !== "super_admin" && pathname?.startsWith("/platform")) {
      router.replace(home);
      return;
    }
    if (user.company?.status === "pending" && pathname !== "/pending") {
      router.replace("/pending");
      return;
    }
    if (user.company?.status === "suspended" && pathname !== "/suspended") {
      router.replace("/suspended");
    }
  }, [loading, user, pathname, router]);

  const company = user?.company;
  const role = user?.role ?? "";
  const hrAdmin = role === "company_admin" || role === "hr_admin";
  const canDirectory =
    hrAdmin || role === "manager" || role === "employee";
  const canRecruit = hrAdmin || role === "recruiter";

  const nav =
    role === "super_admin"
      ? [
          { href: "/platform", label: "Companies", icon: Building2 },
          { href: "/platform/people", label: "People", icon: Users },
          { href: "/platform/activity", label: "Activity", icon: Activity },
        ]
      : [
          { href: "/dashboard", label: "Home", icon: LayoutDashboard },
          ...(company?.documentsEnabled && hrAdmin
            ? [
                { href: "/documents", label: "Documents", icon: FileText },
                { href: "/templates", label: "Templates", icon: LayoutTemplate },
              ]
            : []),
          ...(company?.employeesEnabled && canDirectory
            ? [{ href: "/employees", label: "Employees", icon: Users }]
            : []),
          ...(company?.recruitmentEnabled && canRecruit
            ? [{ href: "/recruitment", label: "Recruitment", icon: Briefcase }]
            : []),
          ...(hrAdmin
            ? [{ href: "/company", label: "Company", icon: Building2 }]
            : []),
        ];

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-4 px-4 sm:px-6">
          <a href={user ? homePath(user) : "/dashboard"} className="flex items-center gap-2">
            <span className="flex h-7 w-7 items-center justify-center rounded-md bg-brand text-white">
              <Sparkles size={15} />
            </span>
            <div className="flex flex-col">
              <span className="font-display text-[15px] font-semibold tracking-tight text-ink">
                DocsDrafter{" "}
                <span className="rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand uppercase tracking-wider">
                  {company?.name || (role === "super_admin" ? "Platform" : "HRMS")}
                </span>
              </span>
            </div>
          </a>

          <nav className="ml-2 hidden items-center gap-1 sm:flex">
            {nav.map((item) => {
              const active =
                item.href === "/platform"
                  ? pathname === "/platform" ||
                    pathname?.startsWith("/platform/companies")
                  : pathname === item.href || pathname?.startsWith(`${item.href}/`);
              return (
                <a
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-display text-[13px] font-medium transition-colors",
                    active
                      ? "bg-lavender text-brand"
                      : "text-muted hover:bg-canvas hover:text-ink",
                  )}
                >
                  <item.icon size={14} />
                  {item.label}
                </a>
              );
            })}
          </nav>

          <div className="flex-1" />

          {search ? <div className="hidden md:block">{search}</div> : null}
          {actions}

          <div className="hidden items-center gap-2 border-l border-line pl-3 sm:flex">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-lavender font-display text-[11px] font-semibold text-brand">
              {(user?.name || user?.email || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="leading-tight">
              <div className="font-display text-[12.5px] font-medium text-ink">
                {user?.name || "Account"}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  router.push("/login");
                }}
                className="flex items-center gap-1 text-[11.5px] text-subtle transition-colors hover:text-danger"
              >
                <LogOut size={11} /> Sign out
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6">
        {children}
      </main>
    </div>
  );
}

export function SearchInput({
  value,
  onChange,
  placeholder = "Search",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="relative">
      <Search
        size={14}
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
      />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="focus-ring h-9 w-56 rounded-lg border border-line bg-white pl-8 pr-3 text-[13.5px] text-ink placeholder:text-subtle shadow-l1 transition-all focus:w-72"
      />
    </div>
  );
}

export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { user, loading } = useAuth();
  const router = useRouter();

  React.useEffect(() => {
    if (!loading && !user) router.replace("/login");
  }, [loading, user, router]);

  if (loading || !user) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <div className="flex items-center gap-2 text-[13px] text-muted">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-brand" />
          Loading workspace…
        </div>
      </div>
    );
  }
  return <>{children}</>;
}

export { Button };
