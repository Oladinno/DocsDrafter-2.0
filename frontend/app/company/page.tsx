"use client";

import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { apiGet, apiPatch, apiPost } from "@/lib/api";
import type { Company, User } from "@/lib/types";

const ROLES = ["company_admin", "hr_admin", "recruiter", "manager", "employee"];

export default function CompanyPage() {
  return (
    <RequireAuth>
      <CompanyProfile />
    </RequireAuth>
  );
}

function CompanyProfile() {
  const [company, setCompany] = React.useState<Company | null>(null);
  const [users, setUsers] = React.useState<User[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [tempCreds, setTempCreds] = React.useState<{ email: string; password: string } | null>(null);
  const [copiedCreds, setCopiedCreds] = React.useState(false);
  const [form, setForm] = React.useState({
    name: "",
    contactEmail: "",
    phone: "",
    address: "",
    industry: "",
  });
  const [member, setMember] = React.useState({
    name: "",
    email: "",
    password: "",
    role: "hr_admin",
  });

  const load = React.useCallback(async () => {
    const [profile, people] = await Promise.all([
      apiGet<Company>("/api/company"),
      apiGet<User[]>("/api/company/users"),
    ]);
    setCompany(profile);
    setUsers(people);
    setForm({
      name: profile.name,
      contactEmail: profile.contactEmail,
      phone: profile.phone,
      address: profile.address,
      industry: profile.industry,
    });
  }, []);

  React.useEffect(() => {
    load().catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, [load]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      const next = await apiPatch<Company>("/api/company", form);
      setCompany(next);
      setNotice("Company profile saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save");
    }
  }

  async function addUser(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    try {
      const created = await apiPost<User & { temporaryPassword: string }>(
        "/api/company/users",
        member,
      );
      setTempCreds({ email: created.email, password: created.temporaryPassword });
      setCopiedCreds(false);
      setNotice("Account created.");
      setMember({ name: "", email: "", password: "", role: "hr_admin" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create user");
    }
  }

  async function toggleActive(userId: string, isActive: boolean) {
    setError(null);
    try {
      await apiPatch(`/api/company/users/${userId}`, { isActive });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update user status");
    }
  }

  async function changeRole(userId: string, role: string) {
    setError(null);
    try {
      await apiPatch(`/api/company/users/${userId}`, { role });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update role");
    }
  }

  return (
    <AppShell>
      <h1 className="font-display text-[22px] font-semibold text-ink">Company profile</h1>
      <p className="mt-1 mb-6 text-[13.5px] text-muted">
        {company ? `${company.name} · ${company.status}` : "Loading…"}
      </p>
      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mb-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[13px] text-emerald-800">
          {notice}
        </p>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-4 font-display text-[16px] font-semibold text-ink">Profile</h2>
          <form onSubmit={saveProfile} className="space-y-3">
            <Field label="Name">
              <Input
                required
                value={form.name}
                onChange={(event) => setForm({ ...form, name: event.target.value })}
              />
            </Field>
            <Field label="Contact email">
              <Input
                type="email"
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
            <Button type="submit" variant="primary">
              Save profile
            </Button>
          </form>
        </Card>

        <Card className="p-5">
          <h2 className="mb-4 font-display text-[16px] font-semibold text-ink">Team accounts</h2>
          <form onSubmit={addUser} className="space-y-3">
            <Field label="Name">
              <Input
                value={member.name}
                onChange={(event) => setMember({ ...member, name: event.target.value })}
              />
            </Field>
            <Field label="Email">
              <Input
                required
                type="email"
                value={member.email}
                onChange={(event) => setMember({ ...member, email: event.target.value })}
              />
            </Field>
            <Field label="Password">
              <Input
                required
                minLength={8}
                type="text"
                value={member.password}
                onChange={(event) => setMember({ ...member, password: event.target.value })}
              />
            </Field>
            <Field label="Role">
              <select
                className="focus-ring h-11 w-full rounded-lg border border-line bg-white px-3 text-[13.5px] sm:h-9"
                value={member.role}
                onChange={(event) => setMember({ ...member, role: event.target.value })}
              >
                {ROLES.map((role) => (
                  <option key={role} value={role}>
                    {role.replaceAll("_", " ")}
                  </option>
                ))}
              </select>
            </Field>
            <Button type="submit" variant="primary">
              Create account
            </Button>
          </form>

          <ul className="mt-5 divide-y divide-line">
            {users.map((person) => (
              <li key={person.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                <span>
                  <span className="block text-[13.5px] font-medium text-ink">
                    {person.name || person.email}
                  </span>
                  <span className="block text-[12px] text-subtle">
                    {person.email} · {person.role.replaceAll("_", " ")}
                    {person.isActive ? "" : " · inactive"}
                  </span>
                </span>
                <div className="flex items-center gap-2">
                  <select
                    value={person.role}
                    onChange={(e) => changeRole(person.id, e.target.value)}
                    className="h-8 rounded-lg border border-line bg-white px-2 text-xs text-ink"
                  >
                    {ROLES.map((role) => (
                      <option key={role} value={role}>
                        {role.replaceAll("_", " ")}
                      </option>
                    ))}
                  </select>
                  {person.isActive ? (
                    <Button
                      type="button"
                      size="compact"
                      variant="secondary"
                      onClick={() => toggleActive(person.id, false)}
                    >
                      Deactivate
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      size="compact"
                      onClick={() => toggleActive(person.id, true)}
                    >
                      Reactivate
                    </Button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Card>
      </div>
      <Dialog
        open={Boolean(tempCreds)}
        onClose={() => setTempCreds(null)}
        title="Temporary Account Credentials"
        description="Share these one-time credentials with the user. They will not be shown again."
      >
        {tempCreds ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-canvas p-3 text-[13px]">
              <div>
                <span className="text-muted">Email: </span>
                <span className="font-mono font-medium text-ink">{tempCreds.email}</span>
              </div>
              <div className="mt-1">
                <span className="text-muted">Temporary password: </span>
                <span className="font-mono font-semibold text-ink">{tempCreds.password}</span>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(
                    `Email: ${tempCreds.email}\nTemporary password: ${tempCreds.password}`,
                  );
                  setCopiedCreds(true);
                }}
              >
                {copiedCreds ? "Copied!" : "Copy credentials"}
              </Button>
              <Button type="button" variant="primary" onClick={() => setTempCreds(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </AppShell>
  );
}
