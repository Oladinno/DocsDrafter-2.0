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
  logo_position: string;
  name_position: string;
  header_alignment: string;
  header_spacing: number;
  show_contact_in_header: boolean;
  footer_text: string;
  show_contact_in_footer: boolean;
  show_website_in_footer: boolean;
  show_page_numbers: boolean;
  confidentiality_notice: string;
  reference_prefix: string;
};

function letterheadPayload(lh: Letterhead, overrides: Partial<Letterhead> = {}) {
  const merged = { ...lh, ...overrides };
  return {
    name: merged.name,
    category: merged.category,
    is_default: merged.is_default,
    header_layout: merged.header_layout,
    logo_position: merged.logo_position,
    name_position: merged.name_position,
    header_alignment: merged.header_alignment,
    header_spacing: merged.header_spacing,
    show_contact_in_header: merged.show_contact_in_header,
    footer_text: merged.footer_text,
    show_contact_in_footer: merged.show_contact_in_footer,
    show_website_in_footer: merged.show_website_in_footer,
    show_page_numbers: merged.show_page_numbers,
    confidentiality_notice: merged.confidentiality_notice,
    reference_prefix: merged.reference_prefix,
  };
}

export default function BrandingSettingsPage() {
  const [branding, setBranding] = React.useState<Branding | null>(null);
  const [letterheads, setLetterheads] = React.useState<Letterhead[]>([]);
  const [saving, setSaving] = React.useState(false);
  const [savedMsg, setSavedMsg] = React.useState("");
  const [error, setError] = React.useState<string | null>(null);
  const [logoVersion, setLogoVersion] = React.useState(0);

  const [lhName, setLhName] = React.useState("");
  const [lhLayout, setLhLayout] = React.useState("logo_left");
  const [lhFooter, setLhFooter] = React.useState("");
  const [lhDefault, setLhDefault] = React.useState(true);

  const logoInputRef = React.useRef<HTMLInputElement | null>(null);

  const load = React.useCallback(async () => {
    try {
      const [b, lhs] = await Promise.all([
        api<Branding>("/api/company/branding"),
        api<Letterhead[]>("/api/company/branding/letterheads"),
      ]);
      setBranding(b);
      setLetterheads(lhs);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load branding");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  async function saveBranding(e: React.FormEvent) {
    e.preventDefault();
    if (!branding) return;
    setSaving(true);
    setSavedMsg("");
    setError(null);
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save branding");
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
    if (!res.ok) {
      const err = await res.json().catch(() => ({ detail: "Logo upload failed" }));
      setError(err.detail || "Logo upload failed");
      return;
    }
    setLogoVersion((version) => version + 1);
    await load();
  }

  async function createLetterhead(e: React.FormEvent) {
    e.preventDefault();
    if (!lhName.trim()) return;
    setError(null);
    try {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create letterhead");
    }
  }

  async function makeDefaultLetterhead(lh: Letterhead) {
    setError(null);
    try {
      await api(`/api/company/branding/letterheads/${lh.id}`, {
        method: "PATCH",
        body: JSON.stringify(letterheadPayload(lh, { is_default: true })),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update letterhead");
    }
  }

  async function deleteLetterhead(id: string) {
    setError(null);
    try {
      await api(`/api/company/branding/letterheads/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete letterhead");
    }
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

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-danger">
            {error}
          </p>
        ) : null}

        {branding && (
          <form onSubmit={(e) => void saveBranding(e)} className="rounded-xl border border-line bg-surface p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-line pb-4">
              <div className="flex items-center gap-4">
                {branding.has_logo ? (
                  <img
                    src={`/api/company/branding/logo?v=${logoVersion}`}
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
          <form onSubmit={(e) => void createLetterhead(e)} className="grid grid-cols-1 gap-3 items-end sm:grid-cols-2 lg:grid-cols-5">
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
            <label className="flex min-h-10 items-center gap-2 text-sm text-ink">
              <input
                type="checkbox"
                checked={lhDefault}
                onChange={(e) => setLhDefault(e.target.checked)}
                className="h-4 w-4 rounded border-line"
              />
              Default letterhead
            </label>
            <Button type="submit">
              <Plus className="mr-2 h-4 w-4" /> Add Letterhead
            </Button>
          </form>

          <div className="rounded-lg border border-line bg-canvas p-4">
            <div className="mb-2 text-xs font-medium uppercase tracking-wider text-muted">
              Live Document Preview
            </div>
            <div className="mx-auto max-w-md rounded-md border border-line bg-white p-6 shadow-l1">
              <div
                className={`flex items-center gap-3 border-b-2 pb-3 ${
                  lhLayout === "logo_center"
                    ? "flex-col text-center"
                    : lhLayout === "logo_right"
                      ? "flex-row-reverse text-right"
                      : lhLayout === "split"
                        ? "justify-between"
                        : "justify-start text-left"
                }`}
                style={{ borderColor: branding?.primary_color || "#5145cd" }}
              >
                {branding?.has_logo ? (
                  <img
                    src={`/api/company/branding/logo?v=${logoVersion}`}
                    alt="Company logo"
                    className="h-8 w-auto object-contain"
                  />
                ) : (
                  <div
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded text-xs font-bold text-white"
                    style={{ backgroundColor: branding?.primary_color || "#5145cd" }}
                  >
                    LOGO
                  </div>
                )}
                <div className="min-w-0">
                  <div
                    className="truncate text-sm font-semibold"
                    style={{ color: branding?.primary_color || "#171923" }}
                  >
                    {lhName.trim() || "Standard Corporate"}
                  </div>
                  <div className="text-[11px] text-muted">Official Company Document</div>
                </div>
              </div>

              <div className="my-5 space-y-2">
                <div className="h-2.5 w-1/3 rounded bg-line" />
                <div className="h-2 w-full rounded bg-canvas" />
                <div className="h-2 w-11/12 rounded bg-canvas" />
                <div className="h-2 w-4/5 rounded bg-canvas" />
                <div className="pt-2">
                  <div className="h-2 w-full rounded bg-canvas" />
                  <div className="mt-1.5 h-2 w-3/4 rounded bg-canvas" />
                </div>
              </div>

              <div
                className="border-t pt-2 text-center text-[11px]"
                style={{
                  borderColor: branding?.secondary_color || "#e6e8ef",
                  color: branding?.secondary_color || "#667085",
                }}
              >
                {lhFooter.trim() || "Confidential — Internal & Authorized Recipients Only"}
              </div>
            </div>
          </div>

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
                <div className="flex items-center gap-2">
                  {!lh.is_default && (
                    <Button variant="secondary" size="compact" onClick={() => void makeDefaultLetterhead(lh)}>
                      Set default
                    </Button>
                  )}
                  <Button variant="ghost" size="compact" onClick={() => void deleteLetterhead(lh.id)}>
                    <Trash2 className="h-4 w-4 text-red-500" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
