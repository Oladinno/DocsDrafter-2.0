"use client";

import { Bell, CheckCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import * as React from "react";

import { apiGet, apiPost } from "@/lib/api";
import { cn } from "@/lib/utils";

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  link: string | null;
  is_read: boolean;
  created_at: string;
}

interface NotificationListResponse {
  unread_count: number;
  items: NotificationItem[];
}

export function NotificationBell() {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [data, setData] = React.useState<NotificationListResponse | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [busy, setBusy] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement | null>(null);

  const load = React.useCallback(async () => {
    try {
      const res = await apiGet<NotificationListResponse>("/api/notifications");
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load notifications");
    }
  }, []);

  React.useEffect(() => {
    void load();
  }, [load]);

  React.useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDocClick);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDocClick);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  async function markOne(item: NotificationItem) {
    setError(null);
    if (!item.is_read) {
      try {
        await apiPost(`/api/notifications/${item.id}/read`);
        setData((prev) =>
          prev
            ? {
                unread_count: Math.max(0, prev.unread_count - 1),
                items: prev.items.map((n) => (n.id === item.id ? { ...n, is_read: true } : n)),
              }
            : prev,
        );
      } catch (err) {
        setError(err instanceof Error ? err.message : "Could not mark notification as read");
        return;
      }
    }
    if (item.link && item.link.startsWith("/")) {
      setOpen(false);
      router.push(item.link);
    }
  }

  async function markAll() {
    setBusy(true);
    setError(null);
    try {
      await apiPost("/api/notifications/read-all");
      setData((prev) =>
        prev
          ? {
              unread_count: 0,
              items: prev.items.map((n) => ({ ...n, is_read: true })),
            }
          : prev,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not mark all as read");
    } finally {
      setBusy(false);
    }
  }

  const unread = data?.unread_count ?? 0;
  const items = data?.items ?? [];

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => {
          const next = !open;
          setOpen(next);
          if (next) void load();
        }}
        aria-label="Notifications"
        aria-expanded={open}
        className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-white text-muted shadow-l1 transition-colors hover:bg-canvas hover:text-ink"
      >
        <Bell size={16} />
        {unread > 0 ? (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>

      {open ? (
        <div
          role="dialog"
          aria-label="Notification center"
          className="absolute right-0 z-50 mt-2 w-80 overflow-hidden rounded-xl border border-line bg-white shadow-l3 sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-line px-4 py-3">
            <div className="font-display text-[13.5px] font-semibold text-ink">
              Notifications {unread > 0 ? `(${unread} unread)` : ""}
            </div>
            {unread > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => void markAll()}
                className="inline-flex items-center gap-1 text-[12px] font-medium text-brand hover:underline disabled:opacity-50"
              >
                <CheckCheck size={13} />
                Mark all read
              </button>
            ) : null}
          </div>

          {error ? (
            <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-[12px] text-danger">
              {error}
            </div>
          ) : null}

          <div className="max-h-96 divide-y divide-line overflow-y-auto">
            {data === null && !error ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-muted">Loading notifications…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-8 text-center text-[12.5px] text-muted">
                You are all caught up. No notifications yet.
              </p>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => void markOne(item)}
                  className={cn(
                    "flex w-full items-start gap-2.5 px-4 py-3 text-left transition-colors hover:bg-canvas",
                    !item.is_read && "bg-lavender/35",
                  )}
                >
                  <span
                    className={cn(
                      "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                      item.is_read ? "bg-transparent" : "bg-brand",
                    )}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="truncate font-display text-[13px] font-medium text-ink">
                        {item.title}
                      </span>
                      <span className="shrink-0 text-[11px] text-subtle">
                        {new Date(item.created_at).toLocaleDateString()}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12px] leading-snug text-muted">{item.message}</p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
