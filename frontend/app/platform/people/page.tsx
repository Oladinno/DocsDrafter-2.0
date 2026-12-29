"use client";

import * as React from "react";

import { AppShell, RequireAuth, SearchInput } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { apiGet, apiPost } from "@/lib/api";
import type { PlatformEmployee, User } from "@/lib/types";

export default function PeoplePage() {
  return (
    <RequireAuth>
      <People />
    </RequireAuth>
  );
}

function People() {
  const [tab, setTab] = React.useState<"users" | "owners" | "employees">("users");
  const [query, setQuery] = React.useState("");
  const [users, setUsers] = React.useState<User[] | null>(null);
  const [promotingId, setPromotingId] = React.useState<string | null>(null);
  const [people, setPeople] = React.useState<PlatformEmployee[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  const handlePromoteToOwner = async (userId: string) => {
    setPromotingId(userId);
    setError(null);
    try {
      const updated = await apiPost<User>(`/api/platform/users/${userId}/promote-owner`, {});
      setUsers((prev) =>
        prev ? prev.map((u) => (u.id === userId ? updated : u)) : prev
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to promote user");
    } finally {
      setPromotingId(null);
    }
  };

  React.useEffect(() => {
    const timer = window.setTimeout(() => {
      setError(null);
      const params = new URLSearchParams();
      if (query) params.set("q", query);

      if (tab === "employees") {
        apiGet<PlatformEmployee[]>(`/api/platform/employees?${params.toString()}`)
          .then(setPeople)
          .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
      } else {
        if (tab === "owners") params.set("account_type", "owner");
        apiGet<User[]>(`/api/platform/users?${params.toString()}`)
          .then(setUsers)
          .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
      }
    }, 200);
    return () => window.clearTimeout(timer);
  }, [query, tab]);

  return (
    <AppShell
      search={<SearchInput value={query} onChange={setQuery} placeholder="Search users, owners, or employees…" />}
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="font-display text-[22px] font-semibold text-ink">
          Platform Users &amp; People
        </h1>
        <div className="flex items-center gap-1 rounded-lg border border-line bg-white p-1 text-xs font-medium">
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`rounded-md px-3 py-1.5 transition ${
              tab === "users" ? "bg-brand text-white" : "text-muted hover:text-ink"
            }`}
          >
            All Users
          </button>
          <button
            type="button"
            onClick={() => setTab("owners")}
            className={`rounded-md px-3 py-1.5 transition ${
              tab === "owners" ? "bg-brand text-white" : "text-muted hover:text-ink"
            }`}
          >
            Company Owners
          </button>
          <button
            type="button"
            onClick={() => setTab("employees")}
            className={`rounded-md px-3 py-1.5 transition ${
              tab === "employees" ? "bg-brand text-white" : "text-muted hover:text-ink"
            }`}
          >
            Employees
          </button>
        </div>
      </div>

      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}

      {tab === "employees" ? (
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
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full min-w-[680px] text-left text-[13px]">
            <thead className="border-b border-line text-[12px] uppercase tracking-wide text-subtle">
              <tr>
                <th className="px-4 py-2 font-medium">User</th>
                <th className="px-4 py-2 font-medium">Account Type</th>
                <th className="px-4 py-2 font-medium">Role</th>
                <th className="px-4 py-2 font-medium">Company / Owned</th>
                <th className="px-4 py-2 font-medium">Status</th>
                <th className="px-4 py-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {(users ?? []).map((u) => (
                <tr key={u.id} className="border-b border-line last:border-0">
                  <td className="px-4 py-3">
                    <div className="font-medium text-ink">{u.name || "—"}</div>
                    <div className="text-[12px] text-subtle">{u.email}</div>
                  </td>
                  <td className="px-4 py-3 capitalize">
                    {(u.accountType || "hr_admin").replaceAll("_", " ")}
                  </td>
                  <td className="px-4 py-3 capitalize">{u.role.replaceAll("_", " ")}</td>
                  <td className="px-4 py-3">
                    {u.accountType === "owner" ? (
                      u.ownedCompanies && u.ownedCompanies.length > 0 ? (
                        <div className="flex flex-wrap gap-1">
                          {u.ownedCompanies.map((c) => (
                            <span
                              key={c.id}
                              className="rounded-full bg-lavender px-2 py-0.5 text-[11px] font-medium text-brand"
                            >
                              {c.name}
                            </span>
                          ))}
                        </div>
                      ) : (
                        <span className="text-muted">No companies</span>
                      )
                    ) : (
                      u.company?.name ?? <span className="text-muted">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                        u.isActive
                          ? "bg-emerald-50 text-emerald-700"
                          : "bg-red-50 text-red-700"
                      }`}
                    >
                      {u.isActive ? "Active" : "Inactive"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {u.accountType !== "owner" && u.accountType !== "super_admin" ? (
                      <button
                        type="button"
                        disabled={promotingId === u.id}
                        onClick={() => void handlePromoteToOwner(u.id)}
                        className="rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink shadow-xs transition hover:bg-canvas disabled:opacity-50 cursor-pointer"
                      >
                        {promotingId === u.id ? "Promoting…" : "Promote to Owner"}
                      </button>
                    ) : (
                      <span className="text-xs text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {users?.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted">No users found.</p>
          ) : null}
        </Card>
      )}
    </AppShell>
  );
}
