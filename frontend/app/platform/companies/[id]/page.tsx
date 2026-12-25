"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import type { Company } from "@/lib/types";

export default function CompanyDetailPage() {
  return (
    <RequireAuth>
      <Detail />
    </RequireAuth>
  );
}

function Detail() {
  const params = useParams<{ id: string }>();
  const [company, setCompany] = React.useState<Company | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [form, setForm] = React.useState({
    name: "",
    contactEmail: "",
    phone: "",
    address: "",
    industry: "",
  });

  const load = React.useCallback(async () => {
    const next = await apiGet<Company>(`/api/platform/companies/${params.id}`);
    setCompany(next);
    setForm({
      name: next.name,
      contactEmail: next.contactEmail,
      phone: next.phone,
      address: next.address,
      industry: next.industry,
    });
  }, [params.id]);

  React.useEffect(() => {
    if (!params.id) return;
    load().catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, [load, params.id]);

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      setCompany(await apiPatch<Company>(`/api/platform/companies/${params.id}`, form));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  }

  async function toggle(flag: "employeesEnabled" | "recruitmentEnabled" | "documentsEnabled") {
    if (!company) return;
    setError(null);
    try {
      setCompany(
        await apiPatch<Company>(`/api/platform/companies/${params.id}`, {
          [flag]: !company[flag],
        }),
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update service");
    }
  }

  async function setStatus(action: "approve" | "suspend") {
    setError(null);
    try {
      setCompany(await apiPost<Company>(`/api/platform/companies/${params.id}/${action}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update status");
    }
  }

  async function deactivate(userId: string) {
    setError(null);
    try {
      await apiPatch(`/api/platform/users/${userId}`, { isActive: false });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not deactivate");
    }
  }

  return (
    <AppShell>
      <Link href="/platform" className="text-[12.5px] font-medium text-brand hover:underline">
        All companies
      </Link>
      <h1 className="mt-2 font-display text-[22px] font-semibold text-ink">
        {company?.name || "Company"}
      </h1>
      <p className="mt-1 mb-5 text-[13.5px] capitalize text-muted">{company?.status}</p>
      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {company ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <Card className="p-5">
            <form onSubmit={save} className="space-y-3">
              <Field label="Name">
                <Input
                  required
                  value={form.name}
                  onChange={(event) => setForm({ ...form, name: event.target.value })}
                />
              </Field>
              <Field label="Contact email">
                <Input
                  value={form.contactEmail}
                  onChange={(event) => setForm({ ...form, contactEmail: event.target.value })}
                />
              </Field>
              <Field label="Phone">
                <Input
                  value={form.phone}
                  onChange={(event) => setForm({ ...form, phone: event.target.value })}
                />
              </Field>
              <Field label="Industry">
                <Input
                  value={form.industry}
                  onChange={(event) => setForm({ ...form, industry: event.target.value })}
                />
              </Field>
              <Field label="Address">
                <Input
                  value={form.address}
                  onChange={(event) => setForm({ ...form, address: event.target.value })}
                />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" variant="primary">
                  Save
                </Button>
                {company.status !== "active" ? (
                  <Button type="button" onClick={() => setStatus("approve")}>
                    Approve
                  </Button>
                ) : (
                  <Button type="button" onClick={() => setStatus("suspend")}>
                    Suspend
                  </Button>
                )}
              </div>
            </form>
          </Card>

          <div className="space-y-6">
            <Card className="p-5">
              <h2 className="mb-3 font-display text-[16px] font-semibold text-ink">HR services</h2>
              <div className="space-y-2">
                {(
                  [
                    ["employeesEnabled", "Employees"],
                    ["recruitmentEnabled", "Recruitment"],
                    ["documentsEnabled", "Documents"],
                  ] as const
                ).map(([flag, label]) => (
                  <label key={flag} className="flex min-h-11 items-center justify-between gap-3 text-[13.5px] sm:min-h-9">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      className="h-5 w-5 accent-brand"
                      checked={company[flag]}
                      onChange={() => toggle(flag)}
                    />
                  </label>
                ))}
              </div>
            </Card>

            <Card className="p-5">
              <h2 className="mb-3 font-display text-[16px] font-semibold text-ink">Administrators</h2>
              <ul className="divide-y divide-line">
                {(company.users ?? []).map((person) => (
                  <li key={person.id} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <span className="block text-[13.5px] font-medium text-ink">
                        {person.name || person.email}
                      </span>
                      <span className="block text-[12px] text-subtle">
                        {person.email} · {person.role.replaceAll("_", " ")}
                        {person.isActive ? "" : " · inactive"}
                      </span>
                    </span>
                    {person.isActive ? (
                      <Button size="compact" onClick={() => deactivate(person.id)}>
                        Deactivate
                      </Button>
                    ) : null}
                  </li>
                ))}
                {(company.users ?? []).length === 0 ? (
                  <li className="py-2 text-[13px] text-muted">No accounts yet.</li>
                ) : null}
              </ul>
            </Card>
          </div>
        </div>
      ) : null}
    </AppShell>
  );
}
