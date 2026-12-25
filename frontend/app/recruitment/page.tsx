"use client";

import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  FileCheck,
  FileText,
  Mail,
  Pencil,
  Plus,
  Search,
  Sparkles,
  UserPlus,
  Users,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { Candidate, CandidateApplication, JobPosting } from "@/lib/types";

const STAGES = [
  { key: "applied", label: "Applied" },
  { key: "screening", label: "Screening" },
  { key: "interview", label: "Interview" },
  { key: "offer", label: "Offer Extended" },
  { key: "hired", label: "Hired" },
];

export default function RecruitmentPage() {
  const router = useRouter();
  const [jobs, setJobs] = React.useState<JobPosting[]>([]);
  const [candidates, setCandidates] = React.useState<Candidate[]>([]);
  const [loading, setLoading] = React.useState(true);
  const [selectedJob, setSelectedJob] = React.useState<string>("all");

  // Create / Edit Job Modal state
  const [showJobModal, setShowJobModal] = React.useState(false);
  const [editingJob, setEditingJob] = React.useState<JobPosting | null>(null);
  const [jobTitle, setJobTitle] = React.useState("");
  const [jobLocation, setJobLocation] = React.useState("Remote / Lagos");
  const [jobSalaryRange, setJobSalaryRange] = React.useState("₦8,000,000 - ₦12,000,000");
  const [jobDescription, setJobDescription] = React.useState("");
  const [jobStatus, setJobStatus] = React.useState("open");

  // Add Candidate Modal state
  const [showCandModal, setShowCandModal] = React.useState(false);
  const [candFirstName, setCandFirstName] = React.useState("");
  const [candLastName, setCandLastName] = React.useState("");
  const [candEmail, setCandEmail] = React.useState("");
  const [candPhone, setCandPhone] = React.useState("");
  const [candJobId, setCandJobId] = React.useState("");

  // Offer Letter Generation Modal State
  const [offerCandidate, setOfferCandidate] = React.useState<Candidate | null>(null);
  const [offerSalary, setOfferSalary] = React.useState("10000000");
  const [offerStartDate, setOfferStartDate] = React.useState("2026-12-01");
  const [offerGenerating, setOfferGenerating] = React.useState(false);

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      const [jobsRes, candRes] = await Promise.all([
        api.get<JobPosting[]>("/api/recruitment/jobs"),
        api.get<Candidate[]>("/api/recruitment/candidates"),
      ]);
      setJobs(jobsRes || []);
      setCandidates(candRes || []);
    } catch (err) {
      console.error("Failed to load recruitment data:", err);
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    loadData();
  }, [loadData]);

  const openCreateJob = () => {
    setEditingJob(null);
    setJobTitle("");
    setJobLocation("Remote / Lagos");
    setJobSalaryRange("₦8,000,000 - ₦12,000,000");
    setJobDescription("");
    setJobStatus("open");
    setShowJobModal(true);
  };

  const openEditJob = (job: JobPosting) => {
    setEditingJob(job);
    setJobTitle(job.title);
    setJobLocation(job.location || "");
    setJobSalaryRange(job.salaryRange || "");
    setJobDescription(job.description || "");
    setJobStatus(job.status || "open");
    setShowJobModal(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingJob) {
        await api.patch(`/api/recruitment/jobs/${editingJob.id}`, {
          title: jobTitle,
          location: jobLocation,
          salaryRange: jobSalaryRange,
          description: jobDescription,
          status: jobStatus,
        });
      } else {
        await api.post("/api/recruitment/jobs", {
          title: jobTitle,
          location: jobLocation,
          salaryRange: jobSalaryRange,
          description: jobDescription,
          status: "open",
        });
      }
      setShowJobModal(false);
      setEditingJob(null);
      setJobTitle("");
      await loadData();
    } catch (err: any) {
      alert(err.message || "Failed to save job posting");
    }
  };

  const handleCreateCandidate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.post("/api/recruitment/candidates", {
        firstName: candFirstName,
        lastName: candLastName,
        email: candEmail,
        phone: candPhone || null,
        jobPostingId: candJobId || null,
      });
      setShowCandModal(false);
      setCandFirstName("");
      setCandLastName("");
      setCandEmail("");
      setCandPhone("");
      setCandJobId("");
      await loadData();
    } catch (err: any) {
      alert(err.message || "Failed to add candidate");
    }
  };

  const handleMoveStage = async (appId: string, newStage: string) => {
    try {
      await api.patch(`/api/recruitment/applications/${appId}/stage`, {
        stage: newStage,
      });
      await loadData();
    } catch (err: any) {
      alert(err.message || "Failed to advance candidate stage");
    }
  };

  const handleGenerateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerCandidate) return;
    try {
      setOfferGenerating(true);
      const currentApp = offerCandidate.applications[0];
      const jobTitleToUse = currentApp?.jobTitle || "Engineer";

      const doc = await api.post<any>("/api/recruitment/generate-offer-letter", {
        candidateId: offerCandidate.id,
        jobPostingId: currentApp?.jobPostingId || null,
        salary: Number(offerSalary),
        currency: "NGN",
        startDate: offerStartDate,
        jobTitle: jobTitleToUse,
      });

      setOfferCandidate(null);
      // Navigate straight to the document in DocsDrafter editor!
      router.push(`/documents/${doc.id}`);
    } catch (err: any) {
      alert(err.message || "Failed to generate offer letter");
      setOfferGenerating(false);
    }
  };

  return (
    <AppShell
      actions={
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={() => setShowCandModal(true)} className="gap-1.5">
            <UserPlus size={15} /> Add Candidate
          </Button>
          <Button onClick={openCreateJob} className="gap-1.5 shadow-sm">
            <Plus size={15} /> Create Requisition
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        {/* Header Summary */}
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="font-display text-xl font-bold text-ink">Recruitment & ATS</h1>
            <p className="text-sm text-muted">
              Manage candidate pipelines and issue DocsDrafter offer letters seamlessly.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs font-medium text-muted">Filter Opening:</span>
            <select
              value={selectedJob}
              onChange={(e) => setSelectedJob(e.target.value)}
              className="h-9 rounded-lg border border-line bg-white px-3 text-sm text-ink focus:outline-none focus:ring-2 focus:ring-brand/20"
            >
              <option value="all">All Openings ({jobs.length})</option>
              {jobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.title} ({j.status})
                </option>
              ))}
            </select>
            {selectedJob !== "all" && (
              <>
                <Button
                  size="compact"
                  variant="secondary"
                  onClick={async () => {
                    const res = await api<{ public_url: string }>(
                      `/api/recruitment/jobs/${selectedJob}/publish`,
                      { method: "POST" }
                    );
                    alert(`Published! Public link: ${window.location.origin}${res.public_url}`);
                  }}
                >
                  Publish Job
                </Button>
                <Button
                type="button"
                variant="secondary"
                className="h-11 gap-1.5 sm:h-9"
                onClick={() => {
                  const job = jobs.find((j) => j.id === selectedJob);
                  if (job) openEditJob(job);
                }}
              >
                <Pencil size={14} /> Edit Job
              </Button>
              </>
            )}
          </div>
        </div>

        {/* ATS Pipeline Kanban Board */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-5">
          {STAGES.map((col) => {
            const matchingCandidates = candidates.filter((c) =>
              c.applications.some(
                (a) =>
                  a.stage === col.key &&
                  (selectedJob === "all" || a.jobPostingId === selectedJob)
              )
            );

            return (
              <div
                key={col.key}
                className="flex flex-col rounded-xl border border-line bg-white/70 p-3 shadow-2xs"
              >
                <div className="flex items-center justify-between border-b border-line pb-2.5 mb-3">
                  <span className="font-display text-xs font-semibold uppercase tracking-wider text-muted">
                    {col.label}
                  </span>
                  <span className="flex h-5 w-5 items-center justify-center rounded-full bg-canvas text-xs font-semibold text-ink">
                    {matchingCandidates.length}
                  </span>
                </div>

                <div className="flex-1 space-y-3">
                  {matchingCandidates.map((c) => {
                    const currentApp = c.applications.find(
                      (a) =>
                        a.stage === col.key &&
                        (selectedJob === "all" || a.jobPostingId === selectedJob)
                    );
                    if (!currentApp) return null;

                    return (
                      <div
                        key={c.id}
                        className="rounded-lg border border-line bg-white p-3.5 shadow-xs transition-shadow hover:shadow-sm"
                      >
                        <div className="font-semibold text-sm text-ink">
                          {c.firstName} {c.lastName}
                        </div>
                        <div className="text-xs text-muted mt-0.5">{currentApp.jobTitle || "Open Role"}</div>
                        <div className="text-xs text-subtle mt-1">{c.email}</div>

                        {/* DocsDrafter Offer Letter Badge / Button */}
                        {currentApp.offerDocumentId ? (
                          <div className="mt-3">
                            <Link
                              href={`/documents/${currentApp.offerDocumentId}`}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-emerald-50 border border-emerald-200 px-2.5 py-1 text-xs font-medium text-emerald-700 hover:bg-emerald-100 transition-colors"
                            >
                              <FileCheck size={13} /> View Offer Letter
                            </Link>
                          </div>
                        ) : (
                          <div className="mt-3">
                            <button
                              type="button"
                              onClick={() => setOfferCandidate(c)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-lavender border border-brand/20 px-2.5 py-1 text-xs font-medium text-brand hover:bg-lavender/80 transition-colors"
                            >
                              <Sparkles size={13} /> Draft Offer Letter
                            </button>
                          </div>
                        )}

                        {/* Stage Progression Action */}
                        <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2 text-[11px] text-muted">
                          <span>Stage:</span>
                          <select
                            value={currentApp.stage}
                            onChange={(e) => handleMoveStage(currentApp.id, e.target.value)}
                            className="rounded border border-line bg-canvas px-1.5 py-0.5 text-xs text-ink focus:outline-none"
                          >
                            {STAGES.map((s) => (
                              <option key={s.key} value={s.key}>
                                {s.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Offer Letter Generation Modal */}
      {offerCandidate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
            <div className="flex items-center gap-2 text-brand">
              <Sparkles size={18} />
              <h2 className="text-lg font-semibold text-ink">Generate Offer Letter</h2>
            </div>
            <p className="mt-1 text-sm text-muted">
              Auto-generate an employment agreement for{" "}
              <strong className="text-ink">{offerCandidate.firstName} {offerCandidate.lastName}</strong>{" "}
              using the DocsDrafter engine.
            </p>

            <form onSubmit={handleGenerateOffer} className="mt-5 space-y-4">
              <div>
                <label className="text-xs font-medium text-ink">Annual Base Salary (USD)</label>
                <label className="text-xs font-medium text-ink">Annual Base Salary (₦ NGN)</label>
                <input
                  required
                  type="number"
                  value={offerSalary}
                  onChange={(e) => setOfferSalary(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                  placeholder="10000000"
                />
              </div>

              <div>
                <label className="text-xs font-medium text-ink">Target Start Date</label>
                <input
                  required
                  type="date"
                  value={offerStartDate}
                  onChange={(e) => setOfferStartDate(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                />
              </div>

              <div className="rounded-lg bg-canvas p-3 text-xs text-muted">
                💡 This automatically populates the standard Offer Letter template and links it to this candidate's personnel file.
              </div>

              <div className="mt-6 flex justify-end gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setOfferCandidate(null)}
                  disabled={offerGenerating}
                >
                  Cancel
                </Button>
                <Button type="submit" disabled={offerGenerating} className="gap-1.5">
                  {offerGenerating ? "Drafting..." : "Generate & Open in Editor"}
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Create Requisition Modal */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-2xl border border-line bg-white p-6 shadow-xl">
            <h2 className="text-lg font-semibold text-ink">
              {editingJob ? "Edit Job Requisition" : "New Job Requisition"}
            </h2>
            <form onSubmit={handleSaveJob} className="mt-4 space-y-4">
              <div>
                <label className="text-xs font-medium text-ink">Job Title</label>
                <input
                  required
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                  placeholder="Senior Product Designer"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-medium text-ink">Location</label>
                  <input
                    required
                    value={jobLocation}
                    onChange={(e) => setJobLocation(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="Remote / New York, NY"
                  />
                </div>
                {editingJob && (
                  <div>
                    <label className="text-xs font-medium text-ink">Status</label>
                    <select
                      value={jobStatus}
                      onChange={(e) => setJobStatus(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    >
                      <option value="open">Open</option>
                      <option value="closed">Closed</option>
                      <option value="draft">Draft</option>
                    </select>
                  </div>
                )}
              </div>
              <div>
                <label className="text-xs font-medium text-ink">Salary Range (₦)</label>
                <input
                  value={jobSalaryRange}
                  onChange={(e) => setJobSalaryRange(e.target.value)}
                  className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                  placeholder="₦8,000,000 - ₦12,000,000"
                />
              </div>
              <div>
                <label className="text-xs font-medium text-ink">Brief Description</label>
                <textarea
                  value={jobDescription}
                  onChange={(e) => setJobDescription(e.target.value)}
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-line p-2 text-sm focus:border-brand focus:outline-none"
                  placeholder="Key responsibilities and qualifications..."
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setShowJobModal(false)}
                >
                  Cancel
                </Button>
                <Button type="submit">{editingJob ? "Save Changes" : "Publish Job"}</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Candidate Modal */}
      {showCandModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 w-full max-w-md rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
              <h2 className="text-lg font-semibold text-ink">Add Candidate</h2>
              <form onSubmit={handleCreateCandidate} className="mt-4 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">First Name</label>
                    <input
                      required
                      value={candFirstName}
                      onChange={(e) => setCandFirstName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                      placeholder="Ada"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Last Name</label>
                    <input
                      required
                      value={candLastName}
                      onChange={(e) => setCandLastName(e.target.value)}
                      className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                      placeholder="Lovelace"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Email</label>
                  <input
                    required
                    type="email"
                    value={candEmail}
                    onChange={(e) => setCandEmail(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="ada@example.com"
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Phone (optional)</label>
                  <input
                    value={candPhone}
                    onChange={(e) => setCandPhone(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                    placeholder="+234..."
                  />
                </div>
                <div>
                  <label className="text-xs font-medium text-ink">Job Opening</label>
                  <select
                    value={candJobId}
                    onChange={(e) => setCandJobId(e.target.value)}
                    className="mt-1 h-11 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none sm:h-9"
                  >
                    <option value="">General / No specific job</option>
                    {jobs.map((j) => (
                      <option key={j.id} value={j.id}>
                        {j.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap justify-end gap-2 pt-2">
                  <Button
                    type="button"
                    variant="secondary"
                    onClick={() => setShowCandModal(false)}
                  >
                    Cancel
                  </Button>
                  <Button type="submit">Add Candidate</Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
