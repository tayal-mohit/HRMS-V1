"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Lock, ShieldCheck } from "lucide-react";
import { Button, Card } from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

const DEV_PERSONAS = [
  { label: "CXO / Org Admin (L7)", email: "cxo@acme.local" },
  { label: "Payroll Specialist (L6)", email: "payroll@acme.local" },
  { label: "HR Executive (L5)", email: "hr@acme.local" },
  { label: "Line Manager (L3)", email: "manager@acme.local" },
  { label: "Site Manager 1 (L2)", email: "sitemgr1@acme.local" },
  { label: "Employee (L1)", email: "employee@acme.local" },
];

export default function LoginPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const [email, setEmail] = React.useState("cxo@acme.local");
  const [password, setPassword] = React.useState("Admin@12345!");
  const [totpCode, setTotpCode] = React.useState("");
  const [needsMfa, setNeedsMfa] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/v1/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email,
          password,
          ...(totpCode ? { totpCode } : {}),
        }),
      });
      queryClient.clear();
      router.replace("/dashboard");
    } catch (err) {
      if (err instanceof ApiRequestError) {
        if (err.code === "MFA_REQUIRED") {
          setNeedsMfa(true);
          setError("Enter your 6-digit authenticator code to continue.");
        } else {
          setError(err.message);
        }
      } else {
        setError("Unable to reach API server. Verify backend is running.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--bg-canvas)]">
      {/* Left Brand Panel */}
      <div className="hidden lg:flex flex-col justify-between bg-slate-950 text-white p-12">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl bg-blue-600 flex items-center justify-center font-bold">
            HR
          </div>
          <span className="text-lg font-semibold tracking-tight">
            HRMS Platform
          </span>
        </div>

        <div className="max-w-md space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-blue-200">
            <ShieldCheck className="h-3.5 w-3.5" />
            Zero-Trust 9-Tier RBAC + PostgreSQL RLS
          </div>
          <h1 className="text-3xl font-semibold leading-tight tracking-tight">
            Modern multi-tenant HR, Attendance, Payroll, Income Tax &amp;
            Recruitment.
          </h1>
          <p className="text-sm text-slate-300 leading-relaxed">
            Built from scratch with database-enforced tenant and rank isolation,
            encrypted PII vault, deterministic calculation engine, and
            mobile-first PWA experience.
          </p>
        </div>

        <p className="text-xs text-slate-400">
          White-Label B2B SaaS · Phase 0 Security &amp; Architecture Foundation
        </p>
      </div>

      {/* Right Sign-In Panel */}
      <div className="flex items-center justify-center p-6">
        <Card className="w-full max-w-md p-6 md:p-8 space-y-6">
          <div className="space-y-1.5">
            <div className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--brand-primary-subtle)] text-[var(--brand-primary)]">
              <Lock className="h-5 w-5" />
            </div>
            <h2 className="text-xl font-semibold tracking-tight">
              Sign in to workspace
            </h2>
            <p className="text-sm text-[var(--text-secondary)]">
              Authenticate with your organization credentials
            </p>
          </div>

          <form onSubmit={(e) => void onSubmit(e)} className="space-y-4">
            <div className="space-y-1.5">
              <label
                htmlFor="email"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Work Email
              </label>
              <input
                id="email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
              />
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="password"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Password
              </label>
              <input
                id="password"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
              />
            </div>

            {needsMfa ? (
              <div className="space-y-1.5">
                <label
                  htmlFor="totp"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Authenticator Code (6 digits)
                </label>
                <input
                  id="totp"
                  inputMode="numeric"
                  maxLength={6}
                  value={totpCode}
                  onChange={(e) => setTotpCode(e.target.value)}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3.5 text-sm tabular-nums tracking-widest focus:outline-none focus:ring-2 focus:ring-[var(--brand-primary)]"
                />
              </div>
            ) : null}

            {error ? (
              <p
                role="alert"
                className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
              >
                {error}
              </p>
            ) : null}

            <Button type="submit" className="w-full" size="lg" disabled={submitting}>
              {submitting ? "Signing in..." : "Sign in"}
            </Button>
          </form>

          {/* Dev Persona Switcher for testing 9-Role RLS Isolation */}
          <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2">
            <p className="text-[11px] font-medium uppercase tracking-wider text-[var(--text-secondary)]">
              Seeded Dev Personas (Password: Admin@12345!)
            </p>
            <div className="grid grid-cols-2 gap-1.5">
              {DEV_PERSONAS.map((p) => (
                <button
                  key={p.email}
                  type="button"
                  onClick={() => {
                    setEmail(p.email);
                    setPassword("Admin@12345!");
                  }}
                  className="rounded-md border border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-left text-[11px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer truncate"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
