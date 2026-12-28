"use client";

import { Plus, Upload } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/input";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";

interface OnboardingTask {
  id: string;
  title: string;
  description: string;
  assignee_role: string;
  status: string;
  requires_document: boolean;
  review_status: string;
  document_file_id?: string | null;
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
  const [uploadingTaskId, setUploadingTaskId] = React.useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = React.useState<{ email: string; token: string } | null>(null);
  const [copiedInvite, setCopiedInvite] = React.useState(false);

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

  async function toggleTask(taskId: string, nextStatus: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${taskId}`, { status: nextStatus });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update task");
    }
  }

  async function uploadTaskDocument(taskId: string, file: File | undefined) {
    if (!file) return;
    setUploadingTaskId(taskId);
    setError(null);
    setNotice(null);
    try {
      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken: csrf } = (await csrfRes.json()) as { csrfToken: string };
      const fd = new FormData();
      fd.append("file", file);
      fd.append("category", "onboarding");
      const res = await fetch("/api/repository/files/upload", {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrf },
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: "Upload failed" }));
        throw new Error(body.detail || "Upload failed");
      }
      const uploaded = (await res.json()) as { id: string };
      await apiPatch(`/api/onboarding/tasks/${taskId}`, {
        document_file_id: uploaded.id,
        status: "completed",
      });
      setNotice("Document uploaded and task marked completed.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload document");
    } finally {
      setUploadingTaskId(null);
    }
  }

  async function sendInvite(employeeId: string, email: string | null) {
    setError(null);
    setNotice(null);
    try {
      const res = await apiPost<{ token: string }>("/api/onboarding/invitations", {
        employee_id: employeeId,
      });
      setInviteInfo({ email: email || employeeId, token: res.token });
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
                    {c.completion_percentage}% ({c.completed_tasks}/{c.total_tasks})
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

              <div className="divide-y divide-line rounded-lg border border-line">
                {c.tasks.map((t) => {
                  const hrOnly = t.assignee_role === "hr" && !isHr;
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                    >
                      <div>
                        <div className="font-medium text-ink">{t.title}</div>
                        <div className="text-xs text-muted">
                          {t.description} · Role: {t.assignee_role}
                          {t.requires_document ? " · Document required" : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {t.requires_document ? (
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas">
                            <Upload size={12} />
                            {uploadingTaskId === t.id
                              ? "Uploading…"
                              : t.document_file_id
                                ? "Replace doc"
                                : "Upload doc"}
                            <input
                              type="file"
                              className="hidden"
                              disabled={uploadingTaskId === t.id || hrOnly}
                              onChange={(e) => void uploadTaskDocument(t.id, e.target.files?.[0])}
                            />
                          </label>
                        ) : null}
                        <Button
                          size="compact"
                          variant={t.status === "completed" ? "secondary" : "primary"}
                          disabled={hrOnly}
                          title={hrOnly ? "Assigned exclusively to HR" : undefined}
                          onClick={() =>
                            void toggleTask(
                              t.id,
                              t.status === "completed" ? "pending" : "completed",
                            )
                          }
                        >
                          {t.status}
                        </Button>
                      </div>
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
                  ? `${window.location.origin}/activate?token=${inviteInfo.token}`
                  : `/activate?token=${inviteInfo.token}`}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  const url = `${window.location.origin}/activate?token=${inviteInfo.token}`;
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
