"use client";

import * as React from "react";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { GitBranch, Users } from "lucide-react";
import type { AuthenticatedUserDto } from "@hrms/contracts";
import { Button, Card, StatusPill } from "@hrms/ui";
import { apiFetch } from "@/lib/api-client";

interface OrgChartNode {
  id: string;
  employeeCode: string;
  fullName: string;
  reportingManagerId: string | null;
  orgPath: string;
  depth: number;
  designationName: string | null;
  departmentName: string | null;
  locationName: string | null;
  sensitivityRank: number;
  isLeadership: boolean;
  employeeStatus: string;
}

export default function OrgChartPage() {
  const meQuery = useQuery({
    queryKey: ["auth", "me"],
    queryFn: () => apiFetch<{ user: AuthenticatedUserDto }>("/api/v1/auth/me"),
  });

  const canReadOrg = Boolean(
    meQuery.data?.user &&
      (meQuery.data.user.maxRank >= 7 ||
        meQuery.data.user.permissions.includes("hr.employees:read"))
  );

  const [scope, setScope] = React.useState<"org" | "self">("org");
  const effectiveScope = canReadOrg ? scope : "self";

  const chartQuery = useQuery({
    queryKey: ["hr", "org-chart", effectiveScope],
    queryFn: () =>
      apiFetch<{ scope: "org" | "self"; nodes: OrgChartNode[] }>(
        `/api/v1/hr/org-chart?scope=${effectiveScope}`
      ),
    enabled: Boolean(meQuery.data?.user),
  });

  const nodes = chartQuery.data?.nodes ?? [];
  const minDepth = nodes.reduce(
    (acc, n) => Math.min(acc, n.depth),
    nodes[0]?.depth ?? 0
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col gap-4">
      <div className="shrink-0 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-[var(--brand-primary)]" />
            Interactive Organization Hierarchy
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Powered by PostgreSQL <code>ltree</code> materialized org paths.
            Strictly exposes reporting metadata — zero PII or compensation data.
          </p>
        </div>

        {canReadOrg ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant={scope === "org" ? "primary" : "secondary"}
              onClick={() => setScope("org")}
            >
              Scoped Org Tree
            </Button>
            <Button
              size="sm"
              variant={scope === "self" ? "primary" : "secondary"}
              onClick={() => setScope("self")}
            >
              My Subtree
            </Button>
          </div>
        ) : null}
      </div>

      {chartQuery.isLoading ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          Building reporting hierarchy...
        </Card>
      ) : nodes.length === 0 ? (
        <Card className="p-8 text-center text-sm text-[var(--text-secondary)]">
          No nodes visible in your reporting scope.
        </Card>
      ) : (
        <div className="flex-1 min-h-0 md:overflow-y-auto space-y-2.5 pr-1">
          {nodes.map((node) => {
            const relDepth = Math.max(0, node.depth - minDepth);
            const indentPx = Math.min(relDepth, 4) * 20;
            return (
              <div
                key={node.id}
                style={{ marginLeft: `${indentPx}px` }}
                className="relative"
              >
                <Card className="p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                  <div className="flex items-start sm:items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-full bg-[var(--brand-primary)]/15 text-[var(--brand-primary)] flex items-center justify-center text-xs font-bold shrink-0">
                      {node.fullName
                        .split(" ")
                        .slice(0, 2)
                        .map((s) => s[0])
                        .join("")
                        .toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {canReadOrg ? (
                          <Link
                            href={`/hr/employees/${node.id}`}
                            className="font-semibold text-sm text-[var(--text-primary)] hover:underline truncate"
                          >
                            {node.fullName}
                          </Link>
                        ) : (
                          <span className="font-semibold text-sm text-[var(--text-primary)] truncate">
                            {node.fullName}
                          </span>
                        )}
                        <span className="text-xs text-[var(--text-secondary)] tabular-nums">
                          {node.employeeCode}
                        </span>
                        {node.isLeadership ? (
                          <StatusPill label="Leadership" tone="warning" />
                        ) : null}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] truncate">
                        {[
                          node.designationName ?? "Staff",
                          node.departmentName,
                          node.locationName,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <StatusPill label={`L${node.sensitivityRank}`} tone="info" />
                    <StatusPill
                      label={node.employeeStatus}
                      tone={
                        node.employeeStatus === "active"
                          ? "success"
                          : node.employeeStatus === "exited"
                            ? "danger"
                            : "warning"
                      }
                    />
                  </div>
                </Card>
              </div>
            );
          })}

          <div className="pt-2 flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <Users className="h-3.5 w-3.5" />
            <span>Showing {nodes.length} nodes in active tree view.</span>
          </div>
        </div>
      )}
    </div>
  );
}
