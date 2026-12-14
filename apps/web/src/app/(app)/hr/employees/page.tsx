"use client";

import * as React from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Download,
  FileSpreadsheet,
  Plus,
  Search,
  Upload,
  UserCheck,
} from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import {
  AdaptiveDataView,
  Button,
  Card,
  ResponsiveSheet,
  Select,
  StatusPill,
} from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

const API_BASE = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

interface EmployeeSummary {
  id: string;
  employeeCode: string;
  fullName: string;
  workEmail: string;
  mobileNumber: string | null;
  employeeStatus: string;
  employmentType: string;
  workforceType: string;
  joiningDate: string;
  noticePeriodDays: number;
  currentCardNo: string | null;
  sensitivityRank: number;
  isConfidentialComp: boolean;
  locationId: string | null;
  locationName: string | null;
  departmentId: string | null;
  departmentName: string | null;
  designationId: string | null;
  designationName: string | null;
  gradeName: string | null;
  reportingManagerName: string | null;
}

interface MastersMini {
  locations: Array<{ id: string; code: string; name: string }>;
  departments: Array<{ id: string; code: string; name: string }>;
  designations: Array<{ id: string; code: string; name: string }>;
  grades: Array<{ id: string; code: string; name: string }>;
  contractors: Array<{ id: string; code: string; name: string }>;
}

interface HeadcountStats {
  totalHeadcount: number;
  onroll: number;
  offroll: number;
  byStatus: Record<string, number>;
}

interface ImportPreviewResponse {
  batchId: string;
  totalRows: number;
  validRows: number;
  errorRows: number;
  errors: Array<{
    rowNumber: number;
    columnName: string;
    errorMessage: string;
  }>;
}

interface ImportCommitResponse {
  batchId: string;
  importedCount: number;
  failedCount: number;
  createdCodes: string[];
  commitErrors: Array<{ email: string; error: string }>;
}

function parseCsvRows(csvText: string): Array<Record<string, unknown>> {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length < 2) return [];
  const headers = (lines[0] ?? "").split(",").map((h) => h.trim());
  return lines.slice(1).map((line) => {
    const values = line.split(",").map((v) => v.trim());
    const obj: Record<string, unknown> = {};
    headers.forEach((h, i) => {
      if (h) obj[h] = values[i] ?? "";
    });
    return obj;
  });
}

