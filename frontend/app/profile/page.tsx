"use client";

import Link from "next/link";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Spinner } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiGet, apiPatch } from "@/lib/api";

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
    completion_percentage?: number;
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
  return (
    <RequireAuth>
      <AppShell>
        <ProfileWorkspace />
      </AppShell>
    </RequireAuth>
  );
}

function ProfileWorkspace() {
  const [data, setData] = React.useState<EssDashboard | null>(null);
  const [phone, setPhone] = React.useState("");
  const [savedMsg, setSavedMsg] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);

  const load = React.useCallback(async () => {
    try {
      const json = await apiGet<EssDashboard>("/api/ess/dashboard");
      setData(json);
      setPhone(json.employee?.phone || "");
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load self-service workspace");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function savePhone(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    try {
      await apiPatch("/api/ess/profile", { phone });
      setSavedMsg("Profile updated.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update profile");
    } finally {
      setSaving(false);
    }
  }

  if (!data && !error) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-semibold text-ink">
            Employee Self-Service
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Your personal profile, onboarding tasks, leave balances, and personal documents.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/leave">
            <Button variant="primary">Request leave</Button>
          </Link>
          <Link href="/repository">
            <Button variant="secondary">My documents</Button>
          </Link>
        </div>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {data?.employee ? (
        <Card className="space-y-4 p-5">
          <div>
            <h2 className="font-display text-lg font-medium text-ink">
              {data.employee.first_name} {data.employee.last_name} ({data.employee.employee_code})
            </h2>
            <p className="text-xs text-muted">
              {data.employee.job_title} · {data.employee.email} · Status:{" "}
              {data.employee.employment_status}
            </p>
          </div>
          <form onSubmit={savePhone} className="flex flex-wrap items-end gap-3">
            <Field label="Phone Number">
              <Input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+1 555 0100"
              />
            </Field>
            <Button type="submit" variant="primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </Button>
            {savedMsg ? <span className="text-xs text-emerald-700">{savedMsg}</span> : null}
          </form>
        </Card>
      ) : (
        <Card className="p-4 text-sm text-muted">
          No employee profile linked to your user account.
        </Card>
      )}

      {data?.onboarding ? (
        <Card className="space-y-3 p-5">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-medium text-ink">
              Onboarding ({data.onboarding.status.replace("_", " ")})
            </h2>
            <Link href="/portal/onboarding" className="text-xs font-medium text-brand hover:underline">
              Open onboarding checklist
            </Link>
          </div>
          <div className="divide-y divide-line rounded-lg border border-line">
            {data.onboarding.tasks.map((t) => (
              <div key={t.id} className="flex items-center justify-between p-3 text-sm">
                <span className="text-ink">{t.title}</span>
                <Badge
                  className={
                    t.status === "completed" || t.status === "approved"
                      ? "bg-emerald-100 text-emerald-800"
                      : t.status === "rejected"
                        ? "bg-red-100 text-danger"
                        : t.status === "submitted"
                          ? "bg-sky-100 text-sky-800"
                          : t.status === "in_progress"
                            ? "bg-amber-100 text-amber-800"
                            : "bg-canvas text-muted"
                  }
                >
                  {t.status}
                </Badge>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      {data ? (
        <>
          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-medium text-ink">Leave Balances</h2>
              <Link href="/leave" className="text-xs font-medium text-brand hover:underline">
                Manage leave
              </Link>
            </div>
            {data.leave_balances.length === 0 ? (
              <p className="text-sm text-muted">No leave balances available.</p>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {data.leave_balances.map((b) => (
                  <div key={b.id} className="rounded-lg border border-line p-3 text-sm">
                    <div className="font-medium text-ink">Year {b.year}</div>
                    <div className="mt-0.5 text-xs text-muted">
                      Available: <strong className="text-ink">{b.available_days}</strong> · Used:{" "}
                      {b.used_days} · Pending: {b.pending_days}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-medium text-ink">
              Recent Notifications ({data.notifications.length})
            </h2>
            {data.notifications.length === 0 ? (
              <p className="text-sm text-muted">No notifications yet.</p>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line">
                {data.notifications.map((n) => (
                  <div key={n.id} className="p-3 text-sm">
                    <div className="font-medium text-ink">{n.title}</div>
                    <div className="text-xs text-muted">{n.message}</div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </>
      ) : null}
    </div>
  );
}
