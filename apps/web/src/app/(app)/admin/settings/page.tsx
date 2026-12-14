"use client";

import * as React from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Card, StatusPill } from "@hrms/ui";
import { ApiRequestError, apiFetch } from "@/lib/api-client";

interface OrgSettings {
  id: string;
  name: string;
  legalName: string;
  brandTheme: {
    primaryHex: string;
    accentHex: string;
    darkModeDefault: boolean;
  };
  hierarchyLabels: {
    region: string;
    area: string;
    cluster: string;
    location: string;
  };
  policySettings: {
    idleTimeoutMins: number;
    salaryApprovalRequired: boolean;
    applicantSignatureRequired: boolean;
    salaryDecimalPlaces: number;
    faceMatchThreshold: number;
    livenessTtlMs: number;
    defaultNoticePeriodDays: number;
    reapplyRestrictionMonths: number;
  };
}

export default function TenantSettingsPage() {
  const qc = useQueryClient();
  const orgQuery = useQuery({
    queryKey: ["core", "organization"],
    queryFn: () => apiFetch<OrgSettings>("/api/v1/core/organization"),
  });

  const [name, setName] = React.useState("");
  const [primaryHex, setPrimaryHex] = React.useState("#2563EB");
  const [locationLabel, setLocationLabel] = React.useState("Location");
  const [saved, setSaved] = React.useState(false);
  const [errMsg, setErrMsg] = React.useState<string | null>(null);
  const [hydrated, setHydrated] = React.useState(false);

  React.useEffect(() => {
    if (orgQuery.data && !hydrated) {
      setName(orgQuery.data.name);
      setPrimaryHex(orgQuery.data.brandTheme.primaryHex);
      setLocationLabel(orgQuery.data.hierarchyLabels.location);
      setHydrated(true);
    }
  }, [orgQuery.data, hydrated]);

  const updateMutation = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/core/organization", {
        method: "PATCH",
        body: JSON.stringify({
          name,
          brandTheme: {
            primaryHex,
            accentHex: orgQuery.data?.brandTheme.accentHex ?? "#0F172A",
            darkModeDefault: orgQuery.data?.brandTheme.darkModeDefault ?? false,
          },
          hierarchyLabels: {
            region: orgQuery.data?.hierarchyLabels.region ?? "Region",
            area: orgQuery.data?.hierarchyLabels.area ?? "Area",
            cluster: orgQuery.data?.hierarchyLabels.cluster ?? "Cluster",
            location: locationLabel,
          },
        }),
      }),
    onSuccess: () => {
      document.documentElement.style.setProperty("--brand-primary", primaryHex);
      setSaved(true);
      setErrMsg(null);
      void qc.invalidateQueries({ queryKey: ["core", "organization"] });
      void qc.invalidateQueries({ queryKey: ["auth", "me"] });
    },
    onError: (err) => {
      setErrMsg(
        err instanceof ApiRequestError ? err.message : "Failed to save settings"
      );
    },
  });

  if (!hydrated) {
    return (
      <div className="max-w-2xl rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 text-sm text-[var(--text-secondary)]">
        Loading organization settings...
      </div>
    );
  }

  return (
    <div className="flex-1 min-h-0 md:overflow-y-auto pr-0.5">
      <div className="max-w-2xl space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-semibold">
            White-Label Tenant Configuration
          </h2>
          <p className="text-xs text-[var(--text-secondary)]">
            Customize brand identity and organizational hierarchy labels for
            this tenant without code deploys.
          </p>
        </div>
        {saved ? <StatusPill label="Saved" tone="success" /> : null}
      </div>

      <Card className="p-6">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setSaved(false);
            updateMutation.mutate();
          }}
          className="space-y-4"
        >
          <div>
            <label className="block text-xs font-medium mb-1">
              Organization Display Name
            </label>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">
                Primary Brand Color
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  value={primaryHex}
                  onChange={(e) => setPrimaryHex(e.target.value)}
                  className="h-11 w-14 rounded border border-[var(--border-subtle)] cursor-pointer"
                />
                <input
                  value={primaryHex}
                  onChange={(e) => setPrimaryHex(e.target.value)}
                  className="flex-1 h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm font-mono"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium mb-1">
                Leaf Site Label (e.g., Store / Office / Plant)
              </label>
              <input
                required
                value={locationLabel}
                onChange={(e) => setLocationLabel(e.target.value)}
                className="w-full h-11 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-canvas)] px-3 text-sm"
              />
            </div>
          </div>

          {errMsg ? (
            <p role="alert" className="text-xs text-rose-600">
              {errMsg}
            </p>
          ) : null}

          <div className="flex justify-end pt-2">
            <Button type="submit" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? "Saving..." : "Save Tenant Settings"}
            </Button>
          </div>
        </form>
      </Card>
      </div>
    </div>
  );
}
