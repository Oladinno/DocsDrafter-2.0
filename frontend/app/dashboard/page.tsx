"use client";

import {
  ArrowRight,
  Briefcase,
  Calendar,
  ClipboardCheck,
  Download,
  FileText,
  FolderOpen,
  Search,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Badge, Card, Spinner } from "@/components/ui/card";
import { apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { statusMeta } from "@/lib/status";
import type {
  CompanyOverview,
  DocumentSummary,
  HRAssistantAnswer,
} from "@/lib/types";

const ASSISTANT_EXAMPLES = [
  "How many employees are in the engineering department?",
  "Show employees whose contracts are expiring.",
  "What is our company's leave policy?",
  "Help me generate an employment letter.",
  "What is the onboarding status of a particular employee?",
];

export default function DashboardPage() {
  return (
    <RequireAuth>
      <Home />
    </RequireAuth>
  );
}

function Home() {
  const { user } = useAuth();
  const [overview, setOverview] = React.useState<CompanyOverview | null>(null);
  const [pendingLeaveCount, setPendingLeaveCount] = React.useState<number | null>(null);
  const [onboardingCount, setOnboardingCount] = React.useState<number | null>(null);
  const [docFilter, setDocFilter] = React.useState<"all" | "in_review" | "final">("all");
  const [error, setError] = React.useState<string | null>(null);
  const [assistantQuestion, setAssistantQuestion] = React.useState("");
  const [assistantLoading, setAssistantLoading] = React.useState(false);
  const [assistantResult, setAssistantResult] = React.useState<HRAssistantAnswer | null>(null);
  const [assistantError, setAssistantError] = React.useState<string | null>(null);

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

  const askAssistant = async (questionOverride?: string) => {
    const question = (questionOverride ?? assistantQuestion).trim();
    if (!question || assistantLoading) return;
    setAssistantQuestion(question);
    setAssistantLoading(true);
    setAssistantError(null);
    try {
      const result = await apiPost<HRAssistantAnswer>("/api/assistant/ask", {
        question,
      });
      setAssistantResult(result);
    } catch (err) {
      setAssistantError(
        err instanceof Error ? err.message : "Could not reach the HR assistant",
      );
    } finally {
      setAssistantLoading(false);
    }
  };

  const company = overview?.company ?? user?.company;
  const docsHref =
    company?.documentsEnabled && hrAdmin
      ? "/documents"
      : company?.documentsEnabled && (isManager || isEmployee)
        ? "/repository"
        : null;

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
          {/* HR AI Assistant + DocsDrafter Entry */}
          <div className="grid grid-cols-1 items-stretch gap-6 lg:grid-cols-12">
            <section
              aria-labelledby="hr-ai-title"
              className="lg:col-span-8"
            >
              <Card className="flex h-full flex-col gap-4 p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-lavender text-brand">
                      <Sparkles size={17} />
                    </span>
                    <div>
                      <h2
                        id="hr-ai-title"
                        className="font-display text-[16px] font-semibold text-ink"
                      >
                        Ask your HR AI Assistant
                      </h2>
                      <p className="mt-0.5 text-[12.5px] text-muted">
                        Search your workspace for answers about people, leave,
                        onboarding, and documents.
                      </p>
                    </div>
                  </div>
                  <Badge className="border-brand/20 bg-lavender text-brand">
                    AI
                  </Badge>
                </div>

                <form
                  onSubmit={(event) => {
                    event.preventDefault();
                    void askAssistant();
                  }}
                  className="relative"
                >
                  <Search
                    size={16}
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted"
                  />
                  <input
                    type="search"
                    value={assistantQuestion}
                    onChange={(event) => setAssistantQuestion(event.target.value)}
                    placeholder="Ask about employees, leave policy, onboarding, or documents..."
                    aria-label="Ask your HR AI Assistant"
                    className="h-11 w-full rounded-lg border border-line bg-white pl-9 pr-28 font-display text-[13.5px] text-ink outline-none transition-colors placeholder:text-subtle focus:border-brand/50 focus:ring-2 focus:ring-brand/15"
                  />
                  <Button
                    type="submit"
                    variant="ai"
                    size="compact"
                    disabled={assistantLoading || !assistantQuestion.trim()}
                    className="absolute right-1.5 top-1/2 h-8 -translate-y-1/2"
                  >
                    {assistantLoading ? "Asking..." : "Ask"}
                    <ArrowRight size={13} />
                  </Button>
                </form>

                <div className="flex flex-wrap gap-1.5">
                  {ASSISTANT_EXAMPLES.map((example) => (
                    <button
                      key={example}
                      type="button"
                      onClick={() => void askAssistant(example)}
                      disabled={assistantLoading}
                      className="rounded-full border border-line bg-canvas px-2.5 py-1 text-left font-display text-[11.5px] text-muted transition-colors hover:border-brand/40 hover:bg-white hover:text-ink disabled:opacity-60"
                    >
                      {example}
                    </button>
                  ))}
                </div>

                {assistantLoading ? (
                  <div className="flex items-center gap-2 rounded-lg border border-line bg-canvas px-4 py-3 text-[13px] text-muted">
                    <Spinner />
                    Searching your workspace...
                  </div>
                ) : null}

                {assistantError ? (
                  <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
                    {assistantError}
                  </p>
                ) : null}

                {assistantResult && !assistantLoading ? (
                  <div className="rounded-lg border border-brand/15 bg-lavender/50 p-4">
                    <p className="whitespace-pre-line text-[13.5px] leading-relaxed text-ink">
                      {assistantResult.answer}
                    </p>
                    {assistantResult.items.length > 0 ? (
                      <ul className="mt-3 divide-y divide-line/70 border-t border-line/70">
                        {assistantResult.items.map((item, index) => (
                          <li
                            key={`${item.label}-${index}`}
                            className="flex items-start justify-between gap-3 py-2"
                          >
                            <div className="min-w-0">
                              {item.href ? (
                                <Link
                                  href={item.href}
                                  className="font-display text-[13px] font-medium text-ink hover:text-brand"
                                >
                                  {item.label}
                                </Link>
                              ) : (
                                <span className="font-display text-[13px] font-medium text-ink">
                                  {item.label}
                                </span>
                              )}
                              {item.detail ? (
                                <div className="text-[12px] text-muted">
                                  {item.detail}
                                </div>
                              ) : null}
                            </div>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                    {assistantResult.links.length > 0 ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        {assistantResult.links.map((link) => (
                          <Link
                            key={`${link.href}-${link.label}`}
                            href={link.href}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1.5 font-display text-[12.5px] font-medium text-ink transition-colors hover:border-brand/40 hover:text-brand"
                          >
                            {link.label}
                            <ArrowRight size={12} />
                          </Link>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}

                <p className="flex items-center gap-1.5 text-[11.5px] text-subtle">
                  <ShieldCheck size={13} />
                  Answers respect your role and workspace permissions.
                </p>
              </Card>
            </section>

            <section
              aria-labelledby="docsdrafter-card-title"
              className="lg:col-span-4"
            >
              <Card className="flex h-full flex-col justify-between gap-4 border-brand/20 bg-lavender/45 p-5">
                <div className="flex items-start justify-between gap-3">
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-white shadow-l1">
                    <FileText size={18} />
                  </span>
                  <Badge className="border-brand/20 bg-white text-brand">
                    Document workspace
                  </Badge>
                </div>
                <div>
                  <h2
                    id="docsdrafter-card-title"
                    className="font-display text-[17px] font-semibold tracking-tight text-ink"
                  >
                    Go to DocsDrafter
                  </h2>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-muted">
                    Draft, review, and export employment letters, contracts, and
                    policies with AI-assisted editing in one workspace.
                  </p>
                </div>
                {docsHref ? (
                  <Link href={docsHref} className="block">
                    <Button variant="primary" className="w-full">
                      {hrAdmin ? "Go to DocsDrafter" : "Open document repository"}
                      <ArrowRight size={14} />
                    </Button>
                  </Link>
                ) : (
                  <div className="rounded-lg border border-line bg-white/70 px-3 py-2 text-[12px] text-muted">
                    {company?.documentsEnabled
                      ? "DocsDrafter drafting is available to company and HR admins."
                      : "DocsDrafter is not enabled for this workspace yet."}
                  </div>
                )}
              </Card>
            </section>
          </div>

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

          {/* Departments (clickable cards -> department management on Employees) */}
          {overview?.departments && overview.departments.length > 0 ? (
            <section className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-3">
                <h2 className="font-display text-[18px] font-semibold text-ink">Departments</h2>
                <Link href="/employees" className="text-xs font-medium text-brand hover:underline">
                  Manage departments
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {overview.departments.map((dept) => (
                  <Link key={dept.id} href="/employees" className="block h-full">
                    <Card className="flex h-full flex-col justify-between gap-3 p-5 transition-colors hover:border-brand/40">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-[15px] font-semibold text-ink">
                          {dept.name}
                        </span>
                        <span className="rounded bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand uppercase tracking-wider">
                          {dept.code}
                        </span>
                      </div>
                      {dept.description ? (
                        <p className="text-xs text-muted line-clamp-2">{dept.description}</p>
                      ) : null}
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-[20px] font-semibold tabular-nums text-ink">
                          {dept.employeeCount}
                        </span>
                        <span className="text-xs text-muted">employees</span>
                      </div>
                    </Card>
                  </Link>
                ))}
              </div>
            </section>
          ) : null}

          {/* Primary 12-Column Workspace Grid */}
          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Left 8 Columns: Recent Documents */}
            <div className="flex flex-col gap-6 lg:col-span-8">
              {company?.documentsEnabled && hrAdmin ? (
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