export default function EmployeesDirectoryPage() {
  const qc = useQueryClient();
  const [search, setSearch] = React.useState("");
  const [statusFilter, setStatusFilter] = React.useState("");
  const [deptFilter, setDeptFilter] = React.useState("");

  // New employee sheet
  const [createOpen, setCreateOpen] = React.useState(false);
  const [createErr, setCreateErr] = React.useState<string | null>(null);
  const [firstName, setFirstName] = React.useState("");
  const [lastName, setLastName] = React.useState("");
  const [workEmail, setWorkEmail] = React.useState("");
  const [mobileNumber, setMobileNumber] = React.useState("");
  const [joiningDate, setJoiningDate] = React.useState("2026-04-15");
  const [departmentId, setDepartmentId] = React.useState("");
  const [designationId, setDesignationId] = React.useState("");
  const [gradeId, setGradeId] = React.useState("");
  const [locationId, setLocationId] = React.useState("");
  const [reportingManagerId, setReportingManagerId] = React.useState("");
  const [employmentType, setEmploymentType] = React.useState("full_time");
  const [workforceType, setWorkforceType] = React.useState<"onroll" | "offroll">(
    "onroll"
  );
  const [noticePeriodDays, setNoticePeriodDays] = React.useState(30);
  const [aadhaar, setAadhaar] = React.useState("");
  const [pan, setPan] = React.useState("");
  const [bankName, setBankName] = React.useState("");
  const [bankAccount, setBankAccount] = React.useState("");
  const [bankIfsc, setBankIfsc] = React.useState("");
  const [uanNumber, setUanNumber] = React.useState("");

  // 3-Stage Bulk import sheet
  const [importOpen, setImportOpen] = React.useState(false);
  const [csvText, setCsvText] = React.useState("");
  const [importPreview, setImportPreview] =
    React.useState<ImportPreviewResponse | null>(null);
  const [importCommit, setImportCommit] =
    React.useState<ImportCommitResponse | null>(null);
  const [importErr, setImportErr] = React.useState<string | null>(null);

  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });

  const canManage = Boolean(
    meQuery.data?.user &&
      (meQuery.data.user.maxRank >= 7 ||
        meQuery.data.user.permissions.includes("hr.employees:manage"))
  );
  const canExport = Boolean(
    meQuery.data?.user &&
      (meQuery.data.user.maxRank >= 7 ||
        meQuery.data.user.permissions.includes("hr.employees:export"))
  );

  const queryParams = new URLSearchParams();
  if (search.trim()) queryParams.set("search", search.trim());
  if (statusFilter) queryParams.set("status", statusFilter);
  if (deptFilter) queryParams.set("departmentId", deptFilter);

  const employeesQuery = useQuery({
    queryKey: ["hr", "employees", search, statusFilter, deptFilter],
    queryFn: () =>
      apiFetch<{ employees: EmployeeSummary[] }>(
        `/api/v1/hr/employees${queryParams.toString() ? `?${queryParams.toString()}` : ""}`
      ),
  });

  const headcountQuery = useQuery({
    queryKey: ["hr", "headcount"],
    queryFn: () => apiFetch<HeadcountStats>("/api/v1/hr/reports/headcount"),
  });

  const mastersQuery = useQuery({
    queryKey: ["masters", "overview"],
    queryFn: () => apiFetch<MastersMini>("/api/v1/masters/overview"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/hr/employees", {
        method: "POST",
        body: JSON.stringify({
          firstName: firstName.trim(),
          lastName: lastName.trim(),
          workEmail: workEmail.trim(),
          mobileNumber: mobileNumber.trim(),
          joiningDate,
          departmentId: departmentId || null,
          designationId: designationId || null,
          gradeId: gradeId || null,
          locationId: locationId || null,
          reportingManagerId: reportingManagerId || null,
          employmentType,
          workforceType,
          noticePeriodDays: Number(noticePeriodDays),
          ...(aadhaar.trim() ? { aadhaar: aadhaar.trim() } : {}),
          ...(pan.trim() ? { pan: pan.trim().toUpperCase() } : {}),
          ...(bankName.trim() ? { bankName: bankName.trim() } : {}),
          ...(bankAccount.trim() ? { bankAccount: bankAccount.trim() } : {}),
          ...(bankIfsc.trim()
            ? { bankIfsc: bankIfsc.trim().toUpperCase() }
            : {}),
          ...(uanNumber.trim() ? { uanNumber: uanNumber.trim() } : {}),
        }),
      }),
    onSuccess: () => {
      setCreateOpen(false);
      setCreateErr(null);
      setFirstName("");
      setLastName("");
      setWorkEmail("");
      setMobileNumber("");
      setAadhaar("");
      setPan("");
      setBankName("");
      setBankAccount("");
      setBankIfsc("");
      setUanNumber("");
      void qc.invalidateQueries({ queryKey: ["hr", "employees"] });
      void qc.invalidateQueries({ queryKey: ["hr", "headcount"] });
    },
    onError: (err) => {
      setCreateErr(
        err instanceof ApiRequestError
          ? err.message
          : "Failed to onboard employee"
      );
    },
  });

  const previewMutation = useMutation({
    mutationFn: () => {
      const rows = parseCsvRows(csvText);
      if (rows.length === 0) {
        throw new Error(
          "Provide a CSV header row plus at least one employee data row."
        );
      }
      return apiFetch<ImportPreviewResponse>(
        "/api/v1/hr/imports/employees/preview",
        {
          method: "POST",
          body: JSON.stringify({ rows }),
        }
      );
    },
    onSuccess: (res) => {
      setImportPreview(res);
      setImportCommit(null);
      setImportErr(null);
    },
    onError: (err) => {
      setImportErr(
        err instanceof Error ? err.message : "Failed to validate import rows"
      );
    },
  });

  const commitMutation = useMutation({
    mutationFn: (batchId: string) =>
      apiFetch<ImportCommitResponse>("/api/v1/hr/imports/employees/commit", {
        method: "POST",
        body: JSON.stringify({ batchId }),
      }),
    onSuccess: (res) => {
      setImportCommit(res);
      setImportErr(null);
      void qc.invalidateQueries({ queryKey: ["hr", "employees"] });
      void qc.invalidateQueries({ queryKey: ["hr", "headcount"] });
    },
    onError: (err) => {
      setImportErr(
        err instanceof ApiRequestError ? err.message : "Commit failed"
      );
    },
  });

  const loadSampleCsv = () => {
    const deptCode = mastersQuery.data?.departments[0]?.code ?? "OPS";
    const desigCode = mastersQuery.data?.designations[0]?.code ?? "ASSOC";
    const locCode = mastersQuery.data?.locations[0]?.code ?? "LOC_HQ";
    const stamp = Date.now().toString().slice(-5);
    setCsvText(
      [
        "firstName,lastName,workEmail,mobileNumber,joiningDate,departmentCode,designationCode,locationCode,employmentType,noticePeriodDays",
        `Meera,Nair,meera.nair.${stamp}@acme.local,+919811100001,2026-04-15,${deptCode},${desigCode},${locCode},full_time,30`,
        `Bad,Row,not-an-email,123,bad-date,UNKNOWN_DEPT,${desigCode},${locCode},full_time,30`,
      ].join("\n")
    );
    setImportPreview(null);
    setImportCommit(null);
    setImportErr(null);
  };

  const rows = employeesQuery.data?.employees ?? [];
  const stats = headcountQuery.data;

  return (
    <div className="space-y-5">
      {/* Header + Actions */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Employee Directory &amp; Onboarding (M1)
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Every row is enforced at PostgreSQL FORCE RLS by tenant, geographic
            scope, and 9-tier rank ceiling.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canExport ? (
            <a
              href={`${API_BASE}/api/v1/hr/reports/master-sheet`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 h-9 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Sheet
            </a>
          ) : null}
          {canManage ? (
            <>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setImportErr(null);
                  setImportPreview(null);
                  setImportCommit(null);
                  setImportOpen(true);
                }}
              >
                <Upload className="h-3.5 w-3.5" />
                Bulk Import
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  setCreateErr(null);
                  setCreateOpen(true);
                }}
              >
                <Plus className="h-4 w-4" />
                New Employee
              </Button>
            </>
          ) : null}
        </div>
      </div>

      {/* Headcount KPI Strip */}
      {stats ? (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
          <Card className="p-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Scoped Headcount
            </p>
            <p className="text-2xl font-semibold tabular-nums mt-1">
              {stats.totalHeadcount}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[var(--text-secondary)]">Active Staff</p>
            <p className="text-2xl font-semibold tabular-nums mt-1 text-emerald-600">
              {stats.byStatus.active ?? 0}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[var(--text-secondary)]">On-Roll</p>
            <p className="text-2xl font-semibold tabular-nums mt-1">
              {stats.onroll}
            </p>
          </Card>
          <Card className="p-4">
            <p className="text-xs text-[var(--text-secondary)]">
              Off-Roll / Contract
            </p>
            <p className="text-2xl font-semibold tabular-nums mt-1">
              {stats.offroll}
            </p>
          </Card>
        </div>
      ) : null}

      {/* Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="relative">
          <Search className="h-4 w-4 text-[var(--text-secondary)] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            placeholder="Search name, code, email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] pl-9 pr-3 text-sm"
          />
        </div>
        <Select
          ariaLabel="Filter by status"
          value={statusFilter}
          onValueChange={setStatusFilter}
          className="bg-[var(--bg-surface)]"
          options={[
            { value: "", label: "All Statuses" },
            { value: "active", label: "Active" },
            { value: "probation", label: "Probation" },
            { value: "on_notice", label: "On Notice" },
            { value: "exited", label: "Exited" },
            { value: "terminated", label: "Terminated" },
            { value: "absconding", label: "Absconding" },
          ]}
        />
        <Select
          ariaLabel="Filter by department"
          value={deptFilter}
          onValueChange={setDeptFilter}
          className="bg-[var(--bg-surface)]"
          options={[
            { value: "", label: "All Departments" },
            ...(mastersQuery.data?.departments.map((d) => ({
              value: d.id,
              label: d.name,
            })) ?? []),
          ]}
        />
      </div>

      {/* Directory Table / Mobile Cards */}
      <AdaptiveDataView
        rows={rows}
        rowKey={(e) => e.id}
        emptyMessage="No employees match your filter criteria or security scope."
        maxHeightClassName="max-h-[calc(100vh-390px)] min-h-[220px]"
        columns={[
          {
            key: "employee",
            header: "Employee",
            sortValue: (e) => e.fullName,
            render: (e) => (
              <Link
                href={`/hr/employees/${e.id}`}
                className="block group"
              >
                <p className="font-semibold text-[var(--brand-primary)] group-hover:underline">
                  {e.fullName}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {e.employeeCode} · {e.workEmail}
                </p>
              </Link>
            ),
          },
          {
            key: "org",
            header: "Role & Dept",
            sortValue: (e) => `${e.designationName ?? ""} ${e.departmentName ?? ""}`,
            render: (e) => (
              <div>
                <p className="font-medium text-xs">
                  {e.designationName ?? "—"}
                </p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {e.departmentName ?? "Unassigned"}
                </p>
              </div>
            ),
          },
          {
            key: "location",
            header: "Location",
            sortValue: (e) => e.locationName ?? "",
            render: (e) => e.locationName ?? "—",
          },
          {
            key: "manager",
            header: "Manager",
            sortValue: (e) => e.reportingManagerName ?? "",
            render: (e) => e.reportingManagerName ?? "—",
          },
          {
            key: "rank",
            header: "Rank",
            sortValue: (e) => e.sensitivityRank,
            render: (e) => (
              <StatusPill label={`L${e.sensitivityRank}`} tone="info" />
            ),
          },
          {
            key: "status",
            header: "Status",
            sortValue: (e) => e.employeeStatus,
            render: (e) => (
              <StatusPill
                label={e.employeeStatus}
                tone={
                  e.employeeStatus === "active"
                    ? "success"
                    : e.employeeStatus === "exited"
                      ? "danger"
                      : "warning"
                }
              />
            ),
          },
        ]}
        renderMobileCard={(e) => (
          <Link href={`/hr/employees/${e.id}`} className="block space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-sm text-[var(--brand-primary)] truncate">
                {e.fullName}
              </p>
              <StatusPill
                label={e.employeeStatus}
                tone={e.employeeStatus === "active" ? "success" : "warning"}
              />
            </div>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {e.employeeCode} · {e.designationName ?? "Staff"} ·{" "}
              {e.locationName ?? "—"}
            </p>
            <div className="flex items-center gap-2">
              <StatusPill label={`L${e.sensitivityRank}`} tone="info" />
              <StatusPill label={e.workforceType} tone="neutral" />
            </div>
          </Link>
        )}
      />

      {/* New Employee Onboarding Sheet */}
      <ResponsiveSheet
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Onboard New Employee"
        description="Creates employee record, ltree org path, login account, and AES-256-GCM encrypted PII vault with Aadhaar duplicate conflict detection."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                First Name *
              </label>
              <input
                required
                value={firstName}
                onChange={(e) => setFirstName(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Last Name *
              </label>
              <input
                required
                value={lastName}
                onChange={(e) => setLastName(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                Work Email *
              </label>
              <input
                required
                type="email"
                value={workEmail}
                onChange={(e) => setWorkEmail(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Mobile Number *
              </label>
              <input
                required
                placeholder="+919876543210"
                value={mobileNumber}
                onChange={(e) => setMobileNumber(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                Joining Date *
              </label>
              <input
                required
                type="date"
                value={joiningDate}
                onChange={(e) => setJoiningDate(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Notice Period (Days)
              </label>
              <input
                type="number"
                min={0}
                max={180}
                value={noticePeriodDays}
                onChange={(e) => setNoticePeriodDays(Number(e.target.value))}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                Department
              </label>
              <Select
                ariaLabel="Department"
                value={departmentId}
                onValueChange={setDepartmentId}
                placeholder="Select department"
                options={[
                  { value: "", label: "Unassigned" },
                  ...(mastersQuery.data?.departments.map((d) => ({
                    value: d.id,
                    label: d.name,
                  })) ?? []),
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Designation
              </label>
              <Select
                ariaLabel="Designation"
                value={designationId}
                onValueChange={setDesignationId}
                placeholder="Select designation"
                options={[
                  { value: "", label: "Unassigned" },
                  ...(mastersQuery.data?.designations.map((d) => ({
                    value: d.id,
                    label: d.name,
                  })) ?? []),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">Location</label>
              <Select
                ariaLabel="Location"
                value={locationId}
                onValueChange={setLocationId}
                placeholder="Select location"
                options={[
                  { value: "", label: "Unassigned" },
                  ...(mastersQuery.data?.locations.map((l) => ({
                    value: l.id,
                    label: l.name,
                  })) ?? []),
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Grade</label>
              <Select
                ariaLabel="Grade"
                value={gradeId}
                onValueChange={setGradeId}
                placeholder="Select grade"
                options={[
                  { value: "", label: "Unassigned" },
                  ...(mastersQuery.data?.grades.map((g) => ({
                    value: g.id,
                    label: g.name,
                  })) ?? []),
                ]}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-medium mb-1">
                Reporting Manager
              </label>
              <Select
                ariaLabel="Reporting Manager"
                value={reportingManagerId}
                onValueChange={setReportingManagerId}
                placeholder="Top / None"
                options={[
                  { value: "", label: "Top / None" },
                  ...rows.map((emp) => ({
                    value: emp.id,
                    label: emp.fullName,
                    description: emp.employeeCode,
                  })),
                ]}
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                Employment / Workforce
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <Select
                  size="sm"
                  ariaLabel="Employment Type"
                  value={employmentType}
                  onValueChange={setEmploymentType}
                  className="h-10"
                  options={[
                    { value: "full_time", label: "Full Time" },
                    { value: "probation", label: "Probation" },
                    { value: "intern", label: "Intern" },
                    { value: "contract", label: "Contract" },
                  ]}
                />
                <Select
                  size="sm"
                  ariaLabel="Workforce Type"
                  value={workforceType}
                  onValueChange={(v) =>
                    setWorkforceType(v as "onroll" | "offroll")
                  }
                  className="h-10"
                  options={[
                    { value: "onroll", label: "On-Roll" },
                    { value: "offroll", label: "Off-Roll" },
                  ]}
                />
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-3">
            <p className="text-xs font-semibold text-[var(--text-secondary)]">
              Encrypted PII Vault (AES-256-GCM + Blind Index)
            </p>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Aadhaar (12 digits)
                </label>
                <input
                  placeholder="234567890123"
                  value={aadhaar}
                  onChange={(e) => setAadhaar(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">PAN</label>
                <input
                  placeholder="ABCDE1234F"
                  value={pan}
                  onChange={(e) => setPan(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Bank Name
                </label>
                <input
                  placeholder="HDFC Bank"
                  value={bankName}
                  onChange={(e) => setBankName(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Account No
                </label>
                <input
                  placeholder="501001234567"
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs tabular-nums"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">IFSC</label>
                <input
                  placeholder="HDFC0001234"
                  value={bankIfsc}
                  onChange={(e) => setBankIfsc(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-2 text-xs uppercase"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">
                UAN Number
              </label>
              <input
                placeholder="101234567890"
                value={uanNumber}
                onChange={(e) => setUanNumber(e.target.value)}
                className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm tabular-nums"
              />
            </div>
          </div>

          {createErr ? (
            <div
              role="alert"
              className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600"
            >
              {createErr}
            </div>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setCreateOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Onboarding..." : "Onboard Employee"}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* 3-Stage Bulk Employee Import Sheet */}
      <ResponsiveSheet
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="3-Stage Bulk Employee Import"
        description="1) Download Sample -> 2) Validate & Preview Errors -> 3) Atomic Commit of valid rows."
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <a
              href={`${API_BASE}/api/v1/hr/imports/employees/sample`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 h-9 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Download className="h-3.5 w-3.5" />
              Download Sample (.xlsx)
            </a>
            <Button size="sm" variant="secondary" onClick={loadSampleCsv}>
              Load Demo CSV (1 Valid + 1 Invalid)
            </Button>
          </div>

          <div>
            <label className="block text-xs font-medium mb-1">
              Paste CSV Rows
            </label>
            <textarea
              rows={6}
              placeholder="firstName,lastName,workEmail,mobileNumber,joiningDate,departmentCode,designationCode,locationCode..."
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs font-mono"
            />
          </div>

          <Button
            onClick={() => previewMutation.mutate()}
            disabled={previewMutation.isPending || !csvText.trim()}
          >
            {previewMutation.isPending
              ? "Validating..."
              : "Stage 2: Validate & Preview"}
          </Button>

          {importErr ? (
            <p className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600">
              {importErr}
            </p>
          ) : null}

          {importPreview ? (
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <StatusPill
                  label={`Total: ${importPreview.totalRows}`}
                  tone="neutral"
                />
                <StatusPill
                  label={`Valid: ${importPreview.validRows}`}
                  tone="success"
                />
                <StatusPill
                  label={`Errors: ${importPreview.errorRows}`}
                  tone={importPreview.errorRows > 0 ? "danger" : "neutral"}
                />
              </div>

              {importPreview.errors.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-rose-600">
                    Row-Level Validation Errors:
                  </p>
                  {importPreview.errors.map((e, idx) => (
                    <div
                      key={idx}
                      className="text-xs rounded-lg bg-rose-500/10 px-2.5 py-1.5"
                    >
                      Row {e.rowNumber} ({e.columnName}): {e.errorMessage}
                    </div>
                  ))}
                </div>
              ) : null}

              {importPreview.validRows > 0 && !importCommit ? (
                <Button
                  onClick={() => commitMutation.mutate(importPreview.batchId)}
                  disabled={commitMutation.isPending}
                >
                  <UserCheck className="h-4 w-4" />
                  {commitMutation.isPending
                    ? "Committing..."
                    : `Stage 3: Commit ${importPreview.validRows} Valid Row(s)`}
                </Button>
              ) : null}
            </div>
          ) : null}

          {importCommit ? (
            <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-xs space-y-1">
              <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                Imported {importCommit.importedCount} employee(s) successfully!
              </p>
              <p>Created Codes: {importCommit.createdCodes.join(", ")}</p>
            </div>
          ) : null}
        </div>
      </ResponsiveSheet>
    </div>
  );
}
