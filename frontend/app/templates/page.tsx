"use client";

import { Copy, Eye, LayoutTemplate, Plus, Trash2, X } from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth, SearchInput } from "@/components/app-shell";
import { TemplateDialog } from "@/components/template-dialog";
import { Button } from "@/components/ui/button";
import { Badge, EmptyState, Spinner } from "@/components/ui/card";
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
  const [templates, setTemplates] = React.useState<Template[] | null>(null);
  const [query, setQuery] = React.useState("");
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
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to create template");
    } finally {
      setCreating(false);
    }
  }

  async function handleDuplicateTemplate(template: Template) {
    try {
      await apiPost<Template>(`/api/templates/${template.id}/duplicate`);
      const updated = await loadTemplates(query);
      setTemplates(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to duplicate template");
    }
  }

  async function handleDeleteTemplate(template: Template) {
    if (template.isBuiltin) return;
    if (!confirm(`Delete template "${template.name}"?`)) return;
    try {
      await apiDelete(`/api/templates/${template.id}`);
      const updated = await loadTemplates(query);
      setTemplates(updated);
    } catch (err) {
      alert(err instanceof Error ? err.message : "Failed to delete template");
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

  const categories = React.useMemo(() => {
    if (!templates) return [];
    const map = new Map<string, Template[]>();
    for (const template of templates) {
      const list = map.get(template.category) ?? [];
      list.push(template);
      map.set(template.category, list);
    }
    return Array.from(map.entries());
  }, [templates]);

  return (
    <AppShell
      search={
        <SearchInput value={query} onChange={setQuery} placeholder="Search templates…" />
      }
      actions={
        <Button onClick={() => setShowCreate(true)} className="gap-1.5">
          <Plus size={15} /> New Template
        </Button>
      }
    >
      <div className="mb-5">
        <h1 className="font-display text-[28px] font-semibold leading-9 tracking-tight text-ink">
          Templates
        </h1>
        <p className="mt-1 text-[14.5px] text-muted">
          Start from a structured layout, fill in the details, then refine with AI.
        </p>
      </div>

      {templates === null ? (
        <div className="flex justify-center py-16">
          <Spinner />
        </div>
      ) : templates.length === 0 ? (
        <EmptyState
          title="No templates found"
          description="Try a different search term."
        />
      ) : (
        <div className="space-y-8">
          {categories.map(([category, items]) => (
            <section key={category}>
              <h2 className="mb-3 font-display text-[13px] font-medium uppercase tracking-wide text-subtle">
                {category}
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((template) => (
                  <button
                    key={template.id}
                    type="button"
                    onClick={() => setActive(template)}
                    className="group rounded-xl border border-line bg-white p-4 text-left shadow-l1 transition-all hover:-translate-y-0.5 hover:border-brand/40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="flex h-8 w-8 items-center justify-center rounded-md bg-lavender text-brand">
                        <LayoutTemplate size={15} />
                      </span>
                      {template.fields.length > 0 ? (
                        <Badge className="bg-white border-line text-muted">
                          {template.fields.length} fields
                        </Badge>
                      ) : (
                        <Badge className="bg-lavender border-transparent text-brand">
                          Blank
                        </Badge>
                      )}
                    </div>
                    <h3 className="mt-3 font-display text-[15px] font-semibold text-ink">
                      {template.name}
                    </h3>
                    <p className="mt-1 text-[13px] leading-5 text-muted">
                      {template.description}
                    </p>
                    <p className="mt-3 line-clamp-2 text-[12.5px] leading-5 text-subtle">
                      {template.preview}
                    </p>
                    <div className="mt-3 flex items-center justify-between gap-2">
                      <span className="text-[11.5px] text-subtle">
                        {template.isBuiltin ? "Built-in" : "Company"}
                      </span>
                      <div className="flex items-center gap-1">
                        <span
                          role="button"
                          tabIndex={0}
                          title="Duplicate template"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDuplicateTemplate(template);
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.stopPropagation();
                              void handleDuplicateTemplate(template);
                            }
                          }}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line text-muted hover:bg-canvas hover:text-ink"
                        >
                          <Copy size={12} />
                        </span>
                        {!template.isBuiltin ? (
                          <span
                            role="button"
                            tabIndex={0}
                            title="Delete template"
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleDeleteTemplate(template);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.stopPropagation();
                                void handleDeleteTemplate(template);
                              }
                            }}
                            className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-line text-muted hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 size={12} />
                          </span>
                        ) : null}
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handlePreview(template, e)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              handlePreview(template, e as unknown as React.MouseEvent);
                            }
                          }}
                          className="inline-flex h-7 items-center gap-1 rounded-md border border-line px-2 text-xs font-medium text-muted hover:bg-canvas hover:text-ink"
                        >
                          <Eye size={12} /> Preview
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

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
    </AppShell>
  );
}
