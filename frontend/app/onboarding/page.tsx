"use client";

import { BookOpen, CheckCircle2, ExternalLink, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Textarea } from "@/components/ui/input";
import { apiDelete, apiGet, apiPatch, apiPost } from "@/lib/api";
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
  policy_assignment_id?: string | null;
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
interface InvitationItem {
  id: string;
  employee_id: string;
  email: string;
  status: string;
  expires_at: string;
  created_at: string;
}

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
  const [checklistQuery, setChecklistQuery] = React.useState("");
  const [checklistStatus, setChecklistStatus] = React.useState<"all" | "in_progress" | "completed">("all");
  const [invitations, setInvitations] = React.useState<InvitationItem[]>([]);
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
  const [fillTemplateModal, setFillTemplateModal] = React.useState<{
    id: string;
    name: string;
    fields: Array<{ key: string; label: string; kind?: string; required?: boolean }>;
  } | null>(null);
  const [fieldValues, setFieldValues] = React.useState<Record<string, string>>({});
  const [editingPolicy, setEditingPolicy] = React.useState(false);
  const [editPolicyTitle, setEditPolicyTitle] = React.useState("");
  const [editPolicyText, setEditPolicyText] = React.useState("");
  const [savingPolicy, setSavingPolicy] = React.useState(false);
  const [busy, setBusy] = React.useState(false);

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
        const [tpls, defs, files, invs] = await Promise.all([
          apiGet<PolicyTemplateOption[]>("/api/templates").catch(() => []),
          apiGet<PolicyDefault[]>("/api/onboarding/policies/defaults").catch(() => []),
          apiGet<{ items?: HandbookFileOption[] }>(
            "/api/repository/files?category_slug=handbook&limit=50",
          ).catch(() => ({ items: [] })),
          apiGet<InvitationItem[]>("/api/onboarding/invitations").catch(() => []),
        ]);
        setTemplates(Array.isArray(tpls) ? tpls : []);
        setPolicyDefaults(Array.isArray(defs) ? defs : []);
        setHandbookFiles(files?.items ?? []);
        setInvitations(Array.isArray(invs) ? invs : []);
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
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create activation invite");
    }
  }

  async function revokeInvite(invitationId: string) {
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/onboarding/invitations/${invitationId}/revoke`, {});
      setNotice("Invitation revoked.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not revoke invitation");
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
      const tpl = await apiGet<{
        id: string;
        name: string;
        fields?: Array<{ key: string; label: string; kind?: string; required?: boolean }>;
      }>(`/api/templates/${assignTemplateId}`);
      const fields = tpl.fields ?? [];
      if (fields.length > 0) {
        const emp = employees.find((e) => e.id === policyEmpId);
        const initial: Record<string, string> = {};
        for (const f of fields) {
          if (f.key === "employee_name" && emp) {
            initial[f.key] = `${emp.first_name} ${emp.last_name}`.trim();
          } else if (f.key === "employee_email" && emp) {
            initial[f.key] = emp.email ?? "";
          } else {
            initial[f.key] = "";
          }
        }
        setFieldValues(initial);
        setFillTemplateModal({ id: tpl.id, name: tpl.name, fields });
        setBusy(false);
        return;
      }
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

  async function submitFilledPolicy(e: React.FormEvent) {
    e.preventDefault();
    if (!fillTemplateModal || !policyEmpId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost("/api/onboarding/policies", {
        employee_id: policyEmpId,
        template_id: fillTemplateModal.id,
        kind: assignKind,
        field_values: fieldValues,
      });
      setFillTemplateModal(null);
      setFieldValues({});
      setNotice("Policy assigned with filled values. The employee has been notified.");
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
    setEditingPolicy(false);
    try {
      const detail = await apiGet<PolicyDetail>(`/api/onboarding/policies/${id}`);
      setReadingPolicy(detail);
      setEditPolicyTitle(detail.title);
      setEditPolicyText(detail.plain_text ?? "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open policy");
    }
  }

  async function savePolicyEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!readingPolicy || savingPolicy) return;
    setSavingPolicy(true);
    setError(null);
    try {
      await apiPatch(`/api/onboarding/policies/${readingPolicy.id}`, {
        title: editPolicyTitle.trim() || readingPolicy.title,
        plain_text: editPolicyText,
      });
      const updated = await apiGet<PolicyDetail>(`/api/onboarding/policies/${readingPolicy.id}`);
      setReadingPolicy(updated);
      setEditingPolicy(false);
      setNotice("Policy updated for this employee.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update policy");
    } finally {
      setSavingPolicy(false);
    }
  }

  const filteredChecklists = React.useMemo(() => {
    const q = checklistQuery.trim().toLowerCase();
    return checklists.filter((c) => {
      if (checklistStatus !== "all" && c.status !== checklistStatus) return false;
      if (!q) return true;
      return (
        (c.employee_name ?? "").toLowerCase().includes(q) ||
        (c.employee_email ?? "").toLowerCase().includes(q)
      );
    });
  }, [checklists, checklistQuery, checklistStatus]);

  const pendingInvitations = React.useMemo(
    () => invitations.filter((inv) => inv.status === "pending"),
    [invitations],
  );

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

      {checklists.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <input
            type="search"
            value={checklistQuery}
            onChange={(e) => setChecklistQuery(e.target.value)}
            placeholder="Search by employee name or email..."
            className="focus-ring h-9 w-full max-w-xs rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
          />
          <div className="flex items-center gap-1.5">
            {(["all", "in_progress", "completed"] as const).map((st) => (
              <Button
                key={st}
                type="button"
                size="compact"
                variant={checklistStatus === st ? "primary" : "secondary"}
                onClick={() => setChecklistStatus(st)}
              >
                {st === "all" ? "All" : st === "in_progress" ? "In Progress" : "Completed"}
              </Button>
            ))}
          </div>
        </div>
      ) : null}

      {isHr && pendingInvitations.length > 0 ? (
        <Card className="space-y-2 p-4">
          <div className="text-xs font-medium uppercase tracking-wide text-muted">
            Pending Activation Invitations ({pendingInvitations.length})
          </div>
          <div className="divide-y divide-line">
            {pendingInvitations.map((inv) => (
              <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <div>
                  <span className="font-medium text-ink">{inv.email}</span>
                  <span className="ml-2 text-xs text-muted">
                    expires {new Date(inv.expires_at).toLocaleDateString()}
                  </span>
                </div>
                <Button
                  type="button"
                  size="compact"
                  variant="secondary"
                  onClick={() => void revokeInvite(inv.id)}
                >
                  Revoke
                </Button>
              </div>
            ))}
          </div>
        </Card>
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
      ) : filteredChecklists.length === 0 ? (
        <EmptyState
          title="No matching checklists"
          description="Try a different search term or status filter."
        />
      ) : (
        <div className="space-y-4">
          {filteredChecklists.map((c) => (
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
                          {t.policy_assignment_id ? " · Acknowledge in Handbook & Policies below" : ""}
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
                            {(t.slots ?? []).map((s) =>
                              s.uploaded && s.file_id ? (
                                <a
                                  key={s.key}
                                  href={`/api/repository/files/${s.file_id}/download?inline=true`}
                                  target="_blank"
                                  rel="noreferrer"
                                  title={`View ${s.label}`}
                                  className="inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-800 transition-colors hover:bg-emerald-100"
                                >
                                  <CheckCircle2 size={12} className="text-emerald-600" />
                                  <span>{s.label}</span>
                                  <ExternalLink size={11} className="opacity-60" />
                                </a>
                              ) : (
                                <span
                                  key={s.key}
                                  className={
                                    s.uploaded
                                      ? "inline-flex items-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50/80 px-2.5 py-1 text-xs font-medium text-emerald-800"
                                      : "inline-flex items-center rounded-md border border-line bg-canvas px-2.5 py-1 text-xs text-muted"
                                  }
                                >
                                  {s.uploaded ? <CheckCircle2 size={12} className="text-emerald-600" /> : null}
                                  <span>{s.label}</span>
                                  {!s.uploaded ? <span className="ml-1 opacity-70">· missing</span> : null}
                                </span>
                              )
                            )}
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
          editingPolicy && isHr && !readingPolicy.file ? (
            <form onSubmit={savePolicyEdit} className="space-y-4">
              <Field label="Policy title">
                <input
                  value={editPolicyTitle}
                  onChange={(e) => setEditPolicyTitle(e.target.value)}
                  required
                  className="focus-ring h-9 w-full rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                />
              </Field>
              <Field label="Policy content">
                <textarea
                  value={editPolicyText}
                  onChange={(e) => setEditPolicyText(e.target.value)}
                  rows={12}
                  className="focus-ring w-full rounded-lg border border-line bg-white p-3 text-sm text-ink"
                />
              </Field>
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                <Button type="button" variant="ghost" onClick={() => setEditingPolicy(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={savingPolicy}>
                  {savingPolicy ? "Saving…" : "Save for employee"}
                </Button>
              </div>
            </form>
          ) : (
          <div className="space-y-4">
            <div className="max-h-[55vh] overflow-y-auto pr-1">
              {readingPolicy.file ? (
                <div className="space-y-3 text-sm">
                  <p className="text-muted">
                    This handbook/policy is an uploaded file: {readingPolicy.file.title}
                  </p>
                  <iframe
                    src={`${readingPolicy.file.download_path}?inline=true`}
                    title={readingPolicy.file.title}
                    className="h-[42vh] w-full rounded-lg border border-line bg-canvas"
                  />
                  <a
                    href={readingPolicy.file.download_path}
                    className="inline-block font-medium text-brand hover:underline"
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
              <div className="flex justify-end gap-2 border-t border-line pt-3">
                {isHr && !readingPolicy.file ? (
                  <Button variant="primary" type="button" onClick={() => setEditingPolicy(true)}>
                    Edit for employee
                  </Button>
                ) : null}
                <Button variant="secondary" type="button" onClick={() => setReadingPolicy(null)}>
                  Close
                </Button>
              </div>
            )}
          </div>
          )
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(fillTemplateModal)}
        onClose={() => setFillTemplateModal(null)}
        title={`Fill template values — ${fillTemplateModal?.name ?? ""}`}
        description="Complete the template fields before assigning this policy to the employee."
        wide
      >
        {fillTemplateModal ? (
          <form onSubmit={submitFilledPolicy} className="space-y-4">
            <div className="grid max-h-[55vh] gap-3 overflow-y-auto pr-1 sm:grid-cols-2">
              {fillTemplateModal.fields.map((f) => (
                <Field key={f.key} label={f.label} hint={f.required ? "required" : "optional"}>
                  <input
                    type={f.kind === "date" ? "date" : "text"}
                    required={Boolean(f.required)}
                    value={fieldValues[f.key] ?? ""}
                    onChange={(e) =>
                      setFieldValues((prev) => ({ ...prev, [f.key]: e.target.value }))
                    }
                    className="focus-ring h-9 w-full rounded-lg border border-line bg-white px-3 text-[13.5px] text-ink"
                  />
                </Field>
              ))}
            </div>
            <div className="flex justify-end gap-2 border-t border-line pt-3">
              <Button type="button" variant="secondary" onClick={() => setFillTemplateModal(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={busy}>
                {busy ? "Assigning…" : "Assign policy"}
              </Button>
            </div>
          </form>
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
