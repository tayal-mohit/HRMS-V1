"use client";

import * as React from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  CreditCard,
  Eye,
  EyeOff,
  FileText,
  Lock,
  Plus,
  ShieldAlert,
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

interface Employee360Response {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    firstName: string;
    lastName: string;
    workEmail: string;
    personalEmail: string | null;
    mobileNumber: string | null;
    employeeStatus: string;
    employmentType: string;
    workforceType: string;
    joiningDate: string;
    probationEndDate: string | null;
    confirmationDate: string | null;
    noticePeriodDays: number;
    currentCardNo: string | null;
    orgPath: string;
    sensitivityRank: number;
    isConfidentialComp: boolean;
    geotaggingMode: string;
    pfOpted: boolean;
    isEsiEligible: boolean;
    emergencyContactName: string | null;
    emergencyContactRelation: string | null;
    emergencyContactNumber: string | null;
    locationName: string | null;
    departmentName: string | null;
    designationName: string | null;
    gradeName: string | null;
  };
  pii: {
    hasAadhaar: boolean;
    aadhaarMasked: string | null;
    hasPan: boolean;
    panMasked: string | null;
    hasBankAccount: boolean;
    bankAccountMasked: string | null;
    bankName: string | null;
    bankIfsc: string | null;
    uanNumber: string | null;
  } | null;
  family: Array<{
    id: string;
    relation: string;
    fullName: string;
    isNominee: boolean;
    nomineeSharePct: string;
    isDependent: boolean;
  }>;
  qualifications: Array<{
    id: string;
    degree: string;
    institution: string;
    passingYear: number | null;
    percentageOrCgpa: string | null;
  }>;
  experiences: Array<{
    id: string;
    companyName: string;
    designation: string;
    fromDate: string;
    toDate: string | null;
  }>;
  cardHistory: Array<{
    id: string;
    cardNo: string;
    effectiveFrom: string;
    effectiveTo: string | null;
    reason: string | null;
  }>;
  transfers: Array<{
    id: string;
    category: string;
    fromDate: string;
    status: string;
    reason: string;
  }>;
  confirmations: Array<{
    id: string;
    confirmationType: string;
    dueDate: string;
    approvalStatus: string;
  }>;
  promotions: Array<{
    id: string;
    status: string;
    preferredEffectiveDate: string;
    justification: string;
  }>;
  pips: Array<{
    id: string;
    startDate: string;
    endDate: string;
    status: string;
    reason: string;
  }>;
  resignations: Array<{
    id: string;
    submissionDate: string;
    requestedRelievingDate: string;
    status: string;
  }>;
  letters: Array<{
    id: string;
    letterRefNo: string | null;
    letterType: string;
    title: string;
    renderedHtml: string;
    status: string;
    acknowledgedAt: string | null;
  }>;
}

interface UnmaskResponse {
  employeeId: string;
  employeeCode: string;
  unmasked: {
    aadhaar?: string | null;
    pan?: string | null;
    bankAccount?: string | null;
  };
  auditedAt: string;
}

type TabKey = "overview" | "pii" | "records" | "cards" | "lifecycle";

