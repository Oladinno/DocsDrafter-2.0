"use client";

import { useEffect, useState } from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";

interface OnboardingTask {
  id: string;
  title: string;
  description: string;
  assignee_role: string;
  status: string;
  requires_document: boolean;
  review_status: string;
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

export default function OnboardingPage() {
  const [checklists, setChecklists] = useState<OnboardingChecklist[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    try {
      const res = await fetch("/api/onboarding", { credentials: "include" });
      if (!res.ok) throw new Error(`Failed to load onboarding (${res.status})`);
      setChecklists(await res.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error loading onboarding");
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

  async function toggleTask(taskId: string, nextStatus: string) {
    const csrf = await getCsrf();
    await fetch(`/api/onboarding/tasks/${taskId}`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json", "X-CSRF-Token": csrf },
      body: JSON.stringify({ status: nextStatus }),
    });
    await load();
  }

  async function completeChecklist(checklistId: string) {
    const csrf = await getCsrf();
    await fetch(`/api/onboarding/${checklistId}/complete`, {
      method: "POST",
      credentials: "include",
      headers: { "X-CSRF-Token": csrf },
    });
    await load();
  }

  return (
    <RequireAuth>
      <AppShell>
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="font-display text-[22px] font-semibold text-ink">Employee Onboarding</h1>
              <p className="mt-1 text-[13.5px] text-muted">
                Track new-hire checklists, task completion, and activation.
              </p>
            </div>
          </div>

      {loading && <p className="text-sm text-gray-500">Loading onboarding...</p>}
      {error && <p className="text-sm text-red-600">{error}</p>}

      {!loading && checklists.length === 0 && (
        <div className="rounded-lg border p-6 text-sm text-gray-500">
          No onboarding checklists found. Convert a hired candidate or start onboarding from an employee profile.
        </div>
      )}

      <div className="space-y-4">
        {checklists.map((c) => (
          <div key={c.id} className="rounded-lg border bg-white p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="font-medium text-lg">
                  {c.employee_name || c.employee_id}
                </h2>
                <p className="text-xs text-gray-500">{c.employee_email}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm font-medium">
                  {c.completion_percentage}% ({c.completed_tasks}/{c.total_tasks})
                </span>
                <span className="rounded-full bg-gray-100 px-3 py-1 text-xs capitalize">
                  {c.status.replace("_", " ")}
                </span>
                {c.status !== "completed" && (
                  <button
                    onClick={() => void completeChecklist(c.id)}
                    className="rounded bg-black px-3 py-1.5 text-xs text-white hover:bg-gray-800"
                  >
                    Mark Completed
                  </button>
                )}
              </div>
            </div>

            <div className="divide-y rounded border">
              {c.tasks.map((t) => (
                <div key={t.id} className="flex items-center justify-between p-3 text-sm">
                  <div>
                    <div className="font-medium">{t.title}</div>
                    <div className="text-xs text-gray-500">
                      {t.description} · Role: {t.assignee_role}
                    </div>
                  </div>
                  <button
                    onClick={() =>
                      void toggleTask(t.id, t.status === "completed" ? "pending" : "completed")
                    }
                    className={`rounded px-2.5 py-1 text-xs ${
                      t.status === "completed"
                        ? "bg-green-100 text-green-800"
                        : "bg-gray-100 text-gray-700"
                    }`}
                  >
                    {t.status}
                  </button>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
        </div>
      </AppShell>
    </RequireAuth>
  );
}
