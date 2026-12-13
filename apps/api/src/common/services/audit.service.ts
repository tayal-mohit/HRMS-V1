import { Injectable } from "@nestjs/common";
import { desc, eq } from "drizzle-orm";
import { securityAuditLogs, type HrmsDb } from "@hrms/db";
import { AUDIT_GENESIS_HASH, computeAuditRowHash } from "@hrms/security";

export interface AuditEventInput {
  organizationId: string;
  actorUserId: string | null;
  impersonatedUserId?: string | null;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  httpStatus?: number;
  ipAddress?: string | null;
  reason?: string | null;
  diffJson?: unknown;
}

@Injectable()
export class AuditService {
  /**
   * Appends a tamper-evident SHA-256 hash-chained row into `security_audit_logs`
   * within the caller's active RLS PostgreSQL transaction.
   */
  async log(tx: HrmsDb, input: AuditEventInput): Promise<string> {
    const latest = await tx
      .select({
        rowHash: securityAuditLogs.rowHash,
        occurredAt: securityAuditLogs.occurredAt,
      })
      .from(securityAuditLogs)
      .where(eq(securityAuditLogs.organizationId, input.organizationId))
      .orderBy(desc(securityAuditLogs.occurredAt))
      .limit(1);

    const prevRowHash = latest[0]?.rowHash ?? AUDIT_GENESIS_HASH;
    const prevTime = latest[0]?.occurredAt?.getTime() ?? 0;
    const nowMs = Date.now();
    // Strictly monotonic timestamp guarantees deterministic SHA-256 chain ordering
    const occurredAt = new Date(nowMs <= prevTime ? prevTime + 1 : nowMs);
    const httpStatus = input.httpStatus ?? 200;

    const rowHash = computeAuditRowHash({
      prevRowHash,
      organizationId: input.organizationId,
      occurredAtIso: occurredAt.toISOString(),
      actorUserId: input.actorUserId,
      impersonatedUserId: input.impersonatedUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      httpStatus,
      diffJson: input.diffJson ?? null,
    });

    await tx.insert(securityAuditLogs).values({
      organizationId: input.organizationId,
      occurredAt,
      actorUserId: input.actorUserId,
      impersonatedUserId: input.impersonatedUserId ?? null,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      httpStatus,
      ipAddress: input.ipAddress ?? null,
      reason: input.reason ?? null,
      diffJson: (input.diffJson ?? null) as Record<string, unknown> | null,
      prevRowHash,
      rowHash,
    });

    return rowHash;
  }
}
