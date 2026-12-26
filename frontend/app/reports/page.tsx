"use client";

import { useEffect, useState } from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";

interface ReportsOverview {
  workforce: { total_employees: number; by_status: Record<string, number> };
  recruitment: { total_jobs: number; total_applications: number };
  leave: { total_requests: number; by_status: Record<string, number> };
  onboarding: { total_checklists: number; by_status: Record<string, number> };
  documents: { total_active_files: number };
}

function StatusBadges({ counts }: { counts: Record<string, number> }) {
  const entries = Object.entries(counts);
  if (entries.length === 0) {
    return <span className="text-xs text-subtle">No records</span>;
  }
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {entries.map(([status, count]) => (
        <span
          key={status}
          className="inline-flex items-center gap-1 rounded-full bg-lavender px-2.5 py-0.5 text-[11px] font-medium capitalize text-brand"
        >
          <span>{status.replaceAll("_", " ")}:</span>
          <span className="font-semibold">{count}</span>
        </span>
      ))}
    </div>
  );
}

export default function ReportsPage() {
  const [overview, setOverview] = useState<ReportsOverview | null>(null);

  useEffect(() => {
    void (async () => {
      const res = await fetch("/api/reports/overview", { credentials: "include" });
      if (res.ok) setOverview(await res.json());
    })();
  }, []);

  return (
    <RequireAuth>
      <AppShell>
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-[22px] font-semibold text-ink">HR Reports & Analytics</h1>
              <p className="mt-1 text-[13.5px] text-muted">
                Workforce, recruitment, leave, onboarding, and document metrics.
              </p>
            </div>
            <a
              href="/api/reports/employees/export"
              className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-brand-hover"
            >
              Export Employees CSV
            </a>
          </div>

          {!overview ? (
            <p className="text-sm text-muted">Loading reports...</p>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="rounded-lg border border-line bg-white p-4">
                <div className="text-xs text-muted">Workforce</div>
                <div className="text-2xl font-semibold text-ink">{overview.workforce.total_employees}</div>
                <StatusBadges counts={overview.workforce.by_status} />
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <div className="text-xs text-muted">Recruitment</div>
                <div className="text-2xl font-semibold text-ink">
                  {overview.recruitment.total_applications} apps
                </div>
                <div className="mt-1 text-xs text-subtle">
                  {overview.recruitment.total_jobs} job postings
                </div>
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <div className="text-xs text-muted">Leave Requests</div>
                <div className="text-2xl font-semibold text-ink">{overview.leave.total_requests}</div>
                <StatusBadges counts={overview.leave.by_status} />
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <div className="text-xs text-muted">Onboarding</div>
                <div className="text-2xl font-semibold text-ink">{overview.onboarding.total_checklists}</div>
                <StatusBadges counts={overview.onboarding.by_status} />
              </div>
              <div className="rounded-lg border border-line bg-white p-4">
                <div className="text-xs text-muted">Active Repository Files</div>
                <div className="text-2xl font-semibold text-ink">{overview.documents.total_active_files}</div>
              </div>
            </div>
          )}
        </div>
      </AppShell>
    </RequireAuth>
  );
}
