"use client";

import {
  Bell,
  Briefcase,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  FileCheck,
  MessageSquare,
  Pencil,
  Plus,
  Sparkles,
  UserCheck,
  UserPlus,
  X,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import * as React from "react";

import { AppShell } from "@/components/app-shell";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { api } from "@/lib/api";
import { Candidate, JobPosting } from "@/lib/types";

const STAGES = [
  { key: "applied", label: "Applied" },
  { key: "screening", label: "Screening" },
  { key: "interview", label: "Interview" },
  { key: "offer", label: "Offer Extended" },
  { key: "hired", label: "Hired" },
  { key: "rejected", label: "Rejected" },
];

interface DepartmentOption {
  id: string;
  name: string;
}

interface RecruitmentStats {
  total_jobs: number;
  open_jobs: number;
  closed_jobs: number;
  total_applications: number;
  hired: number;
  rejected: number;
}

interface RecruitmentNotification {
  id: string;
  title: string;
  message: string;
  link?: string | null;
  is_read: boolean;
  created_at: string;
}

interface ApplicationDetail {
  id: string;
  reference_code?: string | null;
  stage: string;
  offer_status?: string | null;
  offer_document_id?: string | null;
  cv_file_id?: string | null;
  cover_letter?: string | null;
  rejection_reason?: string | null;
  converted_employee_id?: string | null;
  candidate: {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone?: string | null;
    location?: string | null;
  };
  job?: { id: string; title: string } | null;
  history: Array<{
    id: string;
    from_stage?: string | null;
    to_stage: string;
    note?: string | null;
    created_at: string;
  }>;
  notes: Array<{
    id: string;
    author_id: string;
    content: string;
    created_at: string;
  }>;
  interviews: Array<{
    id: string;
    title: string;
    interview_type: string;
    scheduled_date: string;
    start_time: string;
    end_time: string;
    format: string;
    location_or_link: string;
    status: string;
  }>;
}

function defaultStartDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 14);
  return d.toISOString().slice(0, 10);
}

