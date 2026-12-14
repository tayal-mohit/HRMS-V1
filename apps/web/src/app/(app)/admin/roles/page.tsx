"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import {
  AdaptiveDataView,
  Button,
  ResponsiveSheet,
  StatusPill,
} from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

interface RoleRow {
  id: string;
  code: string;
  name: string;
  rankLevel: number;
  canViewConfidentialComp: boolean;
  isSystem: boolean;
  permissions: string[];
}

export default function RolesAdminPage() {
  const qc = useQueryClient();
  const [open, setOpen] = React.useState(false);
  const [code, setCode] = React.useState("");
  const [name, setName] = React.useState("");
  const [rankLevel, setRankLevel] = React.useState(2);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);

  const rolesQuery = useQuery({
    queryKey: ["core", "roles"],
    queryFn: () => apiFetch<{ roles: RoleRow[] }>("/api/v1/core/roles"),
  });

  const createMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/core/roles", {
        method: "POST",
        body: JSON.stringify({
          code: code.toUpperCase(),
          name,
          rankLevel: Number(rankLevel),
          permissionCodes: ["self.profile:read", "core.org:read"],
        }),
      }),
    onSuccess: () => {
      setOpen(false);
      setCode("");
      setName("");
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ["core", "roles"] });
    },
    onError: (err) => {
      setErrMsg(
        err instanceof ApiRequestError ? err.message : "Failed to create role"
      );
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">
            9-Tier Role Rank Hierarchy (L0–L8)
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Lower-rank actors can never view, modify, or assign roles at or
            above their own tier.
          </p>
        </div>
        <Button
          onClick={() => {
            setErrMsg(null);
            setOpen(true);
          }}
        >
          <Plus className="h-4 w-4" />
          New Role
        </Button>
      </div>

      <AdaptiveDataView
        rows={rolesQuery.data?.roles ?? []}
        rowKey={(r) => r.id}
        initialPageSize={25}
        maxHeightClassName="max-h-[calc(100vh-260px)] min-h-[260px]"
        columns={[
          {
            key: "rank",
            header: "Rank",
            sortValue: (r) => r.rankLevel,
            render: (r) => <StatusPill label={`L${r.rankLevel}`} tone="info" />,
          },
          {
            key: "name",
            header: "Role",
            sortValue: (r) => r.name,
            render: (r) => (
              <div>
                <p className="font-medium">{r.name}</p>
                <p className="text-xs text-[var(--text-secondary)]">{r.code}</p>
              </div>
            ),
          },
          {
            key: "perms",
            header: "Permissions",
            align: "right",
            sortValue: (r) => r.permissions.length,
            render: (r) => r.permissions.length,
          },
          {
            key: "exec",
            header: "Exec Comp",
            sortValue: (r) => r.canViewConfidentialComp,
            render: (r) => (
              <StatusPill
                label={r.canViewConfidentialComp ? "Allowed" : "Shielded"}
                tone={r.canViewConfidentialComp ? "warning" : "success"}
              />
            ),
          },
          {
            key: "type",
            header: "Type",
            sortValue: (r) => (r.isSystem ? "System" : "Custom"),
            render: (r) => (
              <StatusPill
                label={r.isSystem ? "System" : "Custom"}
                tone="neutral"
              />
            ),
          },
        ]}
        renderMobileCard={(r) => (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="font-semibold text-sm">{r.name}</p>
              <StatusPill label={`L${r.rankLevel}`} tone="info" />
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              {r.code} · {r.permissions.length} permissions
            </p>
          </div>
        )}
      />

      <ResponsiveSheet
        open={open}
        onClose={() => setOpen(false)}
        title="Create Custom Role"
        description="Rank ceiling is strictly validated server-side against your own role rank."
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">
              Role Code (UPPER_SNAKE_CASE)
            </label>
            <input
              required
              placeholder="AREA_HR"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Display Name
            </label>
            <input
              required
              placeholder="Area HR Coordinator"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-medium mb-1">
              Rank Tier (0–8)
            </label>
            <input
              type="number"
              min={0}
              max={8}
              value={rankLevel}
              onChange={(e) => setRankLevel(Number(e.target.value))}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm tabular-nums"
            />
          </div>
          {errMsg ? (
            <p className="text-xs text-rose-600">{errMsg}</p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <Button
              type="button"
              variant="secondary"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={createMutation.isPending}>
              Create Role
            </Button>
          </div>
        </form>
      </ResponsiveSheet>
    </div>
  );
}
