"use client";

import { Plus } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface TaskSlot {
  key: string;
  label: string;
  uploaded: boolean;
  file_id: string | null;
  title: string | null;
  acknowledged: boolean;
}

interface TaskFile {
  id: string;
  slot: string;
  file_id: string | null;
  title: string | null;
  acknowledged: boolean;
}

interface OnboardingTask {
  id: string;
  title: string;
  description: string;
  assignee_role: string;
  status: string;
  requires_document: boolean;
  review_status: string;
  review_notes?: string;
  document_file_id?: string | null;
  task_type?: string;
  uploader?: string;
  employee_acknowledges?: boolean;
  slots?: TaskSlot[];
  files?: TaskFile[];
  employee_nin?: string | null;
  guarantor_nin?: string | null;
  profile_data?: Record<string, string>;
  acknowledged_at?: string | null;
}

interface OnboardingChecklist {
  id: string;
  employee_id: string;
  employee_name: string | null;
  employee_email: string | null;
  status: string;
  completion_percentage: number;
  total_tasks: number;
  completed_tasks: number;
  tasks: OnboardingTask[];
}

interface EmployeeOption {
  id: string;
  firstName?: string;
  lastName?: string;
  first_name?: string;
  last_name?: string;
  email: string;
}

export default function OnboardingPage() {
  return (
    <RequireAuth>
      <AppShell>
        <OnboardingWorkspace />
      </AppShell>
    </RequireAuth>
  );
}

