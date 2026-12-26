"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import type { Company } from "@/lib/types";

export default function PlatformPage() {
  return (
    <RequireAuth>
      <Companies />
    </RequireAuth>
  );
}

function Companies() {
  const router = useRouter();
  const [companies, setCompanies] = React.useState<Company[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [contactEmail, setContactEmail] = React.useState("");

  const load = React.useCallback(async () => {
    setCompanies(await apiGet<Company[]>("/api/platform/companies"));
  }, []);

  React.useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, [load]);

  async function createCompany(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const created = await apiPost<Company>("/api/platform/companies", {
        name,
        contactEmail,
      });
      setName("");
      setContactEmail("");
      router.push(`/platform/companies/${created.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create company");
    }
  }

  const [confirmDeleteId, setConfirmDeleteId] = React.useState<string | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  async function act(id: string, action: "approve" | "suspend" | "delete") {
    setError(null);
    if (action === "delete") {
      setConfirmDeleteId(id);
      return;
    }
    try {
      await apiPost(`/api/platform/companies/${id}/${action}`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    }
  }

  async function confirmDeleteCompany() {
    if (!confirmDeleteId) return;
    setDeleting(true);
    setError(null);
    try {
      await apiDelete(`/api/platform/companies/${confirmDeleteId}`);
      setConfirmDeleteId(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <AppShell>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-[22px] font-semibold text-ink">Companies</h1>
          <p className="mt-1 text-[13.5px] text-muted">
            Approve, suspend, and manage every company workspace.
          </p>
        </div>
        <form onSubmit={createCompany} className="flex flex-wrap items-end gap-2">
          <Field label="Company">
            <Input required value={name} onChange={(event) => setName(event.target.value)} />
          </Field>
          <Field label="Contact email">
            <Input
              type="email"
              value={contactEmail}
              onChange={(event) => setContactEmail(event.target.value)}
            />
          </Field>
          <Button type="submit" variant="primary">
            Create
          </Button>
        </form>
      </div>
      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-[13px]">
          <thead className="border-b border-line text-[12px] uppercase tracking-wide text-subtle">
            <tr>
              <th className="px-4 py-2 font-medium">Company</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">People</th>
              <th className="px-4 py-2 font-medium">Employees</th>
              <th className="px-4 py-2 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {(companies ?? []).map((company) => (
              <tr key={company.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <Link
                    href={`/platform/companies/${company.id}`}
                    className="font-medium text-ink hover:text-brand"
                  >
                    {company.name}
                  </Link>
                  <div className="text-[12px] text-subtle">{company.contactEmail}</div>
                </td>
                <td className="px-4 py-3 capitalize">{company.status}</td>
                <td className="px-4 py-3">{company.userCount}</td>
                <td className="px-4 py-3">{company.employeeCount}</td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {company.status !== "active" ? (
                      <Button size="compact" onClick={() => act(company.id, "approve")}>
                        Approve
                      </Button>
                    ) : (
                      <Button size="compact" onClick={() => act(company.id, "suspend")}>
                        Suspend
                      </Button>
                    )}
                    <Button size="compact" variant="danger" onClick={() => act(company.id, "delete")}>
                      Delete
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {companies?.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted">No companies yet.</p>
        ) : null}
      </Card>
      <ConfirmDialog
        open={Boolean(confirmDeleteId)}
        onClose={() => setConfirmDeleteId(null)}
        onConfirm={confirmDeleteCompany}
        title="Delete company"
        description="Delete this company and its workspace data? This cannot be undone."
        confirmLabel="Delete"
        busy={deleting}
      />
    </AppShell>
  );
}
