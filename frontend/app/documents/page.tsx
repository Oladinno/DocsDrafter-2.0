"use client";

import {
  ArrowRight,
  FileText,
  LayoutTemplate,
  Palette,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Badge, Card, EmptyState, Spinner } from "@/components/ui/card";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Button } from "@/components/ui/button";
import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Document, DocumentSummary } from "@/lib/types";
import { statusMeta } from "@/lib/status";

export default function DocumentsPage() {
  return (
    <RequireAuth>
      <Documents />
    </RequireAuth>
  );
}

function Documents() {
  const { user } = useAuth();
  const router = useRouter();
  const [documents, setDocuments] = React.useState<DocumentSummary[] | null>(null);
  const [query, setQuery] = React.useState("");
  const [status, setStatus] = React.useState("");
  const [deleteTarget, setDeleteTarget] = React.useState<DocumentSummary | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [creating, setCreating] = React.useState(false);
  const [draftTitle, setDraftTitle] = React.useState("");
  const [creatingDraft, setCreatingDraft] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const role = user?.role ?? "";
  const hrAdmin = role === "company_admin" || role === "hr_admin";
  const showAiWorkspace = Boolean(user?.company?.documentsEnabled && hrAdmin);

  React.useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const params = new URLSearchParams();
        if (query) params.set("q", query);
        if (status) params.set("status", status);
        const list = await apiGet<{ items: DocumentSummary[]; total: number }>(
          `/api/documents?${params.toString()}`,
        );
        if (!cancelled) {
          setDocuments(list.items);
          setError(null);
        }
      } catch (err) {
        if (!cancelled) setError(err instanceof Error ? err.message : "Failed to load");
      }
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [query, status]);

  async function newBlank() {
    setCreating(true);
    setError(null);
    try {
      const document = await apiPost<Document>("/api/documents", {
        title: "Untitled document",
      });
      router.push(`/documents/${document.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create document");
      setCreating(false);
    }
  }

  async function handleQuickDraft(e: React.FormEvent) {
    e.preventDefault();
    if (!draftTitle.trim()) return;
    setCreatingDraft(true);
    try {
      const doc = await apiPost<Document>("/api/documents", {
        title: draftTitle.trim(),
      });
      router.push(`/documents/${doc.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not create draft");
      setCreatingDraft(false);
    }
  }

  function deleteDocument(doc: DocumentSummary, e: React.MouseEvent) {
    e.stopPropagation();
    setDeleteTarget(doc);
  }

  async function confirmDeleteDocument() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiDelete(`/api/documents/${deleteTarget.id}`);
      setDocuments((prev) => (prev ? prev.filter((d) => d.id !== deleteTarget.id) : prev));
      setDeleteTarget(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not delete document");
    } finally {
      setDeleting(false);
    }
  }

  const statuses = [
    { value: "", label: "All statuses" },
    { value: "draft", label: "Draft" },
    { value: "in_review", label: "In review" },
    { value: "final", label: "Final" },
    { value: "archived", label: "Archived" },
  ];

  const quickStartCards = [
    {
      title: "Create a Draft",
      description: "Create a new document using AI or an existing template.",
      icon: Sparkles,
      onClick: () => void newBlank(),
      disabled: creating,
    },
    {
      title: "Available Templates",
      description: "Browse and select existing document templates.",
      icon: LayoutTemplate,
      onClick: () => router.push("/templates"),
      disabled: false,
    },
    {
      title: "Create Letterhead",
      description: "Configure the company's official letterhead and branding.",
      icon: Palette,
      onClick: () => router.push("/settings/branding"),
      disabled: false,
    },
  ];

  return (
    <AppShell>
      <div className="flex flex-col gap-6">
        {/* Header */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-ink">
              Documents
            </h1>
            <p className="mt-1 text-[14px] text-muted">
              Draft, review, and finalize HR &amp; legal documents with AI policy checks.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <Button variant="secondary" onClick={() => router.push("/templates")}>
              Browse templates
            </Button>
            <Button variant="primary" onClick={newBlank} disabled={creating}>
              <Plus size={15} />
              {creating ? "Creating…" : "New document"}
            </Button>
          </div>
        </section>

        {/* Quick-Start Cards */}
        <section aria-label="Create a document" className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {quickStartCards.map((card) => (
            <button
              key={card.title}
              type="button"
              onClick={card.onClick}
              disabled={card.disabled}
              className="flex h-full flex-col justify-between gap-3 rounded-xl border border-line bg-white p-5 text-left shadow-l1 transition-colors hover:border-brand/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <div className="flex w-full items-center justify-between gap-2">
                <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-lavender text-brand">
                  <card.icon size={17} />
                </span>
                <ArrowRight size={15} className="text-muted" />
              </div>
              <div>
                <h2 className="font-display text-[14px] font-semibold text-ink">{card.title}</h2>
                <p className="mt-1 line-clamp-2 text-[13px] text-muted">{card.description}</p>
              </div>
            </button>
          ))}
        </section>

        {/* AI Document Workspace */}
        {showAiWorkspace ? (
          <Card className="overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-line bg-lavender px-5 py-3.5">
              <div className="flex items-center gap-2">
                <Sparkles size={16} className="text-brand" />
                <h2 className="font-display text-[15px] font-semibold text-brand">
                  AI Document Workspace
                </h2>
              </div>
              <Link
                href="/templates"
                className="font-display text-[12px] font-medium text-brand hover:underline"
              >
                Browse templates
              </Link>
            </div>
            <div className="flex flex-col gap-4 p-5">
              <form onSubmit={handleQuickDraft} className="flex flex-col gap-3 sm:flex-row">
                <input
                  type="text"
                  value={draftTitle}
                  onChange={(e) => setDraftTitle(e.target.value)}
                  placeholder="Enter a document title to start drafting (e.g., Senior Engineer Offer Letter)..."
                  className="focus-ring h-10 flex-1 rounded-lg border border-line bg-canvas px-3.5 text-[14px] text-ink placeholder:text-subtle focus:bg-white"
                />
                <Button type="submit" variant="primary" disabled={creatingDraft || !draftTitle.trim()} className="h-10 shrink-0 px-4">
                  {creatingDraft ? "Creating…" : "Create draft"}
                </Button>
              </form>
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-[12px] font-medium text-muted">
                  Quick start:
                </span>
                {["Offer Letter", "Mutual NDA", "Remote Work Policy"].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setDraftTitle(preset)}
                    className="rounded-lg border border-line bg-canvas px-3 py-1 font-display text-[12.5px] font-medium text-ink transition-colors hover:border-brand/40 hover:bg-white"
                  >
                    {preset}
                  </button>
                ))}
              </div>
            </div>
          </Card>
        ) : null}

        {/* Search & Status Filter Tabs */}
        <section className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Document status filter"
            className="inline-flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border border-line bg-white p-1 shadow-l1"
          >
            {statuses.map((item) => (
              <button
                key={item.value}
                type="button"
                role="tab"
                aria-selected={status === item.value}
                onClick={() => setStatus(item.value)}
                className={
                  status === item.value
                    ? "shrink-0 rounded-md bg-lavender px-3 py-1.5 font-display text-[13px] font-medium text-brand"
                    : "shrink-0 rounded-md px-3 py-1.5 font-display text-[13px] font-medium text-muted transition-colors hover:text-ink"
                }
              >
                {item.label}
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
              aria-label="Filter documents"
              placeholder="Filter by title..."
              className="focus-ring h-9 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-[13.5px] text-ink placeholder:text-subtle"
            />
          </div>
        </section>

        {error ? (
          <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
            {error}
          </p>
        ) : null}

        {/* Document Table */}
        {documents === null ? (
          <div className="flex justify-center py-16">
            <Spinner />
          </div>
        ) : documents.length === 0 ? (
          <EmptyState
            title={query ? "No documents match" : "No documents yet"}
            description={
              query
                ? "Try a different search term or clear the status filter."
                : "Start from a template, or create a blank document and let AI draft the first pass."
            }
            action={
              <div className="flex gap-2">
                <Button variant="primary" onClick={newBlank}>
                  <Plus size={15} /> New document
                </Button>
                <Button onClick={() => router.push("/templates")}>Browse templates</Button>
              </div>
            }
          />
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead className="border-b border-line bg-canvas">
                <tr>
                  <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                    Document Title
                  </th>
                  <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                    Length
                  </th>
                  <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                    Status
                  </th>
                  <th className="px-4 py-3 font-display text-[12px] font-medium text-muted">
                    Updated
                  </th>
                  <th className="px-4 py-3 text-right font-display text-[12px] font-medium text-muted">
                    Action
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {documents.map((doc) => {
                  const meta = statusMeta(doc.status);
                  return (
                    <tr
                      key={doc.id}
                      onClick={() => router.push(`/documents/${doc.id}`)}
                      className="cursor-pointer transition-colors hover:bg-canvas/70"
                    >
                      <td className="px-4 py-3.5">
                        <div className="flex items-center gap-3">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-muted">
                            <FileText size={15} />
                          </span>
                          <span className="font-display text-[14px] font-semibold text-ink">
                            {doc.title}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 font-mono text-[12px] tabular-nums text-muted">
                        {doc.wordCount} words · v{doc.versionCount}
                      </td>
                      <td className="px-4 py-3.5">
                        <Badge className={meta.className}>{meta.label}</Badge>
                      </td>
                      <td className="px-4 py-3.5 text-[13px] tabular-nums text-muted">
                        {new Date(doc.updatedAt).toLocaleDateString()}
                      </td>
                      <td className="px-4 py-3.5 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              router.push(`/documents/${doc.id}`);
                            }}
                            className="rounded-lg border border-line bg-white px-2.5 py-1 font-display text-[12.5px] font-medium text-ink transition-colors hover:bg-canvas"
                          >
                            Open
                          </button>
                          <button
                            type="button"
                            title="Delete document"
                            onClick={(e) => deleteDocument(doc, e)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-subtle transition-colors hover:bg-red-50 hover:text-red-600"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Card>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={confirmDeleteDocument}
        title="Delete document"
        description={`Delete "${deleteTarget?.title ?? ""}"? This cannot be undone.`}
        confirmLabel="Delete"
        busy={deleting}
      />
    </AppShell>
  );
}