export default function RecruitmentPage() {
  const router = useRouter();
  const toast = useToast();
  const [jobs, setJobs] = React.useState<JobPosting[]>([]);
  const [candidates, setCandidates] = React.useState<Candidate[]>([]);
  const [departments, setDepartments] = React.useState<DepartmentOption[]>([]);
  const [stats, setStats] = React.useState<RecruitmentStats | null>(null);
  const [notifications, setNotifications] = React.useState<RecruitmentNotification[]>([]);
  const [showNotifs, setShowNotifs] = React.useState(false);
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [selectedJob, setSelectedJob] = React.useState<string>("all");
  const [candidateQuery, setCandidateQuery] = React.useState<string>("");
  const [publishedBanner, setPublishedBanner] = React.useState<string | null>(null);

  // Create / Edit Job Modal state
  const [showJobModal, setShowJobModal] = React.useState(false);
  const [editingJob, setEditingJob] = React.useState<JobPosting | null>(null);
  const [jobTitle, setJobTitle] = React.useState("");
  const [jobDepartmentId, setJobDepartmentId] = React.useState("");
  const [jobEmploymentType, setJobEmploymentType] = React.useState("full_time");
  const [jobLocation, setJobLocation] = React.useState("Remote");
  const [jobSalaryRange, setJobSalaryRange] = React.useState("");
  const [jobDescription, setJobDescription] = React.useState("");
  const [jobRequirements, setJobRequirements] = React.useState("");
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
  const [offerSalary, setOfferSalary] = React.useState("100000");
  const [offerCurrency, setOfferCurrency] = React.useState("USD");
  const [offerStartDate, setOfferStartDate] = React.useState("");
  const [offerGenerating, setOfferGenerating] = React.useState(false);

  // Application Detail Drawer State
  const [detailApp, setDetailApp] = React.useState<ApplicationDetail | null>(null);
  const [kpiModal, setKpiModal] = React.useState<"active" | "hired" | "rejected" | null>(null);
  const [detailLoading, setDetailLoading] = React.useState(false);
  const [newNote, setNewNote] = React.useState("");
  const [ivTitle, setIvTitle] = React.useState("Technical Interview");
  const [ivDate, setIvDate] = React.useState("");
  const [ivStart, setIvStart] = React.useState("10:00");
  const [ivEnd, setIvEnd] = React.useState("11:00");
  const [ivFormat, setIvFormat] = React.useState("video");
  const [ivLink, setIvLink] = React.useState("");
  const [feedbackIvId, setFeedbackIvId] = React.useState<string | null>(null);
  const [fbComments, setFbComments] = React.useState("");
  const [fbRecommendation, setFbRecommendation] = React.useState("yes");
  const [fbRating, setFbRating] = React.useState("4");

  const loadData = React.useCallback(async () => {
    try {
      setLoading(true);
      setLoadError(null);
      const [jobsRes, candRes, deptRes, statsRes, notifRes] = await Promise.all([
        api.get<JobPosting[]>("/api/recruitment/jobs"),
        api.get<Candidate[]>("/api/recruitment/candidates"),
        api.get<DepartmentOption[]>("/api/departments").catch(() => []),
        api.get<RecruitmentStats>("/api/recruitment/stats").catch(() => null),
        api.get<RecruitmentNotification[]>("/api/recruitment/notifications").catch(() => []),
      ]);
      setJobs(jobsRes || []);
      setCandidates(candRes || []);
      setDepartments(deptRes || []);
      setStats(statsRes);
      setNotifications(notifRes || []);
    } catch (err: any) {
      setLoadError(err?.message || "Failed to load recruitment data");
    } finally {
      setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    const d = defaultStartDate();
    setOfferStartDate(d);
    setIvDate(d);
    loadData();
  }, [loadData]);

  const openApplicationDetail = async (appId: string) => {
    try {
      setDetailLoading(true);
      const res = await api.get<ApplicationDetail>(`/api/recruitment/applications/${appId}`);
      setDetailApp(res);
    } catch (err: any) {
      toast.error(err.message || "Failed to load application details");
    } finally {
      setDetailLoading(false);
    }
  };

  const openCreateJob = () => {
    setEditingJob(null);
    setJobTitle("");
    setJobDepartmentId("");
    setJobEmploymentType("full_time");
    setJobLocation("Remote");
    setJobSalaryRange("");
    setJobDescription("");
    setJobRequirements("");
    setJobStatus("open");
    setShowJobModal(true);
  };

  const openEditJob = (job: JobPosting) => {
    setEditingJob(job);
    setJobTitle(job.title);
    setJobDepartmentId(job.departmentId || "");
    setJobEmploymentType(job.employmentType || "full_time");
    setJobLocation(job.location || "");
    setJobSalaryRange(job.salaryRange || "");
    setJobDescription(job.description || "");
    setJobRequirements(job.requirements || "");
    setJobStatus(job.status || "open");
    setShowJobModal(true);
  };

  const handleSaveJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload = {
        title: jobTitle,
        departmentId: jobDepartmentId || null,
        employmentType: jobEmploymentType,
        location: jobLocation,
        salaryRange: jobSalaryRange || null,
        description: jobDescription,
        requirements: jobRequirements,
        status: editingJob ? jobStatus : "open",
      };
      if (editingJob) {
        await api.patch(`/api/recruitment/jobs/${editingJob.id}`, payload);
      } else {
        const created = await api.post<JobPosting>("/api/recruitment/jobs", payload);
        if (created?.id) {
          setSelectedJob(created.id);
        }
      }
      setShowJobModal(false);
      setEditingJob(null);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to save job posting");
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
      toast.error(err.message || "Failed to add candidate");
    }
  };

  const handleMoveStage = async (appId: string, newStage: string) => {
    try {
      await api.patch(`/api/recruitment/applications/${appId}/stage`, {
        stage: newStage,
      });
      await loadData();
      if (detailApp && detailApp.id === appId) {
        await openApplicationDetail(appId);
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to update candidate stage");
    }
  };

  const handleGenerateOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offerCandidate) return;
    try {
      setOfferGenerating(true);
      const currentApp = offerCandidate.applications[0];
      const jobTitleToUse = currentApp?.jobTitle || "Team Member";

      const doc = await api.post<any>("/api/recruitment/generate-offer-letter", {
        candidateId: offerCandidate.id,
        jobPostingId: currentApp?.jobPostingId || null,
        salary: Number(offerSalary),
        currency: offerCurrency,
        startDate: offerStartDate,
        jobTitle: jobTitleToUse,
      });

      setOfferCandidate(null);
      router.push(`/documents/${doc.id}`);
    } catch (err: any) {
      toast.error(err.message || "Failed to generate offer letter");
      setOfferGenerating(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailApp || !newNote.trim()) return;
    try {
      await api.post(`/api/recruitment/applications/${detailApp.id}/notes`, {
        content: newNote.trim(),
      });
      setNewNote("");
      await openApplicationDetail(detailApp.id);
    } catch (err: any) {
      toast.error(err.message || "Failed to add note");
    }
  };

  const handleScheduleInterview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailApp) return;
    try {
      await api.post("/api/recruitment/interviews", {
        application_id: detailApp.id,
        title: ivTitle,
        scheduled_date: ivDate,
        start_time: ivStart,
        end_time: ivEnd,
        format: ivFormat,
        location_or_link: ivLink,
      });
      setIvLink("");
      await openApplicationDetail(detailApp.id);
    } catch (err: any) {
      toast.error(err.message || "Failed to schedule interview");
    }
  };

  const handleSubmitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detailApp || !feedbackIvId) return;
    try {
      await api.post(`/api/recruitment/interviews/${feedbackIvId}/feedback`, {
        comments: fbComments,
        recommendation: fbRecommendation,
        rating: Number(fbRating),
      });
      setFeedbackIvId(null);
      setFbComments("");
      await openApplicationDetail(detailApp.id);
    } catch (err: any) {
      toast.error(err.message || "Failed to submit feedback");
    }
  };

  const handleOfferStatusChange = async (status: string) => {
    if (!detailApp) return;
    try {
      await api.patch(`/api/recruitment/applications/${detailApp.id}/offer-status`, {
        offer_status: status,
      });
      await openApplicationDetail(detailApp.id);
    } catch (err: any) {
      toast.error(err.message || "Failed to update offer status");
    }
  };

  const handleConvertToEmployee = async () => {
    if (!detailApp) return;
    try {
      const res = await api<{ employee_id: string; employee_code: string }>(
        `/api/recruitment/applications/${detailApp.id}/convert-to-employee`,
        {
          method: "POST",
          body: JSON.stringify({
            job_title: detailApp.job?.title || undefined,
            employment_type: "full_time",
          }),
        }
      );
      setPublishedBanner(`Converted to employee (${res.employee_code})`);
      await openApplicationDetail(detailApp.id);
      await loadData();
    } catch (err: any) {
      toast.error(err.message || "Failed to convert candidate to employee");
    }
  };

  return (
    <AppShell
      actions={
        <div className="relative">
          <Button
            variant="secondary"
            size="compact"
            onClick={() => setShowNotifs((v) => !v)}
            className="gap-1.5"
          >
            <Bell size={14} />
            <span>{notifications.filter((n) => !n.is_read).length}</span>
          </Button>
          {showNotifs && (
            <div className="absolute right-0 z-40 mt-2 w-80 rounded-xl border border-line bg-white p-3 shadow-xl">
              <div className="mb-2 flex items-center justify-between border-b border-line pb-1.5">
                <span className="text-xs font-semibold text-ink">Recruitment Notifications</span>
                <button
                  type="button"
                  onClick={() => setShowNotifs(false)}
                  className="text-xs text-muted hover:text-ink"
                >
                  Close
                </button>
              </div>
              {notifications.length === 0 ? (
                <p className="py-3 text-center text-xs text-muted">No notifications yet.</p>
              ) : (
                <div className="max-h-64 space-y-2 overflow-y-auto">
                  {notifications.map((n) => (
                    <div key={n.id} className="rounded-lg bg-canvas p-2 text-xs">
                      <div className="font-medium text-ink">{n.title}</div>
                      <div className="text-muted">{n.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      }
    >
      <div className="space-y-6">
        {/* Page Header */}
        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <h1 className="font-display text-[24px] font-semibold tracking-tight text-ink">
              Recruitment &amp; ATS
            </h1>
            <p className="mt-1 text-[14px] text-muted">
              Manage open requisitions, track candidates, schedule interviews, and generate offers.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2.5">
            <Link
              href="/careers"
              className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-line bg-white px-3.5 font-display text-[13px] font-medium text-ink shadow-l1 transition-colors hover:bg-canvas"
            >
              <ExternalLink size={14} className="text-muted" />
              Careers Portal
            </Link>
            <Button variant="primary" onClick={openCreateJob} className="h-10 gap-1.5 px-4">
              <Plus size={15} />
              Post Job
            </Button>
          </div>
        </section>

        {loadError ? (
          <div
            role="alert"
            className="flex items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900"
          >
            <span>{loadError}</span>
            <Button type="button" variant="secondary" size="compact" onClick={() => void loadData()}>
              Retry
            </Button>
          </div>
        ) : null}

        {/* 4-Column KPI Strip */}
        {stats && (
          <section aria-label="Recruitment metrics" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-4 shadow-l1">
              <div className="flex items-center justify-between text-muted">
                <span className="font-display text-[13px] font-medium">Open Requisitions</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[28px] font-semibold tabular-nums text-ink">
                  {stats.open_jobs}
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-display text-[11px] font-medium tabular-nums text-emerald-700">
                  {stats.total_jobs} total
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setKpiModal("active")}
              className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-4 text-left shadow-l1 transition hover:border-brand/40 hover:bg-lavender/20 cursor-pointer"
            >
              <div className="flex items-center justify-between text-muted">
                <span className="font-display text-[13px] font-medium">Active Applications</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[28px] font-semibold tabular-nums text-ink">
                  {stats.total_applications}
                </span>
                <span className="rounded-full bg-lavender px-2 py-0.5 font-display text-[11px] font-medium tabular-nums text-brand">
                  {candidates.length} candidates
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setKpiModal("hired")}
              className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-4 text-left shadow-l1 transition hover:border-emerald-300 hover:bg-emerald-50/30 cursor-pointer"
            >
              <div className="flex items-center justify-between text-muted">
                <span className="font-display text-[13px] font-medium">Hired</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[28px] font-semibold tabular-nums text-ink">
                  {stats.hired}
                </span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 font-display text-[11px] font-medium text-emerald-700">
                  Onboard ready
                </span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => setKpiModal("rejected")}
              className="flex flex-col gap-1.5 rounded-xl border border-line bg-white p-4 text-left shadow-l1 transition hover:border-red-300 hover:bg-red-50/30 cursor-pointer"
            >
              <div className="flex items-center justify-between text-muted">
                <span className="font-display text-[13px] font-medium">Rejected</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="font-display text-[28px] font-semibold tabular-nums text-ink">
                  {stats.rejected}
                </span>
                <span className="rounded-full bg-red-50 px-2 py-0.5 font-display text-[11px] font-medium text-red-700">
                  Archived
                </span>
              </div>
            </button>
          </section>
        )}

        {publishedBanner && (
          <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800">
            <span>{publishedBanner}</span>
            <button
              type="button"
              onClick={() => setPublishedBanner(null)}
              className="font-medium underline"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Job Postings & Filter */}
        <div className="flex flex-col gap-4">
        <div className="w-full grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {jobs.map((j) => (
              <div
                key={j.id}
                onClick={() => setSelectedJob(j.id)}
                className={`cursor-pointer rounded-lg border p-3 text-xs transition ${selectedJob === j.id
                    ? "border-brand bg-brand/5"
                    : "border-line bg-white hover:border-gray-300"
                  }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-ink truncate">{j.title}</span>
                  <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[10px] capitalize">
                    {j.status}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    size="compact"
                    variant="secondary"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        const res = await api<{ public_url: string }>(
                          `/api/recruitment/jobs/${j.id}/publish`,
                          { method: "POST" }
                        );
                        const fullUrl = `${window.location.origin}${res.public_url}`;
                        setPublishedBanner(`Published! Public link: ${fullUrl}`);
                        setSelectedJob(j.id);
                        await loadData();
                      } catch (err: any) {
                        toast.error(err.message || "Failed to publish job");
                      }
                    }}
                  >
                    Publish
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    variant="secondary"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        await api(`/api/recruitment/jobs/${j.id}/unpublish`, {
                          method: "POST",
                        });
                        setPublishedBanner("Job unpublished from public career portal.");
                        await loadData();
                      } catch (err: any) {
                        toast.error(err.message || "Failed to unpublish job");
                      }
                    }}
                  >
                    Unpublish
                  </Button>
                  <Button
                    type="button"
                    size="compact"
                    variant="secondary"
                    className="gap-1"
                    onClick={async (e) => {
                      e.stopPropagation();
                      try {
                        const res = await api<{ public_url: string }>(
                          `/api/recruitment/jobs/${j.id}/publish`,
                          { method: "POST" }
                        );
                        const fullUrl = `${window.location.origin}${res.public_url}`;
                        await navigator.clipboard.writeText(fullUrl);
                        setPublishedBanner(`Copied public link: ${fullUrl}`);
                        setSelectedJob(j.id);
                        await loadData();
                      } catch (err: any) {
                        toast.error(err.message || "Failed to copy public link");
                      }
                    }}
                  >
                    <Copy className="h-3 w-3" />
                    Copy Link
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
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
                    try {
                      const res = await api<{ public_url: string }>(
                        `/api/recruitment/jobs/${selectedJob}/publish`,
                        { method: "POST" }
                      );
                      const fullUrl = `${window.location.origin}${res.public_url}`;
                      setPublishedBanner(`Published! Public link: ${fullUrl}`);
                      await loadData();
                    } catch (err: any) {
                      toast.error(err.message || "Failed to publish job");
                    }
                  }}
                >
                  Publish Job
                </Button>
                <Button
                  size="compact"
                  variant="secondary"
                  onClick={async () => {
                    try {
                      await api(`/api/recruitment/jobs/${selectedJob}/unpublish`, {
                        method: "POST",
                      });
                      setPublishedBanner("Job unpublished from public career portal.");
                      await loadData();
                    } catch (err: any) {
                      toast.error(err.message || "Failed to unpublish job");
                    }
                  }}
                >
                  Unpublish
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="compact"
                  className="gap-1.5"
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
        <div id="candidates-section" className="grid grid-cols-1 gap-4 md:grid-cols-3 lg:grid-cols-6">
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
                <div className="mb-3 flex items-center justify-between border-b border-line pb-2.5">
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
                        <button
                          type="button"
                          onClick={() => openApplicationDetail(currentApp.id)}
                          className="w-full text-left"
                        >
                          <div className="text-sm font-semibold text-ink hover:text-brand">
                            {c.firstName} {c.lastName}
                          </div>
                          <div className="mt-0.5 text-xs text-muted">
                            {currentApp.jobTitle || "Open Role"}
                          </div>
                          <div className="mt-1 truncate text-xs text-subtle">{c.email}</div>
                        </button>

                        {/* DocsDrafter Offer Letter Badge / Button */}
                        {currentApp.offerDocumentId ? (
                          <div className="mt-3">
                            <Link
                              href={`/documents/${currentApp.offerDocumentId}`}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 transition-colors hover:bg-emerald-100"
                            >
                              <FileCheck size={13} /> View Offer Letter
                            </Link>
                          </div>
                        ) : (
                          <div className="mt-3">
                            <button
                              type="button"
                              onClick={() => setOfferCandidate(c)}
                              className="inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-brand/20 bg-lavender px-2.5 py-1 text-xs font-medium text-brand transition-colors hover:bg-lavender/80"
                            >
                              <Sparkles size={13} /> Draft Offer Letter
                            </button>
                          </div>
                        )}

                        {/* Stage Progression Action */}
                        <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2 text-[11px] text-muted">
                          <button
                            type="button"
                            onClick={() => openApplicationDetail(currentApp.id)}
                            className="font-medium text-brand hover:underline"
                          >
                            Details
                          </button>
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

      {/* Application Detail Drawer */}
      {(detailApp || detailLoading) && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs">
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div>
                <h2 className="font-display text-lg font-bold text-ink">
                  {detailLoading
                    ? "Loading..."
                    : `${detailApp?.candidate.first_name} ${detailApp?.candidate.last_name}`}
                </h2>
                {detailApp && (
                  <p className="text-xs text-muted">
                    {detailApp.job?.title || "General Application"} • Ref:{" "}
                    {detailApp.reference_code || detailApp.id.slice(0, 8)}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={() => setDetailApp(null)}
                className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink"
              >
                <X size={18} />
              </button>
            </div>

            {detailApp && (
              <div className="mt-5 space-y-6">
                {/* Contact & CV */}
                <div className="rounded-xl border border-line bg-canvas/50 p-4 text-xs space-y-1.5">
                  <div>
                    <span className="font-medium text-ink">Email:</span> {detailApp.candidate.email}
                  </div>
                  {detailApp.candidate.phone && (
                    <div>
                      <span className="font-medium text-ink">Phone:</span>{" "}
                      {detailApp.candidate.phone}
                    </div>
                  )}
                  {detailApp.candidate.location && (
                    <div>
                      <span className="font-medium text-ink">Location:</span>{" "}
                      {detailApp.candidate.location}
                    </div>
                  )}
                  {detailApp.cv_file_id && (
                    <div className="pt-2">
                      <a
                        href={`/api/repository/files/${detailApp.cv_file_id}/download`}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 font-medium text-brand hover:bg-canvas"
                      >
                        <Download size={13} /> Download CV / Resume
                      </a>
                    </div>
                  )}
                  {detailApp.cover_letter && (
                    <div className="pt-2">
                      <div className="font-medium text-ink">Cover Letter:</div>
                      <p className="mt-1 whitespace-pre-wrap text-muted">
                        {detailApp.cover_letter}
                      </p>
                    </div>
                  )}
                </div>

                {/* Stage, Offer Status & Hire -> Employee */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">Stage</label>
                    <select
                      value={detailApp.stage}
                      onChange={(e) => handleMoveStage(detailApp.id, e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm"
                    >
                      {STAGES.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Offer Status</label>
                    <select
                      value={detailApp.offer_status || "draft"}
                      onChange={(e) => handleOfferStatusChange(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm"
                    >
                      <option value="draft">Draft</option>
                      <option value="sent">Sent</option>
                      <option value="accepted">Accepted</option>
                      <option value="declined">Declined</option>
                      <option value="withdrawn">Withdrawn</option>
                    </select>
                  </div>
                </div>

                {detailApp.stage === "hired" && (
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    {detailApp.converted_employee_id ? (
                      <div className="flex items-center gap-2 text-xs font-medium text-emerald-800">
                        <CheckCircle2 size={15} /> Converted to Employee
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-3">
                        <div className="text-xs text-emerald-900">
                          Ready to onboard this hired candidate into Employees?
                        </div>
                        <Button size="compact" onClick={handleConvertToEmployee} className="gap-1.5">
                          <UserCheck size={14} /> Convert to Employee
                        </Button>
                      </div>
                    )}
                  </div>
                )}

                {/* Interviews */}
                <div className="space-y-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Calendar size={15} /> Interviews
                  </h3>
                  {detailApp.interviews.map((iv) => (
                    <div key={iv.id} className="rounded-lg border border-line p-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-ink">{iv.title}</span>
                        <span className="rounded bg-canvas px-2 py-0.5 text-[11px] text-muted">
                          {iv.status}
                        </span>
                      </div>
                      <div className="mt-1 text-muted">
                        {iv.scheduled_date} • {iv.start_time}–{iv.end_time} ({iv.format})
                      </div>
                      {iv.status !== "completed" && (
                        <button
                          type="button"
                          onClick={() => setFeedbackIvId(iv.id)}
                          className="mt-2 text-xs font-medium text-brand hover:underline"
                        >
                          Submit Feedback
                        </button>
                      )}
                    </div>
                  ))}

                  {feedbackIvId && (
                    <form
                      onSubmit={handleSubmitFeedback}
                      className="space-y-2 rounded-lg border border-brand/30 bg-lavender/30 p-3"
                    >
                      <div className="text-xs font-semibold text-ink">Interview Feedback</div>
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={fbRecommendation}
                          onChange={(e) => setFbRecommendation(e.target.value)}
                          className="h-8 rounded border border-line bg-white px-2 text-xs"
                        >
                          <option value="strong_yes">Strong Yes</option>
                          <option value="yes">Yes</option>
                          <option value="no">No</option>
                          <option value="strong_no">Strong No</option>
                        </select>
                        <select
                          value={fbRating}
                          onChange={(e) => setFbRating(e.target.value)}
                          className="h-8 rounded border border-line bg-white px-2 text-xs"
                        >
                          {[5, 4, 3, 2, 1].map((r) => (
                            <option key={r} value={r}>
                              Rating: {r}/5
                            </option>
                          ))}
                        </select>
                      </div>
                      <textarea
                        value={fbComments}
                        onChange={(e) => setFbComments(e.target.value)}
                        rows={2}
                        placeholder="Feedback comments..."
                        className="w-full rounded border border-line bg-white p-2 text-xs"
                      />
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          size="compact"
                          variant="secondary"
                          onClick={() => setFeedbackIvId(null)}
                        >
                          Cancel
                        </Button>
                        <Button type="submit" size="compact">
                          Save Feedback
                        </Button>
                      </div>
                    </form>
                  )}

                  <form
                    onSubmit={handleScheduleInterview}
                    className="space-y-2 rounded-lg border border-line bg-canvas/40 p-3"
                  >
                    <div className="text-xs font-semibold text-ink">Schedule Interview</div>
                    <input
                      required
                      value={ivTitle}
                      onChange={(e) => setIvTitle(e.target.value)}
                      placeholder="Interview Title"
                      className="h-8 w-full rounded border border-line bg-white px-2 text-xs"
                    />
                    <div className="grid grid-cols-3 gap-2">
                      <input
                        required
                        type="date"
                        value={ivDate}
                        onChange={(e) => setIvDate(e.target.value)}
                        className="h-8 rounded border border-line bg-white px-2 text-xs"
                      />
                      <input
                        required
                        type="time"
                        value={ivStart}
                        onChange={(e) => setIvStart(e.target.value)}
                        className="h-8 rounded border border-line bg-white px-2 text-xs"
                      />
                      <input
                        required
                        type="time"
                        value={ivEnd}
                        onChange={(e) => setIvEnd(e.target.value)}
                        className="h-8 rounded border border-line bg-white px-2 text-xs"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={ivFormat}
                        onChange={(e) => setIvFormat(e.target.value)}
                        className="h-8 rounded border border-line bg-white px-2 text-xs"
                      >
                        <option value="video">Video</option>
                        <option value="phone">Phone</option>
                        <option value="in_person">In Person</option>
                      </select>
                      <input
                        value={ivLink}
                        onChange={(e) => setIvLink(e.target.value)}
                        placeholder="Meeting link or room"
                        className="h-8 rounded border border-line bg-white px-2 text-xs"
                      />
                    </div>
                    <Button type="submit" size="compact">
                      Schedule
                    </Button>
                  </form>
                </div>

                {/* Internal Notes */}
                <div className="space-y-3">
                  <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <MessageSquare size={15} /> Internal Notes
                  </h3>
                  <form onSubmit={handleAddNote} className="flex gap-2">
                    <input
                      value={newNote}
                      onChange={(e) => setNewNote(e.target.value)}
                      placeholder="Add an internal note..."
                      className="h-9 flex-1 rounded-lg border border-line px-3 text-xs focus:border-brand focus:outline-none"
                    />
                    <Button type="submit" size="compact">
                      Add
                    </Button>
                  </form>
                  <div className="space-y-2">
                    {detailApp.notes.map((n) => (
                      <div key={n.id} className="rounded-lg border border-line bg-canvas/40 p-2.5 text-xs">
                        <p className="text-ink">{n.content}</p>
                        <div className="mt-1 text-[10px] text-muted">
                          {new Date(n.created_at).toLocaleString()}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Offer Letter Generation Modal */}
      {offerCandidate && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
              <div className="flex items-center gap-2 text-brand">
                <Sparkles size={18} />
                <h2 className="text-lg font-semibold text-ink">Generate Offer Letter</h2>
              </div>
              <p className="mt-1 text-sm text-muted">
                Auto-generate an employment agreement for{" "}
                <strong className="text-ink">
                  {offerCandidate.firstName} {offerCandidate.lastName}
                </strong>{" "}
                using the DocsDrafter engine.
              </p>

              <form onSubmit={handleGenerateOffer} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="text-xs font-medium text-ink">Annual Base Salary</label>
                    <input
                      required
                      type="number"
                      value={offerSalary}
                      onChange={(e) => setOfferSalary(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                      placeholder="100000"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Currency</label>
                    <select
                      value={offerCurrency}
                      onChange={(e) => setOfferCurrency(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-sm focus:border-brand focus:outline-none"
                    >
                      <option value="USD">USD</option>
                      <option value="NGN">NGN</option>
                      <option value="GBP">GBP</option>
                      <option value="EUR">EUR</option>
                    </select>
                  </div>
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
                  This automatically populates the Offer Letter template and links it to this
                  candidate&apos;s file.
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
        </div>
      )}

      {/* Create / Edit Requisition Modal */}
      {showJobModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-line bg-white p-6 shadow-xl">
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
                    <label className="text-xs font-medium text-ink">Department</label>
                    <select
                      value={jobDepartmentId}
                      onChange={(e) => setJobDepartmentId(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none"
                    >
                      <option value="">No Department</option>
                      {departments.map((d) => (
                        <option key={d.id} value={d.id}>
                          {d.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="text-xs font-medium text-ink">Employment Type</label>
                    <select
                      value={jobEmploymentType}
                      onChange={(e) => setJobEmploymentType(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none"
                    >
                      <option value="full_time">Full Time</option>
                      <option value="part_time">Part Time</option>
                      <option value="contract">Contract</option>
                      <option value="internship">Internship</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="text-xs font-medium text-ink">Location</label>
                    <input
                      required
                      value={jobLocation}
                      onChange={(e) => setJobLocation(e.target.value)}
                      className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                      placeholder="Remote / New York, NY"
                    />
                  </div>
                  {editingJob && (
                    <div>
                      <label className="text-xs font-medium text-ink">Status</label>
                      <select
                        value={jobStatus}
                        onChange={(e) => setJobStatus(e.target.value)}
                        className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-3 text-sm focus:border-brand focus:outline-none"
                      >
                        <option value="open">Open</option>
                        <option value="closed">Closed</option>
                        <option value="draft">Draft</option>
                      </select>
                    </div>
                  )}
                </div>

                <div>
                  <label className="text-xs font-medium text-ink">Salary Range</label>
                  <input
                    value={jobSalaryRange}
                    onChange={(e) => setJobSalaryRange(e.target.value)}
                    className="mt-1 h-9 w-full rounded-lg border border-line px-3 text-sm focus:border-brand focus:outline-none"
                    placeholder="$90,000 - $120,000"
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-ink">Description</label>
                  <textarea
                    value={jobDescription}
                    onChange={(e) => setJobDescription(e.target.value)}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-line p-2 text-sm focus:border-brand focus:outline-none"
                    placeholder="Role overview and responsibilities..."
                  />
                </div>

                <div>
                  <label className="text-xs font-medium text-ink">Requirements</label>
                  <textarea
                    value={jobRequirements}
                    onChange={(e) => setJobRequirements(e.target.value)}
                    rows={3}
                    className="mt-1 w-full rounded-lg border border-line p-2 text-sm focus:border-brand focus:outline-none"
                    placeholder="Required skills, experience, and qualifications..."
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
                  <Button type="submit">{editingJob ? "Save Changes" : "Create Job"}</Button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}

      {/* Add Candidate Modal */}
      {showCandModal && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/40 backdrop-blur-xs p-4 sm:p-6">
          <div className="flex min-h-full items-center justify-center">
            <div className="my-6 max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl border border-line bg-white p-5 shadow-xl sm:p-6">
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
                    placeholder="+1..."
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
      {/* KPI Candidate List Modal */}
      {kpiModal && (() => {
        const title =
          kpiModal === "active"
            ? "Active Applications"
            : kpiModal === "hired"
              ? "Hired Candidates"
              : "Rejected Candidates";
        const rows = candidates.flatMap((c) =>
          c.applications
            .filter((app) =>
              kpiModal === "active"
                ? app.stage !== "rejected"
                : app.stage === kpiModal
            )
            .map((app) => ({ candidate: c, app }))
        );

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-xs">
            <div className="w-full max-w-2xl rounded-2xl border border-line bg-white shadow-xl">
              <div className="flex items-center justify-between border-b border-line px-6 py-4">
                <div>
                  <h2 className="text-lg font-semibold text-ink">{title}</h2>
                  <p className="text-xs text-muted">
                    {rows.length} {rows.length === 1 ? "candidate" : "candidates"} — click a candidate to view their application and profile
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setKpiModal(null)}
                  className="rounded-lg p-1.5 text-muted hover:bg-gray-100"
                >
                  <X size={18} />
                </button>
              </div>
              <div className="max-h-[65vh] divide-y divide-line overflow-y-auto px-6 py-2">
                {rows.length === 0 ? (
                  <p className="py-8 text-center text-sm text-muted">
                    No candidates found in this category.
                  </p>
                ) : (
                  rows.map(({ candidate, app }) => (
                    <button
                      key={app.id}
                      type="button"
                      onClick={() => {
                        setKpiModal(null);
                        void openApplicationDetail(app.id);
                      }}
                      className="flex w-full items-center justify-between gap-4 py-3 text-left transition hover:bg-gray-50 px-2 rounded-lg cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-ink truncate">
                          {candidate.firstName} {candidate.lastName}
                        </div>
                        <div className="text-xs text-muted truncate">
                          {candidate.email} • {app.jobTitle || "General Application"}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="rounded-full bg-lavender px-2.5 py-0.5 text-xs font-medium capitalize text-brand">
                          {app.stage}
                        </span>
                      </div>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </AppShell>
  );
}
