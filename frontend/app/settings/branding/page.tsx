"use client";

import { Check, Palette, Plus, Trash2, Upload } from "lucide-react";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

type Branding = {
  id: string;
  company_name: string;
  registered_name: string;
  address: string;
  email: string;
  phone: string;
  website: string;
  registration_number: string;
  primary_color: string;
  secondary_color: string;
  has_logo: boolean;
};

type Letterhead = {
  id: string;
  name: string;
  category: string;
  is_default: boolean;
  header_layout: string;
  header_alignment: string;
  footer_text: string;
  confidentiality_notice: string;
  reference_prefix: string;
};

export default function BrandingSettingsPage() {
  const [branding, setBranding] = React.useState<Branding | null>(null);
  const [letterheads, setLetterheads] = React.useState<Letterhead[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [savedMsg, setSavedMsg] = React.useState("");

  const [lhName, setLhName] = React.useState("");
  const [lhLayout, setLhLayout] = React.useState("logo_left");
  const [lhFooter, setLhFooter] = React.useState("");
  const [lhDefault, setLhDefault] = React.useState(true);

  const logoInputRef = React.useRef<HTMLInputElement | null>(null);

  const load = React.useCallback(async () => {
    const [b, lhs] = await Promise.all([
      api<Branding>("/api/company/branding"),
      api<Letterhead[]>("/api/company/branding/letterheads"),
    ]);
    setBranding(b);
    setLetterheads(lhs);
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    if (!branding) return;
    setSaving(true);
    setSavedMsg("");
    try {
      const updated = await api<Branding>("/api/company/branding", {
        method: "PATCH",
        body: JSON.stringify({
          company_name: branding.company_name,
          registered_name: branding.registered_name,
          address: branding.address,
          email: branding.email,
          phone: branding.phone,
          website: branding.website,
          registration_number: branding.registration_number,
          primary_color: branding.primary_color,
          secondary_color: branding.secondary_color,
        }),
      });
      setBranding(updated);
      setSavedMsg("Branding saved");
    } finally {
      setSaving(false);
    }
  }

  async function handleLogoUpload(file: File | undefined) {
    if (!file) return;
    const form = new FormData();
    form.append("file", file);
    const csrf = document.cookie
      .split("; ")
      .find((c) => c.startsWith("dd_csrf="))
      ?.split("=")[1];
    const res = await fetch("/api/company/branding/logo", {
      method: "POST",
      credentials: "include",
      headers: csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {},
      body: form,
    });
    if (res.ok) {
      await load();
    }
  }

  async function createLetterhead(e: React.FormEvent) {
    e.preventDefault();
    if (!lhName.trim()) return;
    await api("/api/company/branding/letterheads", {
      method: "POST",
      body: JSON.stringify({
        name: lhName.trim(),
        header_layout: lhLayout,
        footer_text: lhFooter,
        is_default: lhDefault,
      }),
    });
    setLhName("");
    setLhFooter("");
    await load();
  }

  async function deleteLetterhead(id: string) {
    await api(`/api/company/branding/letterheads/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-5xl space-y-8 p-6">
        <div>
          <h1 className="text-2xl font-semibold text-ink flex items-center gap-2">
            <Palette className="h-6 w-6 text-brand" />
            Company Branding & Letterheads
          </h1>
          <p className="text-sm text-muted">
            Configure your corporate identity, logo, and reusable letterheads for PDF & DOCX exports.
          </p>
        </div>

        {branding && (
          <form onSubmit={(e) => void saveBranding(e)} className="rounded-xl border border-line bg-surface p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
              <div className="flex items-center gap-4">
                {branding.has_logo ? (
                  <img
                    src={`/api/company/branding/logo?t=${Date.now()}`}
                    alt="Company logo"
                    className="h-14 w-14 rounded-lg border border-line object-contain bg-white p-1"
                  />
                ) : (
                  <div className="flex h-14 w-14 items-center justify-center rounded-lg border border-dashed border-line text-xs text-muted">
                    No Logo
                  </div>
                )}
                <div>
                  <Button type="button" variant="secondary" size="compact" onClick={() => logoInputRef.current?.click()}>
                    <Upload className="mr-2 h-4 w-4" />
                    Upload Logo
                  </Button>
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="hidden"
                    onChange={(e) => void handleLogoUpload(e.target.files?.[0])}
                  />
                </div>
              </div>
              {savedMsg && (
                <span className="inline-flex items-center gap-1 text-sm text-emerald-600">
                  <Check className="h-4 w-4" /> {savedMsg}
                </span>
              )}
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted">Company Name</label>
                <input
                  value={branding.company_name}
                  onChange={(e) => setBranding({ ...branding, company_name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Registered Name</label>
                <input
                  value={branding.registered_name}
                  onChange={(e) => setBranding({ ...branding, registered_name: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Email</label>
                <input
                  value={branding.email}
                  onChange={(e) => setBranding({ ...branding, email: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Phone</label>
                <input
                  value={branding.phone}
                  onChange={(e) => setBranding({ ...branding, phone: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Website</label>
                <input
                  value={branding.website}
                  onChange={(e) => setBranding({ ...branding, website: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Registration Number</label>
                <input
                  value={branding.registration_number}
                  onChange={(e) => setBranding({ ...branding, registration_number: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-xs font-medium text-muted">Address</label>
                <input
                  value={branding.address}
                  onChange={(e) => setBranding({ ...branding, address: e.target.value })}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Primary Color</label>
                <input
                  type="color"
                  value={branding.primary_color}
                  onChange={(e) => setBranding({ ...branding, primary_color: e.target.value })}
                  className="mt-1 h-10 w-24 rounded border border-line bg-canvas"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Secondary Color</label>
                <input
                  type="color"
                  value={branding.secondary_color}
                  onChange={(e) => setBranding({ ...branding, secondary_color: e.target.value })}
                  className="mt-1 h-10 w-24 rounded border border-line bg-canvas"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" disabled={saving}>
                {saving ? "Saving..." : "Save Branding"}
              </Button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-line bg-surface p-6 space-y-5">
          <h2 className="text-lg font-semibold text-ink">Letterhead Templates</h2>
          <form onSubmit={(e) => void createLetterhead(e)} className="grid grid-cols-1 gap-3 sm:grid-cols-4 items-end">
            <div>
              <label className="text-xs font-medium text-muted">Name</label>
              <input
                value={lhName}
                onChange={(e) => setLhName(e.target.value)}
                placeholder="Standard Corporate"
                required
                className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-muted">Header Layout</label>
              <select
                value={lhLayout}
                onChange={(e) => setLhLayout(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              >
                <option value="logo_left">Logo Left</option>
                <option value="logo_center">Logo Center</option>
                <option value="logo_right">Logo Right</option>
                <option value="split">Split Header</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-muted">Footer Text</label>
              <input
                value={lhFooter}
                onChange={(e) => setLhFooter(e.target.value)}
                placeholder="Confidential"
                className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <Button type="submit">
              <Plus className="mr-2 h-4 w-4" /> Add Letterhead
            </Button>
          </form>

          <div className="divide-y divide-line">
            {letterheads.map((lh) => (
              <div key={lh.id} className="flex items-center justify-between py-3 text-sm">
                <div>
                  <div className="font-medium text-ink">
                    {lh.name}{" "}
                    {lh.is_default && (
                      <span className="ml-2 rounded bg-lavender px-2 py-0.5 text-xs text-brand">Default</span>
                    )}
                  </div>
                  <div className="text-xs text-muted">
                    Layout: {lh.header_layout} · Footer: {lh.footer_text || "—"}
                  </div>
                </div>
                <Button variant="ghost" size="compact" onClick={() => void deleteLetterhead(lh.id)}>
                  <Trash2 className="h-4 w-4 text-red-500" />
                </Button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
