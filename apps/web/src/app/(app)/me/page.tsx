"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, FileSignature, Save, UserCircle, UserMinus } from "lucide-react";
import { Button, Card, ResponsiveSheet, Select, StatusPill } from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

interface MyProfileResponse {
  employee: {
    id: string;
    employeeCode: string;
    fullName: string;
    workEmail: string;
    personalEmail: string | null;
    mobileNumber: string | null;
    employeeStatus: string;
    joiningDate: string;
    noticePeriodDays: number;
    emergencyContactName: string | null;
    emergencyContactRelation: string | null;
    emergencyContactNumber: string | null;
    locationName: string | null;
    departmentName: string | null;
    designationName: string | null;
  };
  pii: {
    aadhaarMasked: string | null;
    panMasked: string | null;
    bankAccountMasked: string | null;
    bankName: string | null;
    bankIfsc: string | null;
  } | null;
  letters: Array<{
    id: string;
    letterRefNo: string | null;
    letterType: string;
    title: string;
    renderedHtml: string;
    acknowledgementRequired: boolean;
    signatureRequired: boolean;
    status: string;
    acknowledgedAt: string | null;
    signatureText: string | null;
  }>;
  resignations: Array<{
    id: string;
    submissionDate: string;
    requestedRelievingDate: string;
    lastWorkingDay: string;
    shortfallDays: number;
    status: string;
    isWithdrawn: boolean;
  }>;
}

