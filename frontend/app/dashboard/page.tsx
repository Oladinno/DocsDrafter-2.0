"use client";

import { Briefcase, FileText, Users } from "lucide-react";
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
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    apiGet<CompanyOverview>("/api/company/overview")
      .then(setOverview)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, []);

  const company = overview?.company ?? user?.company;
  const role = user?.role ?? "";
  const hrAdmin = role === "company_admin" || role === "hr_admin";
  const cards = [
    {
      label: "Employees",
      value: overview?.employeeCount ?? "—",
      href: "/employees",
      icon: Users,
      show:
        company?.employeesEnabled &&
        (hrAdmin || role === "manager" || role === "employee"),
    },
    {
      label: "Open jobs",
      value: overview?.openJobs ?? "—",
      href: "/recruitment",
      icon: Briefcase,
      show: company?.recruitmentEnabled && (hrAdmin || role === "recruiter"),
    },
    {
      label: "Documents",
      value: overview?.documentCount ?? "—",
      href: "/documents",
      icon: FileText,
      show: company?.documentsEnabled && hrAdmin,
    },
  ];

  return (
    <AppShell>
      <div className="mb-6">
        <h1 className="font-display text-[22px] font-semibold text-ink">
          {company?.name || "Company home"}
        </h1>
        <p className="mt-1 text-[13.5px] text-muted">
          Status: <span className="font-medium text-ink">{company?.status || "active"}</span>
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
          <div className="grid gap-3 sm:grid-cols-3">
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

          <section className="mt-8">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-[16px] font-semibold text-ink">
                Recent documents
              </h2>
              {company?.documentsEnabled &&
              (user?.role === "company_admin" || user?.role === "hr_admin") ? (
                <Link href="/documents" className="text-[12.5px] font-medium text-brand hover:underline">
                  View all
                </Link>
              ) : null}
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
                    <span className="font-display text-[14px] font-medium text-ink">{doc.title}</span>
                    <span className="mt-0.5 block text-[12.5px] text-subtle">
                      {doc.status} · {doc.wordCount} words
                    </span>
                  </Link>
                ))
              )}
            </Card>
          </section>
        </>
      )}
    </AppShell>
  );
}
