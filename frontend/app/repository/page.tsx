"use client";

import {
  Download,
  Eye,
  FileText,
  Folder,
  FolderPlus,
  History,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";

type RepoOverview = {
  total_uploaded_files: number;
  total_drafted_documents: number;
  total_documents: number;
  total_storage_bytes: number;
};

type RepoFolder = {
  id: string;
  parent_id: string | null;
  name: string;
  scope: string;
  access_level: string;
};

type RepoFile = {
  id: string;
  folder_id: string | null;
  category_slug: string;
  title: string;
  original_filename: string;
  mime_type: string;
  extension: string;
  size_bytes: number;
  access_level: string;
  version_counter: number;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
};

type FileVersion = {
  id: string;
  version_number: number;
  original_filename: string;
  size_bytes: number;
  note: string;
  created_at: string;
};

type Category = {
  id: string;
  name: string;
  slug: string;
  scope: string;
};

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function RepositoryPage() {
  const [overview, setOverview] = React.useState<RepoOverview | null>(null);
  const [folders, setFolders] = React.useState<RepoFolder[]>([]);
  const [files, setFiles] = React.useState<RepoFile[]>([]);
  const [categories, setCategories] = React.useState<Category[]>([]);
  const [currentFolderId, setCurrentFolderId] = React.useState<string | null>(null);
  const [folderTrail, setFolderTrail] = React.useState<{ id: string; name: string }[]>([]);
  const [search, setSearch] = React.useState("");
  const [selectedCategory, setSelectedCategory] = React.useState("");
  const [loading, setLoading] = React.useState(true);

  const [showFolderModal, setShowFolderModal] = React.useState(false);
  const [folderName, setFolderName] = React.useState("");
  const [folderScope, setFolderScope] = React.useState("company");

  const [uploading, setUploading] = React.useState(false);
  const [previewFile, setPreviewFile] = React.useState<RepoFile | null>(null);
  const [versionsFile, setVersionsFile] = React.useState<RepoFile | null>(null);
  const [versions, setVersions] = React.useState<FileVersion[]>([]);

  const fileInputRef = React.useRef<HTMLInputElement | null>(null);

  const loadData = React.useCallback(async () => {
    setLoading(true);
    try {
      const fileParams = new URLSearchParams({
        q: search,
        category_slug: selectedCategory,
        folder_id: currentFolderId ?? "",
      });
      const [ov, flds, fls, cats] = await Promise.all([
        api<RepoOverview>("/api/repository/overview"),
        api<RepoFolder[]>(`/api/repository/folders?parent_id=${currentFolderId ?? ""}`),
        api<{ items: RepoFile[] }>(`/api/repository/files?${fileParams.toString()}`),
        api<Category[]>("/api/repository/categories"),
      ]);
      setOverview(ov);
      setFolders(flds);
      setFiles(fls.items);
      setCategories(cats);
    } finally {
      setLoading(false);
    }
  }, [currentFolderId, search, selectedCategory]);

  React.useEffect(() => {
    void loadData();
  }, [loadData]);

  function openFolder(folder: RepoFolder) {
    setFolderTrail((prev) => [...prev, { id: folder.id, name: folder.name }]);
    setCurrentFolderId(folder.id);
  }

  function goToFolderIndex(index: number) {
    const next = folderTrail.slice(0, index + 1);
    setFolderTrail(next);
    setCurrentFolderId(next[next.length - 1]?.id ?? null);
  }

  function goToRoot() {
    setFolderTrail([]);
    setCurrentFolderId(null);
  }

  async function handleCreateFolder(e: React.FormEvent) {
    e.preventDefault();
    if (!folderName.trim()) return;
    await api("/api/repository/folders", {
      method: "POST",
      body: JSON.stringify({
        name: folderName.trim(),
        parent_id: currentFolderId,
        scope: folderScope,
      }),
    });
    setFolderName("");
    setShowFolderModal(false);
    await loadData();
  }

  async function handleUpload(fileList: FileList | null) {
    if (!fileList || fileList.length === 0) return;
    setUploading(true);
    try {
      const form = new FormData();
      Array.from(fileList).forEach((f) => form.append("files", f));
      if (currentFolderId) form.append("folder_id", currentFolderId);
      if (selectedCategory) form.append("category_slug", selectedCategory);

      const csrf = document.cookie
        .split("; ")
        .find((c) => c.startsWith("dd_csrf="))
        ?.split("=")[1];

      const res = await fetch("/api/repository/files/upload", {
        method: "POST",
        credentials: "include",
        headers: csrf ? { "X-CSRF-Token": decodeURIComponent(csrf) } : {},
        body: form,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ detail: "Upload failed" }));
        alert(err.detail || "Upload failed");
        return;
      }
      await loadData();
    } finally {
      setUploading(false);
    }
  }

  async function openVersions(f: RepoFile) {
    setVersionsFile(f);
    const list = await api<FileVersion[]>(`/api/repository/files/${f.id}/versions`);
    setVersions(list);
  }

  async function restoreVersion(fileId: string, versionId: string) {
    await api(`/api/repository/files/${fileId}/versions/${versionId}/restore`, {
      method: "POST",
    });
    await openVersions(versionsFile!);
    await loadData();
  }

  async function handleDeleteFile(fileId: string) {
    if (!confirm("Move this file to trash?")) return;
    await api(`/api/repository/files/${fileId}`, { method: "DELETE" });
    await loadData();
  }

  return (
    <AppShell>
      <div className="mx-auto max-w-6xl space-y-6 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold text-ink">Document Repository</h1>
            <p className="text-sm text-muted">
              Centralized storage for company policies, employee records, and HR files.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={() => setShowFolderModal(true)}>
              <FolderPlus className="mr-2 h-4 w-4" />
              New Folder
            </Button>
            <Button onClick={() => fileInputRef.current?.click()} disabled={uploading}>
              <Upload className="mr-2 h-4 w-4" />
              {uploading ? "Uploading..." : "Upload Files"}
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => void handleUpload(e.target.files)}
            />
          </div>
        </div>

        {overview && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs text-muted">Total Documents</div>
              <div className="mt-1 text-2xl font-semibold text-ink">{overview.total_documents}</div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs text-muted">Uploaded Files</div>
              <div className="mt-1 text-2xl font-semibold text-ink">{overview.total_uploaded_files}</div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs text-muted">AI Drafted Docs</div>
              <div className="mt-1 text-2xl font-semibold text-ink">{overview.total_drafted_documents}</div>
            </div>
            <div className="rounded-xl border border-line bg-surface p-4">
              <div className="text-xs text-muted">Storage Used</div>
              <div className="mt-1 text-2xl font-semibold text-ink">
                {formatBytes(overview.total_storage_bytes)}
              </div>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search documents..."
              className="w-full rounded-lg border border-line bg-surface py-2 pl-9 pr-3 text-sm text-ink"
            />
          </div>
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3 py-2 text-sm text-ink"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.slug}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <nav aria-label="Folder breadcrumb" className="flex flex-wrap items-center gap-1 text-sm text-muted">
          <button
            type="button"
            onClick={goToRoot}
            className={currentFolderId ? "rounded px-1.5 py-0.5 hover:bg-surface hover:text-ink" : "rounded px-1.5 py-0.5 font-medium text-ink"}
          >
            All Files
          </button>
          {folderTrail.map((entry, index) => (
            <React.Fragment key={entry.id}>
              <span aria-hidden>/</span>
              <button
                type="button"
                onClick={() => goToFolderIndex(index)}
                className={
                  index === folderTrail.length - 1
                    ? "rounded px-1.5 py-0.5 font-medium text-ink"
                    : "rounded px-1.5 py-0.5 hover:bg-surface hover:text-ink"
                }
              >
                {entry.name}
              </button>
            </React.Fragment>
          ))}
        </nav>

        {folders.length > 0 && (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {folders.map((folder) => (
              <button
                key={folder.id}
                onClick={() => openFolder(folder)}
                className="flex items-center gap-3 rounded-xl border border-line bg-surface p-3 text-left hover:border-brand"
              >
                <Folder className="h-5 w-5 text-brand" />
                <div className="truncate">
                  <div className="truncate text-sm font-medium text-ink">{folder.name}</div>
                  <div className="text-xs text-muted capitalize">{folder.scope}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        <div className="overflow-hidden rounded-xl border border-line bg-surface">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-canvas text-xs uppercase text-muted">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3">Version</th>
                <th className="px-4 py-3">Access</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    Loading repository...
                  </td>
                </tr>
              ) : files.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-muted">
                    No files found. Upload documents to get started.
                  </td>
                </tr>
              ) : (
                files.map((f) => (
                  <tr key={f.id} className="hover:bg-canvas/60">
                    <td className="px-4 py-3 font-medium text-ink flex items-center gap-2">
                      <FileText className="h-4 w-4 text-brand" />
                      <span>{f.title}</span>
                    </td>
                    <td className="px-4 py-3 text-muted">{f.category_slug}</td>
                    <td className="px-4 py-3 text-muted">{formatBytes(f.size_bytes)}</td>
                    <td className="px-4 py-3 text-muted">v{f.version_counter}</td>
                    <td className="px-4 py-3 capitalize text-muted">{f.access_level}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1">
                        {(f.extension === "pdf" || ["png", "jpg", "jpeg", "webp"].includes(f.extension)) && (
                          <Button variant="ghost" size="compact" onClick={() => setPreviewFile(f)} title="Preview">
                            <Eye className="h-4 w-4" />
                          </Button>
                        )}
                        <a
                          href={`/api/repository/files/${f.id}/download`}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-canvas hover:text-ink"
                          title="Download"
                        >
                          <Download className="h-4 w-4" />
                        </a>
                        <Button variant="ghost" size="compact" onClick={() => void openVersions(f)} title="Versions">
                          <History className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="compact" onClick={() => void handleDeleteFile(f.id)} title="Delete">
                          <Trash2 className="h-4 w-4 text-red-500" />
                        </Button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {showFolderModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <form onSubmit={(e) => void handleCreateFolder(e)} className="w-full max-w-md rounded-xl bg-surface p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">Create Folder</h2>
                <button type="button" onClick={() => setShowFolderModal(false)}>
                  <X className="h-4 w-4 text-muted" />
                </button>
              </div>
              <input
                value={folderName}
                onChange={(e) => setFolderName(e.target.value)}
                placeholder="Folder name"
                required
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              />
              <select
                value={folderScope}
                onChange={(e) => setFolderScope(e.target.value)}
                className="w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm text-ink"
              >
                <option value="company">Company Documents</option>
                <option value="employee">Employee Documents</option>
                <option value="recruitment">Recruitment Documents</option>
                <option value="general">General</option>
              </select>
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => setShowFolderModal(false)}>
                  Cancel
                </Button>
                <Button type="submit">Create</Button>
              </div>
            </form>
          </div>
        )}

        {previewFile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="flex h-[85vh] w-full max-w-4xl flex-col rounded-xl bg-surface shadow-2xl">
              <div className="flex items-center justify-between border-b border-line px-4 py-3">
                <div className="font-medium text-ink">{previewFile.title}</div>
                <button onClick={() => setPreviewFile(null)}>
                  <X className="h-5 w-5 text-muted" />
                </button>
              </div>
              <div className="flex-1 overflow-auto p-4">
                {previewFile.extension === "pdf" ? (
                  <iframe
                    src={`/api/repository/files/${previewFile.id}/download?inline=true`}
                    className="h-full w-full rounded border border-line"
                  />
                ) : (
                  <img
                    src={`/api/repository/files/${previewFile.id}/download?inline=true`}
                    alt={previewFile.title}
                    className="mx-auto max-h-full object-contain"
                  />
                )}
              </div>
            </div>
          </div>
        )}

        {versionsFile && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-lg rounded-xl bg-surface p-6 shadow-xl space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">Version History: {versionsFile.title}</h2>
                <button onClick={() => setVersionsFile(null)}>
                  <X className="h-4 w-4 text-muted" />
                </button>
              </div>
              <div className="space-y-2 max-h-80 overflow-auto">
                {versions.map((v) => (
                  <div key={v.id} className="flex items-center justify-between rounded-lg border border-line p-3 text-sm">
                    <div>
                      <div className="font-medium text-ink">
                        v{v.version_number} — {v.original_filename}
                      </div>
                      <div className="text-xs text-muted">
                        {formatBytes(v.size_bytes)} · {v.note}
                      </div>
                    </div>
                    <Button size="compact" variant="secondary" onClick={() => void restoreVersion(versionsFile.id, v.id)}>
                      <RotateCcw className="mr-1 h-3 w-3" /> Restore
                    </Button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
