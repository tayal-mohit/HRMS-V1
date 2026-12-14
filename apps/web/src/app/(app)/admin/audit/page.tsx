"use client";

import * as React from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { AdaptiveDataView, Button, StatusPill } from "@hrms/ui";
import { apiFetch } from "@/lib/api-client";

interface AuditRow {
  id: string;
  occurredAt: string;
  action: string;
  resourceType: string;
  httpStatus: number;
  ipAddress: string | null;
  rowHash: string;
}

export default function AuditAdminPage() {
  const [chainResult, setChainResult] = React.useState<{
    valid: boolean;
    totalRowsChecked: number;
  } | null>(null);

  const logsQuery = useQuery({
    queryKey: ["core", "audit-logs"],
    queryFn: () =>
      apiFetch<{ logs: AuditRow[] }>("/api/v1/core/audit-logs?limit=200"),
  });

  const verifyMutation = useMutation({
    mutationFn: () =>
      apiFetch<{ valid: boolean; totalRowsChecked: number }>(
        "/api/v1/core/audit-logs/verify-chain"
      ),
    onSuccess: (res) => setChainResult(res),
  });

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4">
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            Immutable Security Audit Trail
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Append-only table (UPDATE/DELETE revoked from app DB role) with
            SHA-256 hash chaining.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => verifyMutation.mutate()}
          disabled={verifyMutation.isPending}
        >
          <ShieldCheck className="h-4 w-4" />
          Verify SHA-256 Chain
        </Button>
      </div>

      {chainResult ? (
        <div className="shrink-0 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs flex items-center justify-between">
          <span>
            Integrity check:{" "}
            <strong>{chainResult.valid ? "INTACT" : "TAMPERED"}</strong> across{" "}
            {chainResult.totalRowsChecked} rows.
          </span>
          <StatusPill
            label={chainResult.valid ? "Verified" : "Broken"}
            tone={chainResult.valid ? "success" : "danger"}
          />
        </div>
      ) : null}

      <AdaptiveDataView
        rows={logsQuery.data?.logs ?? []}
        rowKey={(l) => l.id}
        initialPageSize={25}
        columns={[
          {
            key: "time",
            header: "Timestamp",
            sortValue: (l) => new Date(l.occurredAt).getTime(),
            render: (l) => new Date(l.occurredAt).toLocaleString(),
          },
          {
            key: "action",
            header: "Action",
            sortValue: (l) => l.action,
            render: (l) => l.action,
          },
          {
            key: "resource",
            header: "Resource",
            sortValue: (l) => l.resourceType,
            render: (l) => l.resourceType,
          },
          {
            key: "status",
            header: "HTTP",
            sortValue: (l) => l.httpStatus,
            render: (l) => (
              <StatusPill
                label={String(l.httpStatus)}
                tone={l.httpStatus < 400 ? "success" : "danger"}
              />
            ),
          },
          {
            key: "hash",
            header: "SHA-256",
            render: (l) => (
              <code className="text-xs text-[var(--text-secondary)]">
                {l.rowHash.slice(0, 14)}…
              </code>
            ),
          },
        ]}
        renderMobileCard={(l) => (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">{l.action}</span>
              <StatusPill
                label={String(l.httpStatus)}
                tone={l.httpStatus < 400 ? "success" : "danger"}
              />
            </div>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {new Date(l.occurredAt).toLocaleString()} · {l.rowHash.slice(0, 12)}…
            </p>
          </div>
        )}
      />
    </div>
  );
}
