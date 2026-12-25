"use client";

import { ArrowLeft, Briefcase, CheckCircle2, MapPin, Upload } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import * as React from "react";

import { Button } from "@/components/ui/button";

type PublicJob = {
  id: string;
  slug: string;
  company_name: string;
  company_slug: string;
  title: string;
  department: string | null;
  employment_type: string;
  location: string;
  salary_range: string | null;
  description: string;
  responsibilities: string;
  requirements: string;
  accepting_applications: boolean;
  status_message: string | null;
};

export default function PublicJobDetailPage() {
  const params = useParams<{ slug: string; jobKey: string }>();
  const slug = params?.slug || "";
  const jobKey = params?.jobKey || "";

  const [job, setJob] = React.useState<PublicJob | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [fullName, setFullName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [phone, setPhone] = React.useState("");
  const [location, setLocation] = React.useState("");
  const [coverLetter, setCoverLetter] = React.useState("");
  const [cvFile, setCvFile] = React.useState<File | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [error, setError] = React.useState("");
  const [confirmation, setConfirmation] = React.useState<{ reference_code: string; message: string } | null>(null);

  React.useEffect(() => {
    if (!slug || !jobKey) return;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/careers/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(jobKey)}`);
        if (res.ok) setJob(await res.json());
      } finally {
        setLoading(false);
      }
    })();
  }, [slug, jobKey]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!cvFile) {
      setError("Please attach your CV (PDF, DOC, or DOCX).");
      return;
    }
    setSubmitting(true);
    setError("");
    try {
      const form = new FormData();
      form.append("full_name", fullName);
      form.append("email", email);
      form.append("phone", phone);
      form.append("location", location);
      form.append("cover_letter", coverLetter);
      form.append("cv", cvFile);

      const res = await fetch(
        `/api/careers/${encodeURIComponent(slug)}/jobs/${encodeURIComponent(jobKey)}/apply`,
        { method: "POST", body: form }
      );
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(body.detail || "Unable to submit application.");
        return;
      }
      setConfirmation(body);
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="p-12 text-center text-sm text-muted">Loading job details...</div>;
  }
  if (!job) {
    return <div className="p-12 text-center text-sm text-muted">Job posting not found.</div>;
  }

  return (
    <div className="min-h-screen bg-canvas text-ink">
      <main className="mx-auto max-w-3xl space-y-6 px-6 py-8">
        <Link
          href={`/careers/${encodeURIComponent(slug)}`}
          className="inline-flex items-center gap-1.5 text-sm text-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" /> All positions at {job.company_name}
        </Link>

        <div className="rounded-xl border border-line bg-surface p-6 space-y-4">
          <h1 className="text-2xl font-semibold">{job.title}</h1>
          <div className="flex flex-wrap items-center gap-4 text-xs text-muted">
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

          {job.description && (
            <div className="pt-2">
              <h2 className="text-sm font-semibold">Description</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{job.description}</p>
            </div>
          )}
          {job.responsibilities && (
            <div className="pt-2">
              <h2 className="text-sm font-semibold">Responsibilities</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{job.responsibilities}</p>
            </div>
          )}
          {job.requirements && (
            <div className="pt-2">
              <h2 className="text-sm font-semibold">Requirements</h2>
              <p className="mt-1 whitespace-pre-line text-sm text-muted">{job.requirements}</p>
            </div>
          )}
        </div>

        {!job.accepting_applications ? (
          <div className="rounded-xl border border-line bg-surface p-6 text-center text-sm text-muted">
            {job.status_message || "This vacancy is no longer accepting applications."}
          </div>
        ) : confirmation ? (
          <div className="rounded-xl border border-emerald-300 bg-surface p-6 space-y-2 text-center">
            <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
            <h2 className="text-lg font-semibold">Application Submitted</h2>
            <p className="text-sm text-muted">{confirmation.message}</p>
            <p className="text-xs font-mono text-ink">Reference: {confirmation.reference_code}</p>
          </div>
        ) : (
          <form onSubmit={(e) => void handleSubmit(e)} className="rounded-xl border border-line bg-surface p-6 space-y-4">
            <h2 className="text-lg font-semibold">Apply for this role</h2>
            {error && <div className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</div>}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-medium text-muted">Full Name *</label>
                <input
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Email *</label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Phone *</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-muted">Current Location</label>
                <input
                  value={location}
                  onChange={(e) => setLocation(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm"
                />
              </div>
            </div>
            <div>
              <label className="text-xs font-medium text-muted">CV / Resume (PDF, DOC, DOCX) *</label>
              <label className="mt-1 flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-line bg-canvas px-4 py-3 text-sm text-muted hover:border-brand">
                <Upload className="h-4 w-4" />
                <span>{cvFile ? cvFile.name : "Choose file..."}</span>
                <input
                  type="file"
                  accept=".pdf,.doc,.docx"
                  className="hidden"
                  onChange={(e) => setCvFile(e.target.files?.[0] || null)}
                />
              </label>
            </div>
            <div>
              <label className="text-xs font-medium text-muted">Cover Letter (Optional)</label>
              <textarea
                rows={4}
                value={coverLetter}
                onChange={(e) => setCoverLetter(e.target.value)}
                className="mt-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm"
              />
            </div>
            <Button type="submit" disabled={submitting}>
              {submitting ? "Submitting..." : "Submit Application"}
            </Button>
          </form>
        )}
      </main>
    </div>
  );
}
