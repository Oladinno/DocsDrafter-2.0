"use client";

import { CheckCircle2, Clock, FileText, Upload, XCircle } from "lucide-react";
import * as React from "react";

import { PortalShell } from "@/components/portal-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiGet, apiPatch, apiPost } from "@/lib/api";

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
  document_file_id?: string | null;
  task_type: string;
  uploader: string;
  employee_acknowledges: boolean;
  profile_form: boolean;
  slots: TaskSlot[];
  files: TaskFile[];
  employee_nin?: string | null;
  guarantor_nin?: string | null;
  profile_data: Record<string, string>;
  acknowledged_at?: string | null;
  review_status: string;
  review_notes: string;
  due_date?: string | null;
  completed_at?: string | null;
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

const STATUS_LABELS: Record<string, string> = {
  pending: "Pending",
  in_progress: "In Progress",
  submitted: "Submitted",
  approved: "Approved",
  rejected: "Rejected",
  completed: "Approved",
};

const NIN_RE = /^\d{11}$/;

function statusKey(status: string) {
  return status === "completed" ? "approved" : status;
}

function statusClass(status: string) {
  switch (statusKey(status)) {
    case "approved":
      return "border-emerald-200 bg-emerald-50 text-emerald-800";
    case "submitted":
      return "border-sky-200 bg-sky-50 text-sky-800";
    case "rejected":
      return "border-red-200 bg-red-50 text-danger";
    case "in_progress":
      return "border-amber-200 bg-amber-50 text-amber-800";
    default:
      return "border-line bg-canvas text-muted";
  }
}

function StatusIcon({ status }: { status: string }) {
  const key = statusKey(status);
  if (key === "approved") return <CheckCircle2 size={14} />;
  if (key === "rejected") return <XCircle size={14} />;
  if (key === "submitted") return <FileText size={14} />;
  return <Clock size={14} />;
}

async function uploadTaskSlot(taskId: string, slot: string, file: File) {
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
}

export default function PortalOnboardingPage() {
  return (
    <PortalShell>
      <PortalOnboarding />
    </PortalShell>
  );
}

