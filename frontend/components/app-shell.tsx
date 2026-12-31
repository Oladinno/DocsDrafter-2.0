"use client";

import {
  Activity,
  BarChart3,
  Briefcase,
  Building2,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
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
  User as UserIcon,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { NotificationBell } from "@/components/notification-bell";
import { WorkspaceSwitcher } from "@/components/workspace-switcher";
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
  const [sidebarCollapsed, setSidebarCollapsed] = React.useState(false);

  React.useEffect(() => {
    try {
      const saved = window.localStorage.getItem("HRPilot.sidebarCollapsed");
      if (saved === "true") setSidebarCollapsed(true);
    } catch {
      // ignore storage access errors
    }
  }, []);

  React.useEffect(() => {
    try {
      window.localStorage.setItem("HRPilot.sidebarCollapsed", String(sidebarCollapsed));
    } catch {
      // ignore storage access errors
    }
  }, [sidebarCollapsed]);
  const [userMenuOpen, setUserMenuOpen] = React.useState(false);
  const userMenuRef = React.useRef<HTMLDivElement | null>(null);

  // Close the mobile menu when the route changes (render-phase reset).
  if (menuPath !== pathname) {
    setMenuPath(pathname);
    setMenuOpen(false);
    setUserMenuOpen(false);
  }

  React.useEffect(() => {
    if (!menuOpen && !userMenuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setUserMenuOpen(false);
      }
    };
    const onClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setUserMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [menuOpen, userMenuOpen]);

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
    if (user.accountType === "owner" && !user.company && pathname !== "/workspace/empty") {
      router.replace("/workspace/empty");
      return;
    }
    if (user.company?.status === "pending" && pathname !== "/pending") {
      router.replace("/pending");
      return;
    }
    if (user.company?.status === "suspended" && pathname !== "/suspended") {
      router.replace("/suspended");
    }
    if (user.role === "employee") {
      if (pathname === "/onboarding" || pathname?.startsWith("/onboarding/")) {
        router.replace("/portal/onboarding");
        return;
      }
      const hrOnlyPrefixes = [
        "/dashboard",
        "/employees",
        "/recruitment",
        "/documents",
        "/templates",
        "/reports",
        "/company",
        "/settings",
      ];
      const isHrPage = hrOnlyPrefixes.some(
        (prefix) => pathname === prefix || pathname?.startsWith(`${prefix}/`),
      );
      if (isHrPage) {
        router.replace("/portal");
      }
    }
  }, [loading, user, pathname, router]);

  const company = user?.company;
  const role = user?.role ?? "";
  const hrAdmin = role === "company_admin" || role === "hr_admin";
  const canDirectory =
    hrAdmin || role === "manager" || role === "employee";
  const canRecruit = hrAdmin || role === "recruiter";

  type NavItem = { href: string; label: string; icon: React.ComponentType<{ size?: number; className?: string }> };
  type NavGroup = { label: string; items: NavItem[] };

  const navGroups: NavGroup[] =
    role === "super_admin"
      ? [
          {
            label: "Platform",
            items: [
              { href: "/platform", label: "Companies", icon: Building2 },
              { href: "/platform/people", label: "People", icon: Users },
              { href: "/platform/activity", label: "Activity", icon: Activity },
            ],
          },
        ]
      : role === "employee"
        ? [
            {
              label: "Staff Portal",
              items: [
                { href: "/portal", label: "Home", icon: LayoutDashboard },
                { href: "/profile", label: "Profile", icon: UserIcon },
                { href: "/leave", label: "Leave", icon: Calendar },
                { href: "/portal/onboarding", label: "Onboarding", icon: ClipboardCheck },
                { href: "/repository", label: "Documents", icon: FolderOpen },
              ],
            },
          ]
        : [
          {
            label: "Workspace",
            items: [{ href: "/dashboard", label: "Home", icon: LayoutDashboard }],
          },
          {
            label: "People & HR",
            items: [
              ...(company?.employeesEnabled && canDirectory
                ? [{ href: "/employees", label: "Employees", icon: Users }]
                : []),
              ...(company?.recruitmentEnabled && canRecruit
                ? [{ href: "/recruitment", label: "Recruitment", icon: Briefcase }]
                : []),
              ...(hrAdmin || role === "employee"
                ? [{ href: "/onboarding", label: "Onboarding", icon: ClipboardCheck }]
                : []),
              { href: "/leave", label: "Leave", icon: Calendar },
            ],
          },
          ...(company?.documentsEnabled && (hrAdmin || canDirectory)
            ? [
                {
                  label: "Documents",
                  items: [
                    ...(hrAdmin
                      ? [
                          { href: "/documents", label: "Documents", icon: FileText },
                          { href: "/templates", label: "Templates", icon: LayoutTemplate },
                        ]
                      : []),
                    ...(canDirectory
                      ? [{ href: "/repository", label: "Repository", icon: FolderOpen }]
                      : []),
                  ],
                },
              ]
            : []),
          ...(hrAdmin
            ? [
                {
                  label: "Insights & Admin",
                  items: [
                    { href: "/reports", label: "Reports", icon: BarChart3 },
                    { href: "/company", label: "Company", icon: Building2 },
                    { href: "/settings/branding", label: "Branding", icon: Palette },
                  ],
                },
              ]
            : []),
        ].filter((g) => g.items.length > 0);

  const nav = navGroups.flatMap((g) => g.items);

  const isActive = (href: string) =>
    href === "/platform"
      ? pathname === "/platform" || pathname?.startsWith("/platform/companies")
      : pathname === href || pathname?.startsWith(`${href}/`);

  const activeGroup = navGroups.find((g) => g.items.some((i) => isActive(i.href)));
  const activeItem = nav.find((i) => isActive(i.href));
  const breadcrumbGroup = activeGroup?.label ?? (role === "super_admin" ? "Platform" : "Workspace");
  const breadcrumbPage = activeItem?.label ?? (pathname === "/profile" ? "Profile & ESS" : "Home");

  return (
    <div className="flex min-h-screen bg-canvas">
      {/* Left Collapsible Sidebar (Desktop/Tablet) */}
      <aside
        className={cn(
          "sticky top-0 hidden h-screen shrink-0 flex-col justify-between border-r border-line bg-white transition-all duration-200 sm:flex",
          sidebarCollapsed ? "w-16" : "w-[240px]",
        )}
      >
        <div className="flex flex-col overflow-y-auto">
          <div className="flex h-14 items-center justify-between gap-2 border-b border-line px-3">
            <Link href={user ? homePath(user) : "/dashboard"} className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-brand text-white">
                <Sparkles size={16} />
              </span>
              {!sidebarCollapsed ? (
                <div className="flex min-w-0 flex-col">
                  <div className="flex items-center gap-1.5">
                    <span className="truncate font-display text-[14px] font-semibold tracking-tight text-ink">
                      HRPilot
                    </span>
                    <span className="shrink-0 rounded bg-lavender px-1.5 py-0.5 font-display text-[10px] font-semibold text-brand">
                      2.0
                    </span>
                  </div>
                  <span className="truncate text-[11px] text-muted">
                    {company?.name || (role === "super_admin" ? "Platform" : "HRMS")}
                  </span>
                </div>
              ) : null}
            </Link>
            <button
              type="button"
              onClick={() => setSidebarCollapsed((c) => !c)}
              aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-canvas hover:text-ink"
            >
              {sidebarCollapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />}
            </button>
          </div>

          <nav aria-label="Primary navigation" className="flex flex-col gap-5 p-3">
            {navGroups.map((group) => (
              <div key={group.label} className="flex flex-col gap-1">
                {!sidebarCollapsed ? (
                  <span className="px-2.5 py-1 font-display text-[11px] font-semibold uppercase tracking-wider text-subtle">
                    {group.label}
                  </span>
                ) : null}
                {group.items.map((item) => {
                  const active = isActive(item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={sidebarCollapsed ? item.label : undefined}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex items-center gap-2.5 rounded-lg px-2.5 py-2 font-display text-[13.5px] font-medium transition-colors",
                        sidebarCollapsed && "justify-center px-0",
                        active
                          ? "bg-lavender text-brand"
                          : "text-muted hover:bg-canvas hover:text-ink",
                      )}
                    >
                      <item.icon size={16} className="shrink-0" />
                      {!sidebarCollapsed ? <span className="truncate">{item.label}</span> : null}
                    </Link>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between gap-3 border-b border-line bg-white px-4 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMenuOpen((open) => !open)}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="mobile-menu"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-line bg-white text-ink shadow-l1 sm:hidden"
            >
              {menuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[13px]">
              <span className="hidden truncate font-display font-medium text-muted sm:inline">
                {breadcrumbGroup}
              </span>
              <span className="hidden text-subtle sm:inline" aria-hidden="true">
                /
              </span>
              <span className="truncate font-display font-semibold text-ink">
                {breadcrumbPage}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3">
            {search ? <div className="hidden md:block">{search}</div> : null}
            {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
            {role && role !== "super_admin" ? <WorkspaceSwitcher /> : null}
            {role && role !== "super_admin" && user?.company ? <NotificationBell /> : null}

            {/* User Avatar Dropdown */}
            <div ref={userMenuRef} className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setUserMenuOpen((o) => !o)}
                aria-expanded={userMenuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-2 rounded-lg py-1 pl-1.5 pr-2 transition-colors hover:bg-canvas focus-ring"
              >
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-lavender font-display text-[11px] font-semibold text-brand">
                  {(user?.name || user?.email || "?").slice(0, 1).toUpperCase()}
                </span>
                <span className="hidden font-display text-[13px] font-medium text-ink md:inline">
                  {user?.name || "Account"}
                </span>
                <ChevronDown size={14} className="text-muted" />
              </button>

              {userMenuOpen ? (
                <div
                  role="menu"
                  className="absolute right-0 z-30 mt-2 w-56 rounded-xl border border-line bg-white py-1.5 shadow-l2"
                >
                  <div className="border-b border-line px-3.5 py-2">
                    <p className="truncate font-display text-[13px] font-semibold text-ink">
                      {user?.name || "Account"}
                    </p>
                    <p className="truncate text-[12px] text-muted">
                      {user?.email || company?.name || ""}
                    </p>
                  </div>
                  <Link
                    href="/profile"
                    role="menuitem"
                    onClick={() => setUserMenuOpen(false)}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left font-display text-[13px] text-ink transition-colors hover:bg-canvas"
                  >
                    <UserIcon size={14} className="text-muted" />
                    Profile & Self-Service
                  </Link>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={async () => {
                      setUserMenuOpen(false);
                      await logout();
                      router.push("/login");
                    }}
                    className="flex w-full items-center gap-2 px-3.5 py-2 text-left font-display text-[13px] text-danger transition-colors hover:bg-red-50"
                  >
                    <LogOut size={14} />
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
          </div>
        </header>

        {menuOpen ? (
          <div
            id="mobile-menu"
            className="max-h-[calc(100vh-3.5rem)] overflow-y-auto border-b border-line bg-white px-4 py-3 sm:hidden"
          >
            {search ? (
              <div className="mb-3 [&_input]:w-full [&_input]:focus:w-full">{search}</div>
            ) : null}
            <nav className="flex flex-col gap-1" aria-label="Main">
              {nav.map((item) => (
                <Link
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
                </Link>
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

        <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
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
          "focus-ring h-11 w-full rounded-lg border border-line bg-white pl-8 text-[16px] text-ink placeholder:text-subtle shadow-l1 transition-all sm:h-9 sm:w-56 sm:text-[13.5px] sm:focus:w-72",
          value ? "pr-8" : "pr-3",
          className,
        )}
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-subtle transition-colors hover:bg-canvas hover:text-ink"
        >
          <X size={14} />
        </button>
      ) : null}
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
