"use client";

import { Building2, Check, ChevronDown, Loader2, Plus, X } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { User } from "@/lib/types";
import { cn } from "@/lib/utils";

export function WorkspaceSwitcher() {
  const { user, switchCompany, refresh } = useAuth();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = React.useState(false);
  const [switchingId, setSwitchingId] = React.useState<string | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newIndustry, setNewIndustry] = React.useState("");
  const [creating, setCreating] = React.useState(false);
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

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creating) return;
    setCreating(true);
    try {
      await apiPost<User>("/api/companies", {
        name: newName.trim(),
        industry: newIndustry.trim(),
      });
      await refresh();
      setShowCreate(false);
      setNewName("");
      setNewIndustry("");
      toast.success("Company created");
      if (pathname === "/workspace/empty") {
        router.push("/dashboard");
      } else {
        router.refresh();
        window.location.reload();
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create company");
    } finally {
      setCreating(false);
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
            <button
              type="button"
              onClick={() => {
                setOpen(false);
                setShowCreate(true);
              }}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-ink transition hover:bg-canvas cursor-pointer"
            >
              <Plus size={14} className="text-brand" />
              <span>Create New Company</span>
            </button>
          </div>
        </div>
      )}

      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between pb-3">
              <h2 className="text-base font-semibold text-ink">Create New Company</h2>
              <button
                type="button"
                onClick={() => setShowCreate(false)}
                className="rounded-lg p-1 text-muted hover:bg-gray-100"
              >
                <X size={16} />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  Company Name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={160}
                  placeholder="e.g. XYZ Enterprises"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-ink">
                  Industry (optional)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="e.g. Technology"
                  value={newIndustry}
                  onChange={(e) => setNewIndustry(e.target.value)}
                  className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/20"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={creating}>
                  {creating ? "Creating…" : "Create Company"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
