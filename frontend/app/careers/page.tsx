"use client";

import { ArrowLeft, Briefcase, Building2, ExternalLink, MapPin, Search } from "lucide-react";
import Link from "next/link";
import * as React from "react";

interface PublicJobItem {
  id: string;
  public_slug: string | null;
  title: string;
  company_name: string;
  company_slug: string;
  company_logo_url: string | null;
  department_name: string | null;
  employment_type: string;
  location: string;
  salary_range: string | null;
  application_deadline: string | null;
}

export default function CareersIndexPage() {
  const [jobs, setJobs] = React.useState<PublicJobItem[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [search, setSearch] = React.useState("");

  React.useEffect(() => {
    fetch("/api/careers")
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        setJobs(Array.isArray(data) ? data : []);
      })
      .catch(() => setJobs([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered = jobs.filter((j) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      j.title.toLowerCase().includes(q) ||
      j.company_name.toLowerCase().includes(q) ||
      j.location.toLowerCase().includes(q) ||
      (j.department_name || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5 sm:px-6">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-sm font-medium text-muted hover:text-ink"
            >
              <ArrowLeft size={16} /> Home
            </Link>
            <span className="text-line">|</span>
            <h1 className="font-display text-lg font-bold text-ink">Open Careers</h1>
          </div>
          <Link
            href="/login"
            className="rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-canvas"
          >
            Employer Sign In
          </Link>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-2xl font-bold text-ink">Available Positions</h2>
            <p className="text-sm text-muted">
              Browse published openings across all companies and apply directly.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search role, company, location..."
              className="h-10 w-full rounded-lg border border-line bg-white pl-9 pr-3 text-sm focus:border-brand focus:outline-none"
            />
          </div>
        </div>

        {loading ? (
          <div className="rounded-xl border border-line bg-white p-8 text-center text-sm text-muted">
            Loading open positions...
          </div>
        ) : filtered.length === 0 ? (
          <div className="rounded-xl border border-line bg-white p-10 text-center">
            <Briefcase size={28} className="mx-auto text-muted" />
            <p className="mt-3 text-sm font-medium text-ink">No open positions found</p>
            <p className="mt-1 text-xs text-muted">
              {search ? "Try clearing your search filter." : "Check back soon for new openings."}
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {filtered.map((job) => {
              const jobKey = job.public_slug || job.id;
              return (
                <div
                  key={job.id}
                  className="flex flex-col justify-between rounded-xl border border-line bg-white p-5 shadow-2xs transition-shadow hover:shadow-sm"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <Link
                        href={`/careers/${job.company_slug}`}
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
                      >
                        <Building2 size={13} />
                        {job.company_name}
                      </Link>
                      <span className="rounded-full bg-canvas px-2.5 py-0.5 text-[11px] font-medium text-muted">
                        {job.employment_type.replace("_", " ")}
                      </span>
                    </div>
                    <h3 className="mt-2 font-display text-base font-semibold text-ink">
                      {job.title}
                    </h3>
                    <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
                      <span className="inline-flex items-center gap-1">
                        <MapPin size={12} /> {job.location}
                      </span>
                      {job.department_name && <span>• {job.department_name}</span>}
                      {job.salary_range && <span>• {job.salary_range}</span>}
                    </div>
                  </div>

                  <div className="mt-4 flex items-center justify-between border-t border-line/60 pt-3">
                    <Link
                      href={`/careers/${job.company_slug}`}
                      className="text-xs text-muted hover:text-ink hover:underline"
                    >
                      Company Portal
                    </Link>
                    <Link
                      href={`/careers/${job.company_slug}/jobs/${jobKey}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-1.5 text-xs font-medium text-white hover:bg-brand/90"
                    >
                      View & Apply <ExternalLink size={12} />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>
    </div>
  );
}
