"use client";

import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  ClipboardCheck,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LayoutTemplate,
  LogOut,
  Menu,
  Palette,
  Search,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { NotificationBell } from "@/components/notification-bell";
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
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [menuPath, setMenuPath] = React.useState(pathname);

  // Close the mobile menu when the route changes (render-phase reset).
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
  }

  React.useEffect(() => {
    if (!menuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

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
          ...(company?.documentsEnabled && canDirectory
            ? [{ href: "/repository", label: "Repository", icon: FolderOpen }]
            : []),
          ...(company?.employeesEnabled && canDirectory
            ? [{ href: "/employees", label: "Employees", icon: Users }]
            : []),
          ...(company?.recruitmentEnabled && canRecruit
            ? [{ href: "/recruitment", label: "Recruitment", icon: Briefcase }]
            : []),
          { href: "/leave", label: "Leave", icon: Calendar },
          ...(hrAdmin || role === "employee"
            ? [{ href: "/onboarding", label: "Onboarding", icon: ClipboardCheck }]
            : []),
          ...(hrAdmin
            ? [
                { href: "/reports", label: "Reports", icon: BarChart3 },
                { href: "/company", label: "Company", icon: Building2 },
                { href: "/settings/branding", label: "Branding", icon: Palette },
              ]
            : []),
        ];

  const isActive = (href: string) =>
    href === "/platform"
      ? pathname === "/platform" || pathname?.startsWith("/platform/companies")
      : pathname === href || pathname?.startsWith(`${href}/`);

  return (
    <div className="flex min-h-screen flex-col bg-canvas">
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-[1400px] items-center gap-2 px-3 sm:gap-4 sm:px-6">
          <a href={user ? homePath(user) : "/dashboard"} className="flex min-w-0 items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-brand text-white">
              <Sparkles size={15} />
            </span>
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="truncate font-display text-[15px] font-semibold tracking-tight text-ink">
                DocsDrafter
              </span>
              <span className="hidden shrink-0 rounded bg-brand/10 px-1.5 py-0.5 text-[10px] font-bold text-brand uppercase tracking-wider sm:inline">
                {company?.name || (role === "super_admin" ? "Platform" : "HRMS")}
              </span>
            </span>
          </a>

          <nav className="ml-2 hidden items-center gap-1 sm:flex">
            {nav.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-1.5 rounded-md px-2.5 py-1.5 font-display text-[13px] font-medium transition-colors",
                  isActive(item.href)
                    ? "bg-lavender text-brand"
                    : "text-muted hover:bg-canvas hover:text-ink",
                )}
              >
                <item.icon size={14} />
                {item.label}
              </a>
            ))}
          </nav>

          <div className="flex-1" />

          {search ? <div className="hidden md:block">{search}</div> : null}
          {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
          {role && role !== "super_admin" ? <NotificationBell /> : null}

          <div className="hidden items-center gap-2 border-l border-line pl-3 sm:flex">
            <div className="flex h-7 w-7 items-center justify-center rounded-full bg-lavender font-display text-[11px] font-semibold text-brand">
              {(user?.name || user?.email || "?").slice(0, 1).toUpperCase()}
            </div>
            <div className="leading-tight">
              <div className="font-display text-[12.5px] font-medium text-ink">
                {user?.name || "Account"}
              </div>
              <Link
                href="/profile"
                className="mt-2 inline-flex items-center gap-1.5 text-[12px] text-brand hover:underline mr-3"
              >
                Profile
              </Link>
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

          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
            aria-controls="mobile-menu"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink shadow-l1 sm:hidden"
          >
            {menuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        {menuOpen ? (
          <div
            id="mobile-menu"
            className="max-h-[calc(100vh-3.5rem)] overflow-y-auto border-t border-line bg-white px-4 py-3 sm:hidden"
          >
            {search ? (
              <div className="mb-3 [&_input]:w-full [&_input]:focus:w-full">{search}</div>
            ) : null}
            <nav className="flex flex-col gap-1" aria-label="Main">
              {nav.map((item) => (
                <a
                  key={item.href}
                  href={item.href}
                  onClick={() => setMenuOpen(false)}
                  className={cn(
                    "flex min-h-11 items-center gap-2 rounded-lg px-3 font-display text-[14px] font-medium transition-colors",
                    isActive(item.href)
                      ? "bg-lavender text-brand"
                      : "text-muted hover:bg-canvas hover:text-ink",
                  )}
                >
                  <item.icon size={16} />
                  {item.label}
                </a>
              ))}
            </nav>
            <div className="mt-3 flex items-center justify-between gap-3 border-t border-line pt-3">
              <div className="min-w-0">
                <div className="truncate font-display text-[13px] font-medium text-ink">
                  {user?.name || user?.email || "Account"}
                </div>
                <div className="truncate text-[12px] text-subtle">
                  {user?.email || company?.name || ""}
                </div>
                <Link
                  href="/profile"
                  onClick={() => setMenuOpen(false)}
                  className="mt-1 inline-block text-[12px] font-medium text-brand hover:underline"
                >
                  Profile
                </Link>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="shrink-0"
                onClick={async () => {
                  setMenuOpen(false);
                  await logout();
                  router.push("/login");
                }}
              >
                <LogOut size={14} /> Sign out
              </Button>
            </div>
          </div>
        ) : null}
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
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  className?: string;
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
        className={cn(
          "focus-ring h-11 w-full rounded-lg border border-line bg-white pl-8 pr-3 text-[16px] text-ink placeholder:text-subtle shadow-l1 transition-all sm:h-9 sm:w-56 sm:text-[13.5px] sm:focus:w-72",
          className,
        )}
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
