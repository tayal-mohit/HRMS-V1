"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowLeftRight,
  Award,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  FileText,
  Plus,
  ShieldAlert,
  TrendingUp,
  UserMinus,
} from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import {
  AdaptiveDataView,
  Button,
  Card,
  ResponsiveSheet,
  StatusPill,
  cn,
} from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

type LifecycleTab =
  | "transfers"
  | "confirmations"
  | "promotions"
  | "pips"
  | "resignations"
  | "clearances"
  | "absconding"
  | "letters";

interface EmployeeOpt {
  id: string;
  employeeCode: string;
  fullName: string;
  employeeStatus: string;
}

interface MastersOpt {
  locations: Array<{ id: string; name: string }>;
  departments: Array<{ id: string; name: string }>;
  designations: Array<{ id: string; name: string }>;
  grades: Array<{ id: string; name: string }>;
  resignationReasons: Array<{ id: string; code: string; name: string }>;
  letterTemplates: Array<{
    id: string;
    code: string;
    name: string;
    languageCode: string;
    templateType: string;
  }>;
}

interface TransferRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  category: string;
  fromLocationName: string | null;
  toLocationName: string | null;
  fromDepartmentName: string | null;
  toDepartmentName: string | null;
  fromDate: string;
  toDate: string | null;
  status: string;
  reason: string;
}

interface ConfirmationRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  confirmationType: string;
  dueDate: string;
  approvalStatus: string;
  extendedByDays: number | null;
}

interface PromotionRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  currentDesignationName: string | null;
  targetDesignationName: string | null;
  preferredEffectiveDate: string;
  status: string;
  justification: string;
}

interface PipRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  startDate: string;
  endDate: string;
  status: string;
  reason: string;
  events: Array<{ id: string; eventType: string; notes: string; createdAt: string }>;
}

interface ResignationRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  submissionDate: string;
  requestedRelievingDate: string;
  lastWorkingDay: string;
  noticePeriodDays: number;
  shortfallDays: number;
  status: string;
  isWithdrawn: boolean;
}

interface ClearanceRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  status: string;
  fnfStatus: string;
  fnfRecoveryAmount: string;
  reviews: Array<{
    id: string;
    departmentName: string;
    status: string;
    recoveryAmount: string;
    remark: string | null;
  }>;
}

interface AbscondingRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  absenceStartDate: string;
  consecutiveAbsentDays: number;
  stage: string;
  hrDecision: string;
}

interface LetterRow {
  id: string;
  employeeId: string;
  employeeName: string;
  employeeCode: string;
  letterRefNo: string | null;
  letterType: string;
  title: string;
  renderedHtml: string;
  status: string;
  acknowledgedAt: string | null;
  signatureText: string | null;
}

const TABS: Array<{ key: LifecycleTab; label: string }> = [
  { key: "transfers", label: "Transfers" },
  { key: "confirmations", label: "Confirmations" },
  { key: "promotions", label: "Promotions" },
  { key: "pips", label: "PIPs" },
  { key: "resignations", label: "Resignations" },
  { key: "clearances", label: "Clearances & FnF" },
  { key: "absconding", label: "Absconding" },
  { key: "letters", label: "HR Letters" },
];

