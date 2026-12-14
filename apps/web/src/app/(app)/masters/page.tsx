"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, Eye, FileText, MapPin, Plus, ShieldCheck } from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import {
  AdaptiveDataView,
  Button,
  Card,
  ResponsiveSheet,
  Select,
  StatusPill,
  cn,
} from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

interface MastersOverview {
  states: Array<{ id: string; code: string; name: string }>;
  cityCategories: Array<{ id: string; code: string; name: string }>;
  regions: Array<{ id: string; code: string; name: string }>;
  areas: Array<{ id: string; regionId: string; code: string; name: string }>;
  clusters: Array<{ id: string; regionId: string; areaId: string; code: string; name: string }>;
  locations: Array<{
    id: string;
    code: string;
    name: string;
    locationType: string;
    city: string | null;
    pfApplicable: boolean;
    esicApplicable: boolean;
    ptaxApplicable: boolean;
    isActive: boolean;
  }>;
  departments: Array<{
    id: string;
    code: string;
    name: string;
    departmentType: string;
    costCentreCode: string | null;
    isActive: boolean;
  }>;
  subDepartments: Array<{
    id: string;
    departmentId: string;
    code: string;
    name: string;
  }>;
  bands: Array<{ id: string; code: string; name: string; level: number }>;
  grades: Array<{
    id: string;
    code: string;
    name: string;
    minSensitivityRank: number;
    isConfidentialCompDefault: boolean;
  }>;
  designations: Array<{
    id: string;
    code: string;
    name: string;
    departmentId: string | null;
    bandId: string | null;
    requiresBgv: boolean;
  }>;
  noticePeriods: Array<{
    id: string;
    name: string;
    employmentType: string;
    noticeDays: number;
    probationNoticeDays: number;
  }>;
  resignationReasons: Array<{
    id: string;
    code: string;
    name: string;
    isVoluntary: boolean;
  }>;
  exitStatuses: Array<{ id: string; code: string; name: string }>;
  clearanceSetups: Array<{
    id: string;
    departmentName: string;
    displayOrder: number;
    isMandatory: boolean;
  }>;
  letterTemplates: Array<{
    id: string;
    code: string;
    name: string;
    templateType: string;
    languageCode: string;
    subject: string | null;
    bodyHtml: string;
    acknowledgementRequired: boolean;
    signatureRequired: boolean;
  }>;
  contractors: Array<{
    id: string;
    code: string;
    name: string;
    licenseNumber: string | null;
    contactName: string | null;
    contactPhone: string | null;
  }>;
  financialYears: Array<{
    id: string;
    label: string;
    startDate: string;
    endDate: string;
    isCurrent: boolean;
  }>;
}

type TabKey =
  | "locations"
  | "departments"
  | "structure"
  | "governance"
  | "templates"
  | "contractors";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "locations", label: "Locations & Geo" },
  { key: "departments", label: "Departments" },
  { key: "structure", label: "Bands, Grades & Roles" },
  { key: "governance", label: "HR Governance" },
  { key: "templates", label: "Letter Templates" },
  { key: "contractors", label: "Contractors" },
];

type CreateKind =
  | null
  | "location"
  | "region"
  | "department"
  | "designation"
  | "band"
  | "grade"
  | "noticePeriod"
  | "resignationReason"
  | "letterTemplate"
  | "contractor";

