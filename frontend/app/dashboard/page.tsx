"use client";

import {
  Briefcase,
  Calendar,
  ClipboardCheck,
  FileText,
  FolderOpen,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Card, Spinner } from "@/components/ui/card";
import { apiGet } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { CompanyOverview, DocumentSummary } from "@/lib/types";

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

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="font-display text-[22px] font-semibold text-ink">
          {company?.name || "Company home"}
        </h1>
        <p className="mt-1 text-[13.5px] text-muted">
          {roleSubtitle} · Status:{" "}
          <span className="font-medium text-ink">{company?.status || "active"}</span>
        </p>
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
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {cards
              .filter((card) => card.show !== false)
              .map((card) => (
                <Link key={card.label} href={card.href}>
                  <Card className="flex items-center gap-3 p-4 transition-colors hover:border-brand/40">
                    <span className="flex h-9 w-9 items-center justify-center rounded-md bg-lavender text-brand">
                      <card.icon size={16} />
                    </span>
                    <span>
                      <span className="block font-display text-[20px] font-semibold text-ink">
                        {card.value}
                      </span>
                      <span className="block text-[12.5px] text-muted">{card.label}</span>
                    </span>
                  </Card>
                </Link>
              ))}
          </div>

          {company?.documentsEnabled && hrAdmin ? (
            <section className="mt-8">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="font-display text-[16px] font-semibold text-ink">
                  Recent documents
                </h2>
                <Link
                  href="/documents"
                  className="text-[12.5px] font-medium text-brand hover:underline"
                >
                  View all
                </Link>
              </div>
              <Card className="divide-y divide-line">
                {(overview?.recentDocuments ?? []).length === 0 ? (
                  <p className="px-4 py-6 text-[13px] text-muted">No documents yet.</p>
                ) : (
                  overview?.recentDocuments.map((doc: DocumentSummary) => (
                    <Link
                      key={doc.id}
                      href={`/documents/${doc.id}`}
                      className="block px-4 py-3 hover:bg-canvas"
                    >
                      <span className="font-display text-[14px] font-medium text-ink">
                        {doc.title}
                      </span>
                      <span className="mt-0.5 block text-[12.5px] text-subtle">
                        {doc.status} · {doc.wordCount} words
                      </span>
                    </Link>
                  ))
                )}
              </Card>
            </section>
          ) : null}
        </>
      )}
    </AppShell>
  );
}
