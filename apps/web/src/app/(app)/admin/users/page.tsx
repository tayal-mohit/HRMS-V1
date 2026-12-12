"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { AdaptiveDataView, StatusPill } from "@hrms/ui";
import { apiFetch } from "@/lib/api-client";

interface UserRow {
  id: string;
  email: string;
  fullName: string;
  status: string;
  mfaEnabled: boolean;
  maxRank: number;
  roles: Array<{ roleName: string; rankLevel: number }>;
  scopes: Array<{ scopeType: string }>;
}

export default function UsersAdminPage() {
  const usersQuery = useQuery({
    queryKey: ["core", "users"],
    queryFn: () => apiFetch<{ users: UserRow[] }>("/api/v1/core/users"),
  });

  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold">Users &amp; Geographic Scopes</h2>
        <p className="text-xs text-[var(--text-secondary)]">
          Scoped automatically to your tenant and role rank ceiling.
        </p>
      </div>

      <AdaptiveDataView
        rows={usersQuery.data?.users ?? []}
        rowKey={(u) => u.id}
        columns={[
          {
            key: "user",
            header: "User",
            render: (u) => (
              <div>
                <p className="font-medium">{u.fullName}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  {u.email}
                </p>
              </div>
            ),
          },
          {
            key: "rank",
            header: "Rank",
            render: (u) => <StatusPill label={`L${u.maxRank}`} tone="info" />,
          },
          {
            key: "scope",
            header: "Data Scope",
            render: (u) => u.scopes[0]?.scopeType ?? "SELF",
          },
          {
            key: "mfa",
            header: "MFA",
            render: (u) => (
              <StatusPill
                label={u.mfaEnabled ? "Enabled" : "Not Set"}
                tone={u.mfaEnabled ? "success" : "warning"}
              />
            ),
          },
          {
            key: "status",
            header: "Status",
            render: (u) => (
              <StatusPill
                label={u.status}
                tone={u.status === "active" ? "success" : "danger"}
              />
            ),
          },
        ]}
        renderMobileCard={(u) => (
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-sm truncate">{u.fullName}</p>
              <StatusPill label={`L${u.maxRank}`} tone="info" />
            </div>
            <p className="text-xs text-[var(--text-secondary)] truncate">
              {u.email}
            </p>
            <div className="flex items-center gap-2">
              <StatusPill
                label={u.scopes[0]?.scopeType ?? "SELF"}
                tone="neutral"
              />
              <StatusPill
                label={u.mfaEnabled ? "MFA On" : "MFA Off"}
                tone={u.mfaEnabled ? "success" : "warning"}
              />
            </div>
          </div>
        )}
      />
    </div>
  );
}
