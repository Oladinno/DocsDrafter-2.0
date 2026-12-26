"use client";

import { useEffect, useState } from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";

interface LeaveType {
  id: string;
  name: string;
  code: string;
  default_days: number;
  is_paid: boolean;
  is_active: boolean;
}

interface LeaveBalance {
  id: string;
  leave_type_id: string;
  year: number;
  entitled_days: number;
  used_days: number;
  pending_days: number;
  available_days: number;
}

interface LeaveRequest {
  id: string;
  employee_id: string;
  leave_type_id: string;
  start_date: string;
  end_date: string;
  days_requested: number;
  reason: string;
  status: string;
  rejection_reason: string;
}

export default function LeavePage() {
  const [types, setTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const [tRes, bRes, rRes] = await Promise.all([
        fetch("/api/leave/types", { credentials: "include" }),
        fetch("/api/leave/balances", { credentials: "include" }),
        fetch("/api/leave/requests", { credentials: "include" }),
      ]);
      if (tRes.ok) setTypes(await tRes.json());
      if (bRes.ok) setBalances(await bRes.json());
      if (rRes.ok) setRequests(await rRes.json());
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function getCsrf() {
    const r = await fetch("/api/auth/csrf", { credentials: "include" });
    const d = await r.json();
    return d.csrfToken as string;
  }

  async function approveRequest(id: string) {
    const csrf = await getCsrf();
    await fetch(`/api/leave/requests/${id}/approve`, {
      method: "POST",
      credentials: "include",
      headers: { "X-CSRF-Token": csrf },
    });
    await load();
  }

  async function rejectRequest(id: string) {
    const csrf = await getCsrf();
    await fetch(`/api/leave/requests/${id}/reject`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ reason: "Rejected by reviewer" }),
    });
    await load();
  }

  return (
    <RequireAuth>
      <AppShell>
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-[22px] font-semibold text-ink">Leave Management</h1>
            <p className="mt-1 text-[13.5px] text-muted">
              Leave types, employee balances, and approval requests.
            </p>
          </div>

      {loading && <p className="text-sm text-gray-500">Loading leave data...</p>}

      <section className="space-y-2">
        <h2 className="text-lg font-medium">Leave Types ({types.length})</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {types.map((t) => (
            <div key={t.id} className="rounded-lg border bg-white p-4 text-sm">
              <div className="font-medium">{t.name}</div>
              <div className="text-xs text-gray-500">
                {t.code} · {t.default_days} days/year · {t.is_paid ? "Paid" : "Unpaid"}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">Leave Balances ({balances.length})</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {balances.map((b) => (
            <div key={b.id} className="rounded-lg border bg-white p-4 text-sm">
              <div className="font-medium">Year {b.year}</div>
              <div className="text-xs text-gray-600">
                Available: {b.available_days} · Used: {b.used_days} · Pending: {b.pending_days}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-medium">Leave Requests ({requests.length})</h2>
        <div className="divide-y rounded-lg border bg-white">
          {requests.map((r) => (
            <div key={r.id} className="flex items-center justify-between p-4 text-sm">
              <div>
                <div className="font-medium">
                  {r.days_requested} day(s) · {r.status}
                </div>
                <div className="text-xs text-gray-500">{r.reason || "No reason provided"}</div>
              </div>
              {r.status === "pending" && (
                <div className="flex gap-2">
                  <button
                    onClick={() => void approveRequest(r.id)}
                    className="rounded bg-green-600 px-3 py-1 text-xs text-white"
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => void rejectRequest(r.id)}
                    className="rounded bg-red-600 px-3 py-1 text-xs text-white"
                  >
                    Reject
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
        </div>
      </AppShell>
    </RequireAuth>
  );
}
