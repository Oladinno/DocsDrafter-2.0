"use client";

import { BookOpen, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field } from "@/components/ui/input";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";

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
  policy_assignment_id?: string | null;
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

interface PolicyAssignment {
  id: string;
  employee_id: string;
  employee_name: string | null;
  template_id: string | null;
  uploaded_file_id: string | null;
  kind: string;
  title: string;
  category: string;
  template_version: number | null;
  file_version: number | null;
  status: string;
  assigned_at: string;
  acknowledged_at: string | null;
}

interface PolicyTemplateOption {
  id: string;
  name: string;
  category: string;
  isBuiltin?: boolean;
  is_builtin?: boolean;
}

interface PolicyDefault {
  id: string;
  template_id: string | null;
  uploaded_file_id: string | null;
  kind: string;
  title: string;
}

interface HandbookFileOption {
  id: string;
  title: string;
  original_filename?: string;
}

interface PolicyDetail extends PolicyAssignment {
  content?: { type?: string; content?: unknown[] };
  plain_text?: string;
  file?: { id: string; title: string; download_path: string } | null;
}

/** Flatten a ProseMirror-ish node tree to text. */
function nodeText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { text?: string; content?: unknown[] };
  if (typeof n.text === "string") return n.text;
  return (n.content ?? []).map(nodeText).join("");
}

