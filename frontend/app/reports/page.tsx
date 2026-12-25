"use client";

import { useEffect, useState } from "react";

interface ReportsOverview {
  workforce: { total_employees: number; by_status: Record<string, number> };
  recruitment: { total_jobs: number; total_applications: number };
  leave: { total_requests: number; by_status: Record<string, number> };
  onboarding: { total_checklists: number; by_status: Record<string, number> };
  documents: { total_active_files: number };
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
    <div className="mx-auto max-w-5xl p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-semibold">HR Reports & Analytics</h1>
          <p className="text-sm text-gray-500">
            Workforce, recruitment, leave, onboarding, and document metrics.
          </p>
        </div>
        <a
          href="/api/reports/employees/export"
          className="rounded bg-black px-4 py-2 text-sm text-white hover:bg-gray-800"
        >
          Export Employees CSV
        </a>
      </div>

      {!overview ? (
        <p className="text-sm text-gray-500">Loading reports...</p>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-lg border bg-white p-4">
            <div className="text-xs text-gray-500">Workforce</div>
            <div className="text-2xl font-semibold">{overview.workforce.total_employees}</div>
            <div className="mt-1 text-xs text-gray-500">
              {JSON.stringify(overview.workforce.by_status)}
            </div>
          </div>
          <div className="rounded-lg border bg-white p-4">
            <div className="text-xs text-gray-500">Recruitment</div>
            <div className="text-2xl font-semibold">
              {overview.recruitment.total_applications} apps
            </div>
            <div className="mt-1 text-xs text-gray-500">
              {overview.recruitment.total_jobs} job postings
            </div>
          </div>
          <div className="rounded-lg border bg-white p-4">
            <div className="text-xs text-gray-500">Leave Requests</div>
            <div className="text-2xl font-semibold">{overview.leave.total_requests}</div>
            <div className="mt-1 text-xs text-gray-500">
              {JSON.stringify(overview.leave.by_status)}
            </div>
          </div>
          <div className="rounded-lg border bg-white p-4">
            <div className="text-xs text-gray-500">Onboarding</div>
            <div className="text-2xl font-semibold">{overview.onboarding.total_checklists}</div>
            <div className="mt-1 text-xs text-gray-500">
              {JSON.stringify(overview.onboarding.by_status)}
            </div>
          </div>
          <div className="rounded-lg border bg-white p-4">
            <div className="text-xs text-gray-500">Active Repository Files</div>
            <div className="text-2xl font-semibold">{overview.documents.total_active_files}</div>
          </div>
        </div>
      )}
    </div>
  );
}