export default function HrLifecyclePage() {
  const qc = useQueryClient();
  const [tab, setTab] = React.useState<LifecycleTab>("transfers");
  const [actionErr, setActionErr] = React.useState<string | null>(null);
  const [actionNotice, setActionNotice] = React.useState<string | null>(null);

  // Create modal kinds
  const [sheet, setSheet] = React.useState<
    | null
    | "transfer"
    | "promotion"
    | "pip"
    | "resignation"
    | "absconding"
    | "letter"
  >(null);
  const [employeeId, setEmployeeId] = React.useState("");
  const [resignationReasonId, setResignationReasonId] = React.useState("");
  const [category, setCategory] = React.useState<"permanent" | "deputation">(
    "permanent"
  );
  const [toLocationId, setToLocationId] = React.useState("");
  const [toDepartmentId, setToDepartmentId] = React.useState("");
  const [targetDesignationId, setTargetDesignationId] = React.useState("");
  const [fromDate, setFromDate] = React.useState("2026-05-01");
  const [toDate, setToDate] = React.useState("2026-06-30");
  const [reason, setReason] = React.useState("");
  const [goals, setGoals] = React.useState("");
  const [absentDays, setAbsentDays] = React.useState(5);
  const [templateId, setTemplateId] = React.useState("");
  const [previewLetter, setPreviewLetter] = React.useState<LetterRow | null>(
    null
  );

  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });
  const perms = meQuery.data?.user.permissions ?? [];
  const isExec = (meQuery.data?.user.maxRank ?? 0) >= 7;
  const canApprove = isExec || perms.includes("hr.lifecycle:approve");
  const canManageHr = isExec || perms.includes("hr.employees:manage");
  const canManageExit = isExec || perms.includes("hr.clearance:manage");

  const employeesQuery = useQuery({
    queryKey: ["hr", "employees", "all"],
    queryFn: () =>
      apiFetch<{ employees: EmployeeOpt[] }>("/api/v1/hr/employees"),
  });
  const mastersQuery = useQuery({
    queryKey: ["masters", "overview"],
    queryFn: () => apiFetch<MastersOpt>("/api/v1/masters/overview"),
  });

  const transfersQ = useQuery({
    queryKey: ["hr", "transfers"],
    queryFn: () => apiFetch<{ transfers: TransferRow[] }>("/api/v1/hr/transfers"),
    enabled: tab === "transfers",
  });
  const confirmationsQ = useQuery({
    queryKey: ["hr", "confirmations"],
    queryFn: () =>
      apiFetch<{ confirmations: ConfirmationRow[] }>("/api/v1/hr/confirmations"),
    enabled: tab === "confirmations",
  });
  const promotionsQ = useQuery({
    queryKey: ["hr", "promotions"],
    queryFn: () =>
      apiFetch<{ promotions: PromotionRow[] }>("/api/v1/hr/promotions"),
    enabled: tab === "promotions",
  });
  const pipsQ = useQuery({
    queryKey: ["hr", "pips"],
    queryFn: () => apiFetch<{ pips: PipRow[] }>("/api/v1/hr/pips"),
    enabled: tab === "pips",
  });
  const resignationsQ = useQuery({
    queryKey: ["hr", "resignations"],
    queryFn: () =>
      apiFetch<{ resignations: ResignationRow[] }>("/api/v1/hr/resignations"),
    enabled: tab === "resignations",
  });
  const clearancesQ = useQuery({
    queryKey: ["hr", "clearances"],
    queryFn: () =>
      apiFetch<{ clearances: ClearanceRow[] }>("/api/v1/hr/clearances"),
    enabled: tab === "clearances",
  });
  const abscondingQ = useQuery({
    queryKey: ["hr", "absconding"],
    queryFn: () =>
      apiFetch<{ cases: AbscondingRow[] }>("/api/v1/hr/absconding"),
    enabled: tab === "absconding",
  });
  const lettersQ = useQuery({
    queryKey: ["hr", "letters"],
    queryFn: () => apiFetch<{ letters: LetterRow[] }>("/api/v1/hr/letters"),
    enabled: tab === "letters",
  });

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ["hr"] });
  };

  const runAction = useMutation({
    mutationFn: async (req: {
      url: string;
      method?: string;
      body?: unknown;
      successMessage: string;
    }) => {
      await apiFetch(req.url, {
        method: req.method ?? "POST",
        body: JSON.stringify(req.body ?? {}),
      });
      return req.successMessage;
    },
    onSuccess: (msg) => {
      setActionErr(null);
      setActionNotice(msg);
      invalidateAll();
    },
    onError: (err) => {
      setActionNotice(null);
      setActionErr(
        err instanceof ApiRequestError ? err.message : "Action failed"
      );
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      if (sheet === "transfer") {
        return apiFetch("/api/v1/hr/transfers", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            category,
            toLocationId: toLocationId || null,
            toDepartmentId: toDepartmentId || null,
            fromDate,
            toDate: category === "deputation" ? toDate : null,
            allowanceAmount: 0,
            reason: reason.trim(),
          }),
        });
      }
      if (sheet === "promotion") {
        return apiFetch("/api/v1/hr/promotions", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            targetDesignationId,
            justification: reason.trim(),
            preferredEffectiveDate: fromDate,
          }),
        });
      }
      if (sheet === "pip") {
        return apiFetch("/api/v1/hr/pips", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            startDate: fromDate,
            endDate: toDate,
            reason: reason.trim(),
            improvementGoals: goals.trim(),
            milestones: [],
          }),
        });
      }
      if (sheet === "resignation") {
        return apiFetch("/api/v1/hr/resignations", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            reasonId: resignationReasonId || null,
            requestedRelievingDate: fromDate,
            comments: reason.trim() || undefined,
          }),
        });
      }
      if (sheet === "absconding") {
        return apiFetch("/api/v1/hr/absconding", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            absenceStartDate: fromDate,
            consecutiveAbsentDays: Number(absentDays),
            remarks: reason.trim() || undefined,
          }),
        });
      }
      if (sheet === "letter") {
        return apiFetch("/api/v1/hr/letters/issue", {
          method: "POST",
          body: JSON.stringify({
            employeeId,
            letterTemplateId: templateId,
            effectiveDate: fromDate,
          }),
        });
      }
      return null;
    },
    onSuccess: () => {
      setSheet(null);
      setActionErr(null);
      setActionNotice("Lifecycle record created successfully.");
      setReason("");
      setGoals("");
      invalidateAll();
    },
    onError: (err) => {
      setActionErr(
        err instanceof ApiRequestError ? err.message : "Failed to create record"
      );
    },
  });

  const openCreate = (kind: typeof sheet) => {
    setActionErr(null);
    setActionNotice(null);
    setReason("");
    setGoals("");
    setSheet(kind);
  };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold">
          HR Lifecycle, Separation &amp; Letters Console (M1)
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Segregation of Duties (SoD) blocks self-approval across every workflow.
          Absconding strictly enforces human HR sign-off prior to termination.
        </p>
      </div>

      {/* Horizontal Scrollable Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => {
              setTab(t.key);
              setActionErr(null);
              setActionNotice(null);
            }}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
              tab === t.key
                ? "bg-[var(--brand-primary)] text-white"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {actionErr ? (
        <div
          role="alert"
          className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-4 py-2.5 text-xs text-rose-600"
        >
          {actionErr}
        </div>
      ) : null}
      {actionNotice ? (
        <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-4 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {actionNotice}
        </div>
      ) : null}

      {/* 1. TRANSFERS */}
      {tab === "transfers" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ArrowLeftRight className="h-4 w-4" />
              Transfers &amp; Deputations
            </h3>
            {canManageHr ? (
              <Button size="sm" onClick={() => openCreate("transfer")}>
                <Plus className="h-4 w-4" />
                New Transfer
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={transfersQ.data?.transfers ?? []}
            rowKey={(t) => t.id}
            emptyMessage="No transfers recorded yet."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (t) => (
                  <div>
                    <p className="font-medium">{t.employeeName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {t.employeeCode} · {t.category}
                    </p>
                  </div>
                ),
              },
              {
                key: "move",
                header: "Movement",
                render: (t) => (
                  <span className="text-xs">
                    {t.fromLocationName ?? "—"} → {t.toLocationName ?? "Same"}
                  </span>
                ),
              },
              { key: "date", header: "Effective", render: (t) => t.fromDate },
              {
                key: "status",
                header: "Status",
                render: (t) => (
                  <StatusPill
                    label={t.status}
                    tone={
                      t.status === "completed" || t.status === "approved"
                        ? "success"
                        : t.status === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                align: "right",
                render: (t) =>
                  (t.status === "pending_approval" || t.status === "pending") &&
                  canApprove ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/transfers/${t.id}/approve`,
                            body: { comments: "Approved" },
                            successMessage:
                              "Transfer approved and employee org path updated.",
                          })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/transfers/${t.id}/reject`,
                            body: { comments: "Rejected" },
                            successMessage: "Transfer rejected.",
                          })
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  ) : (
                    "—"
                  ),
              },
            ]}
            renderMobileCard={(t) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{t.employeeName}</p>
                  <StatusPill label={t.status} tone="info" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {t.fromLocationName ?? "—"} → {t.toLocationName ?? "Same"} (
                  {t.fromDate})
                </p>
                {(t.status === "pending_approval" || t.status === "pending") &&
                canApprove ? (
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() =>
                        runAction.mutate({
                          url: `/api/v1/hr/transfers/${t.id}/approve`,
                          body: { comments: "Approved" },
                          successMessage: "Transfer approved.",
                        })
                      }
                    >
                      Approve
                    </Button>
                  </div>
                ) : null}
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 2. CONFIRMATIONS */}
      {tab === "confirmations" ? (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <Award className="h-4 w-4" />
            Probation &amp; Internship Confirmations
          </h3>
          <AdaptiveDataView
            rows={confirmationsQ.data?.confirmations ?? []}
            rowKey={(c) => c.id}
            emptyMessage="No confirmations scheduled."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (c) => (
                  <div>
                    <p className="font-medium">{c.employeeName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {c.employeeCode} · {c.confirmationType}
                    </p>
                  </div>
                ),
              },
              { key: "due", header: "Due Date", render: (c) => c.dueDate },
              {
                key: "status",
                header: "Status",
                render: (c) => (
                  <StatusPill
                    label={c.approvalStatus}
                    tone={
                      c.approvalStatus === "confirmed"
                        ? "success"
                        : c.approvalStatus === "rejected"
                          ? "danger"
                          : "warning"
                    }
                  />
                ),
              },
              {
                key: "actions",
                header: "Decision",
                align: "right",
                render: (c) =>
                  c.approvalStatus !== "confirmed" &&
                  c.approvalStatus !== "rejected" &&
                  canApprove ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/confirmations/${c.id}/action`,
                            body: { action: "confirm", rating: 4.5 },
                            successMessage: "Employee confirmed successfully.",
                          })
                        }
                      >
                        Confirm
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/confirmations/${c.id}/action`,
                            body: { action: "extend", extendedByDays: 30 },
                            successMessage: "Probation extended by 30 days.",
                          })
                        }
                      >
                        Extend +30d
                      </Button>
                    </div>
                  ) : (
                    "—"
                  ),
              },
            ]}
            renderMobileCard={(c) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{c.employeeName}</p>
                  <StatusPill label={c.approvalStatus} tone="warning" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Due {c.dueDate} · {c.confirmationType}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 3. PROMOTIONS */}
      {tab === "promotions" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4" />
              Promotion Requests
            </h3>
            {canApprove ? (
              <Button size="sm" onClick={() => openCreate("promotion")}>
                <Plus className="h-4 w-4" />
                Nominate Promotion
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={promotionsQ.data?.promotions ?? []}
            rowKey={(p) => p.id}
            emptyMessage="No promotion requests yet."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (p) => (
                  <div>
                    <p className="font-medium">{p.employeeName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {p.employeeCode}
                    </p>
                  </div>
                ),
              },
              {
                key: "role",
                header: "Role Progression",
                render: (p) =>
                  `${p.currentDesignationName ?? "Current"} → ${p.targetDesignationName ?? "Target"}`,
              },
              {
                key: "date",
                header: "Effective",
                render: (p) => p.preferredEffectiveDate,
              },
              {
                key: "status",
                header: "Status",
                render: (p) => (
                  <StatusPill
                    label={p.status}
                    tone={p.status === "approved" ? "success" : "warning"}
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                align: "right",
                render: (p) =>
                  p.status === "submitted" && canManageHr ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/promotions/${p.id}/approve`,
                            body: { comments: "Approved" },
                            successMessage: "Promotion approved.",
                          })
                        }
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/promotions/${p.id}/reject`,
                            body: { comments: "Deferred to next cycle" },
                            successMessage: "Promotion rejected.",
                          })
                        }
                      >
                        Reject
                      </Button>
                    </div>
                  ) : (
                    "—"
                  ),
              },
            ]}
            renderMobileCard={(p) => (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{p.employeeName}</p>
                  <StatusPill label={p.status} tone="info" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {p.currentDesignationName ?? "Current"} →{" "}
                  {p.targetDesignationName ?? "Target"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 4. PIPS */}
      {tab === "pips" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <AlertTriangle className="h-4 w-4" />
              Performance Improvement Plans (PIP)
            </h3>
            {canApprove ? (
              <Button size="sm" onClick={() => openCreate("pip")}>
                <Plus className="h-4 w-4" />
                Initiate PIP
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={pipsQ.data?.pips ?? []}
            rowKey={(p) => p.id}
            emptyMessage="No active or historical PIP cases."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (p) => `${p.employeeName} (${p.employeeCode})`,
              },
              {
                key: "window",
                header: "Window",
                render: (p) => `${p.startDate} → ${p.endDate}`,
              },
              {
                key: "events",
                header: "Timeline Events",
                render: (p) => `${p.events.length} event(s)`,
              },
              {
                key: "status",
                header: "Status",
                render: (p) => (
                  <StatusPill
                    label={p.status}
                    tone={p.status === "completed" ? "success" : "warning"}
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                align: "right",
                render: (p) =>
                  p.status === "active" && canApprove ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        runAction.mutate({
                          url: `/api/v1/hr/pips/${p.id}/events`,
                          body: {
                            eventType: "closure",
                            outcome: "successful",
                            notes: "Targets achieved — PIP closed successfully.",
                          },
                          successMessage: "PIP closed as successful.",
                        })
                      }
                    >
                      Close Successful
                    </Button>
                  ) : (
                    "—"
                  ),
              },
            ]}
            renderMobileCard={(p) => (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{p.employeeName}</p>
                  <StatusPill label={p.status} tone="warning" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {p.startDate} → {p.endDate} · {p.events.length} events
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 5. RESIGNATIONS */}
      {tab === "resignations" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <UserMinus className="h-4 w-4" />
              Resignation Queue (Manager Review → HR Approval → Auto-Clearance)
            </h3>
            {canManageHr ? (
              <Button size="sm" onClick={() => openCreate("resignation")}>
                <Plus className="h-4 w-4" />
                Log Resignation
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={resignationsQ.data?.resignations ?? []}
            rowKey={(r) => r.id}
            emptyMessage="No resignations in your scope."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (r) => (
                  <div>
                    <p className="font-medium">{r.employeeName}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {r.employeeCode}
                    </p>
                  </div>
                ),
              },
              {
                key: "lwd",
                header: "LWD / Notice",
                render: (r) => (
                  <span className="text-xs">
                    {r.lastWorkingDay} ({r.noticePeriodDays}d, shortfall:{" "}
                    {r.shortfallDays}d)
                  </span>
                ),
              },
              {
                key: "status",
                header: "Stage",
                render: (r) => (
                  <StatusPill
                    label={r.status}
                    tone={
                      r.status === "hr_approved"
                        ? "success"
                        : r.status === "withdrawn" || r.status.includes("reject")
                          ? "neutral"
                          : "warning"
                    }
                  />
                ),
              },
              {
                key: "actions",
                header: "Review",
                align: "right",
                render: (r) => (
                  <div className="flex justify-end gap-1.5">
                    {r.status === "submitted" && canApprove ? (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/resignations/${r.id}/review`,
                            body: { action: "manager_approve" },
                            successMessage:
                              "Manager approved resignation. Ready for HR approval.",
                          })
                        }
                      >
                        Manager Approve
                      </Button>
                    ) : null}
                    {(r.status === "submitted" ||
                      r.status === "manager_approved") &&
                    canManageExit ? (
                      <Button
                        size="sm"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/resignations/${r.id}/review`,
                            body: {
                              action: "hr_approve",
                              desirableStatus: "desirable",
                            },
                            successMessage:
                              "HR approved resignation and auto-spawned departmental clearances.",
                          })
                        }
                      >
                        HR Approve
                      </Button>
                    ) : null}
                  </div>
                ),
              },
            ]}
            renderMobileCard={(r) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{r.employeeName}</p>
                  <StatusPill label={r.status} tone="warning" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  LWD: {r.lastWorkingDay} · Shortfall: {r.shortfallDays}d
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 6. CLEARANCES & FnF */}
      {tab === "clearances" ? (
        <div className="space-y-4">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <ClipboardCheck className="h-4 w-4" />
            Multi-Department No-Dues Clearance &amp; Full &amp; Final Exit
          </h3>
          {(clearancesQ.data?.clearances ?? []).length === 0 ? (
            <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
              No exit clearances in progress. HR approving a resignation
              automatically spawns departmental sign-off rows here.
            </Card>
          ) : (
            <div className="space-y-4">
              {(clearancesQ.data?.clearances ?? []).map((cl) => {
                const allCleared =
                  cl.reviews.length > 0 &&
                  cl.reviews.every(
                    (rv) =>
                      rv.status === "cleared" ||
                      rv.status === "cleared_with_recovery"
                  );
                return (
                  <Card key={cl.id} className="p-4 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="font-semibold text-sm">
                          {cl.employeeName} ({cl.employeeCode})
                        </p>
                        <p className="text-xs text-[var(--text-secondary)]">
                          Clearance: {cl.status} · FnF: {cl.fnfStatus} ·
                          Recovery: ₹{cl.fnfRecoveryAmount}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill
                          label={cl.fnfStatus}
                          tone={
                            cl.fnfStatus === "completed" ? "success" : "warning"
                          }
                        />
                        {cl.fnfStatus !== "completed" && canManageExit ? (
                          <Button
                            size="sm"
                            disabled={!allCleared || runAction.isPending}
                            onClick={() =>
                              runAction.mutate({
                                url: `/api/v1/hr/clearances/${cl.id}/fnf`,
                                body: {
                                  noticePeriodResolution: "full_served",
                                  fnfRecoveryAmount: 0,
                                  isRehireable: true,
                                },
                                successMessage:
                                  "FnF completed: employee exited, sessions revoked, and Relieving Letter issued!",
                              })
                            }
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Complete FnF &amp; Exit
                          </Button>
                        ) : null}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                      {cl.reviews.map((rv) => (
                        <div
                          key={rv.id}
                          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold truncate">
                              {rv.departmentName}
                            </p>
                            <p className="text-[11px] text-[var(--text-secondary)]">
                              {rv.status}
                            </p>
                          </div>
                          {rv.status === "pending" && canApprove ? (
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() =>
                                runAction.mutate({
                                  url: `/api/v1/hr/clearances/${cl.id}/reviews/${rv.id}`,
                                  method: "PUT",
                                  body: {
                                    status: "cleared",
                                    recoveryAmount: 0,
                                    remark: "No dues pending",
                                  },
                                  successMessage: `${rv.departmentName} clearance signed off.`,
                                })
                              }
                            >
                              Clear
                            </Button>
                          ) : (
                            <StatusPill label="Done" tone="success" />
                          )}
                        </div>
                      ))}
                    </div>
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* 7. ABSCONDING */}
      {tab === "absconding" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <ShieldAlert className="h-4 w-4 text-amber-600" />
              Absconding Cases (Human HR Decision Mandatory)
            </h3>
            {canManageExit ? (
              <Button size="sm" onClick={() => openCreate("absconding")}>
                <Plus className="h-4 w-4" />
                Log Absconding
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={abscondingQ.data?.cases ?? []}
            rowKey={(a) => a.id}
            emptyMessage="No absconding cases logged."
            columns={[
              {
                key: "emp",
                header: "Employee",
                render: (a) => `${a.employeeName} (${a.employeeCode})`,
              },
              {
                key: "days",
                header: "Absent Since / Days",
                render: (a) =>
                  `${a.absenceStartDate} (${a.consecutiveAbsentDays} days)`,
              },
              {
                key: "stage",
                header: "Stage",
                render: (a) => <StatusPill label={a.stage} tone="warning" />,
              },
              {
                key: "hr",
                header: "HR Decision",
                render: (a) => (
                  <StatusPill
                    label={a.hrDecision}
                    tone={
                      a.hrDecision === "terminate"
                        ? "danger"
                        : a.hrDecision === "revoke"
                          ? "success"
                          : "neutral"
                    }
                  />
                ),
              },
              {
                key: "actions",
                header: "Actions",
                align: "right",
                render: (a) =>
                  a.stage !== "terminated" &&
                  a.stage !== "returned" &&
                  canManageExit ? (
                    <div className="flex justify-end gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/absconding/${a.id}/action`,
                            body: {
                              action: "advance_days",
                              consecutiveAbsentDays:
                                a.consecutiveAbsentDays + 5,
                            },
                            successMessage:
                              "Absence days advanced (employee never auto-terminated without HR decision).",
                          })
                        }
                      >
                        +5 Days
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() =>
                          runAction.mutate({
                            url: `/api/v1/hr/absconding/${a.id}/action`,
                            body: { action: "mark_returned" },
                            successMessage: "Marked employee returned to duty.",
                          })
                        }
                      >
                        Returned
                      </Button>
                      {a.stage === "hr_review" ? (
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() =>
                            runAction.mutate({
                              url: `/api/v1/hr/absconding/${a.id}/action`,
                              body: {
                                action: "hr_decision",
                                hrDecision: "terminate",
                                remarks:
                                  "Explicit HR termination sign-off after absconding review.",
                              },
                              successMessage:
                                "HR termination sign-off recorded; employee terminated and sessions revoked.",
                            })
                          }
                        >
                          HR Terminate
                        </Button>
                      ) : null}
                    </div>
                  ) : (
                    "—"
                  ),
              },
            ]}
            renderMobileCard={(a) => (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{a.employeeName}</p>
                  <StatusPill label={a.stage} tone="warning" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {a.consecutiveAbsentDays} days · Decision: {a.hrDecision}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* 8. HR LETTERS */}
      {tab === "letters" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-1.5">
              <FileText className="h-4 w-4" />
              Issued HR Letters (English &amp; Devanagari Hindi)
            </h3>
            {canManageExit ? (
              <Button size="sm" onClick={() => openCreate("letter")}>
                <Plus className="h-4 w-4" />
                Issue Letter
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={lettersQ.data?.letters ?? []}
            rowKey={(l) => l.id}
            emptyMessage="No HR letters issued yet."
            columns={[
              {
                key: "ref",
                header: "Letter",
                render: (l) => (
                  <div>
                    <p className="font-medium">{l.title}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {l.letterRefNo ?? "—"} · {l.letterType}
                    </p>
                  </div>
                ),
              },
              {
                key: "emp",
                header: "Recipient",
                render: (l) => `${l.employeeName} (${l.employeeCode})`,
              },
              {
                key: "status",
                header: "Acknowledgement",
                render: (l) => (
                  <StatusPill
                    label={
                      l.status === "acknowledged" && l.signatureText
                        ? `Signed: ${l.signatureText}`
                        : l.status
                    }
                    tone={l.status === "acknowledged" ? "success" : "warning"}
                  />
                ),
              },
              {
                key: "view",
                header: "Preview",
                align: "right",
                render: (l) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setPreviewLetter(l)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </Button>
                ),
              },
            ]}
            renderMobileCard={(l) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm truncate">{l.title}</p>
                  <StatusPill
                    label={l.status}
                    tone={l.status === "acknowledged" ? "success" : "warning"}
                  />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {l.employeeName} · {l.letterRefNo ?? "—"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* Create Action Sheet */}
      <ResponsiveSheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={
          sheet === "transfer"
            ? "Create Transfer Request"
            : sheet === "promotion"
              ? "Nominate Promotion"
              : sheet === "pip"
                ? "Initiate PIP Case"
                : sheet === "resignation"
                  ? "Log Resignation (On Behalf)"
                  : sheet === "absconding"
                    ? "Log Absconding Case"
                    : "Issue Dynamic HR Letter"
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">Employee *</label>
            <select
              required
              value={employeeId}
              onChange={(e) => setEmployeeId(e.target.value)}
              className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
            >
              <option value="">— Select Employee —</option>
              {employeesQuery.data?.employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.fullName} ({e.employeeCode})
                </option>
              ))}
            </select>
          </div>

          {sheet === "transfer" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Category
                  </label>
                  <select
                    value={category}
                    onChange={(e) =>
                      setCategory(e.target.value as "permanent" | "deputation")
                    }
                    className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
                  >
                    <option value="permanent">Permanent</option>
                    <option value="deputation">Deputation (Temporary)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Target Location
                  </label>
                  <select
                    value={toLocationId}
                    onChange={(e) => setToLocationId(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
                  >
                    <option value="">— Keep Same —</option>
                    {mastersQuery.data?.locations.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Target Department
                </label>
                <select
                  value={toDepartmentId}
                  onChange={(e) => setToDepartmentId(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
                >
                  <option value="">— Keep Same —</option>
                  {mastersQuery.data?.departments.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>
            </>
          ) : null}

          {sheet === "promotion" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Target Designation *
              </label>
              <select
                required
                value={targetDesignationId}
                onChange={(e) => setTargetDesignationId(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
              >
                <option value="">— Select Target Role —</option>
                {mastersQuery.data?.designations.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {sheet === "letter" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Letter Template *
              </label>
              <select
                required
                value={templateId}
                onChange={(e) => setTemplateId(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
              >
                <option value="">— Select Template —</option>
                {mastersQuery.data?.letterTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.languageCode.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          {sheet === "resignation" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Resignation Reason
              </label>
              <select
                value={resignationReasonId}
                onChange={(e) => setResignationReasonId(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-sm"
              >
                <option value="">— Optional —</option>
                {mastersQuery.data?.resignationReasons.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                {sheet === "absconding"
                  ? "Absence Start Date"
                  : sheet === "resignation"
                    ? "Requested Last Working Day"
                    : "Effective Date"}
              </label>
              <input
                required
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
            {sheet === "pip" || (sheet === "transfer" && category === "deputation") ? (
              <div>
                <label className="block text-xs font-medium mb-1">
                  End Date
                </label>
                <input
                  required
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            ) : sheet === "absconding" ? (
              <div>
                <label className="block text-xs font-medium mb-1">
                  Consecutive Absent Days
                </label>
                <input
                  type="number"
                  min={1}
                  max={90}
                  value={absentDays}
                  onChange={(e) => setAbsentDays(Number(e.target.value))}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            ) : null}
          </div>

          {sheet !== "letter" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                {sheet === "promotion" ? "Justification *" : "Reason / Remarks *"}
              </label>
              <textarea
                required={sheet !== "absconding" && sheet !== "resignation"}
                minLength={sheet === "absconding" || sheet === "resignation" ? 0 : 5}
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
              />
            </div>
          ) : null}

          {sheet === "pip" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Improvement Goals *
              </label>
              <textarea
                required
                minLength={5}
                rows={3}
                value={goals}
                onChange={(e) => setGoals(e.target.value)}
                className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
              />
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSheet(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Submitting..." : "Submit"}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Letter HTML Preview Sheet */}
      <ResponsiveSheet
        open={previewLetter !== null}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter?.title ?? "HR Letter"}
        description={previewLetter?.letterRefNo ?? undefined}
      >
        {previewLetter ? (
          <div
            className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-sm prose prose-sm max-w-none"
            dangerouslySetInnerHTML={{ __html: previewLetter.renderedHtml }}
          />
        ) : null}
      </ResponsiveSheet>
    </div>
  );
}