export default function EmployeeSelfServicePage() {
  const qc = useQueryClient();
  const [hydrated, setHydrated] = React.useState(false);
  const [personalEmail, setPersonalEmail] = React.useState("");
  const [mobileNumber, setMobileNumber] = React.useState("");
  const [emgName, setEmgName] = React.useState("");
  const [emgRel, setEmgRel] = React.useState("");
  const [emgPhone, setEmgPhone] = React.useState("");
  const [profileMsg, setProfileMsg] = React.useState<string | null>(null);
  const [profileErr, setProfileErr] = React.useState<string | null>(null);

  // Letter sign-off sheet
  const [activeLetter, setActiveLetter] = React.useState<
    MyProfileResponse["letters"][number] | null
  >(null);
  const [signatureText, setSignatureText] = React.useState("");
  const [letterErr, setLetterErr] = React.useState<string | null>(null);

  // Resignation submit sheet
  const [resigOpen, setResigOpen] = React.useState(false);
  const [reasonId, setReasonId] = React.useState("");
  const [relievingDate, setRelievingDate] = React.useState("2026-06-30");
  const [resigComment, setResigComment] = React.useState("");
  const [resigErr, setResigErr] = React.useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ["hr", "employees", "me"],
    queryFn: () => apiFetch<MyProfileResponse>("/api/v1/hr/employees/me"),
  });

  const mastersQuery = useQuery({
    queryKey: ["masters", "overview"],
    queryFn: () =>
      apiFetch<{
        resignationReasons: Array<{ id: string; code: string; name: string }>;
      }>("/api/v1/masters/overview"),
  });

  React.useEffect(() => {
    if (profileQuery.data?.employee && !hydrated) {
      const e = profileQuery.data.employee;
      setPersonalEmail(e.personalEmail ?? "");
      setMobileNumber(e.mobileNumber ?? "");
      setEmgName(e.emergencyContactName ?? "");
      setEmgRel(e.emergencyContactRelation ?? "");
      setEmgPhone(e.emergencyContactNumber ?? "");
      setHydrated(true);
    }
  }, [profileQuery.data, hydrated]);

  const saveProfileMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/hr/employees/me", {
        method: "PATCH",
        body: JSON.stringify({
          personalEmail: personalEmail.trim(),
          mobileNumber: mobileNumber.trim() || undefined,
          emergencyContactName: emgName.trim() || undefined,
          emergencyContactRelation: emgRel.trim() || undefined,
          emergencyContactNumber: emgPhone.trim() || undefined,
        }),
      }),
    onSuccess: () => {
      setProfileErr(null);
      setProfileMsg("Contact & emergency details saved.");
      void qc.invalidateQueries({ queryKey: ["hr", "employees", "me"] });
    },
    onError: (err) => {
      setProfileMsg(null);
      setProfileErr(
        err instanceof ApiRequestError ? err.message : "Failed to save profile"
      );
    },
  });

  const ackMutation = useMutation({
    mutationFn: (letterId: string) =>
      apiFetch(`/api/v1/hr/letters/${letterId}/acknowledge`, {
        method: "POST",
        body: JSON.stringify({
          ...(signatureText.trim()
            ? { signatureText: signatureText.trim() }
            : {}),
        }),
      }),
    onSuccess: () => {
      setActiveLetter(null);
      setSignatureText("");
      setLetterErr(null);
      void qc.invalidateQueries({ queryKey: ["hr", "employees", "me"] });
    },
    onError: (err) => {
      setLetterErr(
        err instanceof ApiRequestError ? err.message : "Acknowledgement failed"
      );
    },
  });

  const resignMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/hr/resignations", {
        method: "POST",
        body: JSON.stringify({
          reasonId: reasonId || null,
          requestedRelievingDate: relievingDate,
          comments: resigComment.trim() || undefined,
        }),
      }),
    onSuccess: () => {
      setResigOpen(false);
      setResigComment("");
      setResigErr(null);
      void qc.invalidateQueries({ queryKey: ["hr", "employees", "me"] });
    },
    onError: (err) => {
      setResigErr(
        err instanceof ApiRequestError
          ? err.message
          : "Could not submit resignation"
      );
    },
  });

  const withdrawMutation = useMutation({
    mutationFn: (resigId: string) =>
      apiFetch(`/api/v1/hr/resignations/${resigId}/withdraw`, {
        method: "POST",
        body: JSON.stringify({ reason: "Withdrawing resignation request" }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["hr", "employees", "me"] });
    },
  });

  if (profileQuery.isLoading || !profileQuery.data) {
    return (
      <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
        Loading your self-service profile...
      </Card>
    );
  }

  const { employee: emp, pii, letters, resignations } = profileQuery.data;
  const activeResignation = resignations.find(
    (r) => !r.isWithdrawn && r.status !== "hr_rejected" && r.status !== "manager_rejected"
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-5">
      {/* Header Banner */}
      <Card className="shrink-0 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <UserCircle className="h-10 w-10 text-[var(--brand-primary)] shrink-0" />
          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-semibold truncate">
              {emp.fullName}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {emp.employeeCode} · {emp.designationName ?? "Employee"} ·{" "}
              {emp.locationName ?? "—"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill label={emp.employeeStatus} tone="success" />
          <StatusPill label={`Notice: ${emp.noticePeriodDays}d`} tone="info" />
        </div>
      </Card>

      {/* Scrollable Self-Service Sections */}
      <div className="flex-1 min-h-0 md:overflow-y-auto space-y-5 pr-0.5">
      {/* Issued HR Letters (Digital Sign-Off) */}
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold flex items-center gap-1.5">
            <FileSignature className="h-4 w-4 text-[var(--brand-primary)]" />
            My HR Letters ({letters.length})
          </h3>
        </div>

        {letters.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">
            No HR letters have been issued to you yet.
          </p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {letters.map((l) => (
              <div
                key={l.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
              >
                <div className="min-w-0">
                  <p className="font-medium text-sm truncate">{l.title}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {l.letterRefNo ?? "—"} · {l.letterType}
                    {l.signatureText ? ` · Signed by ${l.signatureText}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <StatusPill
                    label={l.status}
                    tone={l.status === "acknowledged" ? "success" : "warning"}
                  />
                  <Button
                    size="sm"
                    variant={l.status === "acknowledged" ? "secondary" : "primary"}
                    onClick={() => {
                      setLetterErr(null);
                      setSignatureText(emp.fullName);
                      setActiveLetter(l);
                    }}
                  >
                    {l.status === "acknowledged" ? "View" : "Review & Sign"}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Self-Service Personal Contact & Emergency Edit */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card className="p-4 sm:p-5 space-y-4">
          <h3 className="text-sm font-semibold">
            Update Contact &amp; Emergency Details
          </h3>
          {hydrated ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                saveProfileMutation.mutate();
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-medium mb-1">
                  Personal Email
                </label>
                <input
                  type="email"
                  value={personalEmail}
                  onChange={(e) => setPersonalEmail(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Mobile Number
                </label>
                <input
                  value={mobileNumber}
                  onChange={(e) => setMobileNumber(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm tabular-nums"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Emergency Contact Name
                  </label>
                  <input
                    value={emgName}
                    onChange={(e) => setEmgName(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Relation
                  </label>
                  <input
                    value={emgRel}
                    onChange={(e) => setEmgRel(e.target.value)}
                    className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium mb-1">
                  Emergency Phone
                </label>
                <input
                  value={emgPhone}
                  onChange={(e) => setEmgPhone(e.target.value)}
                  className="w-full h-10 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm tabular-nums"
                />
              </div>

              {profileMsg ? (
                <p className="text-xs text-emerald-600">{profileMsg}</p>
              ) : null}
              {profileErr ? (
                <p className="text-xs text-rose-600">{profileErr}</p>
              ) : null}

              <Button type="submit" disabled={saveProfileMutation.isPending}>
                <Save className="h-4 w-4" />
                {saveProfileMutation.isPending ? "Saving..." : "Save Details"}
              </Button>
            </form>
          ) : null}
        </Card>

        {/* Masked Statutory IDs + Resignation Self-Service */}
        <div className="space-y-4">
          <Card className="p-4 sm:p-5 space-y-2.5 text-xs">
            <h3 className="text-sm font-semibold">
              My Statutory &amp; Bank Summary (Masked)
            </h3>
            <dl className="grid grid-cols-2 gap-y-2">
              <dt className="text-[var(--text-secondary)]">Aadhaar</dt>
              <dd className="font-mono">{pii?.aadhaarMasked ?? "Not on file"}</dd>
              <dt className="text-[var(--text-secondary)]">PAN</dt>
              <dd className="font-mono">{pii?.panMasked ?? "Not on file"}</dd>
              <dt className="text-[var(--text-secondary)]">Bank Account</dt>
              <dd className="font-mono">
                {pii?.bankAccountMasked ?? "Not on file"}
              </dd>
              <dt className="text-[var(--text-secondary)]">IFSC</dt>
              <dd className="font-mono">{pii?.bankIfsc ?? "—"}</dd>
            </dl>
          </Card>

          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold flex items-center gap-1.5">
                <UserMinus className="h-4 w-4" />
                Resignation Self-Service
              </h3>
              {!activeResignation && emp.employeeStatus !== "exited" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setResigErr(null);
                    setResigOpen(true);
                  }}
                >
                  Submit Resignation
                </Button>
              ) : null}
            </div>

            {activeResignation ? (
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold">Active Resignation</span>
                  <StatusPill label={activeResignation.status} tone="warning" />
                </div>
                <p>
                  Requested LWD: {activeResignation.requestedRelievingDate} ·
                  Shortfall: {activeResignation.shortfallDays}d
                </p>
                {activeResignation.status !== "hr_approved" ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      withdrawMutation.mutate(activeResignation.id)
                    }
                    disabled={withdrawMutation.isPending}
                  >
                    Withdraw Resignation
                  </Button>
                ) : null}
              </div>
            ) : (
              <p className="text-xs text-[var(--text-secondary)]">
                No active resignation request.
              </p>
            )}
          </Card>
        </div>
      </div>
      </div>

      {/* Letter View & Digital Signature Sheet */}
      <ResponsiveSheet
        open={activeLetter !== null}
        onClose={() => setActiveLetter(null)}
        title={activeLetter?.title ?? "HR Letter"}
        description={activeLetter?.letterRefNo ?? undefined}
      >
        {activeLetter ? (
          <div className="space-y-4">
            <div
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-4 text-sm prose prose-sm max-w-none"
              dangerouslySetInnerHTML={{ __html: activeLetter.renderedHtml }}
            />

            {activeLetter.status !== "acknowledged" &&
            activeLetter.acknowledgementRequired ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  ackMutation.mutate(activeLetter.id);
                }}
                className="space-y-3 pt-3 border-t border-[var(--border-subtle)]"
              >
                {activeLetter.signatureRequired ? (
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Type Your Full Legal Name to Digitally Sign *
                    </label>
                    <input
                      required
                      minLength={2}
                      value={signatureText}
                      onChange={(e) => setSignatureText(e.target.value)}
                      className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
                    />
                  </div>
                ) : null}

                {letterErr ? (
                  <p className="text-xs text-rose-600">{letterErr}</p>
                ) : null}

                <Button
                  type="submit"
                  className="w-full"
                  disabled={ackMutation.isPending}
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {ackMutation.isPending
                    ? "Signing..."
                    : "Acknowledge & Digitally Sign Letter"}
                </Button>
              </form>
            ) : (
              <div className="rounded-lg bg-emerald-500/10 border border-emerald-500/30 p-3 text-xs text-emerald-700 dark:text-emerald-300">
                Acknowledged{" "}
                {activeLetter.signatureText
                  ? `by ${activeLetter.signatureText}`
                  : ""}
                {activeLetter.acknowledgedAt
                  ? ` on ${new Date(activeLetter.acknowledgedAt).toLocaleString()}`
                  : ""}
              </div>
            )}
          </div>
        ) : null}
      </ResponsiveSheet>

      {/* Submit Resignation Sheet */}
      <ResponsiveSheet
        open={resigOpen}
        onClose={() => setResigOpen(false)}
        title="Submit Resignation"
        description={`Your notice period is ${emp.noticePeriodDays} days. Any shortfall is computed automatically.`}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            resignMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">
              Resignation Reason
            </label>
            <Select
              size="lg"
              ariaLabel="Resignation Reason"
              value={reasonId}
              onValueChange={setReasonId}
              placeholder="Select reason"
              options={[
                { value: "", label: "Optional (None)" },
                ...(mastersQuery.data?.resignationReasons.map((r) => ({
                  value: r.id,
                  label: r.name,
                })) ?? []),
              ]}
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Requested Last Working Day *
            </label>
            <input
              required
              type="date"
              value={relievingDate}
              onChange={(e) => setRelievingDate(e.target.value)}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">Comments</label>
            <textarea
              rows={3}
              value={resigComment}
              onChange={(e) => setResigComment(e.target.value)}
              className="w-full rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] p-3 text-sm"
            />
          </div>
          {resigErr ? (
            <p className="text-xs text-rose-600">{resigErr}</p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setResigOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={resignMutation.isPending}>
              {resignMutation.isPending ? "Submitting..." : "Submit Resignation"}
            </Button>
          </div>
        </form>
      </ResponsiveSheet>
    </div>
  );
}
