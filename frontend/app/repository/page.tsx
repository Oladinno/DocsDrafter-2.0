"use client";

import {
  Download,
  Edit3,
  Eye,
  Folder,
  FolderPlus,
  History,
  KeyRound,
  Plus,
  RefreshCw,
  RotateCcw,
  Share2,
  Trash2,
  Upload,
  X,
} from "lucide-react";
import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/input";
import { api } from "@/lib/api";

interface CategoryItem {
  id: string;
  name: string;
  slug: string;
}

interface FolderItem {
  id: string;
  name: string;
  parent_id: string | null;
}

interface FileItem {
  id: string;
  title: string;
  original_filename: string;
  mime_type: string;
  size_bytes: number;
  folder_id: string | null;
  category_id: string | null;
  is_deleted?: boolean;
  created_at: string;
}

export default function RepositoryPage() {
  return (
    <RequireAuth>
      <RepositoryView />
    </RequireAuth>
  );
}

function RepositoryView() {
  const [categories, setCategories] = React.useState<CategoryItem[]>([]);
  const [folders, setFolders] = React.useState<FolderItem[]>([]);
  const [files, setFiles] = React.useState<FileItem[]>([]);
  const [selectedFolder, setSelectedFolder] = React.useState<string>("all");
  const [selectedCategory, setSelectedCategory] = React.useState<string>("all");
  const [showTrash, setShowTrash] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [banner, setBanner] = React.useState<{ type: "error" | "ok"; text: string } | null>(null);

  // Modals
  const [showFolderModal, setShowFolderModal] = React.useState(false);
  const [folderName, setFolderName] = React.useState("");
  const [renameFolderTarget, setRenameFolderTarget] = React.useState<FolderItem | null>(null);
  const [renameFolderValue, setRenameFolderValue] = React.useState("");
  const [deleteFolderTarget, setDeleteFolderTarget] = React.useState<FolderItem | null>(null);
  const [renameFileTarget, setRenameFileTarget] = React.useState<FileItem | null>(null);
  const [renameFileValue, setRenameFileValue] = React.useState("");
  const [previewFile, setPreviewFile] = React.useState<FileItem | null>(null);
  const [versionsFile, setVersionsFile] = React.useState<FileItem | null>(null);
  const [versions, setVersions] = React.useState<
    Array<{ id: string; version_number: number; original_filename: string; file_size: number; created_at: string }>
  >([]);
  const [versionsLoading, setVersionsLoading] = React.useState(false);
  const [shareModalUrl, setShareModalUrl] = React.useState<string | null>(null);
  const [copiedShare, setCopiedShare] = React.useState(false);
  const [showCategoryModal, setShowCategoryModal] = React.useState(false);
  const [categoryName, setCategoryName] = React.useState("");
  const [showUploadModal, setShowUploadModal] = React.useState(false);
  const [uploadTitle, setUploadTitle] = React.useState("");
  const [uploadFile, setUploadFile] = React.useState<File | null>(null);
  const [uploading, setUploading] = React.useState(false);

  // Permissions modal
  const [permFile, setPermFile] = React.useState<FileItem | null>(null);
  const [permRole, setPermRole] = React.useState("employee");
  const [permCanView, setPermCanView] = React.useState(true);

  const replaceInputRef = React.useRef<HTMLInputElement | null>(null);
  const [replacingFileId, setReplacingFileId] = React.useState<string | null>(null);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const params = new URLSearchParams();
      if (selectedFolder !== "all") params.set("folder_id", selectedFolder);
      if (selectedCategory !== "all") params.set("category_id", selectedCategory);
      if (showTrash) params.set("include_deleted", "true");

      const [cats, flds, fls] = await Promise.all([
        api.get<CategoryItem[]>("/api/repository/categories").catch(() => []),
        api.get<FolderItem[]>("/api/repository/folders").catch(() => []),
        api.get<{ items?: FileItem[] } | FileItem[]>(`/api/repository/files?${params.toString()}`).catch(() => []),
      ]);
      setCategories(Array.isArray(cats) ? cats : []);
      setFolders(Array.isArray(flds) ? flds : []);
      setFiles(Array.isArray(fls) ? fls : fls?.items || []);
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to load repository" });
    } finally {
      setLoading(false);
    }
  }, [selectedFolder, selectedCategory, showTrash]);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const handleCreateFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/api/repository/folders", { name: folderName.trim() });
      setFolderName("");
      setShowFolderModal(false);
      setBanner({ type: "ok", text: "Folder created." });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to create folder" });
    }
  };

  const handleRenameFolder = (folder: FolderItem) => {
    setRenameFolderTarget(folder);
    setRenameFolderValue(folder.name);
  };

  const confirmRenameFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameFolderTarget || !renameFolderValue.trim() || renameFolderValue.trim() === renameFolderTarget.name) {
      setRenameFolderTarget(null);
      return;
    }
    try {
      await api.patch(`/api/repository/folders/${renameFolderTarget.id}`, { name: renameFolderValue.trim() });
      setBanner({ type: "ok", text: "Folder renamed." });
      setRenameFolderTarget(null);
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to rename folder" });
    }
  };

  const handleDeleteFolder = (folder: FolderItem) => {
    setDeleteFolderTarget(folder);
  };

  const confirmDeleteFolder = async () => {
    if (!deleteFolderTarget) return;
    try {
      await api.delete(`/api/repository/folders/${deleteFolderTarget.id}`);
      if (selectedFolder === deleteFolderTarget.id) setSelectedFolder("all");
      setBanner({ type: "ok", text: "Folder deleted." });
      setDeleteFolderTarget(null);
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to delete folder" });
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/api/repository/categories", { name: categoryName.trim() });
      setCategoryName("");
      setShowCategoryModal(false);
      setBanner({ type: "ok", text: "Category created." });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to create category" });
    }
  };

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      setBanner({ type: "error", text: "Please select a file to upload." });
      return;
    }
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append("files", uploadFile);
      fd.append("title", uploadTitle.trim() || uploadFile.name);
      if (selectedFolder !== "all") fd.append("folder_id", selectedFolder);
      if (selectedCategory !== "all") fd.append("category_id", selectedCategory);

      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      const res = await fetch("/api/repository/files/upload", {
        method: "POST",
        body: fd,
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || "Upload failed");
      }
      setShowUploadModal(false);
      setUploadTitle("");
      setUploadFile(null);
      setBanner({ type: "ok", text: "File uploaded." });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Upload failed" });
    } finally {
      setUploading(false);
    }
  };

  const handleRenameFile = (f: FileItem) => {
    setRenameFileTarget(f);
    setRenameFileValue(f.title);
  };

  const confirmRenameFile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameFileTarget || !renameFileValue.trim() || renameFileValue.trim() === renameFileTarget.title) {
      setRenameFileTarget(null);
      return;
    }
    try {
      await api.patch(`/api/repository/files/${renameFileTarget.id}`, { title: renameFileValue.trim() });
      setBanner({ type: "ok", text: "File renamed." });
      setRenameFileTarget(null);
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to rename file" });
    }
  };

  const handleDeleteFile = async (f: FileItem) => {
    try {
      await api.delete(`/api/repository/files/${f.id}`);
      setBanner({ type: "ok", text: `"${f.title}" moved to trash.` });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to move file to trash" });
    }
  };

  const handleRestoreFile = async (f: FileItem) => {
    try {
      await api.patch(`/api/repository/files/${f.id}`, { is_deleted: false });
      setBanner({ type: "ok", text: `"${f.title}" restored.` });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to restore file" });
    }
  };

  const handleShareFile = async (f: FileItem) => {
    try {
      const res = await api.post<{ share_url?: string; token?: string }>(
        `/api/repository/files/${f.id}/share`,
        {}
      );
      const url = res.share_url
        ? `${window.location.origin}${res.share_url}`
        : res.token || "Share link created";
      setShareModalUrl(url);
      setCopiedShare(false);
      if (typeof navigator !== "undefined" && navigator.clipboard) {
        await navigator.clipboard.writeText(url).catch(() => undefined);
        setCopiedShare(true);
      }
      setBanner({ type: "ok", text: "Share link created and copied to clipboard." });
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to create share link" });
    }
  };

  const openVersions = async (f: FileItem) => {
    setVersionsFile(f);
    setVersionsLoading(true);
    try {
      const list = await api.get<
        Array<{ id: string; version_number: number; original_filename: string; file_size: number; created_at: string }>
      >(`/api/repository/files/${f.id}/versions`);
      setVersions(Array.isArray(list) ? list : []);
    } catch {
      setVersions([]);
    } finally {
      setVersionsLoading(false);
    }
  };

  const handleRestoreVersion = async (versionId: string) => {
    if (!versionsFile) return;
    try {
      await api.post(`/api/repository/files/${versionsFile.id}/versions/${versionId}/restore`, {});
      setBanner({ type: "ok", text: "Version restored." });
      setVersionsFile(null);
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to restore version" });
    }
  };

  const handleReplaceFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !replacingFileId) return;
    try {
      const fd = new FormData();
      fd.append("file", file);
      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      const res = await fetch(`/api/repository/files/${replacingFileId}/replace`, {
        method: "POST",
        body: fd,
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
      });
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.detail || "Replace failed");
      }
      setBanner({ type: "ok", text: "File version replaced." });
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to replace file" });
    } finally {
      setReplacingFileId(null);
      e.target.value = "";
    }
  };

  const handleSavePermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permFile) return;
    try {
      await api(`/api/repository/files/${permFile.id}/permissions`, {
        method: "PUT",
        body: JSON.stringify({
          permissions: [{ role: permRole, can_view: permCanView }],
        }),
      });
      setPermFile(null);
      setBanner({ type: "ok", text: "Permissions updated." });
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to update permissions" });
    }
  };

  const visibleFiles = showTrash ? files.filter((f) => f.is_deleted) : files.filter((f) => !f.is_deleted);

  return (
    <AppShell>
      <input
        ref={replaceInputRef}
        type="file"
        className="hidden"
        onChange={handleReplaceFile}
      />

      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">Document Repository</h1>
            <p className="text-sm text-muted">
              Organize company files, folders, categories, permissions, and shared links.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="secondary" size="compact" onClick={() => setShowCategoryModal(true)} className="gap-1.5">
              <Plus size={14} /> Category
            </Button>
            <Button variant="secondary" size="compact" onClick={() => setShowFolderModal(true)} className="gap-1.5">
              <FolderPlus size={14} /> New Folder
            </Button>
            <Button onClick={() => setShowUploadModal(true)} className="gap-1.5">
              <Upload size={15} /> Upload File
            </Button>
          </div>
        </div>

        {banner && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
              banner.type === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span>{banner.text}</span>
            <button type="button" onClick={() => setBanner(null)} className="font-medium underline">
              Dismiss
            </button>
          </div>
        )}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedFolder}
            onChange={(e) => setSelectedFolder(e.target.value)}
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
          >
            <option value="all">All Folders</option>
            {folders.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="h-10 rounded-lg border border-line bg-white px-3 text-sm text-ink"
          >
            <option value="all">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <Button
            type="button"
            variant={showTrash ? "primary" : "secondary"}
            size="compact"
            onClick={() => setShowTrash((v) => !v)}
            className="gap-1.5"
          >
            <Trash2 size={14} /> {showTrash ? "Viewing Trash" : "Trash"}
          </Button>
        </div>

        {/* Folders Strip */}
        {folders.length > 0 && !showTrash && (
          <div className="flex flex-wrap gap-2">
            {folders.map((fld) => (
              <div
                key={fld.id}
                className={`inline-flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs ${
                  selectedFolder === fld.id
                    ? "border-brand bg-lavender/40 text-brand"
                    : "border-line bg-white text-ink"
                }`}
              >
                <button
                  type="button"
                  onClick={() => setSelectedFolder(selectedFolder === fld.id ? "all" : fld.id)}
                  className="inline-flex items-center gap-1.5 font-medium"
                >
                  <Folder size={13} /> {fld.name}
                </button>
                <button
                  type="button"
                  title="Rename folder"
                  onClick={() => handleRenameFolder(fld)}
                  className="text-muted hover:text-ink"
                >
                  <Edit3 size={12} />
                </button>
                <button
                  type="button"
                  title="Delete folder"
                  onClick={() => handleDeleteFolder(fld)}
                  className="text-muted hover:text-rose-600"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        )}

        {/* Files Table with horizontal scroll on mobile */}
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-xs">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-line bg-canvas/50 text-xs font-semibold uppercase tracking-wider text-muted">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Filename</th>
                <th className="px-4 py-3">Size</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {loading ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    Loading files...
                  </td>
                </tr>
              ) : visibleFiles.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-muted">
                    {showTrash ? "Trash is empty." : "No files found."}
                  </td>
                </tr>
              ) : (
                visibleFiles.map((f) => (
                  <tr key={f.id} className="hover:bg-canvas/40">
                    <td className="px-4 py-3 font-medium text-ink">{f.title}</td>
                    <td className="px-4 py-3 text-xs text-muted">{f.original_filename}</td>
                    <td className="px-4 py-3 text-xs text-muted">
                      {(f.size_bytes / 1024).toFixed(1)} KB
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-2">
                        {showTrash ? (
                          <Button
                            type="button"
                            size="compact"
                            variant="secondary"
                            onClick={() => handleRestoreFile(f)}
                            className="gap-1"
                          >
                            <RotateCcw size={12} /> Restore
                          </Button>
                        ) : (
                          <>
                            <a
                              href={`/api/repository/files/${f.id}/download`}
                              className="inline-flex h-8 items-center gap-1 rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Download"
                            >
                              <Download size={12} />
                            </a>
                            <button
                              type="button"
                              onClick={() => handleRenameFile(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Rename"
                            >
                              <Edit3 size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setReplacingFileId(f.id);
                                replaceInputRef.current?.click();
                              }}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Replace file"
                            >
                              <RefreshCw size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPermFile(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Permissions"
                            >
                              <KeyRound size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setPreviewFile(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Preview"
                            >
                              <Eye size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => void openVersions(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Version history"
                            >
                              <History size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleShareFile(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-ink hover:bg-canvas"
                              title="Share link"
                            >
                              <Share2 size={12} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteFile(f)}
                              className="inline-flex h-8 items-center rounded-md border border-line px-2 text-xs text-rose-600 hover:bg-rose-50"
                              title="Move to trash"
                            >
                              <Trash2 size={12} />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold text-ink">Upload File</h2>
                <button type="button" onClick={() => setShowUploadModal(false)} className="text-muted">
                  <X size={18} />
                </button>
              </div>
              <form onSubmit={handleUpload} className="mt-4 space-y-4">
                <div>
                  <label className="text-xs font-medium text-ink">Title</label>
                  <input
                    value={uploadTitle}
                    onChange={(e) => setUploadTitle(e.target.value)}
                    placeholder="Employee Handbook"
                    className="mt-1 h-10 w-full rounded-lg border border-line px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">File</label>
                  <input
                    required
                    type="file"
                    onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    className="mt-1 block w-full text-sm text-muted"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setShowUploadModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit" disabled={uploading}>
                    {uploading ? "Uploading..." : "Upload"}
                  </Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Create Folder Modal */}
      {showFolderModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
              <h2 className="text-lg font-semibold text-ink">New Folder</h2>
              <form onSubmit={handleCreateFolder} className="mt-4 space-y-4">
                <input
                  required
                  value={folderName}
                  onChange={(e) => setFolderName(e.target.value)}
                  placeholder="Folder name"
                  className="h-10 w-full rounded-lg border border-line px-3 text-sm"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setShowFolderModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit">Create</Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Create Category Modal */}
      {showCategoryModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
              <h2 className="text-lg font-semibold text-ink">New Category</h2>
              <form onSubmit={handleCreateCategory} className="mt-4 space-y-4">
                <input
                  required
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  placeholder="Category name (e.g. Policies)"
                  className="h-10 w-full rounded-lg border border-line px-3 text-sm"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setShowCategoryModal(false)}>
                    Cancel
                  </Button>
                  <Button type="submit">Create</Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Permissions Modal */}
      {permFile && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-sm overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
              <h2 className="text-lg font-semibold text-ink">File Permissions</h2>
              <p className="mt-1 text-xs text-muted">{permFile.title}</p>
              <form onSubmit={handleSavePermissions} className="mt-4 space-y-4">
                <div>
                  <label className="text-xs font-medium text-ink">Role</label>
                  <select
                    value={permRole}
                    onChange={(e) => setPermRole(e.target.value)}
                    className="mt-1 h-10 w-full rounded-lg border border-line bg-white px-3 text-sm"
                  >
                    <option value="employee">Employee</option>
                    <option value="manager">Manager</option>
                    <option value="hr_admin">HR Admin</option>
                    <option value="company_admin">Company Admin</option>
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input
                    type="checkbox"
                    checked={permCanView}
                    onChange={(e) => setPermCanView(e.target.checked)}
                  />
                  Can view & download
                </label>
                <div className="flex justify-end gap-2">
                  <Button type="button" variant="secondary" onClick={() => setPermFile(null)}>
                    Cancel
                  </Button>
                  <Button type="submit">Save</Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
      <Dialog
        open={Boolean(renameFolderTarget)}
        onClose={() => setRenameFolderTarget(null)}
        title="Rename folder"
      >
        <form onSubmit={confirmRenameFolder} className="space-y-3">
          <Field label="Folder name">
            <Input
              required
              value={renameFolderValue}
              onChange={(e) => setRenameFolderValue(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRenameFolderTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(renameFileTarget)}
        onClose={() => setRenameFileTarget(null)}
        title="Rename file"
      >
        <form onSubmit={confirmRenameFile} className="space-y-3">
          <Field label="File title">
            <Input
              required
              value={renameFileValue}
              onChange={(e) => setRenameFileValue(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setRenameFileTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={Boolean(deleteFolderTarget)}
        onClose={() => setDeleteFolderTarget(null)}
        onConfirm={confirmDeleteFolder}
        title="Delete folder"
        description={`Delete folder "${deleteFolderTarget?.name ?? ""}"?`}
        confirmLabel="Delete"
      />

      <Dialog
        open={Boolean(previewFile)}
        onClose={() => setPreviewFile(null)}
        title={previewFile?.title || "File Preview"}
        wide
      >
        {previewFile ? (
          <div className="space-y-3">
            {previewFile.mime_type.startsWith("image/") ? (
              <img
                src={`/api/repository/files/${previewFile.id}/download`}
                alt={previewFile.title}
                className="max-h-[70vh] w-full rounded-lg border border-line object-contain"
              />
            ) : previewFile.mime_type === "application/pdf" ||
              previewFile.mime_type.startsWith("text/") ? (
              <iframe
                src={`/api/repository/files/${previewFile.id}/download`}
                title={previewFile.title}
                className="h-[70vh] w-full rounded-lg border border-line"
              />
            ) : (
              <p className="rounded-lg border border-line bg-canvas p-4 text-sm text-muted">
                Inline preview is not supported for {previewFile.mime_type}. Use Download to open
                this file.
              </p>
            )}
            <div className="flex justify-end gap-2">
              <a
                href={`/api/repository/files/${previewFile.id}/download`}
                className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand px-3.5 text-xs font-medium text-white hover:bg-brand-hover"
              >
                <Download size={13} /> Download
              </a>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog
        open={Boolean(versionsFile)}
        onClose={() => setVersionsFile(null)}
        title={`Version History — ${versionsFile?.title ?? ""}`}
      >
        {versionsLoading ? (
          <p className="py-6 text-center text-sm text-muted">Loading versions…</p>
        ) : versions.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted">No version history available.</p>
        ) : (
          <div className="divide-y divide-line rounded-lg border border-line">
            {versions.map((v) => (
              <div key={v.id} className="flex items-center justify-between gap-3 p-3 text-sm">
                <div>
                  <div className="font-medium text-ink">
                    v{v.version_number} · {v.original_filename}
                  </div>
                  <div className="text-xs text-muted">
                    {(v.file_size / 1024).toFixed(1)} KB ·{" "}
                    {new Date(v.created_at).toLocaleString()}
                  </div>
                </div>
                <Button size="compact" variant="secondary" onClick={() => void handleRestoreVersion(v.id)}>
                  Restore
                </Button>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(shareModalUrl)}
        onClose={() => setShareModalUrl(null)}
        title="Share Link"
      >
        {shareModalUrl ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-line bg-canvas p-3 font-mono text-xs break-all text-ink">
              {shareModalUrl}
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  void navigator.clipboard.writeText(shareModalUrl);
                  setCopiedShare(true);
                }}
              >
                {copiedShare ? "Copied!" : "Copy link"}
              </Button>
              <Button type="button" variant="primary" onClick={() => setShareModalUrl(null)}>
                Done
              </Button>
            </div>
          </div>
        ) : null}
      </Dialog>
    </AppShell>
  );
}
