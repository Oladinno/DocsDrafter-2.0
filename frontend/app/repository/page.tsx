"use client";

import {
  Download,
  Edit3,
  Eye,
  Folder,
  FolderPlus,
  History,
  KeyRound,
  FileText,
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
import { EmptyState } from "@/components/ui/card";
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

interface VersionItem {
  id: string;
  version_number: number;
  original_filename: string;
  size_bytes: number;
  created_at: string;
}

const iconButtonClass =
  "inline-flex h-8 w-8 items-center justify-center rounded-md border border-line text-xs text-ink transition-colors hover:bg-canvas disabled:opacity-40";

function IconButton({
  label,
  onClick,
  icon,
  variant = "default",
}: {
  label: string;
  onClick: () => void;
  icon: React.ReactNode;
  variant?: "default" | "danger";
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className={`${iconButtonClass} ${
        variant === "danger"
          ? "text-rose-600 hover:bg-rose-50"
          : "hover:bg-canvas"
      }`}
    >
      {icon}
    </button>
  );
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
  const [versions, setVersions] = React.useState<VersionItem[]>([]);
  const [versionsLoading, setVersionsLoading] = React.useState(false);
  const [shareTarget, setShareTarget] = React.useState<FileItem | null>(null);
  const [shareUsers, setShareUsers] = React.useState<{ id: string; name: string; email: string }[]>([]);
  const [shareUserId, setShareUserId] = React.useState("");
  const [sharing, setSharing] = React.useState(false);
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
  const [replaceTarget, setReplaceTarget] = React.useState<FileItem | null>(null);
  const [replaceFile, setReplaceFile] = React.useState<File | null>(null);
  const [replacing, setReplacing] = React.useState(false);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const cats = await api.get<CategoryItem[]>("/api/repository/categories").catch(() => []);
      const catList = Array.isArray(cats) ? cats : [];
      setCategories(catList);
      const params = new URLSearchParams();
      if (selectedFolder !== "all") params.set("folder_id", selectedFolder);
      if (selectedCategory !== "all") {
        const slug = catList.find((c) => c.id === selectedCategory)?.slug;
        if (slug) params.set("category_slug", slug);
      }
      if (showTrash) params.set("include_deleted", "true");

      const [flds, fls] = await Promise.all([
        api.get<FolderItem[]>("/api/repository/folders").catch(() => []),
        api
          .get<{ items?: FileItem[] } | FileItem[]>(`/api/repository/files?${params.toString()}`)
          .catch(() => []),
      ]);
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
    if (
      !renameFolderTarget ||
      !renameFolderValue.trim() ||
      renameFolderValue.trim() === renameFolderTarget.name
    ) {
      setRenameFolderTarget(null);
      return;
    }
    try {
      await api.patch(`/api/repository/folders/${renameFolderTarget.id}`, {
        name: renameFolderValue.trim(),
      });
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
      if (uploadTitle.trim()) fd.append("title", uploadTitle.trim());
      if (selectedFolder !== "all") fd.append("folder_id", selectedFolder);
      if (selectedCategory !== "all") {
        const slug = categories.find((c) => c.id === selectedCategory)?.slug;
        if (slug) fd.append("category_slug", slug);
      }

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
    if (
      !renameFileTarget ||
      !renameFileValue.trim() ||
      renameFileValue.trim() === renameFileTarget.title
    ) {
      setRenameFileTarget(null);
      return;
    }
    try {
      await api.patch(`/api/repository/files/${renameFileTarget.id}`, {
        title: renameFileValue.trim(),
      });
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
    setShareTarget(f);
    setShareUserId("");
    setShareUsers([]);
    try {
      const users = await api.get<{ id: string; name: string; email: string }[]>(
        "/api/company/users",
      );
      const list = Array.isArray(users) ? users : [];
      setShareUsers(list);
      if (list.length > 0) setShareUserId(list[0].id);
    } catch (err: any) {
      setShareTarget(null);
      setBanner({ type: "error", text: err.message || "Could not load users to share with" });
    }
  };

  const confirmShare = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!shareTarget || !shareUserId) return;
    setSharing(true);
    try {
      await api.post(`/api/repository/files/${shareTarget.id}/share`, {
        shared_with_user_id: shareUserId,
      });
      const target = shareUsers.find((u) => u.id === shareUserId);
      setBanner({
        type: "ok",
        text: `"${shareTarget.title}" shared with ${target?.name || "user"}.`,
      });
      setShareTarget(null);
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to share file" });
    } finally {
      setSharing(false);
    }
  };

  const openVersions = async (f: FileItem) => {
    setVersionsFile(f);
    setVersionsLoading(true);
    try {
      const list = await api.get<VersionItem[]>(`/api/repository/files/${f.id}/versions`);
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

  const handleConfirmReplace = async () => {
    if (!replaceTarget || !replaceFile) return;
    try {
      setReplacing(true);
      const fd = new FormData();
      fd.append("file", replaceFile);
      const csrfRes = await fetch("/api/auth/csrf", { credentials: "include" });
      const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
      const res = await fetch(`/api/repository/files/${replaceTarget.id}/replace`, {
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
      setReplaceTarget(null);
      setReplaceFile(null);
      await loadData();
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to replace file" });
    } finally {
      setReplacing(false);
    }
  };

  const handleSavePermissions = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!permFile) return;
    try {
      await api(`/api/repository/files/${permFile.id}/permissions`, {
        method: "PUT",
        body: JSON.stringify([
          { role: permRole, can_view: permCanView, can_download: permCanView },
        ]),
      });
      setPermFile(null);
      setBanner({ type: "ok", text: "Permissions updated." });
    } catch (err: any) {
      setBanner({ type: "error", text: err.message || "Failed to update permissions" });
    }
  };

  const visibleFiles = showTrash
    ? files.filter((f) => f.is_deleted)
    : files.filter((f) => !f.is_deleted);

  const emptyTitle = showTrash
    ? "Trash is empty"
    : selectedFolder !== "all" || selectedCategory !== "all"
      ? "No files in this view"
      : "No files uploaded yet";

  const emptyDescription = showTrash
    ? "Deleted files are kept here for 30 days. Restore anything you need."
    : selectedFolder !== "all" || selectedCategory !== "all"
      ? "Try a different folder or category, or upload a new file."
      : "Upload a document to start organizing company files by folder and category.";

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">Document Repository</h1>
            <p className="text-sm text-muted">
              Organize company files, folders, categories, permissions, and shared links.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="compact"
              onClick={() => setShowCategoryModal(true)}
              className="gap-1.5"
            >
              <Plus size={14} /> Category
            </Button>
            <Button
              variant="secondary"
              size="compact"
              onClick={() => setShowFolderModal(true)}
              className="gap-1.5"
            >
              <FolderPlus size={14} /> New Folder
            </Button>
            <Button onClick={() => setShowUploadModal(true)} className="gap-1.5">
              <Upload size={15} /> Upload File
            </Button>
          </div>
        </div>

        {banner ? (
          <div
            role="status"
            className={`flex items-center justify-between rounded-xl border px-4 py-2.5 text-xs ${
              banner.type === "error"
                ? "border-rose-200 bg-rose-50 text-rose-800"
                : "border-emerald-200 bg-emerald-50 text-emerald-800"
            }`}
          >
            <span>{banner.text}</span>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        ) : null}

        {/* Filters */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="repo-folder-filter">
            Filter by folder
          </label>
          <select
            id="repo-folder-filter"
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

          <label className="sr-only" htmlFor="repo-category-filter">
            Filter by category
          </label>
          <select
            id="repo-category-filter"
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
        {folders.length > 0 && !showTrash ? (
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
                  aria-pressed={selectedFolder === fld.id}
                  onClick={() => setSelectedFolder(selectedFolder === fld.id ? "all" : fld.id)}
                  className="inline-flex items-center gap-1.5 font-medium"
                >
                  <Folder size={13} /> {fld.name}
                </button>
                <button
                  type="button"
                  aria-label={`Rename folder ${fld.name}`}
                  title="Rename folder"
                  onClick={() => handleRenameFolder(fld)}
                  className="text-muted hover:text-ink"
                >
                  <Edit3 size={12} />
                </button>
                <button
                  type="button"
                  aria-label={`Delete folder ${fld.name}`}
                  title="Delete folder"
                  onClick={() => handleDeleteFolder(fld)}
                  className="text-muted hover:text-rose-600"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {/* Files Table */}
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-l1">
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
                    Loading files…
                  </td>
                </tr>
              ) : visibleFiles.length === 0 ? (
                <tr>
                  <td colSpan={4} className="p-6">
                    <EmptyState
                      title={emptyTitle}
                      description={emptyDescription}
                      icon={<FileText size={18} />}
                      action={
                        !showTrash ? (
                          <Button onClick={() => setShowUploadModal(true)}>
                            <Upload size={14} /> Upload a file
                          </Button>
                        ) : undefined
                      }
                    />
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
                      <div className="flex items-center justify-end gap-1.5">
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
                              className={`${iconButtonClass} !w-auto !px-2 text-xs`}
                              aria-label={`Download ${f.title}`}
                              title="Download"
                            >
                              <Download size={12} />
                            </a>
                            <IconButton
                              label={`Rename ${f.title}`}
                              onClick={() => handleRenameFile(f)}
                              icon={<Edit3 size={12} />}
                            />
                            <IconButton
                              label={`Replace ${f.title}`}
                              onClick={() => {
                                setReplaceTarget(f);
                                setReplaceFile(null);
                              }}
                              icon={<RefreshCw size={12} />}
                            />
                            <IconButton
                              label={`Permissions for ${f.title}`}
                              onClick={() => {
                                setPermRole("employee");
                                setPermCanView(true);
                                setPermFile(f);
                              }}
                              icon={<KeyRound size={12} />}
                            />
                            <IconButton
                              label={`Preview ${f.title}`}
                              onClick={() => setPreviewFile(f)}
                              icon={<Eye size={12} />}
                            />
                            <IconButton
                              label={`Version history for ${f.title}`}
                              onClick={() => void openVersions(f)}
                              icon={<History size={12} />}
                            />
                            <IconButton
                              label={`Share ${f.title}`}
                              onClick={() => void handleShareFile(f)}
                              icon={<Share2 size={12} />}
                            />
                            <IconButton
                              label={`Move ${f.title} to trash`}
                              onClick={() => void handleDeleteFile(f)}
                              icon={<Trash2 size={12} />}
                              variant="danger"
                            />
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
      <Dialog
        open={showUploadModal}
        onClose={() => {
          setShowUploadModal(false);
          setUploadFile(null);
          setUploadTitle("");
        }}
        title="Upload File"
      >
        <form onSubmit={handleUpload} className="space-y-3">
          <Field label="Title" hint="optional">
            <Input
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="Employee Handbook"
            />
          </Field>
          <Field label="File">
            <input
              required
              type="file"
              onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-lavender file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand"
            />
          </Field>
          {uploadFile ? (
            <p className="text-[12.5px] text-muted">
              {uploadFile.name} · {Math.max(1, Math.round(uploadFile.size / 1024))} KB
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowUploadModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={uploading}>
              {uploading ? "Uploading…" : "Upload"}
            </Button>
          </div>
        </form>
      </Dialog>

      {/* Create Folder Modal */}
      <Dialog
        open={showFolderModal}
        onClose={() => setShowFolderModal(false)}
        title="New Folder"
      >
        <form onSubmit={handleCreateFolder} className="space-y-3">
          <Field label="Folder name">
            <Input
              required
              autoFocus
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              placeholder="Folder name"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowFolderModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Dialog>

      {/* Create Category Modal */}
      <Dialog
        open={showCategoryModal}
        onClose={() => setShowCategoryModal(false)}
        title="New Category"
      >
        <form onSubmit={handleCreateCategory} className="space-y-3">
          <Field label="Category name">
            <Input
              required
              autoFocus
              value={categoryName}
              onChange={(e) => setCategoryName(e.target.value)}
              placeholder="Category name (e.g. Policies)"
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setShowCategoryModal(false)}
            >
              Cancel
            </Button>
            <Button type="submit">Create</Button>
          </div>
        </form>
      </Dialog>

      {/* Permissions Modal */}
      <Dialog
        open={Boolean(permFile)}
        onClose={() => setPermFile(null)}
        title="File Permissions"
        description={permFile ? permFile.title : undefined}
      >
        <form onSubmit={handleSavePermissions} className="space-y-3">
          <Field label="Role">
            <select
              value={permRole}
              onChange={(e) => setPermRole(e.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink"
            >
              <option value="employee">Employee</option>
              <option value="manager">Manager</option>
              <option value="hr_admin">HR Admin</option>
              <option value="company_admin">Company Admin</option>
            </select>
          </Field>
          <label className="flex items-center gap-2 text-sm text-ink">
            <input
              type="checkbox"
              checked={permCanView}
              onChange={(e) => setPermCanView(e.target.checked)}
              className="h-4 w-4 rounded border-line text-brand focus:ring-brand/30"
            />
            Can view &amp; download
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPermFile(null)}>
              Cancel
            </Button>
            <Button type="submit">Save</Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(renameFolderTarget)}
        onClose={() => setRenameFolderTarget(null)}
        title="Rename folder"
      >
        <form onSubmit={confirmRenameFolder} className="space-y-3">
          <Field label="Folder name">
            <Input
              required
              autoFocus
              value={renameFolderValue}
              onChange={(e) => setRenameFolderValue(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRenameFolderTarget(null)}
            >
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
              autoFocus
              value={renameFileValue}
              onChange={(e) => setRenameFileValue(e.target.value)}
            />
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setRenameFileTarget(null)}
            >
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
        description={`Delete folder "${deleteFolderTarget?.name ?? ""}"? Files inside are not deleted but will need a new folder.`}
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
                Inline preview is not supported for {previewFile.mime_type}. Use Download to
                open this file.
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
                    {(v.size_bytes / 1024).toFixed(1)} KB ·{" "}
                    {new Date(v.created_at).toLocaleString()}
                  </div>
                </div>
                <Button
                  size="compact"
                  variant="secondary"
                  onClick={() => void handleRestoreVersion(v.id)}
                >
                  Restore
                </Button>
              </div>
            ))}
          </div>
        )}
      </Dialog>

      <Dialog
        open={Boolean(replaceTarget)}
        onClose={() => {
          setReplaceTarget(null);
          setReplaceFile(null);
        }}
        title="Replace file"
        description={
          replaceTarget
            ? `New version of “${replaceTarget.title}”. The current version stays in the history.`
            : undefined
        }
      >
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            void handleConfirmReplace();
          }}
        >
          <Field label="Replacement file">
            <input
              type="file"
              onChange={(e) => setReplaceFile(e.target.files?.[0] || null)}
              className="block w-full text-sm text-muted file:mr-3 file:rounded-md file:border-0 file:bg-lavender file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-brand"
            />
          </Field>
          {replaceFile ? (
            <p className="text-[12.5px] text-muted">
              {replaceFile.name} · {Math.max(1, Math.round(replaceFile.size / 1024))} KB
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setReplaceTarget(null);
                setReplaceFile(null);
              }}
              disabled={replacing}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={replacing || !replaceFile}>
              {replacing ? "Replacing…" : "Replace"}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={Boolean(shareTarget)}
        onClose={() => setShareTarget(null)}
        title="Share File"
        description={shareTarget ? shareTarget.title : undefined}
      >
        <form onSubmit={confirmShare} className="space-y-3">
          <Field label="Share with">
            <select
              required
              value={shareUserId}
              onChange={(e) => setShareUserId(e.target.value)}
              className="h-10 w-full rounded-lg border border-line bg-white px-3 text-sm text-ink"
            >
              {shareUsers.length === 0 ? <option value="">No users available</option> : null}
              {shareUsers.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name} ({u.email})
                </option>
              ))}
            </select>
          </Field>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setShareTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" disabled={sharing || !shareUserId}>
              {sharing ? "Sharing…" : "Share"}
            </Button>
          </div>
        </form>
      </Dialog>
    </AppShell>
  );
}