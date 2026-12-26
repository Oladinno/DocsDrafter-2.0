"use client";

import {
  Briefcase,
  Calendar,
  ClipboardCheck,
  Download,
  FileText,
  FolderOpen,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Spinner } from "@/components/ui/card";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusMeta } from "@/lib/status";
import type { CompanyOverview, Document, DocumentSummary } from "@/lib/types";

export default function DashboardPage() {
  return (
    <RequireAuth>
      <Home />
    </RequireAuth>
  );
}

function Home() {
  const { user } = useAuth();
  const router = useRouter();
  const [overview, setOverview] = React.useState<CompanyOverview | null>(null);
  const [pendingLeaveCount, setPendingLeaveCount] = React.useState<number | null>(null);
  const [onboardingCount, setOnboardingCount] = React.useState<number | null>(null);
  const [docFilter, setDocFilter] = React.useState<"all" | "in_review" | "final">("all");
  const [draftTitle, setDraftTitle] = React.useState("");
  const [creatingDraft, setCreatingDraft] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const role = user?.role ?? "";
  const hrAdmin = role === "company_admin" || role === "hr_admin";
  const isManager = role === "manager";
  const isRecruiter = role === "recruiter";
  const isEmployee = role === "employee";

  React.useEffect(() => {
    apiGet<CompanyOverview>("/api/company/overview")
      .then(setOverview)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));

    if (hrAdmin || isManager || isEmployee) {
      apiGet<Array<{ status: string }>>("/api/leave/requests")
        .then((reqs) => setPendingLeaveCount(reqs.filter((r) => r.status === "pending").length))
        .catch(() => undefined);
    }
    if (hrAdmin || isEmployee) {
      apiGet<Array<{ status: string }>>("/api/onboarding")
        .then((list) => setOnboardingCount(list.filter((c) => c.status !== "completed").length))
        .catch(() => undefined);
    }
  }, [hrAdmin, isManager, isEmployee]);

  const company = overview?.company ?? user?.company;

  const cards = [
    {
      label: "Employees",
      value: overview?.employeeCount ?? "—",
      href: "/employees",
      icon: Users,
      show:
        company?.employeesEnabled && (hrAdmin || isManager || isEmployee),
    },
    {
      label: "Open jobs",
      value: overview?.openJobs ?? "—",
      href: "/recruitment",
      icon: Briefcase,
      show: company?.recruitmentEnabled && (hrAdmin || isRecruiter),
    },
    {
      label: "Documents",
      value: overview?.documentCount ?? "—",
      href: "/documents",
      icon: FileText,
      show: company?.documentsEnabled && hrAdmin,
    },
    {
      label: isEmployee ? "My pending leave" : "Pending leave approvals",
      value: pendingLeaveCount ?? "—",
      href: "/leave",
      icon: Calendar,
      show: hrAdmin || isManager || isEmployee,
    },
    {
      label: "Active onboarding",
      value: onboardingCount ?? "—",
      href: "/onboarding",
      icon: ClipboardCheck,
      show: hrAdmin || isEmployee,
    },
    {
      label: "My Self-Service",
      value: "ESS",
      href: "/profile",
      icon: UserCheck,
      show: isEmployee,
    },
    {
      label: "Document Repository",
      value: "Files",
      href: "/repository",
      icon: FolderOpen,
      show: company?.documentsEnabled && (isEmployee || isManager),
    },
  ];

  const roleSubtitle = hrAdmin
    ? "HR & Company Administration Overview"
    : isManager
      ? "Manager Team & Approval Overview"
      : isRecruiter
        ? "Recruitment & Pipeline Overview"
        : "Employee Self-Service Overview";

  async function handleQuickDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    setCreatingDraft(true);
    try {
      const doc = await apiPost<Document>("/api/documents", {
        title: draftTitle.trim(),
      });
      router.push(`/documents/${doc.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create draft");
      setCreatingDraft(false);
    }
  }

  const recentDocs = (overview?.recentDocuments ?? []).filter((doc) =>
    docFilter === "all" ? true : doc.status === docFilter,
  );

  return (
    <AppShell>
      {/* Page Intro Row */}
      <div className="mb-6 flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="font-display text-[24px] font-semibold tracking-tight text-ink">
            {user?.name ? `Welcome back, ${user.name.split(" ")[0]}` : company?.name || "Workspace Home"}
          </h1>
          <p className="mt-1 text-[14px] text-muted">
            {company?.name ? `${company.name} · ` : ""}
            {roleSubtitle} ·{" "}
            <span className="font-medium capitalize text-ink">{company?.status || "active"}</span>
          </p>
        </div>
        {hrAdmin ? (
          <div className="flex shrink-0 items-center gap-2.5">
            <a
              href="/api/reports/employees/export"
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-white px-3.5 font-display text-[13px] font-medium text-ink shadow-l1 transition-colors hover:bg-canvas"
            >
              <Download size={14} className="text-muted" />
              Export report
            </a>
            {company?.documentsEnabled ? (
              <Link href="/documents">
                <Button variant="ai" size="default">
                  <Sparkles size={14} />
                  Draft with AI
                </Button>
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>

      {error ? (
        <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {overview === null && !error ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          {/* 4-Column KPI Strip */}
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {cards
              .filter((card) => card.show !== false)
              .map((card) => (
                <Link key={card.label} href={card.href} className="block h-full">
                  <Card className="flex h-full flex-col justify-between gap-3 p-5 transition-colors hover:border-brand/40">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-[13px] font-medium text-muted">
                        {card.label}
                      </span>
                      <card.icon size={16} className="text-brand" />
                    </div>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-display text-[24px] font-semibold tabular-nums text-ink">
                        {card.value}
                      </span>
                      <span className="rounded-full bg-lavender px-2 py-0.5 font-display text-[11px] font-medium text-brand">
                        View
                      </span>
                    </div>
                  </Card>
                </Link>
              ))}
          </div>

          {/* Primary 12-Column Workspace Grid */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left 8 Columns: AI Quick-Draft + Recent Documents */}
            <div className="flex flex-col gap-6 lg:col-span-8">
              {company?.documentsEnabled && hrAdmin ? (
                <>
                  <Card className="overflow-hidden">
                    <div className="flex items-center justify-between gap-3 border-b border-line bg-lavender px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <Sparkles size={16} className="text-brand" />
                        <h2 className="font-display text-[15px] font-semibold text-brand">
                          AI Document Workspace
                        </h2>
                      </div>
                      <Link
                        href="/templates"
                        className="font-display text-[12px] font-medium text-brand hover:underline"
                      >
                        Browse templates
                      </Link>
                    </div>
                    <div className="flex flex-col gap-4 p-5">
                      <form onSubmit={handleQuickDraft} className="flex flex-col gap-3 sm:flex-row">
                        <input
                          type="text"
                          value={draftTitle}
                          onChange={(e) => setDraftTitle(e.target.value)}
                          placeholder="Enter a document title to start drafting (e.g., Senior Engineer Offer Letter)..."
                          className="focus-ring h-10 flex-1 rounded-lg border border-line bg-canvas px-3.5 text-[14px] text-ink placeholder:text-subtle focus:bg-white"
                        />
                        <Button type="submit" variant="primary" disabled={creatingDraft || !draftTitle.trim()} className="h-10 shrink-0 px-4">
                          {creatingDraft ? "Creating…" : "Create draft"}
                        </Button>
                      </form>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-[12px] font-medium text-muted">
                          Quick start:
                        </span>
                        {["Offer Letter", "Mutual NDA", "Remote Work Policy"].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => setDraftTitle(preset)}
                            className="rounded-lg border border-line bg-canvas px-3 py-1 font-display text-[12.5px] font-medium text-ink transition-colors hover:border-brand/40 hover:bg-white"
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  </Card>

                  <section className="flex flex-col gap-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <h2 className="font-display text-[18px] font-semibold text-ink">
                        Recent documents
                      </h2>
                      <div className="flex items-center gap-1.5" role="tablist" aria-label="Filter documents">
                        {(
                          [
                            { key: "all", label: "All" },
                            { key: "in_review", label: "In Review" },
                            { key: "final", label: "Final" },
                          ] as const
                        ).map((tab) => (
                          <button
                            key={tab.key}
                            type="button"
                            role="tab"
                            aria-selected={docFilter === tab.key}
                            onClick={() => setDocFilter(tab.key)}
                            className={
                              docFilter === tab.key
                                ? "rounded-lg bg-lavender px-3 py-1 font-display text-[12.5px] font-medium text-brand"
                                : "rounded-lg border border-line bg-white px-3 py-1 font-display text-[12.5px] font-medium text-muted hover:text-ink"
                            }
                          >
                            {tab.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <Card className="overflow-x-auto">
                      {recentDocs.length === 0 ? (
                        <p className="px-5 py-8 text-center text-[13.5px] text-muted">
                          No documents match this filter.
                        </p>
                      ) : (
                        <table className="w-full border-collapse text-left">
                          <thead className="border-b border-line bg-canvas">
                            <tr>
                              <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                                Document
                              </th>
                              <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                                Words
                              </th>
                              <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                                Status
                              </th>
                              <th className="px-4 py-3 text-right font-display text-[12px] font-medium text-muted">
                                Action
                              </th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-line">
                            {recentDocs.map((doc: DocumentSummary) => {
                              const meta = statusMeta(doc.status);
                              return (
                                <tr key={doc.id} className="transition-colors hover:bg-canvas/70">
                                  <td className="px-4 py-3.5">
                                    <Link
                                      href={`/documents/${doc.id}`}
                                      className="font-display text-[14px] font-semibold text-ink hover:text-brand"
                                    >
                                      {doc.title}
                                    </Link>
                                  </td>
                                  <td className="px-4 py-3.5 font-mono text-[12px] tabular-nums text-muted">
                                    {doc.wordCount}
                                  </td>
                                  <td className="px-4 py-3.5">
                                    <Badge className={meta.className}>{meta.label}</Badge>
                                  </td>
                                  <td className="px-4 py-3.5 text-right">
                                    <Link
                                      href={`/documents/${doc.id}`}
                                      className="inline-flex rounded-lg border border-line bg-white px-2.5 py-1 font-display text-[12.5px] font-medium text-ink transition-colors hover:bg-canvas"
                                    >
                                      Open
                                    </Link>
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      )}
                    </Card>
                  </section>
                </>
              ) : (
                <Card className="p-5">
                  <h2 className="font-display text-[16px] font-semibold text-ink">
                    Quick Workspace Access
                  </h2>
                  <p className="mt-1 text-[13.5px] text-muted">
                    Jump directly to your active HRMS modules.
                  </p>
                  <div className="mt-4 grid gap-3 sm:grid-cols-2">
                    <Link
                      href="/profile"
                      className="flex items-center gap-3 rounded-lg border border-line bg-canvas p-3.5 transition-colors hover:border-brand/40 hover:bg-white"
                    >
                      <UserCheck size={18} className="text-brand" />
                      <div>
                        <div className="font-display text-[13.5px] font-semibold text-ink">
                          Employee Self-Service
                        </div>
                        <div className="text-[12px] text-muted">Profile, balances & tasks</div>
                      </div>
                    </Link>
                    <Link
                      href="/leave"
                      className="flex items-center gap-3 rounded-lg border border-line bg-canvas p-3.5 transition-colors hover:border-brand/40 hover:bg-white"
                    >
                      <Calendar size={18} className="text-brand" />
                      <div>
                        <div className="font-display text-[13.5px] font-semibold text-ink">
                          Leave Management
                        </div>
                        <div className="text-[12px] text-muted">Requests & approvals</div>
                      </div>
                    </Link>
                  </div>
                </Card>
              )}
            </div>

            {/* Right 4 Columns: Pending Leave & Onboarding Snapshot */}
            <div className="flex flex-col gap-6 lg:col-span-4">
              {(hrAdmin || isManager || isEmployee) && (
                <Card className="flex flex-col gap-4 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[15px] font-semibold text-ink">
                      {isEmployee ? "My Leave Requests" : "Leave Approvals"}
                    </h2>
                    <Badge className="border-amber-200 bg-amber-50 text-amber-700 tabular-nums">
                      {pendingLeaveCount ?? 0} pending
                    </Badge>
                  </div>
                  <p className="text-[13px] text-muted">
                    {isEmployee
                      ? "Track your submitted time-off requests and available balances."
                      : "Review and approve pending team leave requests."}
                  </p>
                  <Link href="/leave">
                    <Button variant="primary" className="w-full">
                      {isEmployee ? "View my leave" : "Review leave queue"}
                    </Button>
                  </Link>
                </Card>
              )}

              {(hrAdmin || isEmployee) && (
                <Card className="flex flex-col gap-4 p-5">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-[15px] font-semibold text-ink">
                      Onboarding
                    </h2>
                    <Link
                      href="/onboarding"
                      className="font-display text-[12.5px] font-medium text-brand hover:underline"
                    >
                      View all
                    </Link>
                  </div>
                  <div className="flex items-baseline justify-between">
                    <span className="text-[13px] text-muted">Active checklists</span>
                    <span className="font-display text-[20px] font-semibold tabular-nums text-ink">
                      {onboardingCount ?? "—"}
                    </span>
                  </div>
                  <Link href="/onboarding">
                    <Button variant="secondary" className="w-full">
                      Open onboarding
                    </Button>
                  </Link>
                </Card>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
