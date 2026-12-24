"use client";

import * as React from "react";

import { AppShell, RequireAuth } from "@/components/app-shell";
import { Card } from "@/components/ui/card";
import { apiGet } from "@/lib/api";
import type { AuditEvent } from "@/lib/types";

export default function ActivityPage() {
  return (
    <RequireAuth>
      <Activity />
    </RequireAuth>
  );
}

function Activity() {
  const [events, setEvents] = React.useState<AuditEvent[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    apiGet<AuditEvent[]>("/api/platform/audit")
      .then(setEvents)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load"));
  }, []);

  return (
    <AppShell>
      <h1 className="mb-4 font-display text-[22px] font-semibold text-ink">Activity</h1>
      {error ? (
        <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-[13px] text-danger">
          {error}
        </p>
      ) : null}
      <Card className="divide-y divide-line">
        {(events ?? []).map((event) => (
          <div key={event.id} className="px-4 py-3">
            <div className="font-display text-[13.5px] font-medium text-ink">
              {event.action.replaceAll(".", " · ")}
            </div>
            <div className="text-[12.5px] text-subtle">
              {event.actorEmail || "System"}
              {event.companyName ? ` · ${event.companyName}` : ""} ·{" "}
              {new Date(event.createdAt).toLocaleString()}
            </div>
          </div>
        ))}
        {events?.length === 0 ? (
          <p className="px-4 py-6 text-[13px] text-muted">No activity yet.</p>
        ) : null}
      </Card>
    </AppShell>
  );
}