function PortalOnboarding() {
  const [checklist, setChecklist] = React.useState<OnboardingChecklist | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setError(null);
    try {
      const rows = await apiGet<OnboardingChecklist[]>("/api/onboarding");
      setChecklist(rows[0] ?? null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your onboarding");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="flex justify-center py-12">
        <Spinner />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-[22px] font-semibold text-ink">My Onboarding</h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Track each onboarding requirement and submit your work for HR review.
        </p>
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

      {!checklist ? (
        <EmptyState
          title="No onboarding checklist yet"
          description="HR has not started your onboarding checklist. Check back later."
        />
      ) : (
        <>
          <Card className="space-y-3 p-5">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-medium text-ink">Onboarding progress</h2>
                <p className="mt-0.5 text-[13px] text-muted">
                  {checklist.completed_tasks} of {checklist.total_tasks} requirements approved
                </p>
              </div>
              <div className="text-right">
                <div className="font-display text-2xl font-semibold text-ink">
                  {checklist.completion_percentage}%
                </div>
                <div className="text-xs text-muted">{checklist.status.replace("_", " ")}</div>
              </div>
            </div>
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-canvas"
              role="progressbar"
              aria-label="Onboarding completion"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={checklist.completion_percentage}
            >
              <div
                className="h-full rounded-full bg-brand transition-all"
                style={{ width: `${checklist.completion_percentage}%` }}
              />
            </div>
          </Card>

          <Card className="divide-y divide-line">
            {checklist.tasks.map((task) => (
              <PortalTask
                key={task.id}
                task={task}
                onChanged={load}
                setError={setError}
                setNotice={setNotice}
              />
            ))}
          </Card>
        </>
      )}
    </div>
  );
}

function PortalTask({
  task,
  onChanged,
  setError,
  setNotice,
}: {
  task: OnboardingTask;
  onChanged: () => Promise<void>;
  setError: (message: string | null) => void;
  setNotice: (message: string | null) => void;
}) {
  const [busy, setBusy] = React.useState(false);
  const [employeeNin, setEmployeeNin] = React.useState(task.employee_nin ?? "");
  const [guarantorNin, setGuarantorNin] = React.useState(task.guarantor_nin ?? "");
  const [profile, setProfile] = React.useState<Record<string, string>>({
    phone: task.profile_data?.phone ?? "",
    address: task.profile_data?.address ?? "",
    emergency_contact_name: task.profile_data?.emergency_contact_name ?? "",
    emergency_contact_phone: task.profile_data?.emergency_contact_phone ?? "",
    emergency_contact_relationship: task.profile_data?.emergency_contact_relationship ?? "",
  });

  React.useEffect(() => {
    setEmployeeNin(task.employee_nin ?? "");
    setGuarantorNin(task.guarantor_nin ?? "");
    setProfile({
      phone: task.profile_data?.phone ?? "",
      address: task.profile_data?.address ?? "",
      emergency_contact_name: task.profile_data?.emergency_contact_name ?? "",
      emergency_contact_phone: task.profile_data?.emergency_contact_phone ?? "",
      emergency_contact_relationship: task.profile_data?.emergency_contact_relationship ?? "",
    });
  }, [task.id, task.employee_nin, task.guarantor_nin, task.profile_data]);

  const key = statusKey(task.status);
  const hrOnly = task.assignee_role === "hr";
  const done = key === "approved" || key === "submitted";
  const canWork = !busy && !done;

  async function patchTask(payload: Record<string, unknown>, successMessage?: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPatch(`/api/onboarding/tasks/${task.id}`, payload);
      if (successMessage) setNotice(successMessage);
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update this task");
    } finally {
      setBusy(false);
    }
  }

  async function upload(slot: string, file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await uploadTaskSlot(task.id, slot, file);
      setNotice("Document uploaded.");
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not upload the document");
    } finally {
      setBusy(false);
    }
  }

  async function acknowledge() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await apiPost(`/api/onboarding/tasks/${task.id}/acknowledge`, {});
      setNotice(
        task.task_type === "company_profile"
          ? "Company profile confirmed."
          : "Documents acknowledged.",
      );
      await onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not acknowledge this task");
    } finally {
      setBusy(false);
    }
  }

  function validateNins(): string | null {
    if (!NIN_RE.test(employeeNin.trim())) return "Employee NIN must be 11 digits.";
    if (!NIN_RE.test(guarantorNin.trim())) return "Guarantor NIN must be 11 digits.";
    return null;
  }

  function submitGovernmentId() {
    const ninError = validateNins();
    if (ninError) {
      setError(ninError);
      return;
    }
    void patchTask(
      {
        employee_nin: employeeNin.trim(),
        guarantor_nin: guarantorNin.trim(),
        status: "submitted",
      },
      "Task submitted for HR review.",
    );
  }

  function submitProfile() {
    const fields: Array<[string, string]> = [
      ["phone", "Phone"],
      ["address", "Address"],
      ["emergency_contact_name", "Emergency contact name"],
      ["emergency_contact_phone", "Emergency contact phone"],
      ["emergency_contact_relationship", "Relationship"],
    ];
    const missing = fields.filter(([k]) => !profile[k]?.trim()).map(([, label]) => label);
    if (missing.length > 0) {
      setError(`Fill in all profile fields first. Missing: ${missing.join(", ")}.`);
      return;
    }
    void patchTask({ profile_data: profile, status: "submitted" }, "Task submitted for HR review.");
  }

  const hasOwnUploads = task.task_type === "employment_contracts" || task.task_type === "government_id";
  const isAckTask = task.task_type === "handbook" || task.task_type === "company_profile";
  const isProfile = task.task_type === "personal_profile";
  const isWorkspace = task.task_type === "workspace_tools";
  const isGeneral = !hasOwnUploads && !isAckTask && !isProfile && !isWorkspace;
  const missingSlots = task.slots.filter((s) => !s.uploaded);
  const canSubmitOwnUploads =
    task.task_type === "employment_contracts"
      ? missingSlots.length === 0
      : task.task_type === "government_id"
        ? missingSlots.length === 0 && NIN_RE.test(employeeNin.trim()) && NIN_RE.test(guarantorNin.trim())
        : true;
  const canAcknowledge = isAckTask && task.files.length > 0;

  return (
    <div className="space-y-3 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="font-display text-[14px] font-medium text-ink">{task.title}</h3>
            <Badge className={statusClass(task.status)}>
              <span className="inline-flex items-center gap-1">
                <StatusIcon status={task.status} />
                {STATUS_LABELS[key] ?? task.status}
              </span>
            </Badge>
          </div>
          <p className="mt-1 text-[13px] text-muted">{task.description}</p>
          <div className="mt-1 flex flex-wrap gap-2 text-[11px] text-subtle">
            <span>Assigned to: {hrOnly && !isAckTask ? "HR" : isAckTask ? "HR uploads, you acknowledge" : "You"}</span>
            {task.requires_document ? <span>· Document required</span> : null}
          </div>
          {key === "rejected" && task.review_notes ? (
            <p className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[12.5px] text-danger">
              HR note: {task.review_notes}
            </p>
          ) : null}
          {key === "approved" && task.review_notes ? (
            <p className="mt-2 text-[12px] text-muted">HR note: {task.review_notes}</p>
          ) : null}
        </div>

        {key === "submitted" && !isAckTask ? (
          <span className="text-xs font-medium text-sky-700">Awaiting HR review</span>
        ) : null}
        {isAckTask && key === "approved" ? (
          <span className="text-xs font-medium text-emerald-700">
            {task.task_type === "company_profile" ? "Confirmed" : "Acknowledged"}
          </span>
        ) : null}
        {isWorkspace && key !== "approved" ? (
          <span className="text-xs font-medium text-muted">Completed by HR</span>
        ) : null}
      </div>

      {/* Own upload slots (employment contracts, government ID) */}
      {hasOwnUploads && !done ? (
        <div className="space-y-2 rounded-lg border border-line bg-canvas/40 p-3">
          {task.slots.map((slot) => (
            <div
              key={slot.key}
              className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-line bg-white px-3 py-2"
            >
              <div className="min-w-0">
                <div className="text-[13px] font-medium text-ink">{slot.label}</div>
                <div className="text-[11.5px] text-muted">
                  {slot.uploaded ? `Uploaded: ${slot.title ?? "file"}` : "Not uploaded yet"}
                </div>
              </div>
              <div className="flex items-center gap-2">
                {slot.uploaded && slot.file_id ? (
                  <a
                    href={`/api/repository/files/${slot.file_id}/download?inline=true`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                  >
                    <FileText size={12} />
                    View
                  </a>
                ) : null}
                <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas">
                  <Upload size={12} />
                  {busy ? "Uploading…" : slot.uploaded ? "Replace" : "Upload"}
                  <input
                    type="file"
                    className="hidden"
                    disabled={busy}
                    onChange={(e) => {
                      void upload(slot.key, e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                </label>
              </div>
            </div>
          ))}

          {task.task_type === "government_id" ? (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <Field label="Employee NIN" hint="11 digits">
                <Input
                  inputMode="numeric"
                  maxLength={11}
                  value={employeeNin}
                  onChange={(e) => setEmployeeNin(e.target.value.replace(/\D/g, ""))}
                  placeholder="12345678901"
                  disabled={busy}
                />
              </Field>
              <Field label="Guarantor NIN" hint="11 digits">
                <Input
                  inputMode="numeric"
                  maxLength={11}
                  value={guarantorNin}
                  onChange={(e) => setGuarantorNin(e.target.value.replace(/\D/g, ""))}
                  placeholder="10987654321"
                  disabled={busy}
                />
              </Field>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <div className="text-[11.5px] text-subtle">
              {missingSlots.length > 0
                ? `Still missing: ${missingSlots.map((s) => s.label).join(", ")}`
                : task.task_type === "government_id" &&
                    !(NIN_RE.test(employeeNin.trim()) && NIN_RE.test(guarantorNin.trim()))
                  ? "Enter both 11-digit NIN numbers."
                  : "All required items are ready."}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {key === "pending" ? (
                <Button
                  size="compact"
                  variant="secondary"
                  disabled={busy}
                  onClick={() => void patchTask({ status: "in_progress" }, "Task marked in progress.")}
                >
                  Start task
                </Button>
              ) : null}
              <Button
                size="compact"
                variant="primary"
                disabled={busy || !canSubmitOwnUploads}
                onClick={() => {
                  if (task.task_type === "government_id") submitGovernmentId();
                  else
                    void patchTask(
                      { status: "submitted" },
                      "Task submitted for HR review.",
                    );
                }}
              >
                {busy ? "Submitting…" : key === "rejected" ? "Resubmit for review" : "Submit for review"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {/* HR-uploaded documents the employee acknowledges */}
      {isAckTask ? (
        <div className="space-y-2 rounded-lg border border-line bg-canvas/40 p-3">
          {task.files.length === 0 ? (
            <p className="text-[12.5px] text-muted">
              Waiting for HR to upload {task.task_type === "company_profile" ? "the company profile" : "the handbook and company policies"}.
            </p>
          ) : (
            <>
              <div className="text-[11.5px] text-muted">
                {task.task_type === "company_profile"
                  ? "Open the company profile, then confirm it."
                  : "Open each document, then acknowledge them."}
              </div>
              <div className="flex flex-wrap gap-2">
                {task.files.map((f) => (
                  <a
                    key={f.id}
                    href={f.file_id ? `/api/repository/files/${f.file_id}/download?inline=true` : "#"}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas"
                  >
                    <FileText size={12} />
                    {task.slots.find((s) => s.key === f.slot)?.label ?? f.title ?? "Document"}
                  </a>
                ))}
              </div>
              {key !== "approved" ? (
                <Button
                  size="compact"
                  variant="primary"
                  disabled={busy || !canAcknowledge}
                  onClick={() => void acknowledge()}
                >
                  {busy
                    ? "Saving…"
                    : task.task_type === "company_profile"
                      ? "Confirm company profile"
                      : "Acknowledge documents"}
                </Button>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {/* Personal profile form */}
      {isProfile && !done ? (
        <form
          className="space-y-3 rounded-lg border border-line bg-canvas/40 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            submitProfile();
          }}
        >
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone">
              <Input
                value={profile.phone}
                onChange={(e) => setProfile((p) => ({ ...p, phone: e.target.value }))}
                disabled={busy}
              />
            </Field>
            <Field label="Address">
              <Input
                value={profile.address}
                onChange={(e) => setProfile((p) => ({ ...p, address: e.target.value }))}
                disabled={busy}
              />
            </Field>
            <Field label="Emergency contact name">
              <Input
                value={profile.emergency_contact_name}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, emergency_contact_name: e.target.value }))
                }
                disabled={busy}
              />
            </Field>
            <Field label="Emergency contact phone">
              <Input
                value={profile.emergency_contact_phone}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, emergency_contact_phone: e.target.value }))
                }
                disabled={busy}
              />
            </Field>
            <Field label="Relationship">
              <Input
                value={profile.emergency_contact_relationship}
                onChange={(e) =>
                  setProfile((p) => ({ ...p, emergency_contact_relationship: e.target.value }))
                }
                disabled={busy}
              />
            </Field>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="compact"
              variant="secondary"
              disabled={busy}
              onClick={() => void patchTask({ profile_data: profile }, "Profile details saved.")}
            >
              Save details
            </Button>
            <Button type="submit" size="compact" variant="primary" disabled={busy}>
              {busy ? "Submitting…" : key === "rejected" ? "Resubmit for review" : "Submit for review"}
            </Button>
          </div>
        </form>
      ) : null}

      {/* Legacy/general tasks */}
      {isGeneral && !done ? (
        <div className="flex flex-wrap items-center gap-2">
          {key === "pending" ? (
            <Button
              size="compact"
              variant="secondary"
              disabled={busy}
              onClick={() => void patchTask({ status: "in_progress" }, "Task marked in progress.")}
            >
              Start task
            </Button>
          ) : null}
          {task.requires_document ? (
            <label className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-canvas">
              <Upload size={12} />
              {busy
                ? "Uploading…"
                : task.document_file_id
                  ? "Replace document"
                  : "Upload document"}
              <input
                type="file"
                className="hidden"
                disabled={busy}
                onChange={(e) => {
                  void upload(task.slots[0]?.key ?? "document", e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          ) : null}
          {!task.requires_document || task.document_file_id ? (
            <Button
              size="compact"
              variant="primary"
              disabled={busy}
              onClick={() => void patchTask({ status: "submitted" }, "Task submitted for HR review.")}
            >
              {busy ? "Submitting…" : key === "rejected" ? "Resubmit for review" : "Submit for review"}
            </Button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
