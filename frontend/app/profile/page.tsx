"use client";

import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { useAuth } from "@/lib/auth";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, Input } from "@/components/ui/input";
import { apiPatch } from "@/lib/api";

export default function ProfilePage() {
  return (
    <RequireAuth>
      <ProfileView />
    </RequireAuth>
  );
}

function ProfileView() {
  const { user, refresh } = useAuth();
  const [name, setName] = React.useState(user?.name || "");
  const [currentPassword, setCurrentPassword] = React.useState("");
  const [newPassword, setNewPassword] = React.useState("");
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (user?.name) setName(user.name);
  }, [user?.name]);

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    setError(null);
    try {
      await apiPatch("/api/auth/me", {
        name: name.trim(),
        ...(newPassword
          ? { current_password: currentPassword, new_password: newPassword }
          : {}),
      });
      setCurrentPassword("");
      setNewPassword("");
      await refresh();
      setMessage("Profile updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-xl space-y-6">
        <div>
          <h1 className="font-display text-xl font-bold text-ink">My Profile</h1>
          <p className="text-sm text-muted">Update your display name or change your password.</p>
        </div>

        <Card className="p-6">
          <form onSubmit={handleSave} className="space-y-4">
            <Field label="Email">
              <Input value={user?.email || ""} disabled />
            </Field>
            <Field label="Full Name">
              <Input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
              />
            </Field>
            <div className="border-t border-line pt-4 space-y-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                Change Password (optional)
              </div>
              <Field label="Current Password">
                <Input
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                />
              </Field>
              <Field label="New Password">
                <Input
                  type="password"
                  minLength={8}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                />
              </Field>
            </div>

            {error && <p className="text-xs text-rose-600">{error}</p>}
            {message && <p className="text-xs text-emerald-700">{message}</p>}

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Changes"}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </AppShell>
  );
}