function PolicyContent({ content }: { content: PolicyDetail["content"] }) {
  const blocks = Array.isArray(content?.content) ? content!.content : [];
  if (blocks.length === 0) {
    return <p className="text-sm text-muted">No readable content in this document.</p>;
  }
  return (
    <div className="space-y-3 text-sm leading-relaxed">
      {blocks.map((block, i) => {
        const b = block as {
          type?: string;
          attrs?: { level?: number };
          content?: unknown[];
        };
        const text = nodeText(b).trim();
        if (!text) return null;
        if (b.type === "heading") {
          const level = b.attrs?.level ?? 2;
          const cls =
            level <= 1
              ? "font-display text-lg font-semibold text-ink pt-1"
              : "font-display text-[15px] font-semibold text-ink pt-2";
          return (
            <h3 key={i} className={cls}>
              {text}
            </h3>
          );
        }
        if (b.type === "bulletList" || b.type === "orderedList") {
          const items = (b.content ?? []) as unknown[];
          return (
            <ul key={i} className="list-disc space-y-1 pl-5 text-muted">
              {items.map((item, j) => (
                <li key={j}>{nodeText(item).trim()}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="text-muted">
            {text}
          </p>
        );
      })}
    </div>
  );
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

  // Handbook & policies (E3)
  const [policies, setPolicies] = React.useState<PolicyAssignment[]>([]);
  const [templates, setTemplates] = React.useState<PolicyTemplateOption[]>([]);
  const [handbookFiles, setHandbookFiles] = React.useState<HandbookFileOption[]>([]);
  const [policyDefaults, setPolicyDefaults] = React.useState<PolicyDefault[]>([]);
  const [policyEmpId, setPolicyEmpId] = React.useState("");
  const [assignTemplateId, setAssignTemplateId] = React.useState("");
  const [assignKind, setAssignKind] = React.useState("policy");
  const [defaultTemplateId, setDefaultTemplateId] = React.useState("");
  const [defaultKind, setDefaultKind] = React.useState("policy");
  const [readingPolicy, setReadingPolicy] = React.useState<PolicyDetail | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [rejectingTaskId, setRejectingTaskId] = React.useState<string | null>(null);
  const [rejectNote, setRejectNote] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGet<OnboardingChecklist[]>("/api/onboarding");
      setChecklists(data);
      // Policies are visible to HR (all) and employees (own only, server-scoped).
      const pol = await apiGet<PolicyAssignment[]>("/api/onboarding/policies").catch(() => []);
      setPolicies(Array.isArray(pol) ? pol : []);
      if (isHr) {
        const [tpls, defs, files] = await Promise.all([
          apiGet<PolicyTemplateOption[]>("/api/templates").catch(() => []),
          apiGet<PolicyDefault[]>("/api/onboarding/policies/defaults").catch(() => []),
          apiGet<{ items?: HandbookFileOption[] }>(
            "/api/repository/files?category_slug=handbook&limit=50",
          ).catch(() => ({ items: [] })),
        ]);
        setTemplates(Array.isArray(tpls) ? tpls : []);
        setPolicyDefaults(Array.isArray(defs) ? defs : []);
        setHandbookFiles(files?.items ?? []);
        setAssignTemplateId((prev) => prev || (Array.isArray(tpls) ? tpls[0]?.id ?? "" : ""));
        setDefaultTemplateId((prev) => prev || (Array.isArray(tpls) ? tpls[0]?.id ?? "" : ""));
        const empsRes = await apiGet<EmployeeOption[] | { items?: EmployeeOption[] }>("/api/employees").catch(
          () => [],
        );
        const emps = Array.isArray(empsRes) ? empsRes : (empsRes?.items ?? []);
        setEmployees(emps);
        if (emps.length > 0) {
          setSelectedEmpId((prev) => prev || emps[0].id);
          setPolicyEmpId((prev) => prev || emps[0].id);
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

  async function reviewTask(taskId: string, reviewStatus: "approved" | "rejected") {
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${taskId}`, {
        review_status: reviewStatus,
        review_notes: reviewStatus === "rejected" ? rejectNote.trim() : "",
      });
      setRejectingTaskId(null);
      setRejectNote("");
      setNotice(
        reviewStatus === "approved"
          ? "Document approved."
          : "Document rejected — the employee can resubmit.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save review");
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
      const res = await fetch(`/api/onboarding/tasks/${taskId}/document`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrf },
        body: fd,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: "Upload failed" }));
        throw new Error(body.detail || "Upload failed");
      }
      // Backend marks the task submitted + pending HR review on upload.
      setNotice("Document uploaded — awaiting HR review.");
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

  async function assignPolicy() {
    if (!policyEmpId || !assignTemplateId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/onboarding/policies", {
        employee_id: policyEmpId,
        template_id: assignTemplateId,
        kind: assignKind,
      });
      setNotice("Policy assigned. The employee has been notified.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign policy");
    } finally {
      setBusy(false);
    }
  }

  async function assignDefaults() {
    if (!policyEmpId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiPost<{ assigned: PolicyAssignment[] }>(
        "/api/onboarding/policies/assign-defaults",
        { employee_id: policyEmpId },
      );
      setNotice(
        `Assigned ${res.assigned?.length ?? 0} default handbook/polic${res.assigned?.length === 1 ? "y" : "ies"}.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not assign defaults");
    } finally {
      setBusy(false);
    }
  }

  async function uploadHandbookAndAssign(file: File | undefined) {
    if (!file || !policyEmpId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken: csrf } = (await csrfRes.json()) as { csrfToken: string };
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/onboarding/policies/handbook-file", {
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
      await apiPost("/api/onboarding/policies", {
        employee_id: policyEmpId,
        uploaded_file_id: uploaded.id,
        kind: "handbook",
      });
      setNotice("Handbook file uploaded and assigned.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload handbook");
    } finally {
      setBusy(false);
    }
  }

  async function addDefault() {
    if (!defaultTemplateId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/onboarding/policies/defaults", {
        template_id: defaultTemplateId,
        kind: defaultKind,
      });
      setNotice("Added to default policies for new hires.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not add default");
    } finally {
      setBusy(false);
    }
  }

  async function removeDefault(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiDelete(`/api/onboarding/policies/defaults/${id}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove default");
    }
  }

  async function acknowledgePolicy(id: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/onboarding/policies/${id}/acknowledge`);
      setNotice("Acknowledged. Thank you.");
      setReadingPolicy(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not acknowledge");
    }
  }

  async function openPolicy(id: string) {
    setError(null);
    try {
      const detail = await apiGet<PolicyDetail>(`/api/onboarding/policies/${id}`);
      setReadingPolicy(detail);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open policy");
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
                  const isPolicyTask = Boolean(t.policy_assignment_id);
                  const isDocTask = t.requires_document;
                  const awaitingReview =
                    isDocTask && t.status === "completed" && t.review_status === "pending";
                  const rejected =
                    isDocTask && t.review_status === "rejected";
                  const approved =
                    isDocTask && t.review_status === "approved";
                  return (
                    <div
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 font-medium text-ink">
                          <span>{t.title}</span>
                          {awaitingReview ? (
                            <Badge className="bg-amber-100 text-amber-800">Pending review</Badge>
                          ) : null}
                          {approved ? (
                            <Badge className="bg-emerald-100 text-emerald-800">Approved</Badge>
                          ) : null}
                          {rejected ? (
                            <Badge className="bg-red-100 text-danger">Rejected — resubmit</Badge>
                          ) : null}
                        </div>
                        <div className="text-xs text-muted">
                          {t.description} · Role: {t.assignee_role}
                          {isDocTask ? " · Document required" : ""}
                          {isPolicyTask ? " · Acknowledge in Handbook & Policies below" : ""}
                        </div>
                        {t.review_notes ? (
                          <div className="mt-0.5 text-xs text-muted">
                            HR note: {t.review_notes}
                          </div>
                        ) : null}
                        {rejectingTaskId === t.id ? (
                          <div className="mt-2 flex flex-wrap items-center gap-2">
                            <input
                              value={rejectNote}
                              onChange={(e) => setRejectNote(e.target.value)}
                              placeholder="Reason for rejection (shown to the employee)"
                              className="focus-ring h-8 w-64 rounded-lg border border-line bg-white px-2.5 text-xs text-ink"
                            />
                            <Button size="compact" variant="primary" onClick={() => void reviewTask(t.id, "rejected")}>
                              Confirm rejection
                            </Button>
                            <Button
                              size="compact"
                              variant="ghost"
                              onClick={() => {
                                setRejectingTaskId(null);
                                setRejectNote("");
                              }}
                            >
                              Cancel
                            </Button>
                          </div>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isDocTask && t.document_file_id ? (
                          <a
                            href={`/api/repository/files/${t.document_file_id}/download`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-xs font-medium text-brand hover:underline"
                          >
                            View doc
                          </a>
                        ) : null}
                        {isDocTask ? (
                          <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas">
                            <Upload size={12} />
                            {uploadingTaskId === t.id
                              ? "Uploading…"
                              : rejected
                                ? "Resubmit doc"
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
                        {isHr && isDocTask && t.status === "completed" && !approved ? (
                          <>
                            <Button size="compact" variant="primary" onClick={() => void reviewTask(t.id, "approved")}>
                              Approve
                            </Button>
                            <Button
                              size="compact"
                              variant="secondary"
                              onClick={() => {
                                setRejectingTaskId(t.id);
                                setRejectNote("");
                              }}
                            >
                              Reject
                            </Button>
                          </>
                        ) : null}
                        {!isDocTask && !isPolicyTask ? (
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
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Handbook & policies (E3) */}
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-2">
          <BookOpen size={16} className="text-brand" />
          <h2 className="font-display text-lg font-medium text-ink">Handbook &amp; Policies</h2>
        </div>

        {isHr ? (
          <>
            <div className="flex flex-wrap items-end gap-2">
              <Field label="Employee">
                <select
                  value={policyEmpId}
                  onChange={(e) => setPolicyEmpId(e.target.value)}
                  className="focus-ring h-9 rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                >
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {(emp.firstName ?? emp.first_name ?? "")} {(emp.lastName ?? emp.last_name ?? "")} ({emp.email})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Template">
                <select
                  value={assignTemplateId}
                  onChange={(e) => setAssignTemplateId(e.target.value)}
                  className="focus-ring h-9 max-w-[260px] rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                >
                  {templates.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.category})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Kind">
                <select
                  value={assignKind}
                  onChange={(e) => setAssignKind(e.target.value)}
                  className="focus-ring h-9 rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                >
                  <option value="policy">Policy</option>
                  <option value="handbook">Handbook</option>
                </select>
              </Field>
              <Button size="compact" variant="primary" disabled={busy || !policyEmpId || !assignTemplateId} onClick={() => void assignPolicy()}>
                Assign
              </Button>
              <Button size="compact" variant="secondary" disabled={busy || !policyEmpId} onClick={() => void assignDefaults()}>
                Assign defaults
              </Button>
              <label className="inline-flex h-9 cursor-pointer items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-xs font-medium text-ink hover:bg-canvas">
                <Upload size={14} /> Upload handbook file
                <input
                  type="file"
                  className="hidden"
                  disabled={busy || !policyEmpId}
                  onChange={(e) => void uploadHandbookAndAssign(e.target.files?.[0])}
                />
              </label>
            </div>

            <div className="space-y-2 rounded-lg border border-line p-3">
              <p className="text-xs font-medium text-ink">
                Default handbook/policies for new hires
                {handbookFiles.length > 0
                  ? ` · ${handbookFiles.length} uploaded handbook file(s) available in the repository (category: handbook)`
                  : ""}
              </p>
              {policyDefaults.length === 0 ? (
                <p className="text-xs text-muted">None configured yet — new hires will not be auto-assigned any.</p>
              ) : (
                <ul className="space-y-1.5">
                  {policyDefaults.map((d) => (
                    <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                      <span>
                        <span className="font-medium text-ink">{d.title || "(untitled)"}</span>{" "}
                        <Badge className="bg-canvas text-muted">{d.kind}</Badge>
                      </span>
                      <Button size="compact" variant="ghost" onClick={() => void removeDefault(d.id)} aria-label={`Remove ${d.title}`}>
                        <Trash2 size={14} />
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-end gap-2 pt-1">
                <Field label="Default template">
                  <select
                    value={defaultTemplateId}
                    onChange={(e) => setDefaultTemplateId(e.target.value)}
                    className="focus-ring h-9 max-w-[260px] rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                  >
                    {templates.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.category})
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Kind">
                  <select
                    value={defaultKind}
                    onChange={(e) => setDefaultKind(e.target.value)}
                    className="focus-ring h-9 rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                  >
                    <option value="policy">Policy</option>
                    <option value="handbook">Handbook</option>
                  </select>
                </Field>
                <Button size="compact" variant="secondary" disabled={busy || !defaultTemplateId} onClick={() => void addDefault()}>
                  Add as default
                </Button>
              </div>
            </div>
          </>
        ) : null}

        {policies.length === 0 ? (
          <p className="text-sm text-muted">
            {isHr ? "No handbook or policy assignments yet." : "No handbook or policies assigned to you yet."}
          </p>
        ) : (
          <div className="divide-y divide-line rounded-lg border border-line">
            {policies.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-3 p-3 text-sm">
                <div>
                  <div className="font-medium text-ink">
                    {p.title}{" "}
                    <Badge className="bg-canvas text-muted">
                      {p.kind === "handbook" ? "Handbook" : "Policy"}
                    </Badge>{" "}
                    <Badge
                      className={
                        p.status === "acknowledged"
                          ? "bg-emerald-100 text-emerald-800"
                          : p.status === "superseded"
                            ? "bg-red-100 text-danger"
                            : "bg-amber-100 text-amber-800"
                      }
                    >
                      {p.status}
                    </Badge>
                  </div>
                  <div className="text-xs text-muted">
                    {isHr ? `${p.employee_name ?? p.employee_id} · ` : ""}
                    {p.category ? `${p.category} · ` : ""}
                    v{p.template_version ?? p.file_version ?? 1} · assigned{" "}
                    {new Date(p.assigned_at).toLocaleDateString()}
                    {p.acknowledged_at
                      ? ` · acknowledged ${new Date(p.acknowledged_at).toLocaleDateString()}`
                      : ""}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Button size="compact" variant="secondary" onClick={() => void openPolicy(p.id)}>
                    Read
                  </Button>
                  {!isHr && p.status === "assigned" ? (
                    <Button size="compact" onClick={() => void acknowledgePolicy(p.id)}>
                      Acknowledge
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Dialog
        open={Boolean(readingPolicy)}
        onClose={() => setReadingPolicy(null)}
        title={readingPolicy?.title ?? "Handbook / policy"}
        description={
          readingPolicy
            ? `${readingPolicy.kind} · v${readingPolicy.template_version ?? readingPolicy.file_version ?? 1} · ${readingPolicy.status}`
            : undefined
        }
        wide
      >
        {readingPolicy ? (
          <div className="space-y-4">
            <div className="max-h-[55vh] overflow-y-auto pr-1">
              {readingPolicy.file ? (
                <div className="space-y-2 text-sm">
                  <p className="text-muted">
                    This handbook/policy is an uploaded file: {readingPolicy.file.title}
                  </p>
                  <a
                    href={readingPolicy.file.download_path}
                    className="font-medium text-brand hover:underline"
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open / download file
                  </a>
                </div>
              ) : (
                <PolicyContent content={readingPolicy.content} />
              )}
            </div>
            {readingPolicy.status === "assigned" && !isHr ? (
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button variant="ghost" type="button" onClick={() => setReadingPolicy(null)}>
                  Close
                </Button>
                <Button onClick={() => void acknowledgePolicy(readingPolicy.id)}>
                  I have read and acknowledge this
                </Button>
              </div>
            ) : (
              <div className="flex justify-end border-t border-line pt-3">
                <Button variant="secondary" type="button" onClick={() => setReadingPolicy(null)}>
                  Close
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </Dialog>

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