function OnboardingWorkspace() {
  const { user } = useAuth();
  const role = user?.role ?? "";
  const isHr = role === "company_admin" || role === "hr_admin";

  const [checklists, setChecklists] = React.useState<OnboardingChecklist[]>([]);
  const [employees, setEmployees] = React.useState<EmployeeOption[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  // Start onboarding modal
  const [showStartModal, setShowStartModal] = React.useState(false);
  const [selectedEmpId, setSelectedEmpId] = React.useState("");
  const [starting, setStarting] = React.useState(false);
  const [inviteInfo, setInviteInfo] = React.useState<{ email: string; token: string } | null>(null);
  const [copiedInvite, setCopiedInvite] = React.useState(false);
  const [rejectTarget, setRejectTarget] = React.useState<OnboardingTask | null>(null);
  const [rejectNotes, setRejectNotes] = React.useState("");
  const [reviewingTaskId, setReviewingTaskId] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<OnboardingChecklist[]>("/api/onboarding");
      setChecklists(data);
      if (isHr) {
        const empsRes = await apiGet<EmployeeOption[] | { items?: EmployeeOption[] }>("/api/employees").catch(
          () => [],
        );
        const emps = Array.isArray(empsRes) ? empsRes : (empsRes?.items ?? []);
        setEmployees(emps);
        if (emps.length > 0) {
          setSelectedEmpId((prev) => prev || emps[0].id);
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading onboarding");
    } finally {
      setLoading(false);
    }
  }, [isHr]);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function handleStartOnboarding(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedEmpId) return;
    setStarting(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/onboarding/start", { employee_id: selectedEmpId });
      setShowStartModal(false);
      setNotice("Onboarding checklist started.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not start onboarding");
    } finally {
      setStarting(false);
    }
  }

  async function reviewTask(taskId: string, reviewStatus: "approved" | "rejected", notes = "") {
    setReviewingTaskId(taskId);
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${taskId}`, {
        review_status: reviewStatus,
        review_notes: notes,
      });
      setNotice(
        reviewStatus === "approved"
          ? "Task approved. Progress updated."
          : "Task rejected. The employee can resubmit it.",
      );
      setRejectTarget(null);
      setRejectNotes("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not review task");
    } finally {
      setReviewingTaskId(null);
    }
  }

  async function completeHrTask(taskId: string) {
    setReviewingTaskId(taskId);
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${taskId}`, { status: "approved" });
      setNotice("HR task marked complete. Progress updated.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update task");
    } finally {
      setReviewingTaskId(null);
    }
  }

  async function submitHrTask(taskId: string) {
    setReviewingTaskId(taskId);
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${taskId}`, { status: "submitted" });
      setNotice("Task sent to the employee for acknowledgement.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not submit task");
    } finally {
      setReviewingTaskId(null);
    }
  }

  async function uploadHrSlot(taskId: string, slot: string, file: File | undefined) {
    if (!file) return;
    setReviewingTaskId(taskId);
    setError(null);
    setNotice(null);
    try {
      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken: csrf } = (await csrfRes.json()) as { csrfToken: string };
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/onboarding/tasks/${taskId}/files/${slot}`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrf },
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: "Upload failed" }));
        throw new Error(body.detail || "Upload failed");
      }
      setNotice("Document uploaded.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload document");
    } finally {
      setReviewingTaskId(null);
    }
  }

  async function sendInvite(employeeId: string, email: string | null) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiPost<{ activation_token: string }>("/api/onboarding/invitations", {
        employee_id: employeeId,
      });
      setInviteInfo({ email: email || employeeId, token: res.activation_token });
      setCopiedInvite(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create activation invite");
    }
  }

  async function completeChecklist(checklistId: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/onboarding/${checklistId}/complete`);
      setNotice("Onboarding checklist marked completed.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not complete checklist");
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-[22px] font-semibold text-ink">Employee Onboarding</h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Track new-hire checklists, task completion, document uploads, and activation.
          </p>
        </div>
        {isHr ? (
          <Button variant="primary" onClick={() => setShowStartModal(true)}>
            <Plus size={14} /> Start onboarding
          </Button>
        ) : null}
      </div>

      {error ? (
        <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {notice}
        </p>
      ) : null}

      {loading ? (
        <div className="flex justify-center py-12">
          <Spinner />
        </div>
      ) : checklists.length === 0 ? (
        <EmptyState
          title="No onboarding checklists found"
          description="Convert a hired candidate or start onboarding for an employee."
          action={
            isHr ? (
              <Button variant="primary" onClick={() => setShowStartModal(true)}>
                <Plus size={14} /> Start onboarding
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {checklists.map((c) => (
            <Card key={c.id} className="space-y-4 p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-medium text-ink">
                    {c.employee_name || c.employee_id}
                  </h2>
                  <p className="text-xs text-muted">{c.employee_email}</p>
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-sm font-medium text-ink">
                    {c.completion_percentage}% ({c.completed_tasks}/{c.total_tasks} approved)
                  </span>
                  <Badge
                    className={
                      c.status === "completed"
                        ? "bg-emerald-100 text-emerald-800"
                        : "bg-canvas text-muted"
                    }
                  >
                    {c.status.replace("_", " ")}
                  </Badge>
                  {isHr ? (
                    <Button
                      size="compact"
                      variant="secondary"
                      onClick={() => void sendInvite(c.employee_id, c.employee_email)}
                    >
                      Send invite
                    </Button>
                  ) : null}
                  {isHr && c.status !== "completed" ? (
                    <Button size="compact" onClick={() => void completeChecklist(c.id)}>
                      Mark Completed
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="h-2 w-full overflow-hidden rounded-full bg-canvas">
                <div
                  className="h-full rounded-full bg-brand transition-all"
                  style={{ width: `${c.completion_percentage}%` }}
                />
              </div>

              <div className="divide-y divide-line rounded-lg border border-line">
                {c.tasks.map((t) => {
                  const key = t.status === "completed" ? "approved" : t.status;
                  const busy = reviewingTaskId === t.id;
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-medium text-ink">{t.title}</span>
                          <Badge
                            className={
                              key === "approved"
                                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                                : key === "submitted"
                                  ? "border-sky-200 bg-sky-50 text-sky-800"
                                  : key === "rejected"
                                    ? "border-red-200 bg-red-50 text-danger"
                                    : key === "in_progress"
                                      ? "border-amber-200 bg-amber-50 text-amber-800"
                                      : "border-line bg-canvas text-muted"
                            }
                          >
                            {key.replace("_", " ")}
                          </Badge>
                        </div>
                        <div className="text-xs text-muted">
                          {t.description} · Assigned to: {t.assignee_role === "hr" ? "HR" : "Employee"}
                          {t.requires_document ? " · Document required" : ""}
                          {t.document_file_id ? " · Document uploaded" : ""}
                        </div>
                        {t.review_notes ? (
                          <div className="mt-1 text-xs text-muted">
                            {key === "rejected" ? "Rejection note: " : "Review note: "}
                            {t.review_notes}
                          </div>
                        ) : null}
                        {(t.slots ?? []).length > 0 ? (
                          <div className="mt-2 flex flex-wrap gap-2 text-[11.5px]">
                            {(t.slots ?? []).map((s) => (
                              <span
                                key={s.key}
                                className={
                                  s.uploaded
                                    ? "rounded border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-emerald-800"
                                    : "rounded border border-line bg-canvas px-2 py-0.5 text-muted"
                                }
                              >
                                {s.label}: {s.uploaded ? "uploaded" : "missing"}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        {t.task_type === "government_id" && (t.employee_nin || t.guarantor_nin) ? (
                          <div className="mt-1 text-xs text-muted">
                            Employee NIN: {t.employee_nin || "—"} · Guarantor NIN: {t.guarantor_nin || "—"}
                          </div>
                        ) : null}
                        {t.task_type === "personal_profile" && t.profile_data && Object.keys(t.profile_data).length > 0 ? (
                          <div className="mt-1 text-xs text-muted">
                            Phone: {t.profile_data.phone || "—"} · Address: {t.profile_data.address || "—"} · Emergency: {t.profile_data.emergency_contact_name || "—"} ({t.profile_data.emergency_contact_relationship || "—"}, {t.profile_data.emergency_contact_phone || "—"})
                          </div>
                        ) : null}
                      </div>
                      {isHr ? (
                        <div className="flex flex-wrap items-center gap-2">
                          {t.uploader === "hr" && (t.slots ?? []).length > 0 && key !== "approved" ? (
                            <>
                              {(t.slots ?? []).map((s) => (
                                <label
                                  key={s.key}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                                >
                                  {busy ? "Uploading…" : `${s.uploaded ? "Replace" : "Upload"} ${s.label}`}
                                  <input
                                    type="file"
                                    className="hidden"
                                    disabled={busy}
                                    onChange={(e) => {
                                      void uploadHrSlot(t.id, s.key, e.target.files?.[0]);
                                      e.target.value = "";
                                    }}
                                  />
                                </label>
                              ))}
                              {key !== "submitted" ? (
                                <Button
                                  size="compact"
                                  variant="primary"
                                  disabled={
                                    busy ||
                                    (t.task_type === "company_profile"
                                      ? !(t.slots ?? []).some((s) => s.key === "company_profile" && s.uploaded)
                                      : !(t.slots ?? []).some((s) => s.uploaded))
                                  }
                                  onClick={() => void submitHrTask(t.id)}
                                >
                                  {busy ? "Saving…" : "Submit for acknowledgement"}
                                </Button>
                              ) : null}
                            </>
                          ) : null}
                          {key === "submitted" && t.uploader === "hr" && (t.slots ?? []).length > 0 ? (
                            <span className="text-xs font-medium text-sky-700">Awaiting employee acknowledgement</span>
                          ) : null}
                          {t.assignee_role === "hr" && (t.slots ?? []).length === 0 && key !== "approved" ? (
                            <Button
                              size="compact"
                              variant="primary"
                              disabled={busy}
                              onClick={() => void completeHrTask(t.id)}
                            >
                              {busy ? "Saving…" : "Mark complete"}
                            </Button>
                          ) : null}
                          {t.assignee_role !== "hr" && key === "submitted" ? (
                            <>
                              <Button
                                size="compact"
                                variant="primary"
                                disabled={busy}
                                onClick={() => void reviewTask(t.id, "approved")}
                              >
                                {busy ? "Saving…" : "Approve"}
                              </Button>
                              <Button
                                size="compact"
                                variant="danger"
                                disabled={busy}
                                onClick={() => {
                                  setRejectTarget(t);
                                  setRejectNotes("");
                                }}
                              >
                                Reject
                              </Button>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={showStartModal}
        onClose={() => setShowStartModal(false)}
        title="Start Employee Onboarding"
      >
        <form onSubmit={handleStartOnboarding} className="space-y-3">
          <Field label="Employee">
            <select
              required
              value={selectedEmpId}
              onChange={(e) => setSelectedEmpId(e.target.value)}
              className="focus-ring h-9 w-full rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
            >
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {(emp.firstName ?? emp.first_name ?? "")} {(emp.lastName ?? emp.last_name ?? "")} ({emp.email})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShowStartModal(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={starting || employees.length === 0}>
              {starting ? "Starting…" : "Start onboarding"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(rejectTarget)}
        onClose={() => setRejectTarget(null)}
        title="Reject Onboarding Task"
        description={rejectTarget ? `Tell the employee why "${rejectTarget.title}" was rejected.` : undefined}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!rejectTarget) return;
            void reviewTask(rejectTarget.id, "rejected", rejectNotes.trim());
          }}
          className="space-y-3"
        >
          <Field label="Rejection note" hint="optional">
            <Textarea
              rows={3}
              value={rejectNotes}
              onChange={(e) => setRejectNotes(e.target.value)}
              placeholder="Explain what the employee needs to fix"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRejectTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger" disabled={reviewingTaskId === rejectTarget?.id}>
              {reviewingTaskId === rejectTarget?.id ? "Rejecting…" : "Reject task"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(inviteInfo)}
        onClose={() => setInviteInfo(null)}
        title="Employee Activation Invite"
        description="Share this activation link with the employee so they can set their password and sign in."
      >
        {inviteInfo ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-canvas p-3 text-[12.5px] break-all">
              <div className="text-muted">Employee: {inviteInfo.email}</div>
              <div className="mt-1 font-mono text-ink">
                {typeof window !== "undefined"
                  ? `${window.location.origin}/portal/activate?token=${inviteInfo.token}`
                  : `/portal/activate?token=${inviteInfo.token}`}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const url = `${window.location.origin}/portal/activate?token=${inviteInfo.token}`;
                  void navigator.clipboard.writeText(url);
                  setCopiedInvite(true);
                }}
              >
                {copiedInvite ? "Copied!" : "Copy invite link"}
              </Button>
              <Button type="button" variant="primary" onClick={() => setInviteInfo(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </div>
  );
}
