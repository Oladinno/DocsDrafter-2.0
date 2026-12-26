import type { Metadata } from "next";
import { Geist, Geist_Mono, Inter } from "next/font/google";

import { AuthProvider } from "@/lib/auth";
import { ErrorReporter } from "@/components/error-reporter";
import { ToastProvider } from "@/components/ui/toast";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const geist = Geist({
  subsets: ["latin"],
  variable: "--font-geist",
  display: "swap",
});

const geistMono = Geist_Mono({
  subsets: ["latin"],
  variable: "--font-geist-mono",
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(process.env.NEXT_PUBLIC_APP_URL || "https://docsdrafter.app"),
  title: {
    default: "DocsDrafter — HRMS & AI Document Workspace",
    template: "%s | DocsDrafter",
  },
  description:
    "Integrated multi-tenant HRMS and AI document workspace for recruitment, onboarding, leave, and company documents.",
  openGraph: {
    type: "website",
    siteName: "DocsDrafter",
    title: "DocsDrafter — HRMS & AI Document Workspace",
    description:
      "Integrated multi-tenant HRMS and AI document workspace for recruitment, onboarding, leave, and company documents.",
  },
  twitter: {
    card: "summary_large_image",
    title: "DocsDrafter — HRMS & AI Document Workspace",
    description:
      "Integrated multi-tenant HRMS and AI document workspace for recruitment, onboarding, leave, and company documents.",
  },
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en">
      <body
        className={`${inter.variable} ${geist.variable} ${geistMono.variable} antialiased`}
      >
        <AuthProvider>
          <ToastProvider>
            <ErrorReporter />
            {children}
          </ToastProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
