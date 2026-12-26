"use client";

import { useEffect, useState } from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";

interface EssDashboard {
  employee: {
    id: string;
    employee_code: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string | null;
    job_title: string;
    employment_status: string;
    employment_type: string;
  } | null;
  onboarding: {
    id: string;
    status: string;
    tasks: { id: string; title: string; status: string }[];
  } | null;
  leave_balances: {
    id: string;
    year: number;
    entitled_days: number;
    used_days: number;
    pending_days: number;
    available_days: number;
  }[];
  leave_requests: {
    id: string;
    days_requested: number;
    status: string;
    reason: string;
  }[];
  notifications: {
    id: string;
    title: string;
    message: string;
    is_read: boolean;
  }[];
}

export default function ProfileEssPage() {
  const [data, setData] = useState<EssDashboard | null>(null);
  const [phone, setPhone] = useState("");
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  async function load() {
    const res = await fetch("/api/ess/dashboard", { credentials: "include" });
    if (res.ok) {
      const json: EssDashboard = await res.json();
      setData(json);
      setPhone(json.employee?.phone || "");
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function savePhone(e: React.FormEvent) {
    e.preventDefault();
    const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
    const { csrfToken } = await csrfRes.json();
    const res = await fetch("/api/ess/profile", {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrfToken },
      body: JSON.stringify({ phone }),
    });
    if (res.ok) {
      setSavedMsg("Profile updated.");
      await load();
    }
  }

  if (!data) {
    return (
      <RequireAuth>
        <AppShell>
          <div className="py-12 text-center text-[13.5px] text-muted">Loading self-service workspace...</div>
        </AppShell>
      </RequireAuth>
    );
  }

  return (
    <RequireAuth>
      <AppShell>
        <div className="space-y-6">
          <div>
            <h1 className="font-display text-[22px] font-semibold text-ink">Employee Self-Service</h1>
            <p className="mt-1 text-[13.5px] text-muted">
              Your personal profile, onboarding tasks, leave balances, and notifications.
            </p>
          </div>

      {data.employee ? (
        <section className="rounded-lg border bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-medium">
                {data.employee.first_name} {data.employee.last_name} ({data.employee.employee_code})
              </h2>
              <p className="text-xs text-gray-500">
                {data.employee.job_title} · {data.employee.email} · Status: {data.employee.employment_status}
              </p>
            </div>
          </div>
          <form onSubmit={savePhone} className="flex items-end gap-3">
            <div>
              <label className="block text-xs text-gray-600">Phone Number</label>
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="mt-1 rounded border px-3 py-1.5 text-sm"
                placeholder="+1 555 0100"
              />
            </div>
            <button
              type="submit"
              className="rounded bg-black px-4 py-1.5 text-sm text-white hover:bg-gray-800"
            >
              Save
            </button>
            {savedMsg && <span className="text-xs text-green-700">{savedMsg}</span>}
          </form>
        </section>
      ) : (
        <div className="rounded-lg border p-4 text-sm text-gray-500">
          No employee profile linked to your user account.
        </div>
      )}

      {data.onboarding && (
        <section className="rounded-lg border bg-white p-5 space-y-3">
          <h2 className="text-lg font-medium">Onboarding ({data.onboarding.status})</h2>
          <div className="divide-y rounded border">
            {data.onboarding.tasks.map((t) => (
              <div key={t.id} className="flex items-center justify-between p-3 text-sm">
                <span>{t.title}</span>
                <span className="rounded bg-gray-100 px-2 py-0.5 text-xs">{t.status}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-lg border bg-white p-5 space-y-3">
        <h2 className="text-lg font-medium">Leave Balances</h2>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {data.leave_balances.map((b) => (
            <div key={b.id} className="rounded border p-3 text-sm">
              <div className="font-medium">Year {b.year}</div>
              <div className="text-xs text-gray-600">
                Available: {b.available_days} · Used: {b.used_days} · Pending: {b.pending_days}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-lg border bg-white p-5 space-y-3">
        <h2 className="text-lg font-medium">Notifications ({data.notifications.length})</h2>
        <div className="divide-y rounded border">
          {data.notifications.map((n) => (
            <div key={n.id} className="p-3 text-sm">
              <div className="font-medium">{n.title}</div>
              <div className="text-xs text-gray-500">{n.message}</div>
            </div>
          ))}
        </div>
      </section>
        </div>
      </AppShell>
    </RequireAuth>
  );
}
