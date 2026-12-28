"use client";

import { ArrowRight, Briefcase, MapPin } from "lucide-react";
import Link from "next/link";
import * as React from "react";

import { Button } from "@/components/ui/button";

type PublicJobItem = {
  id: string;
  slug: string;
  title: string;
  company_name: string;
  company_slug: string;
  employment_type: string;
  location: string;
  salary_range: string | null;
};

export function OpenJobsSection() {
  const [jobs, setJobs] = React.useState<PublicJobItem[]>([]);
  const [loaded, setLoaded] = React.useState(false);

  React.useEffect(() => {
    fetch("/api/careers")
      .then((r) => (r.ok ? r.json() : []))
      .then((data) => {
        if (Array.isArray(data)) setJobs(data);
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  return (
    <section id="careers" className="border-t border-line bg-white py-16">
      <div className="mx-auto max-w-6xl px-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <h2 className="font-display text-2xl font-bold text-ink">Careers</h2>
            <p className="mt-2 text-sm text-muted leading-relaxed">
              Work with the companies hiring on DocsDrafter. Browse open roles and apply directly. No account needed.
            </p>
          </div>
          <Link href="/careers">
            <Button className="gap-1.5 shadow-sm">
              View All Careers <ArrowRight size={14} />
            </Button>
          </Link>
        </div>

        {loaded && jobs.length > 0 && (
          <div className="mt-8 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.slice(0, 6).map((job) => (
              <Link
                key={job.id}
                href={`/careers/${encodeURIComponent(job.company_slug)}/jobs/${encodeURIComponent(job.slug)}`}
                className="group flex flex-col justify-between rounded-xl border border-line bg-canvas p-5 transition-colors hover:border-brand"
              >
                <div>
                  <div className="text-xs font-medium text-brand">{job.company_name}</div>
                  <h3 className="mt-1 font-semibold text-ink group-hover:text-brand">{job.title}</h3>
                  <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-muted">
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {job.location}
                    </span>
                    <span className="inline-flex items-center gap-1 capitalize">
                      <Briefcase className="h-3.5 w-3.5" /> {job.employment_type.replace("_", " ")}
                    </span>
                  </div>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-medium text-brand">
                  View & Apply <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
