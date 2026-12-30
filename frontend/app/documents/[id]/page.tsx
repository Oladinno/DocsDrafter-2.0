"use client";

import type { Editor } from "@tiptap/react";
import { FileText, History, Sparkles, Trash2, X } from "lucide-react";
import { useParams, useRouter } from "next/navigation";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { DocumentEditor } from "@/components/editor/document-editor";
import { AiPanel } from "@/components/editor/ai-panel";
import { ExportsPanel } from "@/components/editor/exports-panel";
import { VersionsPanel } from "@/components/editor/versions-panel";
import { Spinner } from "@/components/ui/card";
import { apiDelete, apiGet, apiPatch } from "@/lib/api";
import type { Document as DocumentModel, DocContent, DocumentStats } from "@/lib/types";
import { STATUS_OPTIONS, statusMeta } from "@/lib/status";
import { cn, relativeTime } from "@/lib/utils";

type Tab = "ai" | "versions" | "exports";

export default function DocumentPage() {
  return (
    <RequireAuth>
      <DocumentWorkspace />
    </RequireAuth>
  );
}

function DocumentWorkspace() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const documentId = params.id;

  const [doc, setDoc] = React.useState<DocumentModel | null>(null);
  const [content, setContent] = React.useState<DocContent | null>(null);
  const [saveState, setSaveState] = React.useState<"saved" | "saving" | "error">(
    "saved",
  );
  const [selection, setSelection] = React.useState("");
  const [tab, setTab] = React.useState<Tab>("ai");
  const [versionsKey, setVersionsKey] = React.useState(0);
  const [error, setError] = React.useState<string | null>(null);
  const [panelOpen, setPanelOpen] = React.useState(true);
  const [sheetOpen, setSheetOpen] = React.useState(false);
  const [editor, setEditor] = React.useState<Editor | null>(null);
  const [stats, setStats] = React.useState<DocumentStats | null>(null);
  const [letterheads, setLetterheads] = React.useState<
    Array<{ id: string; name: string; is_default: boolean; footer_text: string }>
  >([]);
  const [brandName, setBrandName] = React.useState("");

  React.useEffect(() => {
    if (!sheetOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheetOpen]);

  const loaded = React.useRef(false);

  React.useEffect(() => {
    let cancelled = false;
    apiGet<DocumentModel>(`/api/documents/${documentId}`)
      .then((data) => {
        if (cancelled) return;
        setDoc(data);
        setContent(data.content);
        loaded.current = true;
      })
      .catch((err) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Document not found");
          if (err instanceof Error && /not found/i.test(err.message)) {
            router.replace("/dashboard");
          }
        }
      });
    apiGet<DocumentStats>(`/api/documents/${documentId}/stats`)
      .then((s) => {
        if (!cancelled) setStats(s);
      })
      .catch(() => undefined);
    apiGet<Array<{ id: string; name: string; is_default: boolean; footer_text: string }>>(
      "/api/company/branding/letterheads",
    )
      .then((rows) => {
        if (!cancelled) setLetterheads(rows);
      })
      .catch(() => undefined);
    apiGet<{ company_name: string }>("/api/company/branding")
      .then((b) => {
        if (!cancelled) setBrandName(b.company_name || "");
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [documentId, router]);

  // Debounced autosave of document content.
  React.useEffect(() => {
    if (!loaded.current || !content || !doc) return;
    if (JSON.stringify(content) === JSON.stringify(doc.content)) return;

    const timer = window.setTimeout(async () => {
      try {
        const updated = await apiPatch<DocumentModel>(
          `/api/documents/${documentId}`,
          { content },
        );
        setDoc((previous) =>
          previous
            ? {
                ...updated,
                versionCount: updated.versionCount,
              }
            : updated,
        );
        setSaveState("saved");
        if (updated.versionCount !== doc.versionCount) {
          setVersionsKey((key) => key + 1);
        }
      } catch (err) {
        setSaveState("error");
        setError(err instanceof Error ? err.message : "Autosave failed");
      }
    }, 1200);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [content]);

  async function patch(
    fields: Partial<{ title: string; status: string; useLetterhead: boolean; letterheadId: string | null }>,
  ) {
    try {
      const updated = await apiPatch<DocumentModel>(
        `/api/documents/${documentId}`,
        fields,
      );
      setDoc((previous) => ({ ...updated, content: previous?.content ?? updated.content }));
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not update");
    }
  }

  function reload(updated: DocumentModel) {
    loaded.current = false;
    setDoc(updated);
    setContent(updated.content);
    editor?.commands.setContent(updated.content as never);
    window.setTimeout(() => {
      loaded.current = true;
    }, 0);
    setVersionsKey((key) => key + 1);
  }

  async function refreshDocument() {
    try {
      const fresh = await apiGet<DocumentModel>(`/api/documents/${documentId}`);
      reload(fresh);
    } catch {
      setVersionsKey((key) => key + 1);
    }
  }

  if (!doc) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        {error ? (
          <p className="text-[14px] text-danger">{error}</p>
        ) : (
          <Spinner className="h-6 w-6" />
        )}
      </div>
    );
  }

  const status = statusMeta(doc.status);
  const hasLetterhead = letterheads.length > 0;
  const activeLetterhead =
    doc.useLetterhead === false
      ? null
      : (letterheads.find((lh) => lh.id === doc.letterheadId) ??
        letterheads.find((lh) => lh.is_default) ??
        letterheads[0] ??
        null);
  const tabs: { id: Tab; label: string }[] = [
    { id: "ai", label: "Assistant" },
    { id: "versions", label: "Versions" },
    { id: "exports", label: "Export" },
  ];

  return (
    <AppShell
      actions={
        <div className="flex items-center gap-2">
          <span
            className={cn(
              "font-display text-[11.5px] font-medium",
              saveState === "error" ? "text-danger" : "text-subtle",
            )}
          >
            {saveState === "saving"
              ? "Saving…"
              : saveState === "error"
                ? "Save failed"
                : `Saved ${relativeTime(doc.updatedAt)}`}
          </span>
          <button
            type="button"
            onClick={() => setPanelOpen((open) => !open)}
            className="hidden items-center rounded-md border border-line bg-white px-2 py-1 font-display text-[12px] font-medium text-muted shadow-l1 transition-colors hover:text-ink lg:inline-flex"
          >
            {panelOpen ? "Hide panel" : "Show panel"}
          </button>
          <button
            type="button"
            title="Delete document"
            onClick={async () => {
              if (!confirm(`Delete "${doc.title}"? This cannot be undone.`)) return;
              try {
                await apiDelete(`/api/documents/${documentId}`);
                router.push("/documents");
              } catch (err) {
                setError(err instanceof Error ? err.message : "Could not delete document");
              }
            }}
            className="inline-flex items-center gap-1 rounded-md border border-line bg-white px-2 py-1 font-display text-[12px] font-medium text-muted shadow-l1 transition-colors hover:border-red-200 hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 size={13} /> Delete
          </button>
        </div>
      }
    >
      <div
        className={cn(
          "grid gap-6 pb-24 lg:pb-0",
          panelOpen ? "lg:grid-cols-[minmax(0,1fr)_360px]" : "lg:grid-cols-1",
        )}
      >
        <section className="min-w-0">
          <div className="mx-auto w-full max-w-[860px]">
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <input
                value={doc.title}
                onChange={(event) =>
                  setDoc((previous) =>
                    previous ? { ...previous, title: event.target.value } : previous,
                  )
                }
                onBlur={() => patch({ title: doc.title })}
                aria-label="Document title"
                className="min-w-0 flex-1 rounded-md border border-transparent bg-transparent px-1 py-1 font-display text-[22px] font-semibold tracking-tight text-ink transition-colors hover:border-line focus:border-brand focus:outline-none"
              />
              <select
                value={doc.status}
                onChange={(event) => patch({ status: event.target.value })}
                aria-label="Document status"
                className={cn(
                  "h-11 cursor-pointer appearance-none rounded-full border px-3 font-display text-[16px] font-medium focus:outline-none sm:h-[22px] sm:px-2 sm:text-[11px]",
                  status.className,
                )}
              >
                {STATUS_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            {stats ? (
              <div className="mb-3 flex flex-wrap items-center gap-3 text-[12px] text-subtle">
                <span>{stats.words} words</span>
                <span>·</span>
                <span>{stats.characters} characters</span>
                <span>·</span>
                <span>{stats.readingMinutes} min read</span>
                <span>·</span>
                <span>{stats.versions} versions</span>
                <span>·</span>
                <span>{stats.exports} exports</span>
              </div>
            ) : null}

            <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
              {hasLetterhead ? (
                <>
                  <label className="inline-flex cursor-pointer items-center gap-2 text-muted">
                    <input
                      type="checkbox"
                      checked={doc.useLetterhead !== false}
                      onChange={(event) =>
                        void patch({ useLetterhead: event.target.checked })
                      }
                      className="h-3.5 w-3.5 accent-[#302c7a]"
                    />
                    Use letterhead
                  </label>
                  {activeLetterhead ? (
                    <span className="text-subtle">· {activeLetterhead.name}</span>
                  ) : null}
                </>
              ) : (
                <span className="text-subtle">No company letterhead is set.</span>
              )}
            </div>

            {error ? (
              <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
                {error}
              </p>
            ) : null}

            <div className="rounded-xl border border-line bg-white p-6 shadow-l1 sm:p-10">
              {activeLetterhead ? (
                <div className="mb-6 border-b border-line pb-4">
                  <p className="font-display text-[16px] font-semibold text-brand">
                    {brandName || "Company letterhead"}
                  </p>
                  <p className="mt-0.5 text-[11.5px] text-subtle">
                    Letterhead: {activeLetterhead.name}
                  </p>
                </div>
              ) : null}
              <DocumentEditor
                key={doc.id}
                initialContent={content ?? { type: "doc", content: [] }}
                onReady={setEditor}
                onChange={(next) => {
                  setContent(next);
                  setSaveState("saving");
                }}
                onSelectionChange={setSelection}
              />
              {activeLetterhead?.footer_text ? (
                <div className="mt-6 border-t border-line pt-3 text-[11.5px] text-subtle">
                  {activeLetterhead.footer_text}
                </div>
              ) : null}
            </div>

            <div className="mt-3 flex items-center justify-between text-[12px] text-subtle">
              <span>
                {content ? countWords(content) : 0} words · v{doc.versionCount}{" "}
                versions
              </span>
              <span>Edited {relativeTime(doc.updatedAt)}</span>
            </div>
          </div>
        </section>

        {sheetOpen ? (
          <div
            className="fixed inset-0 z-40 bg-ink/25 lg:hidden"
            onClick={() => setSheetOpen(false)}
            aria-hidden
          />
        ) : null}

        <aside
          className={cn(
            "lg:sticky lg:top-20 lg:h-[calc(100vh-7rem)]",
            sheetOpen
              ? "fixed inset-x-0 bottom-0 z-50 flex max-h-[80vh] flex-col rounded-t-2xl border-t border-line bg-white shadow-l3 lg:static lg:inset-auto lg:z-auto lg:block lg:max-h-none lg:rounded-none lg:border-0 lg:bg-transparent lg:shadow-none"
              : "hidden",
            panelOpen ? "lg:block" : "lg:hidden",
          )}
        >
          <div className="flex min-h-0 flex-1 flex-col p-4 lg:h-full lg:flex-none lg:rounded-xl lg:border lg:border-line lg:bg-white lg:shadow-l1">
            <div className="mb-2 flex items-center justify-between lg:hidden">
              <span className="font-display text-[14px] font-semibold text-ink">
                Document tools
              </span>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                aria-label="Close panel"
                className="flex h-11 w-11 items-center justify-center rounded-lg text-muted transition-colors hover:bg-canvas hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            <div className="mb-4 grid grid-cols-3 gap-1 rounded-lg border border-line bg-canvas p-1">
              {tabs.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={cn(
                    "min-h-11 rounded-md px-1 py-1.5 font-display text-[13px] font-medium transition-colors sm:min-h-0 sm:text-[12.5px]",
                    tab === item.id
                      ? "bg-white text-ink shadow-l1"
                      : "text-muted hover:text-ink",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto">
              {tab === "ai" ? (
                <AiPanel
                  documentId={doc.id}
                  templateId={doc.templateId}
                  title={doc.title}
                  selection={selection}
                  editor={editor}
                  onApplied={() => setVersionsKey((key) => key + 1)}
                />
              ) : null}
              {tab === "versions" ? (
                <VersionsPanel
                  documentId={doc.id}
                  refreshKey={versionsKey}
                  onRestored={refreshDocument}
                />
              ) : null}
              {tab === "exports" ? (
                <ExportsPanel
                  documentId={doc.id}
                  letterheadLabel={activeLetterhead ? activeLetterhead.name : "Off"}
                  onVersionCreated={() => setVersionsKey((key) => key + 1)}
                />
              ) : null}
            </div>
          </div>
        </aside>

        <nav
          aria-label="Document tools"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
        >
          <div className="mx-auto grid max-w-md grid-cols-3 gap-1">
            {tabs.map((item) => {
              const Icon =
                item.id === "ai"
                  ? Sparkles
                  : item.id === "versions"
                    ? History
                    : FileText;
              const active = sheetOpen && tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setTab(item.id);
                    setSheetOpen(true);
                  }}
                  className={cn(
                    "flex min-h-14 flex-col items-center justify-center gap-0.5 rounded-lg font-display text-[11.5px] font-medium transition-colors",
                    active ? "text-brand" : "text-muted",
                  )}
                >
                  <Icon size={18} />
                  {item.label}
                </button>
              );
            })}
          </div>
        </nav>
      </div>
    </AppShell>
  );
}

function countWords(content: DocContent): number {
  const text: string[] = [];
  const walk = (nodes: unknown) => {
    if (!Array.isArray(nodes)) return;
    for (const node of nodes as Record<string, unknown>[]) {
      if (node.type === "text" && typeof node.text === "string") text.push(node.text);
      if (Array.isArray(node.content)) walk(node.content);
    }
  };
  walk(content.content);
  return text.join(" ").split(/\s+/).filter(Boolean).length;
}
