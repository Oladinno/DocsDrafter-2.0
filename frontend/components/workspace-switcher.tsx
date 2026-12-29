"use client";

import { Building2, Check, ChevronDown, Loader2, Plus } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";
import { useToast } from "@/components/ui/toast";

import { useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";

export function WorkspaceSwitcher() {
  const { user, switchCompany } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [switchingId, setSwitchingId] = React.useState<string | null>(null);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const onClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClickOutside);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClickOutside);
    };
  }, [open]);

  if (!user || user.accountType !== "owner") {
    return null;
  }

  const ownedCompanies = user.ownedCompanies ?? [];
  const activeCompany = user.company;

  const handleSelect = async (companyId: string) => {
    if (switchingId || companyId === activeCompany?.id) {
      setOpen(false);
      return;
    }
    setSwitchingId(companyId);
    try {
      const updated = await switchCompany(companyId);
      setOpen(false);
      toast.success(`Switched to ${updated.company?.name ?? "company"}`);
      if (pathname === "/workspace/empty" || pathname === "/pending" || pathname === "/suspended") {
        router.push("/dashboard");
      } else {
        router.refresh();
        window.location.reload();
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "Failed to switch company";
      toast.error(message);
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="menu"
        className="flex items-center gap-2 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium text-ink shadow-xs transition hover:bg-canvas focus-ring"
      >
        <Building2 size={14} className="text-brand shrink-0" />
        <span className="max-w-[140px] truncate">
          {activeCompany?.name ?? "No Workspace"}
        </span>
        <ChevronDown size={13} className="text-muted shrink-0" />
      </button>

      {open && (
        <div
          role="menu"
          className="absolute right-0 z-50 mt-1.5 w-64 rounded-xl border border-line bg-white p-1.5 shadow-l2"
        >
          <div className="px-2.5 py-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-muted">
              Workspace · Owner
            </p>
          </div>
          <div className="max-h-60 overflow-y-auto space-y-0.5">
            {ownedCompanies.length === 0 ? (
              <p className="px-2.5 py-2 text-xs text-muted">No companies yet.</p>
            ) : (
              ownedCompanies.map((c) => {
                const isActive = c.id === activeCompany?.id;
                const isSwitching = switchingId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="menuitem"
                    disabled={Boolean(switchingId)}
                    onClick={() => void handleSelect(c.id)}
                    className={cn(
                      "flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition",
                      isActive
                        ? "bg-lavender/50 font-medium text-brand"
                        : "text-ink hover:bg-canvas"
                    )}
                  >
                    <div className="min-w-0">
                      <div className="truncate">{c.name}</div>
                      {isActive && (
                        <div className="text-[10px] text-brand/80">Active workspace</div>
                      )}
                    </div>
                    {isSwitching ? (
                      <Loader2 size={14} className="animate-spin text-brand shrink-0" />
                    ) : isActive ? (
                      <Check size={14} className="text-brand shrink-0" />
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
          <div className="mt-1 border-t border-line pt-1">
            <Link
              href="/company"
              onClick={() => setOpen(false)}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink transition hover:bg-canvas"
            >
              <Plus size={14} className="text-brand" />
              <span>Create / Manage Companies</span>
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
