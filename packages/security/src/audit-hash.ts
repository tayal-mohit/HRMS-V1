import crypto from "node:crypto";

export const AUDIT_GENESIS_HASH = "0".repeat(64);

export interface AuditHashInput {
  prevRowHash: string;
  organizationId: string;
  occurredAtIso: string;
  actorUserId: string | null;
  impersonatedUserId: string | null;
  action: string;
  resourceType: string;
  resourceId: string | null;
  httpStatus: number;
  diffJson: unknown;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => stableStringify(v)).join(",")}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

export function computeAuditRowHash(input: AuditHashInput): string {
  const payload = [
    input.prevRowHash,
    input.organizationId,
    input.occurredAtIso,
    input.actorUserId ?? "",
    input.impersonatedUserId ?? "",
    input.action,
    input.resourceType,
    input.resourceId ?? "",
    String(input.httpStatus),
    stableStringify(input.diffJson ?? null),
  ].join("|");

  return crypto.createHash("sha256").update(payload, "utf8").digest("hex");
}

export function verifyAuditChain(
  rows: ReadonlyArray<AuditHashInput & { rowHash: string }>
): { valid: boolean; brokenAtIndex: number | null } {
  let expectedPrev = AUDIT_GENESIS_HASH;
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i];
    if (!row) continue;
    if (row.prevRowHash !== expectedPrev) {
      return { valid: false, brokenAtIndex: i };
    }
    const recomputed = computeAuditRowHash(row);
    if (recomputed !== row.rowHash) {
      return { valid: false, brokenAtIndex: i };
    }
    expectedPrev = row.rowHash;
  }
  return { valid: true, brokenAtIndex: null };
}
