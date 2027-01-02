"use client";

import Link from "next/link";
import * as React from "react";

import { PortalShell } from "@/components/portal-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Spinner } from "@/components/ui/card";
import { apiGet } from "@/lib/api";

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
    completion_percentage: number;
    total_tasks: number;
    completed_tasks: number;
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

export default function PortalHomePage() {
  return (
    <PortalShell>
      <PortalHome />
    </PortalShell>
  );
}

interface PortalPolicy {
  id: string;
  title: string;
  kind: string;
  status: string;
}

function PortalHome() {
  const [data, setData] = React.useState<EssDashboard | null>(null);
  const [policies, setPolicies] = React.useState<PortalPolicy[]>([]);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const json = await apiGet<EssDashboard>("/api/ess/dashboard");
        if (!cancelled) setData(json);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Failed to load your portal");
        }
      }
      try {
        const pol = await apiGet<PortalPolicy[]>("/api/onboarding/policies");
        if (!cancelled) setPolicies(Array.isArray(pol) ? pol : []);
      } catch {
        if (!cancelled) setPolicies([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const pendingPolicies = policies.filter((p) => p.status === "assigned");

  function downloadPolicy(p: PortalPolicy) {
    window.open(`/api/onboarding/policies/${p.id}/pdf`, "_blank", "noreferrer");
  }

  if (!data && !error) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  const employee = data?.employee;
  const onboarding = data?.onboarding;
  const onboardingTotal = onboarding?.total_tasks ?? onboarding?.tasks.length ?? 0;
  const onboardingDone =
    onboarding?.completed_tasks ??
    onboarding?.tasks.filter((task) => task.status === "approved" || task.status === "completed").length ??
    0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[24px] font-semibold text-ink">
            {employee ? `Welcome, ${employee.first_name}` : "Staff Portal"}
          </h1>
          <p className="mt-1 text-[13.5px] text-muted">
            {employee
              ? `${employee.job_title} · ${employee.employee_code} · ${employee.employment_status}`
              : "Your employee profile is not linked to this account yet."}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/leave">
            <Button variant="primary" size="compact">Request leave</Button>
          </Link>
          <Link href="/profile">
            <Button variant="secondary" size="compact">My profile</Button>
          </Link>
        </div>
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {data && !employee ? (
        <Card className="p-5 text-sm text-muted">
          Your account is active, but HR has not linked an employee record to it yet. Contact HR.
        </Card>
      ) : null}

      {data && employee ? (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Card className="space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-medium text-ink">Onboarding</h2>
                <Link href="/portal/onboarding" className="text-xs font-medium text-brand hover:underline">
                  Open checklist
                </Link>
              </div>
              {onboarding ? (
                <>
                  <div className="flex items-center justify-between text-[13px] text-muted">
                    <span>{onboardingDone} of {onboardingTotal} requirements approved</span>
                    <strong className="text-ink">{onboarding.completion_percentage}%</strong>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                    <div
                      className="h-full rounded-full bg-brand"
                      style={{ width: `${onboarding.completion_percentage}%` }}
                    />
                  </div>
                  <div className="divide-y divide-line rounded-lg border border-line">
                    {onboarding.tasks.map((task) => {
                      const status = task.status === "completed" ? "approved" : task.status;
                      return (
                        <div key={task.id} className="flex items-center justify-between p-3 text-sm">
                          <span className="text-ink">{task.title}</span>
                          <Badge
                            className={
                              status === "approved"
                                ? "bg-emerald-100 text-emerald-800"
                                : status === "rejected"
                                  ? "bg-red-100 text-danger"
                                  : status === "submitted"
                                    ? "bg-sky-100 text-sky-800"
                                    : status === "in_progress"
                                      ? "bg-amber-100 text-amber-800"
                                      : "bg-canvas text-muted"
                            }
                          >
                            {status.replace("_", " ")}
                          </Badge>
                        </div>
                      );
                    })}
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted">No onboarding checklist yet.</p>
              )}
            </Card>

            <Card className="space-y-3 p-5">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-lg font-medium text-ink">Leave balances</h2>
                <Link href="/leave" className="text-xs font-medium text-brand hover:underline">
                  Manage leave
                </Link>
              </div>
              {(data.leave_balances?.length ?? 0) === 0 ? (
                <p className="text-sm text-muted">No leave balances yet.</p>
              ) : (
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {data.leave_balances.map((balance) => (
                    <div key={balance.id} className="rounded-lg border border-line p-3 text-sm">
                      <div className="font-medium text-ink">Year {balance.year}</div>
                      <div className="mt-0.5 text-xs text-muted">
                        Available: <strong className="text-ink">{balance.available_days}</strong> · Used:{" "}
                        {balance.used_days} · Pending: {balance.pending_days}
                      </div>
                    </div>
                  ))}
                </div>
              )}
              {data.leave_requests?.length ? (
                <div className="space-y-1.5 border-t border-line pt-3">
                  {data.leave_requests.slice(0, 3).map((request) => (
                    <div key={request.id} className="flex items-center justify-between text-[13px]">
                      <span className="text-muted">
                        {request.days_requested} day(s) · {request.reason || "No reason"}
                      </span>
                      <Badge
                        className={
                          request.status === "approved"
                            ? "bg-emerald-100 text-emerald-800"
                            : request.status === "rejected"
                              ? "bg-red-100 text-danger"
                              : "bg-amber-100 text-amber-800"
                        }
                      >
                        {request.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              ) : null}
            </Card>
          </div>

          <Card className="space-y-3 p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-lg font-medium text-ink">Handbook &amp; Policies</h2>
              <Link href="/portal/onboarding" className="text-xs font-medium text-brand hover:underline">
                Open onboarding
              </Link>
            </div>
            {policies.length === 0 ? (
              <p className="text-sm text-muted">
                No handbook or policies assigned to you yet.
              </p>
            ) : (
              <>
                <p className="text-[13px] text-muted">
                  {pendingPolicies.length > 0
                    ? `${pendingPolicies.length} pending acknowledgement`
                    : "All assigned handbook/policies acknowledged. Thank you."}
                </p>
                <div className="divide-y divide-line rounded-lg border border-line">
                  {policies.slice(0, 6).map((p) => (
                    <div
                      key={p.id}
                      className="flex items-center justify-between gap-2 p-3 text-sm"
                    >
                      <Link
                        href="/portal/onboarding"
                        className="min-w-0 flex-1 truncate text-ink hover:underline"
                      >
                        {p.title}{" "}
                        <Badge className="bg-canvas text-muted">
                          {p.kind === "handbook" ? "Handbook" : "Policy"}
                        </Badge>
                      </Link>
                      <div className="flex items-center gap-2">
                        <Badge
                          className={
                            p.status === "acknowledged"
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-amber-100 text-amber-800"
                          }
                        >
                          {p.status}
                        </Badge>
                        <Button
                          type="button"
                          size="compact"
                          variant="secondary"
                          onClick={() => void downloadPolicy(p)}
                        >
                          Download
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </Card>

          <Card className="space-y-3 p-5">
            <h2 className="font-display text-lg font-medium text-ink">
              Notices ({data.notifications.length})
            </h2>
            {data.notifications.length === 0 ? (
              <p className="text-sm text-muted">No notices yet.</p>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line">
                {data.notifications.slice(0, 5).map((notice) => (
                  <div key={notice.id} className="p-3 text-sm">
                    <div className="font-medium text-ink">{notice.title}</div>
                    <div className="text-xs text-muted">{notice.message}</div>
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
