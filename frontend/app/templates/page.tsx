"use client";

import { Copy, Eye, LayoutTemplate, Plus, Search, Sparkles, Trash2, X } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth, SearchInput } from "@/components/app-shell";
import { TemplateDialog } from "@/components/template-dialog";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Spinner } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { useToast } from "@/components/ui/toast";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import type { Template } from "@/lib/types";

function extractPlainText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { text?: string; content?: unknown[]; type?: string };
  if (typeof n.text === "string") return n.text;
  if (!Array.isArray(n.content)) return "";
  const parts = n.content.map(extractPlainText).filter(Boolean);
  return n.type === "doc" ? parts.join("\n\n") : parts.join("");
}

export default function TemplatesPage() {
  return (
    <RequireAuth>
      <Templates />
    </RequireAuth>
  );
}

function Templates() {
  const toast = useToast();
  const [templates, setTemplates] = React.useState<Template[] | null>(null);
  const [confirmDelete, setConfirmDelete] = React.useState<Template | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState<string>("all");
  const [active, setActive] = React.useState<Template | null>(null);
  const [showCreate, setShowCreate] = React.useState(false);
  const [newName, setNewName] = React.useState("");
  const [newDesc, setNewDesc] = React.useState("");
  const [newCategory, setNewCategory] = React.useState("Custom");
  const [newBody, setNewBody] = React.useState("");
  const [creating, setCreating] = React.useState(false);
  const [previewTemplate, setPreviewTemplate] = React.useState<Template | null>(null);
  const [previewText, setPreviewText] = React.useState<string>("");
  const [previewLoading, setPreviewLoading] = React.useState(false);
  const [employeeId, setEmployeeId] = React.useState<string | null>(null);
  const [employeePrefill, setEmployeePrefill] = React.useState<Record<string, string>>({});

  React.useEffect(() => {
    const eid = new URLSearchParams(window.location.search).get("employeeId");
    if (!eid) return;
    setEmployeeId(eid);
    apiGet<any>(`/api/employees/${eid}`)
      .then((emp) => {
        if (!emp) return;
        const fullName = `${emp.firstName || ""} ${emp.lastName || ""}`.trim();
        setEmployeePrefill({
          employee_name: fullName,
          candidate_name: fullName,
          name: fullName,
          email: emp.email || "",
          employee_email: emp.email || "",
          job_title: emp.jobTitle || "",
          role: emp.jobTitle || "",
          department: emp.departmentName || "",
          salary: emp.salary ? `${emp.currency || "NGN"} ${emp.salary}` : "",
          start_date: emp.hireDate ? String(emp.hireDate).slice(0, 10) : "",
        });
      })
      .catch(() => {});
  }, []);

  const loadTemplates = React.useCallback((q: string) => {
    const params = q ? `?q=${encodeURIComponent(q)}` : "";
    return apiGet<Template[]>(`/api/templates${params}`);
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      loadTemplates(query)
        .then((data) => !cancelled && setTemplates(data))
        .catch(() => !cancelled && setTemplates([]));
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, loadTemplates]);

  async function handleCreateTemplate(e: React.FormEvent) {
    e.preventDefault();
    setCreating(true);
    try {
      const paragraphs = (newBody || "Start writing here...")
        .split(/\n+/)
        .map((line) => ({
          type: "paragraph",
          content: line ? [{ type: "text", text: line }] : [],
        }));
      await apiPost<Template>("/api/templates", {
        name: newName,
        description: newDesc || "Custom template",
        category: newCategory || "Custom",
        icon: "file",
        fields: [],
        structure: { type: "doc", content: paragraphs },
      });
      setShowCreate(false);
      setNewName("");
      setNewDesc("");
      setNewCategory("Custom");
      setNewBody("");
      const updated = await loadTemplates(query);
      setTemplates(updated);
      toast.success("Template created");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create template");
    } finally {
      setCreating(false);
    }
  }

  async function handleDuplicateTemplate(template: Template) {
    try {
      await apiPost<Template>(`/api/templates/${template.id}/duplicate`);
      const updated = await loadTemplates(query);
      setTemplates(updated);
      toast.success("Template duplicated");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to duplicate template");
    }
  }

  function handleDeleteTemplate(template: Template) {
    if (template.isBuiltin) return;
    setConfirmDelete(template);
  }

  async function confirmDeleteTemplate() {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await apiDelete(`/api/templates/${confirmDelete.id}`);
      const updated = await loadTemplates(query);
      setTemplates(updated);
      toast.success(`Template "${confirmDelete.name}" deleted`);
      setConfirmDelete(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete template");
    } finally {
      setDeleting(false);
    }
  }

  async function handlePreview(template: Template, e: React.MouseEvent) {
    e.stopPropagation();
    setPreviewTemplate(template);
    setPreviewText("");
    setPreviewLoading(true);
    try {
      const res = await apiPost<{ content?: unknown; plainText?: string; preview?: string }>(
        `/api/templates/${template.id}/preview`,
        {},
      );
      const rendered =
        typeof res.content === "string"
          ? res.content
          : res.content
            ? extractPlainText(res.content)
            : "";
      setPreviewText(rendered || res.plainText || res.preview || template.preview || "No preview available.");
    } catch {
      setPreviewText(template.preview || "Could not load preview.");
    } finally {
      setPreviewLoading(false);
    }
  }

  const categoryNames = React.useMemo(() => {
    if (!templates) return [];
    return Array.from(new Set(templates.map((t) => t.category).filter(Boolean)));
  }, [templates]);

  const filteredTemplates = React.useMemo(() => {
    if (!templates) return null;
    if (selectedCategory === "all") return templates;
    return templates.filter((t) => t.category === selectedCategory);
  }, [templates, selectedCategory]);

  return (
    <AppShell
      actions={
        <Button variant="primary" onClick={() => setShowCreate(true)} className="gap-1.5">
          <Plus size={15} />
          <span className="hidden sm:inline">Create Template</span>
        </Button>
      }
    >
      <div className="flex flex-col gap-6">
        {/* Page Title & Primary CTA */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-ink">
              Template Gallery
            </h1>
            <p className="mt-1 text-[14px] text-muted">
              Pre-approved HR, legal, and onboarding templates with smart AI variable mapping.
            </p>
          </div>
          <Button variant="primary" onClick={() => setShowCreate(true)} className="shrink-0 gap-1.5">
            <Plus size={15} /> Create Template
          </Button>
        </section>

        {/* Category Tabs & Search */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Template categories"
            className="inline-flex max-w-full flex-wrap items-center gap-1 rounded-lg border border-line bg-white p-1 shadow-l1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === "all"}
              onClick={() => setSelectedCategory("all")}
              className={
                selectedCategory === "all"
                  ? "rounded-md bg-lavender px-3 py-1.5 font-display text-[13px] font-medium text-brand"
                  : "rounded-md px-3 py-1.5 font-display text-[13px] font-medium text-muted transition-colors hover:text-ink"
              }
            >
              All ({templates?.length ?? 0})
            </button>
            {categoryNames.map((cat) => (
              <button
                key={cat}
                type="button"
                role="tab"
                aria-selected={selectedCategory === cat}
                onClick={() => setSelectedCategory(cat)}
                className={
                  selectedCategory === cat
                    ? "rounded-md bg-lavender px-3 py-1.5 font-display text-[13px] font-medium text-brand"
                    : "rounded-md px-3 py-1.5 font-display text-[13px] font-medium text-muted transition-colors hover:text-ink"
                }
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search
              size={15}
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle"
            />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search templates"
              placeholder="Search templates..."
              className="focus-ring h-9 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-[13.5px] text-ink placeholder:text-subtle"
            />
          </div>
        </section>

        {filteredTemplates === null ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : filteredTemplates.length === 0 ? (
          <EmptyState
            title="No templates found"
            description="Try a different search term or category."
          />
        ) : (
          <section
            aria-label="Available templates"
            className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3"
          >
            {filteredTemplates.map((template) => (
              <article
                key={template.id}
                onClick={() => setActive(template)}
                className="flex h-full cursor-pointer flex-col justify-between gap-4 rounded-xl border border-line bg-white p-5 shadow-l1 transition-colors hover:border-brand/40"
              >
                <div className="flex flex-col gap-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-lavender text-brand">
                      <LayoutTemplate size={18} />
                    </span>
                    <Badge className="border-transparent bg-lavender text-brand">
                      <Sparkles size={11} className="mr-1" />
                      {template.fields.length > 0 ? `${template.fields.length} variables` : "Blank"}
                    </Badge>
                  </div>
                  <div className="flex flex-col gap-1">
                    <h2 className="font-display text-[14.5px] font-semibold text-ink">
                      {template.name}
                    </h2>
                    <p className="line-clamp-2 text-[13px] leading-5 text-muted">
                      {template.description}
                    </p>
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2 border-t border-line pt-3">
                  <span className="text-[12px] text-muted">
                    {template.category} · {template.isBuiltin ? "Built-in" : "Company"}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      title="Preview template"
                      onClick={(e) => handlePreview(template, e)}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-subtle transition-colors hover:bg-canvas hover:text-ink"
                    >
                      <Eye size={14} />
                    </button>
                    <button
                      type="button"
                      title="Duplicate template"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDuplicateTemplate(template);
                      }}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-subtle transition-colors hover:bg-canvas hover:text-ink"
                    >
                      <Copy size={14} />
                    </button>
                    {!template.isBuiltin ? (
                      <button
                        type="button"
                        title="Delete template"
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleDeleteTemplate(template);
                        }}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-subtle transition-colors hover:bg-red-50 hover:text-red-600"
                      >
                        <Trash2 size={14} />
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setActive(template);
                      }}
                      className="rounded-lg bg-lavender px-3 py-1.5 font-display text-[12.5px] font-medium text-brand transition-colors hover:bg-brand hover:text-white"
                    >
                      Use Template
                    </button>
                  </div>
                </div>
              </article>
            ))}
          </section>
        )}
      </div>

      <TemplateDialog
        template={active}
        employeeId={employeeId}
        employeePrefill={employeePrefill}
        onClose={() => setActive(null)}
      />

      {/* Create Custom Template Modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-lg rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">New Custom Template</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleCreateTemplate} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">Template Name</label>
                    <input
                      required
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                      placeholder="NDA Agreement"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Category</label>
                    <input
                      required
                      value={newCategory}
                      onChange={(e) => setNewCategory(e.target.value)}
                      className="mt-1 h-10 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                      placeholder="Legal"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Description</label>
                  <input
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                    placeholder="Short summary of when to use this template"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Initial Content</label>
                  <textarea
                    rows={5}
                    value={newBody}
                    onChange={(e) => setNewBody(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line p-3 text-sm focus:border-brand focus:outline-none"
                    placeholder="Enter template paragraphs..."
                  />
                </div>
                <div className="flex justify-end gap-2 pt-2">
                  <Button type="button" variant="secondary" onClick={() => setShowCreate(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={creating}>
                    {creating ? "Creating..." : "Create Template"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Template Preview Modal */}
      {previewTemplate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-lg rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-ink">{previewTemplate.name}</h2>
                  <p className="text-xs text-muted">{previewTemplate.category}</p>
                </div>
                <button
                  type="button"
                  onClick={() => setPreviewTemplate(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="mt-4 max-h-80 overflow-y-auto rounded-xl border border-line bg-canvas/40 p-4 text-sm text-ink whitespace-pre-wrap">
                {previewLoading ? "Loading preview..." : previewText}
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setPreviewTemplate(null)}>
                  Close
                </Button>
                <Button
                  type="button"
                  onClick={() => {
                    const t = previewTemplate;
                    setPreviewTemplate(null);
                    setActive(t);
                  }}
                >
                  Use Template
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDelete)}
        onClose={() => setConfirmDelete(null)}
        onConfirm={confirmDeleteTemplate}
        title="Delete template"
        description={confirmDelete ? `Delete template "${confirmDelete.name}"?` : ""}
        confirmLabel="Delete"
        busy={deleting}
      />
    </AppShell>
  );
}
