"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Play, ShieldCheck, Users, Wallet } from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import { Button, Card, StatusPill, formatMoney } from "@hrms/ui";
import { apiFetch } from "@/lib/api-client";

interface ScopedEmployee {
  id: string;
  employeeCode: string;
  fullName: string;
  sensitivityRank: number;
}

interface ScopedPayrollItem {
  id: string;
  employeeId: string;
  year: number;
  month: number;
  status: string;
  netPay: string;
}

interface BackgroundJobRow {
  id: string;
  jobType: string;
  status: string;
  processedItems: number;
  totalItems: number;
  createdAt: string;
}

export default function DashboardPage() {
  const qc = useQueryClient();
  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });
  const user = meQuery.data?.user;

  const canReadEmployees = Boolean(
    user && (user.maxRank >= 7 || user.permissions.includes("hr.employees:read"))
  );
  const canReadJobs = Boolean(
    user && (user.maxRank >= 7 || user.permissions.includes("core.jobs:read"))
  );

  const empQuery = useQuery({
    queryKey: ["core", "employees"],
    queryFn: () =>
      apiFetch<{ employees: ScopedEmployee[] }>("/api/v1/core/employees"),
    enabled: canReadEmployees,
  });

  const payQuery = useQuery({
    queryKey: ["core", "payroll-items"],
    queryFn: () =>
      apiFetch<{ items: ScopedPayrollItem[] }>("/api/v1/core/payroll-items"),
    enabled: Boolean(user),
  });

  const jobsQuery = useQuery({
    queryKey: ["core", "jobs"],
    queryFn: () => apiFetch<{ jobs: BackgroundJobRow[] }>("/api/v1/core/jobs"),
    enabled: canReadJobs,
    refetchInterval: 3000,
  });

  const demoJobMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/core/jobs/demo", { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["core", "jobs"] });
    },
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-5">
      {/* Header Banner */}
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-xl font-semibold tracking-tight">
            Welcome back, {user?.fullName.split(" ")[0]}
          </h2>
          <p className="text-sm text-[var(--text-secondary)]">
            {user?.organizationName} · PostgreSQL FORCE RLS active for{" "}
            <span className="font-medium text-[var(--text-primary)]">
              Rank L{user?.maxRank} ({user?.scopeType})
            </span>
          </p>
        </div>
        {canReadJobs ? (
          <Button
            onClick={() => demoJobMutation.mutate()}
            disabled={demoJobMutation.isPending}
          >
            <Play className="h-4 w-4" />
            {demoJobMutation.isPending ? "Enqueuing..." : "Run Demo Async Job"}
          </Button>
        ) : null}
      </div>

      {/* Scrollable Dashboard Content */}
      <div className="flex-1 min-h-0 md:overflow-y-auto space-y-6 pr-0.5">
      {/* KPI Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Security Tier
            </span>
            <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            L{user?.maxRank ?? 0}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Exec Comp Shield:{" "}
            {user?.canViewConfidentialComp ? "Authorized" : "Protected"}
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              RLS-Visible Employees
            </span>
            <Users className="h-4 w-4 text-[var(--brand-primary)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {canReadEmployees ? (empQuery.data?.employees.length ?? 0) : "Self"}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Strictly filtered by PostgreSQL RLS
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              RLS-Visible Payslips
            </span>
            <Wallet className="h-4 w-4 text-[var(--brand-primary)]" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {payQuery.data?.items.length ?? 0}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Draft &amp; higher-rank slips blocked at DB layer
          </p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-[var(--text-secondary)]">
              Active Permissions
            </span>
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
          </div>
          <p className="mt-2 text-2xl font-semibold tabular-nums">
            {user?.permissions.length ?? 0}
          </p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            Global Deny-by-Default Guard
          </p>
        </Card>
      </div>

      {/* Live RLS Isolation Proof Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {canReadEmployees ? (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Visible Employees (RLS Proof)
              </h3>
              <StatusPill label="Rank &amp; Scope Filtered" tone="info" />
            </div>
            <div className="divide-y divide-[var(--border-subtle)] text-sm max-h-72 overflow-y-auto pr-1">
              {(empQuery.data?.employees ?? []).length === 0 ? (
                <p className="py-4 text-xs text-[var(--text-secondary)]">
                  No employees visible for your scope.
                </p>
              ) : (
                (empQuery.data?.employees ?? []).map((emp) => (
                  <div
                    key={emp.id}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium">
                        {emp.fullName}
                      </p>
                      <p className="text-[11px] text-[var(--text-secondary)] tabular-nums">
                        {emp.employeeCode}
                      </p>
                    </div>
                    <StatusPill label={`L${emp.sensitivityRank}`} tone="neutral" />
                  </div>
                ))
              )}
            </div>
          </Card>
        ) : null}

        <Card className="p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              Visible Payslips (RLS Proof)
            </h3>
            <StatusPill label="PostgreSQL FORCE RLS" tone="success" />
          </div>
          <div className="divide-y divide-[var(--border-subtle)] text-sm max-h-72 overflow-y-auto pr-1">
            {(payQuery.data?.items ?? []).length === 0 ? (
              <p className="py-4 text-xs text-[var(--text-secondary)]">
                No finalized/paid payslips visible for your current role &amp;
                scope.
              </p>
            ) : (
              (payQuery.data?.items ?? []).map((item) => (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <span className="tabular-nums text-xs text-[var(--text-secondary)]">
                    {item.year}-{String(item.month).padStart(2, "0")}
                  </span>
                  <StatusPill
                    label={item.status}
                    tone={item.status === "paid" ? "success" : "info"}
                  />
                  <span className="font-semibold tabular-nums">
                    {formatMoney(item.netPay)}
                  </span>
                </div>
              ))
            )}
          </div>
        </Card>

        {canReadJobs ? (
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">BullMQ Async Job Queue</h3>
              <StatusPill label="Live Polling" tone="info" />
            </div>
            <div className="divide-y divide-[var(--border-subtle)] text-sm max-h-72 overflow-y-auto pr-1">
              {(jobsQuery.data?.jobs ?? []).length === 0 ? (
                <p className="py-4 text-xs text-[var(--text-secondary)]">
                  Click &ldquo;Run Demo Async Job&rdquo; above to test the
                  BullMQ worker pipeline.
                </p>
              ) : (
                (jobsQuery.data?.jobs ?? []).slice(0, 6).map((j) => (
                  <div
                    key={j.id}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <span className="text-xs font-medium">{j.jobType}</span>
                    <span className="text-xs tabular-nums text-[var(--text-secondary)]">
                      {j.processedItems}/{j.totalItems}
                    </span>
                    <StatusPill
                      label={j.status}
                      tone={
                        j.status === "completed"
                          ? "success"
                          : j.status === "failed"
                            ? "danger"
                            : "warning"
                      }
                    />
                  </div>
                ))
              )}
            </div>
          </Card>
        ) : null}
      </div>
      </div>
    </div>
  );
}
