import Link from "next/link";
import {
  ArrowRight,
  Briefcase,
  CheckCircle2,
  FileText,
  Sparkles,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { OpenJobsSection } from "@/components/landing/open-jobs";

export default function Home() {
  return (
    <div className="flex min-h-screen flex-col bg-canvas text-ink">
      {/* Clean Navigation */}
      <header className="sticky top-0 z-30 border-b border-line bg-white/90 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-white shadow-xs">
              <Sparkles size={17} />
            </span>
            <div className="flex items-center gap-2">
              <span className="font-display text-lg font-bold tracking-tight text-ink">
                HRPilot
              </span>
              <span className="rounded bg-brand/10 px-2 py-0.5 text-[11px] font-bold text-brand uppercase tracking-wider">
                HRMS
              </span>
            </div>
          </Link>

          <div className="flex items-center gap-3">
            <Link
              href="/careers"
              className="text-sm font-medium text-muted hover:text-ink transition-colors px-3 py-1.5"
            >
              Careers
            </Link>
            <Link
              href="/portal/login"
              className="text-sm font-medium text-muted hover:text-ink transition-colors px-3 py-1.5"
            >
              Staff Portal
            </Link>
            <Link
              href="/login"
              className="text-sm font-medium text-muted hover:text-ink transition-colors px-3 py-1.5"
            >
              Sign In
            </Link>
            <Link href="/register">
              <Button size="compact" className="gap-1.5 shadow-sm">
                Get Started <ArrowRight size={14} />
              </Button>
            </Link>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="mx-auto max-w-4xl px-6 pt-20 pb-16 text-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-line bg-white px-3.5 py-1 text-xs font-medium text-brand shadow-2xs mb-6">
            <Sparkles size={13} />
            <span>Modern HR Management & Smart Document Automation</span>
          </div>

          <h1 className="font-display text-4xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl text-ink leading-[1.15]">
            Manage Your People, Pipeline & Contracts in One Place.
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg text-muted leading-relaxed">
            From talent recruitment and applicant tracking to complete employee records
            and one-click employment contracts with HRPilot document automation.
          </p>

          <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link href="/register" className="w-full sm:w-auto">
              <Button size="lg" className="w-full sm:w-auto gap-2 px-7 text-base shadow-sm">
                Start Free <ArrowRight size={16} />
              </Button>
            </Link>
            <Link href="/login" className="w-full sm:w-auto">
              <Button size="lg" variant="secondary" className="w-full sm:w-auto px-7 text-base">
                Sign In to Dashboard
              </Button>
            </Link>
          </div>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-xs text-muted">
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-success" />
              <span>Applicant Tracking (ATS)</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-success" />
              <span>Employee Directory & Org Chart</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-success" />
              <span>One-Click Offer Letters & NDAs</span>
            </div>
            <div className="flex items-center gap-1.5">
              <CheckCircle2 size={14} className="text-success" />
              <span>DOCX & PDF Export</span>
            </div>
          </div>
        </section>

        {/* 3 Core Pillars */}
        <section className="border-t border-line bg-white/60 py-16">
          <div className="mx-auto max-w-5xl px-6">
            <div className="text-center mb-12">
              <h2 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                Everything you need to run HR effortlessly
              </h2>
              <p className="mt-2 text-muted text-sm max-w-xl mx-auto">
                No complex multi-tool setups. Recruit candidates, manage personnel, and draft legal agreements in seconds.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {/* Feature 1 */}
              <div className="rounded-2xl border border-line bg-white p-6 shadow-xs hover:shadow-md transition-shadow">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-lavender text-brand mb-4">
                  <Briefcase size={20} />
                </div>
                <h3 className="font-display text-base font-semibold text-ink">Recruitment & ATS</h3>
                <p className="mt-2 text-xs text-muted leading-relaxed">
                  Post open requisitions and track applicants through an intuitive pipeline from screening to interview and hired.
                </p>
              </div>

              {/* Feature 2 */}
              <div className="rounded-2xl border border-line bg-white p-6 shadow-xs hover:shadow-md transition-shadow">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 mb-4">
                  <Users size={20} />
                </div>
                <h3 className="font-display text-base font-semibold text-ink">Employee Directory</h3>
                <p className="mt-2 text-xs text-muted leading-relaxed">
                  Keep structured employee profiles, departments, managers, compensation details, and full personnel file history.
                </p>
              </div>

              {/* Feature 3 */}
              <div className="rounded-2xl border border-line bg-white p-6 shadow-xs hover:shadow-md transition-shadow">
                <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-amber-50 text-amber-600 mb-4">
                  <FileText size={20} />
                </div>
                <h3 className="font-display text-base font-semibold text-ink">HRPilot Document Engine</h3>
                <p className="mt-2 text-xs text-muted leading-relaxed">
                  Autofill candidate and employee details into offer letters, NDAs, and contracts with high-fidelity Word and PDF export.
                </p>
              </div>
            </div>
          </div>
        </section>

        <OpenJobsSection />
      </main>

      {/* Minimal Footer */}
      <footer className="border-t border-line py-8 text-center text-xs text-subtle bg-white">
        <div className="mx-auto max-w-6xl px-6 flex flex-col sm:flex-row items-center justify-between gap-4">
          <p>© 2026 HRPilot HRMS. All rights reserved.</p>
          <div className="flex gap-4">
            <Link href="/careers" className="hover:text-ink transition-colors">
              Careers
            </Link>
            <Link href="/portal/login" className="hover:text-ink transition-colors">
              Staff Portal
            </Link>
            <Link href="/login" className="hover:text-ink transition-colors">
              Sign In
            </Link>
            <Link href="/register" className="hover:text-ink transition-colors">
              Register
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
