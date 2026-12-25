"use client";

import { Briefcase, MapPin, Search } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";

type CareerPortalData = {
  company: {
    name: string;
    slug: string;
    website: string;
    has_logo: boolean;
  };
  jobs: Array<{
    id: string;
    slug: string;
    title: string;
    department: string | null;
    employment_type: string;
    location: string;
    salary_range: string | null;
    application_deadline: string | null;
  }>;
};

export default function CompanyCareerPortalPage() {
  const params = useParams<{ slug: string }>();
  const slug = params?.slug || "";
  const [data, setData] = React.useState<CareerPortalData | null>(null);
  const [q, setQ] = React.useState("");
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState("");

  const load = React.useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await fetch(`/api/careers/${encodeURIComponent(slug)}?q=${encodeURIComponent(q)}`);
      if (!res.ok) {
        setError("Career portal not found.");
        return;
      }
      setData(await res.json());
    } finally {
      setLoading(false);
    }
  }, [slug, q]);

  React.useEffect(() => {
    if (slug) void load();
  }, [slug, load]);

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-surface">
        <div className="mx-auto flex max-w-4xl items-center justify-between px-6 py-5">
          <div>
            <h1 className="text-2xl font-semibold">{data?.company.name || "Careers"}</h1>
            <p className="text-sm text-muted">Open Positions</p>
          </div>
          {data?.company.website && (
            <a
              href={data.company.website}
              target="_blank"
              rel="noreferrer"
              className="text-sm font-medium text-brand hover:underline"
            >
              Visit Website
            </a>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-6 px-6 py-8">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-muted" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search roles by title or location..."
            className="w-full rounded-xl border border-line bg-surface py-2.5 pl-9 pr-4 text-sm"
          />
        </div>

        {loading ? (
          <div className="py-12 text-center text-sm text-muted">Loading open positions...</div>
        ) : error ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
            {error}
          </div>
        ) : !data || data.jobs.length === 0 ? (
          <div className="rounded-xl border border-line bg-surface p-8 text-center text-sm text-muted">
            No open positions available right now.
          </div>
        ) : (
          <div className="space-y-3">
            {data.jobs.map((job) => (
              <Link
                key={job.id}
                href={`/careers/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(job.slug)}`}
                className="block rounded-xl border border-line bg-surface p-5 transition-colors hover:border-brand"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-semibold text-ink">{job.title}</h2>
                  <span className="rounded-full bg-lavender px-3 py-1 text-xs font-medium text-brand capitalize">
                    {job.employment_type.replace("_", " ")}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-xs text-muted">
                  {job.department && (
                    <span className="inline-flex items-center gap-1">
                      <Briefcase className="h-3.5 w-3.5" /> {job.department}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="h-3.5 w-3.5" /> {job.location}
                  </span>
                  {job.salary_range && <span>{job.salary_range}</span>}
                </div>
              </Link>
            ))}
          </div>
        )}
      </main>
    </div>
  );
}
