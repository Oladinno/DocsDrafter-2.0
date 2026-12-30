"use client";

import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, Plus } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";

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
  return (
    <RequireAuth>
      <AppShell>
        <LeaveWorkspace />
      </AppShell>
    </RequireAuth>
  );
}

function LeaveWorkspace() {
  const { user } = useAuth();
  const role = user?.role ?? "";
  const isHr = role === "company_admin" || role === "hr_admin";
  const canApprove = isHr || role === "manager";

  const [types, setTypes] = React.useState<LeaveType[]>([]);
  const [balances, setBalances] = React.useState<LeaveBalance[]>([]);
  const [requests, setRequests] = React.useState<LeaveRequest[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [view, setView] = React.useState<"list" | "calendar">("list");

  // Request modal
  const [showRequestModal, setShowRequestModal] = React.useState(false);
  const [reqTypeId, setReqTypeId] = React.useState("");
  const [reqStart, setReqStart] = React.useState("");
  const [reqEnd, setReqEnd] = React.useState("");
  const [reqReason, setReqReason] = React.useState("");
  const [dateError, setDateError] = React.useState<string | null>(null);
  const [submittingReq, setSubmittingReq] = React.useState(false);

  // Leave type modal (HR)
  const [showTypeModal, setShowTypeModal] = React.useState(false);
  const [typeName, setTypeName] = React.useState("");
  const [typeCode, setTypeCode] = React.useState("");
  const [typeDays, setTypeDays] = React.useState("15");
  const [typePaid, setTypePaid] = React.useState(true);
  const [submittingType, setSubmittingType] = React.useState(false);

  // Reject modal
  const [rejectTarget, setRejectTarget] = React.useState<LeaveRequest | null>(null);
  const [rejectReason, setRejectReason] = React.useState("");
  const [submittingReject, setSubmittingReject] = React.useState(false);

  // Calendar month
  const [calMonth, setCalMonth] = React.useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [tData, bData, rData] = await Promise.all([
        apiGet<LeaveType[]>("/api/leave/types"),
        apiGet<LeaveBalance[]>("/api/leave/balances"),
        apiGet<LeaveRequest[]>("/api/leave/requests"),
      ]);
      setTypes(tData);
      setBalances(bData);
      setRequests(rData);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load leave data");
    } finally {
      setLoading(false);
    }
  }, []);

  // Default the request type once the list arrives, without refetching.
  const effectiveReqTypeId = reqTypeId || types[0]?.id || "";

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleSubmitRequest(e: React.FormEvent) {
    e.preventDefault();
    setDateError(null);
    if (!reqStart || !reqEnd) {
      setDateError("Pick a start and an end date.");
      return;
    }
    if (reqEnd < reqStart) {
      setDateError("The end date must be on or after the start date.");
      return;
    }
    setSubmittingReq(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/leave/requests", {
        leave_type_id: effectiveReqTypeId,
        start_date: new Date(`${reqStart}T00:00:00Z`).toISOString(),
        end_date: new Date(`${reqEnd}T23:59:59Z`).toISOString(),
        reason: reqReason.trim(),
      });
      setShowRequestModal(false);
      setReqStart("");
      setReqEnd("");
      setReqReason("");
      setNotice("Leave request submitted.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit leave request");
    } finally {
      setSubmittingReq(false);
    }
  }

  async function handleCreateType(e: React.FormEvent) {
    e.preventDefault();
    setSubmittingType(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/leave/types", {
        name: typeName.trim(),
        code: typeCode.trim().toUpperCase(),
        default_days: Number(typeDays) || 15,
        is_paid: typePaid,
      });
      setShowTypeModal(false);
      setTypeName("");
      setTypeCode("");
      setTypeDays("15");
      setTypePaid(true);
      setNotice("Leave type created.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create leave type");
    } finally {
      setSubmittingType(false);
    }
  }

  async function approveRequest(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/leave/requests/${id}/approve`);
      setNotice("Leave request approved.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not approve leave request");
    }
  }

  async function cancelRequest(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/leave/requests/${id}/cancel`);
      setNotice("Leave request cancelled.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not cancel leave request");
    }
  }

  async function confirmReject(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setSubmittingReject(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/leave/requests/${rejectTarget.id}/reject`, {
        reason: rejectReason.trim(),
      });
      setRejectTarget(null);
      setRejectReason("");
      setNotice("Leave request rejected.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not reject leave request");
    } finally {
      setSubmittingReject(false);
    }
  }

  const typeMap = React.useMemo(() => {
    const map = new Map<string, LeaveType>();
    for (const t of types) map.set(t.id, t);
    return map;
  }, [types]);

  const calendarDays = React.useMemo(() => {
    const year = calMonth.getFullYear();
    const month = calMonth.getMonth();
    const firstDay = new Date(year, month, 1).getDay();
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const cells: Array<{ day: number | null; dateStr: string }> = [];
    for (let i = 0; i < firstDay; i++) cells.push({ day: null, dateStr: "" });
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(month + 1).padStart(2, "0");
      const dd = String(d).padStart(2, "0");
      cells.push({ day: d, dateStr: `${year}-${mm}-${dd}` });
    }
    return cells;
  }, [calMonth]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-semibold text-ink">Leave Management</h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Leave types, employee balances, approval requests, and absence calendar.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-line bg-white p-0.5 shadow-l1">
            <button
              type="button"
              onClick={() => setView("list")}
              aria-pressed={view === "list"}
              className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                view === "list" ? "bg-lavender text-brand" : "text-muted hover:text-ink"
              }`}
            >
              List
            </button>
            <button
              type="button"
              onClick={() => setView("calendar")}
              aria-pressed={view === "calendar"}
              className={`inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-xs font-medium ${
                view === "calendar" ? "bg-lavender text-brand" : "text-muted hover:text-ink"
              }`}
            >
              <CalendarIcon size={13} /> Calendar
            </button>
          </div>
          {isHr ? (
            <Button variant="secondary" onClick={() => setShowTypeModal(true)}>
              <Plus size={14} /> New leave type
            </Button>
          ) : null}
          <Button variant="primary" onClick={() => setShowRequestModal(true)}>
            <Plus size={14} /> Request leave
          </Button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : view === "calendar" ? (
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-[16px] font-semibold text-ink">
              {calMonth.toLocaleString("default", { month: "long", year: "numeric" })}
            </h2>
            <div className="flex gap-1">
              <Button
                variant="secondary"
                size="compact"
                aria-label="Previous month"
                onClick={() =>
                  setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))
                }
              >
                <ChevronLeft size={14} />
              </Button>
              <Button
                variant="secondary"
                size="compact"
                aria-label="Next month"
                onClick={() =>
                  setCalMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))
                }
              >
                <ChevronRight size={14} />
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-medium uppercase text-subtle">
            {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
              <div key={d} className="py-1">
                {d}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1">
            {calendarDays.map((cell, idx) => {
              if (!cell.day) return <div key={idx} className="h-20 rounded bg-canvas/50" />;
              const dayReqs = requests.filter((r) => {
                if (r.status === "rejected") return false;
                const s = r.start_date.slice(0, 10);
                const e = r.end_date.slice(0, 10);
                return cell.dateStr >= s && cell.dateStr <= e;
              });
              return (
                <div
                  key={cell.dateStr}
                  className="h-20 overflow-y-auto rounded border border-line bg-white p-1.5 text-left"
                >
                  <div className="text-[11px] font-medium text-muted">{cell.day}</div>
                  <div className="mt-1 space-y-0.5">
                    {dayReqs.map((r) => (
                      <div
                        key={r.id}
                        className={`truncate rounded px-1 py-0.5 text-[10px] font-medium ${
                          r.status === "approved"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800"
                        }`}
                      >
                        {typeMap.get(r.leave_type_id)?.code || "LEAVE"} ({r.status})
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      ) : (
        <>
          <section className="space-y-2">
            <h2 className="font-display text-[16px] font-semibold text-ink">
              Leave Types ({types.length})
            </h2>
            {types.length === 0 ? (
              <EmptyState
                title="No leave types configured"
                description="HR administrators can create leave types such as Annual or Sick Leave."
              />
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {types.map((t) => (
                  <Card key={t.id} className="p-4 text-sm">
                    <div className="font-display font-medium text-ink">{t.name}</div>
                    <div className="mt-0.5 text-xs text-muted">
                      {t.code} · {t.default_days} days/year · {t.is_paid ? "Paid" : "Unpaid"}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-[16px] font-semibold text-ink">
              Leave Balances ({balances.length})
            </h2>
            {balances.length === 0 ? (
              <Card className="p-4 text-sm text-muted">No leave balances recorded yet.</Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {balances.map((b) => (
                  <Card key={b.id} className="p-4 text-sm">
                    <div className="font-display font-medium text-ink">
                      {typeMap.get(b.leave_type_id)?.name || "Leave"} · {b.year}
                    </div>
                    <div className="mt-1 text-xs text-muted">
                      Available: <strong className="text-ink">{b.available_days}</strong> · Used:{" "}
                      {b.used_days} · Pending: {b.pending_days}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-2">
            <h2 className="font-display text-[16px] font-semibold text-ink">
              Leave Requests ({requests.length})
            </h2>
            {requests.length === 0 ? (
              <EmptyState
                title="No leave requests"
                description="Submitted leave requests will appear here."
              />
            ) : (
              <Card className="divide-y divide-line">
                {requests.map((r) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center justify-between gap-3 p-4 text-sm"
                  >
                    <div>
                      <div className="flex items-center gap-2 font-medium text-ink">
                        <span>
                          {typeMap.get(r.leave_type_id)?.name || "Leave"} · {r.days_requested} day(s)
                        </span>
                        <Badge
                          className={
                            r.status === "approved"
                              ? "bg-emerald-100 text-emerald-800"
                              : r.status === "rejected"
                                ? "bg-red-100 text-danger"
                                : "bg-amber-100 text-amber-800"
                          }
                        >
                          {r.status}
                        </Badge>
                      </div>
                      <div className="mt-0.5 text-xs text-muted">
                        {r.start_date.slice(0, 10)} to {r.end_date.slice(0, 10)} ·{" "}
                        {r.reason || "No reason provided"}
                      </div>
                      {r.status === "rejected" && r.rejection_reason ? (
                        <div className="mt-1 text-xs text-danger">
                          Rejection reason: {r.rejection_reason}
                        </div>
                      ) : null}
                    </div>
                    {canApprove && r.status === "pending" ? (
                      <div className="flex gap-2">
                        <Button size="compact" onClick={() => void approveRequest(r.id)}>
                          Approve
                        </Button>
                        <Button
                          size="compact"
                          variant="danger"
                          onClick={() => {
                            setRejectTarget(r);
                            setRejectReason("");
                          }}
                        >
                          Reject
                        </Button>
                      </div>
                    ) : !canApprove && r.status === "pending" ? (
                      <Button
                        size="compact"
                        variant="secondary"
                        onClick={() => void cancelRequest(r.id)}
                      >
                        Cancel request
                      </Button>
                    ) : null}
                  </div>
                ))}
              </Card>
            )}
          </section>
        </>
      )}

      <Dialog
        open={showRequestModal}
        onClose={() => setShowRequestModal(false)}
        title="Request Leave"
        description="Submitted requests need approval before they are booked."
      >
        <form onSubmit={handleSubmitRequest} className="space-y-3">
          <Field label="Leave type">
            <select
              required
              value={reqTypeId}
              onChange={(e) => setReqTypeId(e.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
            >
              <option value="">Select a leave type…</option>
              {types.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.code})
                </option>
              ))}
            </select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start date">
              <Input
                type="date"
                required
                value={reqStart}
                onChange={(e) => setReqStart(e.target.value)}
              />
            </Field>
            <Field label="End date">
              <Input
                type="date"
                required
                value={reqEnd}
                min={reqStart || undefined}
                onChange={(e) => setReqEnd(e.target.value)}
              />
            </Field>
          </div>
          {dateError ? (
            <p role="alert" className="text-[12.5px] text-danger">
              {dateError}
            </p>
          ) : null}
          <Field label="Reason" hint="optional">
            <Input
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="Optional reason for leave"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowRequestModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingReq || types.length === 0}>
              {submittingReq ? "Submitting…" : "Submit request"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog open={showTypeModal} onClose={() => setShowTypeModal(false)} title="New Leave Type">
        <form onSubmit={handleCreateType} className="space-y-3">
          <Field label="Name">
            <Input
              required
              autoFocus
              value={typeName}
              onChange={(e) => setTypeName(e.target.value)}
              placeholder="e.g. Annual Leave"
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code">
              <Input
                required
                value={typeCode}
                onChange={(e) => setTypeCode(e.target.value)}
                placeholder="ANNUAL"
              />
            </Field>
            <Field label="Default days/year">
              <Input
                type="number"
                min={0}
                max={365}
                required
                value={typeDays}
                onChange={(e) => setTypeDays(e.target.value)}
              />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-[13px] text-ink">
            <input
              type="checkbox"
              checked={typePaid}
              onChange={(e) => setTypePaid(e.target.checked)}
            />
            Paid leave
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowTypeModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submittingType}>
              {submittingType ? "Creating…" : "Create type"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Leave Request"
        description={rejectTarget ? `Reason for ${rejectTarget.days_requested} day(s)?` : undefined}
      >
        <form onSubmit={confirmReject} className="space-y-3">
          <Field label="Rejection reason">
            <Input
              required
              autoFocus
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="Provide a reason for the employee"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={submittingReject}>
              {submittingReject ? "Rejecting…" : "Confirm rejection"}
            </Button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}