export default function Employee360Page() {
  const params = useParams<{ id: string }>();
  const employeeId = params.id;
  const qc = useQueryClient();

  const [tab, setTab] = React.useState<TabKey>("overview");
  const [unmaskOpen, setUnmaskOpen] = React.useState(false);
  const [unmaskFields, setUnmaskFields] = React.useState<
    Array<"aadhaar" | "pan" | "bankAccount">
  >(["aadhaar", "pan"]);
  const [unmaskReason, setUnmaskReason] = React.useState("");
  const [unmaskErr, setUnmaskErr] = React.useState<string | null>(null);
  const [revealed, setRevealed] = React.useState<UnmaskResponse | null>(null);

  // Sub-record modals
  const [subSheet, setSubSheet] = React.useState<
    null | "family" | "qualification" | "card"
  >(null);
  const [subErr, setSubErr] = React.useState<string | null>(null);
  const [relName, setRelName] = React.useState("");
  const [relType, setRelType] = React.useState("Spouse");
  const [isNominee, setIsNominee] = React.useState(true);
  const [degree, setDegree] = React.useState("");
  const [institution, setInstitution] = React.useState("");
  const [passingYear, setPassingYear] = React.useState(2022);
  const [cardNo, setCardNo] = React.useState("");
  const [cardEffectiveFrom, setCardEffectiveFrom] = React.useState("2026-05-01");
  const [cardReason, setCardReason] = React.useState("Initial badge assignment");

  const [previewLetter, setPreviewLetter] = React.useState<
    Employee360Response["letters"][number] | null
  >(null);

  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });

  const canManage = Boolean(
    meQuery.data?.user &&
      (meQuery.data.user.maxRank >= 7 ||
        meQuery.data.user.permissions.includes("hr.employees:manage"))
  );

  const empQuery = useQuery({
    queryKey: ["hr", "employee", employeeId],
    queryFn: () =>
      apiFetch<Employee360Response>(`/api/v1/hr/employees/${employeeId}`),
    enabled: Boolean(employeeId),
  });

  const unmaskMutation = useMutation({
    mutationFn: () =>
      apiFetch<UnmaskResponse>(`/api/v1/hr/employees/${employeeId}/pii/unmask`, {
        method: "POST",
        body: JSON.stringify({
          fields: unmaskFields,
          reason: unmaskReason.trim(),
        }),
      }),
    onSuccess: (res) => {
      setRevealed(res);
      setUnmaskOpen(false);
      setUnmaskErr(null);
      setUnmaskReason("");
    },
    onError: (err) => {
      setUnmaskErr(
        err instanceof ApiRequestError
          ? err.message
          : "PII unmask request denied"
      );
    },
  });

  const subMutation = useMutation({
    mutationFn: async () => {
      if (subSheet === "family") {
        return apiFetch(`/api/v1/hr/employees/${employeeId}/family`, {
          method: "POST",
          body: JSON.stringify({
            relation: relType,
            fullName: relName.trim(),
            isNominee,
            nomineeSharePct: isNominee ? 100 : 0,
            isDependent: true,
          }),
        });
      }
      if (subSheet === "qualification") {
        return apiFetch(`/api/v1/hr/employees/${employeeId}/qualifications`, {
          method: "POST",
          body: JSON.stringify({
            degree: degree.trim(),
            institution: institution.trim(),
            passingYear: Number(passingYear),
          }),
        });
      }
      if (subSheet === "card") {
        return apiFetch(`/api/v1/hr/employees/${employeeId}/cards`, {
          method: "POST",
          body: JSON.stringify({
            cardNo: cardNo.trim(),
            effectiveFrom: cardEffectiveFrom,
            reason: cardReason.trim(),
          }),
        });
      }
      return null;
    },
    onSuccess: () => {
      setSubSheet(null);
      setSubErr(null);
      setRelName("");
      setDegree("");
      setInstitution("");
      setCardNo("");
      void qc.invalidateQueries({ queryKey: ["hr", "employee", employeeId] });
    },
    onError: (err) => {
      setSubErr(
        err instanceof ApiRequestError ? err.message : "Failed to save record"
      );
    },
  });

  const toggleField = (field: "aadhaar" | "pan" | "bankAccount") => {
    setUnmaskFields((prev) =>
      prev.includes(field) ? prev.filter((f) => f !== field) : [...prev, field]
    );
  };

  if (empQuery.isLoading) {
    return (
      <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
        Loading Employee 360 profile...
      </Card>
    );
  }

  if (empQuery.isError || !empQuery.data) {
    return (
      <Card className="p-8 space-y-3 text-center">
        <p className="text-sm font-medium text-rose-600">
          Employee record not found or outside your PostgreSQL FORCE RLS
          security scope.
        </p>
        <Link
          href="/hr/employees"
          className="inline-flex items-center gap-1.5 text-xs text-[var(--brand-primary)] hover:underline"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Directory
        </Link>
      </Card>
    );
  }

  const data = empQuery.data;
  const emp = data.employee;

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4">
      <Link
        href="/hr/employees"
        className="shrink-0 self-start inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to Employee Directory
      </Link>

      {/* Header Card */}
      <Card className="shrink-0 p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="h-12 w-12 rounded-xl bg-[var(--brand-primary)] text-white flex items-center justify-center font-bold text-base shrink-0">
            {emp.fullName
              .split(" ")
              .slice(0, 2)
              .map((s) => s[0])
              .join("")
              .toUpperCase()}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-semibold truncate">{emp.fullName}</h2>
              <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                {emp.employeeCode}
              </span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {[emp.designationName, emp.departmentName, emp.locationName]
                .filter(Boolean)
                .join(" · ")}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <StatusPill label={`Rank L${emp.sensitivityRank}`} tone="info" />
          <StatusPill
            label={emp.employeeStatus}
            tone={
              emp.employeeStatus === "active"
                ? "success"
                : emp.employeeStatus === "exited"
                  ? "danger"
                  : "warning"
            }
          />
          {emp.isConfidentialComp ? (
            <StatusPill label="Exec Comp Shield" tone="warning" />
          ) : null}
        </div>
      </Card>

      {/* Tabs */}
      <div className="shrink-0 flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]">
        {(
          [
            ["overview", "Overview"],
            ["pii", "Encrypted PII Vault"],
            ["records", "Family & Education"],
            ["cards", "Biometric Cards"],
            ["lifecycle", "Lifecycle & Letters"],
          ] as Array<[TabKey, string]>
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setTab(k)}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
              tab === k
                ? "bg-[var(--brand-primary)] text-white"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {/* TAB: Overview */}
      {tab === "overview" ? (
        <div className="flex-1 min-h-0 md:overflow-y-auto pr-0.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-2.5 text-sm">
            <h3 className="font-semibold">Employment Details</h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-[var(--text-secondary)]">Work Email</dt>
              <dd className="font-medium truncate">{emp.workEmail}</dd>
              <dt className="text-[var(--text-secondary)]">Mobile</dt>
              <dd className="font-medium tabular-nums">
                {emp.mobileNumber ?? "—"}
              </dd>
              <dt className="text-[var(--text-secondary)]">Joining Date</dt>
              <dd className="font-medium tabular-nums">{emp.joiningDate}</dd>
              <dt className="text-[var(--text-secondary)]">Employment Type</dt>
              <dd className="font-medium">
                {emp.employmentType} ({emp.workforceType})
              </dd>
              <dt className="text-[var(--text-secondary)]">Notice Period</dt>
              <dd className="font-medium tabular-nums">
                {emp.noticePeriodDays} days
              </dd>
              <dt className="text-[var(--text-secondary)]">Grade</dt>
              <dd className="font-medium">{emp.gradeName ?? "—"}</dd>
              <dt className="text-[var(--text-secondary)]">Org Path (ltree)</dt>
              <dd className="font-mono text-[11px] truncate">{emp.orgPath}</dd>
            </dl>
          </Card>

          <Card className="p-5 space-y-2.5 text-sm">
            <h3 className="font-semibold">Statutory &amp; Emergency Contact</h3>
            <dl className="grid grid-cols-2 gap-y-2 text-xs">
              <dt className="text-[var(--text-secondary)]">PF Opted</dt>
              <dd className="font-medium">{emp.pfOpted ? "Yes" : "No"}</dd>
              <dt className="text-[var(--text-secondary)]">ESI Eligible</dt>
              <dd className="font-medium">
                {emp.isEsiEligible ? "Yes" : "No"}
              </dd>
              <dt className="text-[var(--text-secondary)]">Geotagging Mode</dt>
              <dd className="font-medium">{emp.geotaggingMode}</dd>
              <dt className="text-[var(--text-secondary)]">Active Biometric Card</dt>
              <dd className="font-medium tabular-nums">
                {emp.currentCardNo ?? "Unassigned"}
              </dd>
              <dt className="text-[var(--text-secondary)]">Emergency Contact</dt>
              <dd className="font-medium">
                {emp.emergencyContactName
                  ? `${emp.emergencyContactName} (${emp.emergencyContactRelation ?? "Contact"})`
                  : "Not set"}
              </dd>
              <dt className="text-[var(--text-secondary)]">Emergency Phone</dt>
              <dd className="font-medium tabular-nums">
                {emp.emergencyContactNumber ?? "—"}
              </dd>
            </dl>
          </Card>
          </div>
        </div>
      ) : null}

      {/* TAB: Encrypted PII Vault */}
      {tab === "pii" ? (
        <div className="flex-1 min-h-0 md:overflow-y-auto space-y-4 pr-0.5">
          <Card className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold flex items-center gap-2">
                  <Lock className="h-4 w-4 text-[var(--brand-primary)]" />
                  AES-256-GCM Encrypted PII Vault
                </h3>
                <p className="text-xs text-[var(--text-secondary)]">
                  Ciphertext is never serialized to the browser. Unmasking
                  requires dedicated permission (<code>pii.govt_id:unmask</code>{" "}
                  or <code>pii.bank:unmask</code>) and writes an immutable
                  SHA-256 audit log.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {revealed ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setRevealed(null)}
                  >
                    <EyeOff className="h-3.5 w-3.5" />
                    Hide Unmasked
                  </Button>
                ) : null}
                <Button
                  size="sm"
                  onClick={() => {
                    setUnmaskErr(null);
                    setUnmaskOpen(true);
                  }}
                >
                  <Eye className="h-3.5 w-3.5" />
                  Audited Unmask
                </Button>
              </div>
            </div>

            {revealed ? (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-1.5 text-xs">
                <p className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <ShieldAlert className="h-4 w-4" />
                  Audited PII Reveal Active (Logged at{" "}
                  {new Date(revealed.auditedAt).toLocaleTimeString()})
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-1 font-mono">
                  {revealed.unmasked.aadhaar !== undefined ? (
                    <div>
                      <span className="text-[var(--text-secondary)]">
                        Aadhaar:{" "}
                      </span>
                      <strong data-testid="unmasked-aadhaar">
                        {revealed.unmasked.aadhaar ?? "Not stored"}
                      </strong>
                    </div>
                  ) : null}
                  {revealed.unmasked.pan !== undefined ? (
                    <div>
                      <span className="text-[var(--text-secondary)]">
                        PAN:{" "}
                      </span>
                      <strong data-testid="unmasked-pan">
                        {revealed.unmasked.pan ?? "Not stored"}
                      </strong>
                    </div>
                  ) : null}
                  {revealed.unmasked.bankAccount !== undefined ? (
                    <div>
                      <span className="text-[var(--text-secondary)]">
                        Bank Acc:{" "}
                      </span>
                      <strong data-testid="unmasked-bank">
                        {revealed.unmasked.bankAccount ?? "Not stored"}
                      </strong>
                    </div>
                  ) : null}
                </div>
              </div>
            ) : null}

            <dl className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs pt-2">
              <div className="rounded-lg border border-[var(--border-subtle)] p-3">
                <dt className="text-[var(--text-secondary)]">Aadhaar (Masked)</dt>
                <dd className="mt-1 font-mono text-sm font-semibold">
                  {data.pii?.aadhaarMasked ?? "Not enrolled"}
                </dd>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] p-3">
                <dt className="text-[var(--text-secondary)]">PAN (Masked)</dt>
                <dd className="mt-1 font-mono text-sm font-semibold">
                  {data.pii?.panMasked ?? "Not enrolled"}
                </dd>
              </div>
              <div className="rounded-lg border border-[var(--border-subtle)] p-3">
                <dt className="text-[var(--text-secondary)]">
                  Bank Account (Masked)
                </dt>
                <dd className="mt-1 font-mono text-sm font-semibold">
                  {data.pii?.bankAccountMasked ?? "Not enrolled"}
                </dd>
                <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                  {data.pii?.bankName ?? "—"} · IFSC: {data.pii?.bankIfsc ?? "—"}
                </p>
              </div>
            </dl>
          </Card>
        </div>
      ) : null}

      {/* TAB: Family & Education */}
      {tab === "records" ? (
        <div className="flex-1 min-h-0 md:overflow-y-auto pr-0.5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Family &amp; Nominees ({data.family.length})
              </h3>
              {canManage ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSubErr(null);
                    setSubSheet("family");
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              ) : null}
            </div>
            {data.family.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No family records added yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {data.family.map((f) => (
                  <div
                    key={f.id}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-medium text-sm">{f.fullName}</p>
                      <p className="text-[var(--text-secondary)]">
                        {f.relation}
                      </p>
                    </div>
                    {f.isNominee ? (
                      <StatusPill
                        label={`Nominee ${f.nomineeSharePct}%`}
                        tone="success"
                      />
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">
                Qualifications ({data.qualifications.length})
              </h3>
              {canManage ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setSubErr(null);
                    setSubSheet("qualification");
                  }}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add
                </Button>
              ) : null}
            </div>
            {data.qualifications.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No qualifications recorded yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {data.qualifications.map((q) => (
                  <div key={q.id} className="py-2">
                    <p className="font-medium text-sm">{q.degree}</p>
                    <p className="text-[var(--text-secondary)]">
                      {q.institution}
                      {q.passingYear ? ` · ${q.passingYear}` : ""}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </Card>
          </div>
        </div>
      ) : null}

      {/* TAB: Biometric Cards */}
      {tab === "cards" ? (
        <div className="flex-1 min-h-0 flex flex-col gap-3">
          <div className="shrink-0 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <CreditCard className="h-4 w-4" />
              Chronological Biometric Card History
            </h3>
            {canManage ? (
              <Button
                size="sm"
                onClick={() => {
                  setSubErr(null);
                  setSubSheet("card");
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Assign Card
              </Button>
            ) : null}
          </div>

          <AdaptiveDataView
            rows={data.cardHistory}
            rowKey={(c) => c.id}
            emptyMessage="No biometric cards assigned yet."
            columns={[
              {
                key: "card",
                header: "Card No",
                sortValue: (c) => c.cardNo,
                render: (c) => c.cardNo,
              },
              {
                key: "from",
                header: "Effective From",
                sortValue: (c) => c.effectiveFrom,
                render: (c) => c.effectiveFrom,
              },
              {
                key: "to",
                header: "Effective To",
                sortValue: (c) => c.effectiveTo ?? "9999-12-31",
                render: (c) => c.effectiveTo ?? "Active",
              },
              {
                key: "reason",
                header: "Reason",
                sortValue: (c) => c.reason ?? "",
                render: (c) => c.reason ?? "—",
              },
            ]}
            renderMobileCard={(c) => (
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <p className="font-semibold text-sm">{c.cardNo}</p>
                  <StatusPill
                    label={c.effectiveTo ? "Retired" : "Active"}
                    tone={c.effectiveTo ? "neutral" : "success"}
                  />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  From {c.effectiveFrom} · {c.reason ?? "—"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* TAB: Lifecycle & Letters */}
      {tab === "lifecycle" ? (
        <div className="flex-1 min-h-0 md:overflow-y-auto space-y-4 pr-0.5">
          <Card className="p-5 space-y-3">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <FileText className="h-4 w-4" />
              Issued HR Letters ({data.letters.length})
            </h3>
            {data.letters.length === 0 ? (
              <p className="text-xs text-[var(--text-secondary)]">
                No letters issued to this employee yet.
              </p>
            ) : (
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {data.letters.map((l) => (
                  <div
                    key={l.id}
                    className="py-2.5 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-medium text-sm">{l.title}</p>
                      <p className="text-[var(--text-secondary)]">
                        {l.letterRefNo ?? "—"} · {l.letterType}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill
                        label={l.status}
                        tone={
                          l.status === "acknowledged" ? "success" : "warning"
                        }
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setPreviewLetter(l)}
                      >
                        View
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-2 text-xs">
              <h4 className="font-semibold text-sm">
                Transfers ({data.transfers.length}) &amp; Promotions (
                {data.promotions.length})
              </h4>
              {data.transfers.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between py-1"
                >
                  <span>
                    Transfer ({t.category}) · {t.fromDate}
                  </span>
                  <StatusPill label={t.status} tone="info" />
                </div>
              ))}
              {data.promotions.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between py-1"
                >
                  <span>Promotion · {p.preferredEffectiveDate}</span>
                  <StatusPill label={p.status} tone="info" />
                </div>
              ))}
            </Card>

            <Card className="p-4 space-y-2 text-xs">
              <h4 className="font-semibold text-sm">
                Confirmations ({data.confirmations.length}) &amp; Resignations (
                {data.resignations.length})
              </h4>
              {data.confirmations.map((c) => (
                <div
                  key={c.id}
                  className="flex items-center justify-between py-1"
                >
                  <span>
                    {c.confirmationType} · Due {c.dueDate}
                  </span>
                  <StatusPill label={c.approvalStatus} tone="info" />
                </div>
              ))}
              {data.resignations.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between py-1"
                >
                  <span>Resignation · LWD {r.requestedRelievingDate}</span>
                  <StatusPill label={r.status} tone="warning" />
                </div>
              ))}
            </Card>
          </div>
        </div>
      ) : null}

      {/* Audited PII Unmask Sheet */}
      <ResponsiveSheet
        open={unmaskOpen}
        onClose={() => setUnmaskOpen(false)}
        title="Audited PII Unmask Request"
        description="Every unmasking writes an immutable SHA-256 audit log entry with your user ID, IP address, fields revealed, and business justification."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            unmaskMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="space-y-2">
            <p className="text-xs font-medium">Select Fields to Unmask:</p>
            {(
              [
                ["aadhaar", "Aadhaar Number (requires pii.govt_id:unmask)"],
                ["pan", "PAN Number (requires pii.govt_id:unmask)"],
                ["bankAccount", "Bank Account Number (requires pii.bank:unmask)"],
              ] as const
            ).map(([field, label]) => (
              <label
                key={field}
                className="flex items-center gap-2 text-xs cursor-pointer"
              >
                <input
                  type="checkbox"
                  checked={unmaskFields.includes(field)}
                  onChange={() => toggleField(field)}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              Mandatory Audit Justification *
            </label>
            <textarea
              required
              minLength={5}
              rows={3}
              placeholder="e.g. Statutory PF KYC verification for FY 2026-27"
              value={unmaskReason}
              onChange={(e) => setUnmaskReason(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
            />
          </div>

          {unmaskErr ? (
            <div
              role="alert"
              className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600"
            >
              {unmaskErr}
            </div>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setUnmaskOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={unmaskMutation.isPending || unmaskFields.length === 0}
            >
              {unmaskMutation.isPending ? "Verifying..." : "Unmask & Audit Log"}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Sub-record Add Sheet */}
      <ResponsiveSheet
        open={subSheet !== null}
        onClose={() => setSubSheet(null)}
        title={
          subSheet === "family"
            ? "Add Family Member / Nominee"
            : subSheet === "qualification"
              ? "Add Qualification"
              : "Assign Biometric Card"
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            subMutation.mutate();
          }}
          className="space-y-4"
        >
          {subSheet === "family" ? (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Full Name
                </label>
                <input
                  required
                  value={relName}
                  onChange={(e) => setRelName(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Relation
                </label>
                <input
                  required
                  value={relType}
                  onChange={(e) => setRelType(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <label className="flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={isNominee}
                  onChange={(e) => setIsNominee(e.target.checked)}
                />
                <span>Statutory PF/Gratuity Nominee (100%)</span>
              </label>
            </>
          ) : null}

          {subSheet === "qualification" ? (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">Degree</label>
                <input
                  required
                  placeholder="B.Tech Computer Science"
                  value={degree}
                  onChange={(e) => setDegree(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Institution
                </label>
                <input
                  required
                  value={institution}
                  onChange={(e) => setInstitution(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Passing Year
                </label>
                <input
                  type="number"
                  value={passingYear}
                  onChange={(e) => setPassingYear(Number(e.target.value))}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            </>
          ) : null}

          {subSheet === "card" ? (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Card Number
                </label>
                <input
                  required
                  placeholder="BIO-9901"
                  value={cardNo}
                  onChange={(e) => setCardNo(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Effective From (must be strictly chronological)
                </label>
                <input
                  required
                  type="date"
                  value={cardEffectiveFrom}
                  onChange={(e) => setCardEffectiveFrom(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Reason</label>
                <input
                  required
                  value={cardReason}
                  onChange={(e) => setCardReason(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            </>
          ) : null}

          {subErr ? (
            <p className="text-xs text-rose-600">{subErr}</p>
          ) : null}

          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSubSheet(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={subMutation.isPending}>
              Save
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Letter Preview Sheet */}
      <ResponsiveSheet
        open={previewLetter !== null}
        onClose={() => setPreviewLetter(null)}
        title={previewLetter?.title ?? "Letter Preview"}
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
