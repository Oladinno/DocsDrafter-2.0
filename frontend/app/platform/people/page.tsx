"use client";

import * as React from "react";

import { AppShell, RequireAuth, SearchInput } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { apiGet } from "@/lib/api";
import type { PlatformEmployee } from "@/lib/types";

export default function PeoplePage() {
  return (
    <RequireAuth>
      <People />
    </RequireAuth>
  );
}

function People() {
  const [query, setQuery] = React.useState("");
  const [people, setPeople] = React.useState<PlatformEmployee[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      apiGet<PlatformEmployee[]>(`/api/platform/employees?${params.toString()}`)
        .then(setPeople)
        .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query]);

  return (
    <AppShell
      search={<SearchInput value={query} onChange={setQuery} placeholder="Search people…" />}
    >
      <h1 className="mb-4 font-display text-[22px] font-semibold text-ink">People</h1>
      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      <Card className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-[13px]">
          <thead className="border-b border-line text-[12px] uppercase tracking-wide text-subtle">
            <tr>
              <th className="px-4 py-2 font-medium">Employee</th>
              <th className="px-4 py-2 font-medium">Company</th>
              <th className="px-4 py-2 font-medium">Title</th>
              <th className="px-4 py-2 font-medium">Status</th>
            </tr>
          </thead>
          <tbody>
            {(people ?? []).map((person) => (
              <tr key={person.id} className="border-b border-line last:border-0">
                <td className="px-4 py-3">
                  <div className="font-medium text-ink">
                    {person.firstName} {person.lastName}
                  </div>
                  <div className="text-[12px] text-subtle">
                    {person.employeeCode} · {person.email}
                  </div>
                </td>
                <td className="px-4 py-3">{person.companyName}</td>
                <td className="px-4 py-3">{person.jobTitle}</td>
                <td className="px-4 py-3 capitalize">{person.employmentStatus.replaceAll("_", " ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {people?.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted">No employees across companies.</p>
        ) : null}
      </Card>
    </AppShell>
  );
}