export default function MastersHubPage() {
  const qc = useQueryClient();
  const [tab, setTab] = React.useState<TabKey>("locations");
  const [sheet, setSheet] = React.useState<CreateKind>(null);
  const [previewTemplate, setPreviewTemplate] = React.useState<
    MastersOverview["letterTemplates"][number] | null
  >(null);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  // Form states
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [city, setCity] = React.useState("");
  const [locType, setLocType] = React.useState("branch");
  const [deptType, setDeptType] = React.useState("branch");
  const [costCentre, setCostCentre] = React.useState("");
  const [regionId, setRegionId] = React.useState("");
  const [stateId, setStateId] = React.useState("");
  const [departmentId, setDepartmentId] = React.useState("");
  const [bandId, setBandId] = React.useState("");
  const [level, setLevel] = React.useState(1);
  const [minRank, setMinRank] = React.useState(1);
  const [noticeDays, setNoticeDays] = React.useState(30);
  const [probationNoticeDays, setProbationNoticeDays] = React.useState(15);
  const [empType, setEmpType] = React.useState("full_time");
  const [templateType, setTemplateType] = React.useState("custom");
  const [languageCode, setLanguageCode] = React.useState<"en" | "hi">("en");
  const [subject, setSubject] = React.useState("");
  const [bodyHtml, setBodyHtml] = React.useState(
    "<p>Dear {{employeeName}},</p><p>This letter confirms your update with {{organizationName}} effective {{effectiveDate}}.</p>"
  );
  const [licenseNumber, setLicenseNumber] = React.useState("");
  const [contactName, setContactName] = React.useState("");
  const [contactPhone, setContactPhone] = React.useState("");

  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });

  const mastersQuery = useQuery({
    queryKey: ["masters", "overview"],
    queryFn: () => apiFetch<MastersOverview>("/api/v1/masters/overview"),
  });

  const canManage = Boolean(
    meQuery.data?.user &&
      (meQuery.data.user.maxRank >= 7 ||
        meQuery.data.user.permissions.includes("core.masters:manage"))
  );

  const openSheet = (kind: CreateKind) => {
    setErrMsg(null);
    setCode("");
    setName("");
    setCity("");
    setCostCentre("");
    setSubject("");
    setLicenseNumber("");
    setContactName("");
    setContactPhone("");
    setSheet(kind);
  };

  const createMutation = useMutation({
    mutationFn: async () => {
      const upper = code.trim().toUpperCase();
      switch (sheet) {
        case "region":
          return apiFetch("/api/v1/masters/regions", {
            method: "POST",
            body: JSON.stringify({ code: upper, name: name.trim() }),
          });
        case "location":
          return apiFetch("/api/v1/masters/locations", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              locationType: locType,
              city: city.trim() || undefined,
              regionId: regionId || null,
              stateId: stateId || null,
            }),
          });
        case "department":
          return apiFetch("/api/v1/masters/departments", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              departmentType: deptType,
              costCentreCode: costCentre.trim() || undefined,
            }),
          });
        case "band":
          return apiFetch("/api/v1/masters/bands", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              level: Number(level),
            }),
          });
        case "grade":
          return apiFetch("/api/v1/masters/grades", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              bandId: bandId || null,
              minSensitivityRank: Number(minRank),
            }),
          });
        case "designation":
          return apiFetch("/api/v1/masters/designations", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              departmentId: departmentId || null,
              bandId: bandId || null,
            }),
          });
        case "noticePeriod":
          return apiFetch("/api/v1/masters/notice-periods", {
            method: "POST",
            body: JSON.stringify({
              name: name.trim(),
              employmentType: empType,
              noticeDays: Number(noticeDays),
              probationNoticeDays: Number(probationNoticeDays),
            }),
          });
        case "resignationReason":
          return apiFetch("/api/v1/masters/resignation-reasons", {
            method: "POST",
            body: JSON.stringify({ code: upper, name: name.trim() }),
          });
        case "letterTemplate":
          return apiFetch("/api/v1/masters/letter-templates", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              templateType,
              languageCode,
              subject: subject.trim() || undefined,
              bodyHtml,
              acknowledgementRequired: true,
              signatureRequired: true,
            }),
          });
        case "contractor":
          return apiFetch("/api/v1/masters/contractors", {
            method: "POST",
            body: JSON.stringify({
              code: upper,
              name: name.trim(),
              licenseNumber: licenseNumber.trim() || undefined,
              contactName: contactName.trim() || undefined,
              contactPhone: contactPhone.trim() || undefined,
            }),
          });
        default:
          return null;
      }
    },
    onSuccess: () => {
      setSheet(null);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ["masters", "overview"] });
    },
    onError: (err) => {
      setErrMsg(
        err instanceof ApiRequestError
          ? err.message
          : "Failed to save master record"
      );
    },
  });

  const data = mastersQuery.data;

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-[var(--text-primary)]">
            Organization Masters Hub (M0)
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Tenant-isolated geographic, organizational, governance, and letter
            templates. Zero cross-tenant bleed via PostgreSQL FORCE RLS.
          </p>
        </div>
        {data ? (
          <div className="flex flex-wrap items-center gap-2">
            <StatusPill
              label={`${data.locations.length} Locations`}
              tone="info"
            />
            <StatusPill
              label={`${data.departments.length} Departments`}
              tone="neutral"
            />
            <StatusPill
              label={`${data.letterTemplates.length} Templates`}
              tone="success"
            />
          </div>
        ) : null}
      </div>

      {/* Scrollable Tab Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 border-b border-[var(--border-subtle)]">
        {TABS.map((t) => (
          <button
            key={t.key}
            type="button"
            onClick={() => setTab(t.key)}
            className={cn(
              "shrink-0 rounded-lg px-3.5 py-2 text-xs font-medium transition-colors",
              tab === t.key
                ? "bg-[var(--brand-primary)] text-white"
                : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mastersQuery.isLoading || !data ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          Loading organization masters...
        </Card>
      ) : null}

      {/* TAB 1: Locations & Geo */}
      {data && tab === "locations" ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Card className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-[var(--text-secondary)]">Regions</p>
                <p className="text-xl font-semibold tabular-nums">
                  {data.regions.length}
                </p>
              </div>
              {canManage ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => openSheet("region")}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Region
                </Button>
              ) : null}
            </Card>
            <Card className="p-4">
              <p className="text-xs text-[var(--text-secondary)]">
                Areas &amp; Clusters
              </p>
              <p className="text-xl font-semibold tabular-nums">
                {data.areas.length} / {data.clusters.length}
              </p>
            </Card>
            <Card className="p-4 flex items-center justify-between">
              <div>
                <p className="text-xs text-[var(--text-secondary)]">
                  Active Locations
                </p>
                <p className="text-xl font-semibold tabular-nums">
                  {data.locations.length}
                </p>
              </div>
              {canManage ? (
                <Button size="sm" onClick={() => openSheet("location")}>
                  <Plus className="h-3.5 w-3.5" />
                  New Location
                </Button>
              ) : null}
            </Card>
          </div>

          <AdaptiveDataView
            rows={data.locations}
            rowKey={(l) => l.id}
            maxHeightClassName="h-[calc(100vh-365px)] min-h-[240px]"
            columns={[
              {
                key: "name",
                header: "Location",
                sortValue: (l) => l.name,
                render: (l) => (
                  <div className="flex items-center gap-2">
                    <MapPin className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
                    <div>
                      <p className="font-medium">{l.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {l.code}
                      </p>
                    </div>
                  </div>
                ),
              },
              {
                key: "type",
                header: "Type",
                sortValue: (l) => l.locationType,
                render: (l) => (
                  <StatusPill label={l.locationType} tone="neutral" />
                ),
              },
              {
                key: "city",
                header: "City",
                sortValue: (l) => l.city ?? "",
                render: (l) => l.city ?? "—",
              },
              {
                key: "statutory",
                header: "Statutory Flags",
                render: (l) => (
                  <div className="flex flex-wrap gap-1">
                    {l.pfApplicable ? (
                      <StatusPill label="PF" tone="success" />
                    ) : null}
                    {l.esicApplicable ? (
                      <StatusPill label="ESIC" tone="info" />
                    ) : null}
                    {l.ptaxApplicable ? (
                      <StatusPill label="PTax" tone="neutral" />
                    ) : null}
                  </div>
                ),
              },
            ]}
            renderMobileCard={(l) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-sm truncate">{l.name}</p>
                  <StatusPill label={l.locationType} tone="neutral" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {l.code} · {l.city ?? "City not set"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* TAB 2: Departments */}
      {data && tab === "departments" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Departments ({data.departments.length})
            </h3>
            {canManage ? (
              <Button size="sm" onClick={() => openSheet("department")}>
                <Plus className="h-4 w-4" />
                New Department
              </Button>
            ) : null}
          </div>

          <AdaptiveDataView
            rows={data.departments}
            rowKey={(d) => d.id}
            maxHeightClassName="h-[calc(100vh-310px)] min-h-[240px]"
            columns={[
              {
                key: "name",
                header: "Department",
                sortValue: (d) => d.name,
                render: (d) => (
                  <div className="flex items-center gap-2">
                    <Building2 className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
                    <div>
                      <p className="font-medium">{d.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {d.code}
                      </p>
                    </div>
                  </div>
                ),
              },
              {
                key: "type",
                header: "Unit Type",
                sortValue: (d) => d.departmentType,
                render: (d) => (
                  <StatusPill label={d.departmentType} tone="neutral" />
                ),
              },
              {
                key: "costCentre",
                header: "Cost Centre",
                sortValue: (d) => d.costCentreCode ?? "",
                render: (d) => d.costCentreCode ?? "—",
              },
              {
                key: "status",
                header: "Status",
                sortValue: (d) => d.isActive,
                render: (d) => (
                  <StatusPill
                    label={d.isActive ? "Active" : "Inactive"}
                    tone={d.isActive ? "success" : "danger"}
                  />
                ),
              },
            ]}
            renderMobileCard={(d) => (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-sm">{d.name}</p>
                  <StatusPill label={d.code} tone="info" />
                </div>
                <p className="text-xs text-[var(--text-secondary)]">
                  {d.departmentType} · CC: {d.costCentreCode ?? "—"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* TAB 3: Bands, Grades & Designations */}
      {data && tab === "structure" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Bands ({data.bands.length})
                </h3>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openSheet("band")}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Band
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {data.bands.map((b) => (
                  <StatusPill
                    key={b.id}
                    label={`${b.code} · ${b.name} (L${b.level})`}
                    tone="info"
                  />
                ))}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Grades ({data.grades.length})
                </h3>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openSheet("grade")}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Grade
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {data.grades.map((g) => (
                  <StatusPill
                    key={g.id}
                    label={`${g.code} · Rank L${g.minSensitivityRank}${
                      g.isConfidentialCompDefault ? " (Exec Shield)" : ""
                    }`}
                    tone={g.isConfidentialCompDefault ? "warning" : "neutral"}
                  />
                ))}
              </div>
            </Card>
          </div>

          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Designations ({data.designations.length})
            </h3>
            {canManage ? (
              <Button size="sm" onClick={() => openSheet("designation")}>
                <Plus className="h-4 w-4" />
                New Designation
              </Button>
            ) : null}
          </div>

          <AdaptiveDataView
            rows={data.designations}
            rowKey={(d) => d.id}
            maxHeightClassName="h-[calc(100vh-420px)] min-h-[220px]"
            columns={[
              {
                key: "name",
                header: "Designation",
                sortValue: (d) => d.name,
                render: (d) => (
                  <div>
                    <p className="font-medium">{d.name}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {d.code}
                    </p>
                  </div>
                ),
              },
              {
                key: "bgv",
                header: "BGV Required",
                sortValue: (d) => d.requiresBgv,
                render: (d) => (
                  <StatusPill
                    label={d.requiresBgv ? "Mandatory" : "Standard"}
                    tone={d.requiresBgv ? "warning" : "neutral"}
                  />
                ),
              },
            ]}
            renderMobileCard={(d) => (
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="font-semibold text-sm">{d.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {d.code}
                  </p>
                </div>
                <StatusPill
                  label={d.requiresBgv ? "BGV" : "Standard"}
                  tone={d.requiresBgv ? "warning" : "neutral"}
                />
              </div>
            )}
          />
        </div>
      ) : null}

      {/* TAB 4: HR Governance */}
      {data && tab === "governance" ? (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Notice Period Policies ({data.noticePeriods.length})
                </h3>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openSheet("noticePeriod")}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Policy
                  </Button>
                ) : null}
              </div>
              <div className="divide-y divide-[var(--border-subtle)] text-xs">
                {data.noticePeriods.map((np) => (
                  <div
                    key={np.id}
                    className="py-2 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-medium text-sm">{np.name}</p>
                      <p className="text-[var(--text-secondary)]">
                        {np.employmentType}
                      </p>
                    </div>
                    <StatusPill
                      label={`${np.noticeDays}d (Prob: ${np.probationNoticeDays}d)`}
                      tone="info"
                    />
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">
                  Resignation Reasons ({data.resignationReasons.length})
                </h3>
                {canManage ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => openSheet("resignationReason")}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Reason
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                {data.resignationReasons.map((r) => (
                  <StatusPill
                    key={r.id}
                    label={`${r.name} (${r.code})`}
                    tone={r.isVoluntary ? "neutral" : "warning"}
                  />
                ))}
              </div>
            </Card>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <Card className="p-4 space-y-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[var(--brand-primary)]" />
                Exit Clearance Departments ({data.clearanceSetups.length})
              </h3>
              <p className="text-xs text-[var(--text-secondary)]">
                Auto-spawned whenever HR approves an employee resignation.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                {data.clearanceSetups.map((c) => (
                  <StatusPill
                    key={c.id}
                    label={`${c.displayOrder}. ${c.departmentName}`}
                    tone="info"
                  />
                ))}
              </div>
            </Card>

            <Card className="p-4 space-y-2">
              <h3 className="text-sm font-semibold">Financial Years</h3>
              <div className="space-y-1.5 text-xs">
                {data.financialYears.map((fy) => (
                  <div
                    key={fy.id}
                    className="flex items-center justify-between"
                  >
                    <span className="font-medium">
                      FY {fy.label} ({fy.startDate} → {fy.endDate})
                    </span>
                    {fy.isCurrent ? (
                      <StatusPill label="Current FY" tone="success" />
                    ) : null}
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      ) : null}

      {/* TAB 5: Letter Templates */}
      {data && tab === "templates" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Dynamic Letter Templates ({data.letterTemplates.length})
            </h3>
            {canManage ? (
              <Button size="sm" onClick={() => openSheet("letterTemplate")}>
                <Plus className="h-4 w-4" />
                New Template
              </Button>
            ) : null}
          </div>

          <AdaptiveDataView
            rows={data.letterTemplates}
            rowKey={(t) => t.id}
            maxHeightClassName="h-[calc(100vh-310px)] min-h-[240px]"
            columns={[
              {
                key: "name",
                header: "Template",
                sortValue: (t) => t.name,
                render: (t) => (
                  <div className="flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[var(--text-secondary)] shrink-0" />
                    <div>
                      <p className="font-medium">{t.name}</p>
                      <p className="text-xs text-[var(--text-secondary)]">
                        {t.code}
                      </p>
                    </div>
                  </div>
                ),
              },
              {
                key: "type",
                header: "Type",
                sortValue: (t) => t.templateType,
                render: (t) => (
                  <StatusPill label={t.templateType} tone="neutral" />
                ),
              },
              {
                key: "lang",
                header: "Language",
                sortValue: (t) => t.languageCode,
                render: (t) => (
                  <StatusPill
                    label={t.languageCode === "hi" ? "Hindi (देवनागरी)" : "English"}
                    tone={t.languageCode === "hi" ? "warning" : "info"}
                  />
                ),
              },
              {
                key: "ack",
                header: "Sign-off",
                render: (t) =>
                  t.signatureRequired
                    ? "Digital Signature"
                    : t.acknowledgementRequired
                      ? "Acknowledge"
                      : "Informational",
              },
              {
                key: "actions",
                header: "Preview",
                align: "right",
                render: (t) => (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setPreviewTemplate(t)}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Preview
                  </Button>
                ),
              },
            ]}
            renderMobileCard={(t) => (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-sm">{t.name}</p>
                  <StatusPill
                    label={t.languageCode.toUpperCase()}
                    tone={t.languageCode === "hi" ? "warning" : "info"}
                  />
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-[var(--text-secondary)]">
                    {t.code} · {t.templateType}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => setPreviewTemplate(t)}
                  >
                    Preview
                  </Button>
                </div>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* TAB 6: Contractors */}
      {data && tab === "contractors" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              Off-Roll Staffing Contractors ({data.contractors.length})
            </h3>
            {canManage ? (
              <Button size="sm" onClick={() => openSheet("contractor")}>
                <Plus className="h-4 w-4" />
                New Contractor
              </Button>
            ) : null}
          </div>
          <AdaptiveDataView
            rows={data.contractors}
            rowKey={(c) => c.id}
            maxHeightClassName="h-[calc(100vh-310px)] min-h-[240px]"
            columns={[
              {
                key: "name",
                header: "Contractor",
                sortValue: (c) => c.name,
                render: (c) => (
                  <div>
                    <p className="font-medium">{c.name}</p>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {c.code}
                    </p>
                  </div>
                ),
              },
              {
                key: "license",
                header: "CLRA License",
                sortValue: (c) => c.licenseNumber ?? "",
                render: (c) => c.licenseNumber ?? "—",
              },
              {
                key: "contact",
                header: "Contact",
                render: (c) =>
                  c.contactName
                    ? `${c.contactName}${c.contactPhone ? ` (${c.contactPhone})` : ""}`
                    : "—",
              },
            ]}
            renderMobileCard={(c) => (
              <div className="space-y-1">
                <p className="font-semibold text-sm">{c.name}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {c.code} · License: {c.licenseNumber ?? "—"}
                </p>
              </div>
            )}
          />
        </div>
      ) : null}

      {/* Creation Responsive Sheet */}
      <ResponsiveSheet
        open={sheet !== null}
        onClose={() => setSheet(null)}
        title={
          sheet === "location"
            ? "Create Location"
            : sheet === "region"
              ? "Create Region"
              : sheet === "department"
                ? "Create Department"
                : sheet === "band"
                  ? "Create Band"
                  : sheet === "grade"
                    ? "Create Grade"
                    : sheet === "designation"
                      ? "Create Designation"
                      : sheet === "noticePeriod"
                        ? "Create Notice Period Policy"
                        : sheet === "resignationReason"
                          ? "Create Resignation Reason"
                          : sheet === "letterTemplate"
                            ? "Create Letter Template"
                            : "Create Contractor"
        }
        description="Scoped strictly to your tenant organization and audit-logged."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          {sheet !== "noticePeriod" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Code (UPPER_SNAKE_CASE)
              </label>
              <input
                required
                placeholder="e.g. ENG_OPS"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          ) : null}

          <div>
            <label className="block text-xs font-medium mb-1">Name</label>
            <input
              required
              placeholder="Display name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>

          {sheet === "location" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">Type</label>
                  <Select
                    size="lg"
                    ariaLabel="Location Type"
                    value={locType}
                    onValueChange={setLocType}
                    options={[
                      { value: "headquarters", label: "Headquarters" },
                      { value: "branch", label: "Branch" },
                      { value: "store", label: "Store" },
                      { value: "warehouse", label: "Warehouse" },
                      { value: "site", label: "Site" },
                      { value: "remote", label: "Remote" },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">City</label>
                  <input
                    placeholder="Bengaluru"
                    value={city}
                    onChange={(e) => setCity(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Region
                  </label>
                  <Select
                    size="lg"
                    ariaLabel="Region"
                    value={regionId}
                    onValueChange={setRegionId}
                    placeholder="Optional"
                    options={[
                      { value: "", label: "Optional (None)" },
                      ...(data?.regions.map((r) => ({
                        value: r.id,
                        label: r.name,
                      })) ?? []),
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    State
                  </label>
                  <Select
                    size="lg"
                    ariaLabel="State"
                    value={stateId}
                    onValueChange={setStateId}
                    placeholder="Optional"
                    options={[
                      { value: "", label: "Optional (None)" },
                      ...(data?.states.map((s) => ({
                        value: s.id,
                        label: s.name,
                      })) ?? []),
                    ]}
                  />
                </div>
              </div>
            </>
          ) : null}

          {sheet === "department" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Unit Type
                </label>
                <Select
                  size="lg"
                  ariaLabel="Unit Type"
                  value={deptType}
                  onValueChange={setDeptType}
                  options={[
                    { value: "headquarters", label: "Headquarters" },
                    { value: "branch", label: "Branch" },
                    { value: "store", label: "Store" },
                    { value: "warehouse", label: "Warehouse" },
                    { value: "site", label: "Site" },
                    { value: "remote", label: "Remote" },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Cost Centre Code
                </label>
                <input
                  placeholder="CC-400"
                  value={costCentre}
                  onChange={(e) => setCostCentre(e.target.value)}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            </div>
          ) : null}

          {sheet === "band" ? (
            <div>
              <label className="block text-xs font-medium mb-1">
                Hierarchy Level (1–20)
              </label>
              <input
                type="number"
                min={1}
                max={20}
                value={level}
                onChange={(e) => setLevel(Number(e.target.value))}
                className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          ) : null}

          {sheet === "grade" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Band</label>
                <Select
                  size="lg"
                  ariaLabel="Band"
                  value={bandId}
                  onValueChange={setBandId}
                  placeholder="Optional"
                  options={[
                    { value: "", label: "Optional (None)" },
                    ...(data?.bands.map((b) => ({
                      value: b.id,
                      label: b.name,
                    })) ?? []),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Min Rank (0–8)
                </label>
                <input
                  type="number"
                  min={0}
                  max={8}
                  value={minRank}
                  onChange={(e) => setMinRank(Number(e.target.value))}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            </div>
          ) : null}

          {sheet === "designation" ? (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">
                  Department
                </label>
                <Select
                  size="lg"
                  ariaLabel="Department"
                  value={departmentId}
                  onValueChange={setDepartmentId}
                  placeholder="Any"
                  options={[
                    { value: "", label: "Any Department" },
                    ...(data?.departments.map((d) => ({
                      value: d.id,
                      label: d.name,
                    })) ?? []),
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">Band</label>
                <Select
                  size="lg"
                  ariaLabel="Band"
                  value={bandId}
                  onValueChange={setBandId}
                  placeholder="Any"
                  options={[
                    { value: "", label: "Any Band" },
                    ...(data?.bands.map((b) => ({
                      value: b.id,
                      label: b.name,
                    })) ?? []),
                  ]}
                />
              </div>
            </div>
          ) : null}

          {sheet === "noticePeriod" ? (
            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-medium mb-1">Type</label>
                <Select
                  size="lg"
                  ariaLabel="Employment Type"
                  value={empType}
                  onValueChange={setEmpType}
                  options={[
                    { value: "full_time", label: "Full Time" },
                    { value: "probation", label: "Probation" },
                    { value: "contract", label: "Contract" },
                    { value: "intern", label: "Intern" },
                  ]}
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Notice Days
                </label>
                <input
                  type="number"
                  min={0}
                  max={180}
                  value={noticeDays}
                  onChange={(e) => setNoticeDays(Number(e.target.value))}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Probation Days
                </label>
                <input
                  type="number"
                  min={0}
                  max={90}
                  value={probationNoticeDays}
                  onChange={(e) =>
                    setProbationNoticeDays(Number(e.target.value))
                  }
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
            </div>
          ) : null}

          {sheet === "letterTemplate" ? (
            <>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Letter Type
                  </label>
                  <Select
                    size="lg"
                    ariaLabel="Letter Type"
                    value={templateType}
                    onValueChange={setTemplateType}
                    options={[
                      { value: "appointment", label: "Appointment" },
                      { value: "confirmation", label: "Confirmation" },
                      { value: "promotion", label: "Promotion" },
                      { value: "transfer", label: "Transfer" },
                      { value: "relieving", label: "Relieving" },
                      { value: "absconding", label: "Absconding" },
                      { value: "warning", label: "Warning" },
                      { value: "custom", label: "Custom" },
                    ]}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Language
                  </label>
                  <Select
                    size="lg"
                    ariaLabel="Language"
                    value={languageCode}
                    onValueChange={(v) => setLanguageCode(v as "en" | "hi")}
                    options={[
                      { value: "en", label: "English (en)" },
                      { value: "hi", label: "Hindi / Devanagari (hi)" },
                    ]}
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Subject
                </label>
                <input
                  placeholder="Letter subject line"
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  HTML Body (supports &#123;&#123;employeeName&#125;&#125;,
                  &#123;&#123;organizationName&#125;&#125;,
                  &#123;&#123;effectiveDate&#125;&#125;)
                </label>
                <textarea
                  required
                  rows={5}
                  value={bodyHtml}
                  onChange={(e) => setBodyHtml(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-xs font-mono"
                />
              </div>
            </>
          ) : null}

          {sheet === "contractor" ? (
            <>
              <div>
                <label className="block text-xs font-medium mb-1">
                  CLRA License Number
                </label>
                <input
                  placeholder="CLRA/2026/001"
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Contact Name
                  </label>
                  <input
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Contact Phone
                  </label>
                  <input
                    value={contactPhone}
                    onChange={(e) => setContactPhone(e.target.value)}
                    className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                  />
                </div>
              </div>
            </>
          ) : null}

          {errMsg ? (
            <p className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-xs text-rose-600">
              {errMsg}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setSheet(null)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              {createMutation.isPending ? "Saving..." : "Save Master"}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>

      {/* Template HTML Preview Sheet */}
      <ResponsiveSheet
        open={previewTemplate !== null}
        onClose={() => setPreviewTemplate(null)}
        title={previewTemplate?.name ?? "Template Preview"}
        description={
          previewTemplate
            ? `${previewTemplate.code} · ${previewTemplate.languageCode.toUpperCase()} · ${previewTemplate.templateType}`
            : undefined
        }
      >
        {previewTemplate ? (
          <div className="space-y-3">
            {previewTemplate.subject ? (
              <p className="text-xs font-semibold text-[var(--text-secondary)]">
                Subject: {previewTemplate.subject}
              </p>
            ) : null}
            <div
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-sm prose prose-sm max-w-none"
              dangerouslySetInnerHTML={{ __html: previewTemplate.bodyHtml }}
            />
          </div>
        ) : null}
      </ResponsiveSheet>
    </div>
  );
}
