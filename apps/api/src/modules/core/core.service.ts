import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import {
  APP_ERROR_CODE,
  type AssignUserRolesDto,
  type CreateRoleDto,
  type CreateUserDto,
  type NextSequenceDto,
  type PresignedUploadRequestDto,
  type UpdateOrganizationSettingsDto,
  type UpdateRolePermissionsDto,
} from "@hrms/contracts";
import {
  backgroundJobs,
  employees,
  organizations,
  payrollRunItems,
  permissions,
  rolePermissions,
  roles,
  securityAuditLogs,
  storedFiles,
  userGeoScopes,
  userRoles,
  users,
} from "@hrms/db";
import {
  PERMISSION_CATALOG,
  assertAccessAllowed,
  assertCanManageRole,
  generateOpaqueToken,
  hashPassword,
  validatePasswordStrength,
  verifyAuditChain,
} from "@hrms/security";
import type { RequestActor } from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { AuditService } from "../../common/services/audit.service.js";
import { DbService } from "../../common/services/db.service.js";
import { RedisService } from "../../common/services/redis.service.js";
import { StorageService } from "../../common/services/storage.service.js";

@Injectable()
export class CoreService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(StorageService) private readonly storage: StorageService
  ) {}

  // ---- Organization White-Label Settings ----
  async getOrganization(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select({
          id: organizations.id,
          code: organizations.code,
          name: organizations.name,
          legalName: organizations.legalName,
          baseCurrency: organizations.baseCurrency,
          defaultTimezone: organizations.defaultTimezone,
          employeeCodePrefix: organizations.employeeCodePrefix,
          brandTheme: organizations.brandTheme,
          hierarchyLabels: organizations.hierarchyLabels,
          featureFlags: organizations.featureFlags,
          policySettings: organizations.policySettings,
        })
        .from(organizations)
        .where(eq(organizations.id, actor.organizationId))
        .limit(1);
      if (!rows[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Organization not found.",
          HttpStatus.NOT_FOUND
        );
      }
      return rows[0];
    });
  }

  async updateOrganization(
    actor: RequestActor,
    dto: UpdateOrganizationSettingsDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const updated = await tx
        .update(organizations)
        .set({
          ...(dto.name ? { name: dto.name } : {}),
          ...(dto.legalName ? { legalName: dto.legalName } : {}),
          ...(dto.brandTheme ? { brandTheme: dto.brandTheme } : {}),
          ...(dto.hierarchyLabels
            ? { hierarchyLabels: dto.hierarchyLabels }
            : {}),
          ...(dto.featureFlags ? { featureFlags: dto.featureFlags } : {}),
          ...(dto.policySettings ? { policySettings: dto.policySettings } : {}),
          updatedAt: new Date(),
        })
        .where(eq(organizations.id, actor.organizationId))
        .returning({
          id: organizations.id,
          name: organizations.name,
          legalName: organizations.legalName,
          brandTheme: organizations.brandTheme,
          hierarchyLabels: organizations.hierarchyLabels,
          featureFlags: organizations.featureFlags,
          policySettings: organizations.policySettings,
        });

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "core.organization_updated",
        resourceType: "organization",
        resourceId: actor.organizationId,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return updated[0];
    });
  }

  // ---- Roles & Permissions (Rank Ceiling & Escalation Guarded) ----
  listPermissions() {
    return PERMISSION_CATALOG;
  }

  async listRoles(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const roleRows = await tx
        .select()
        .from(roles)
        .where(eq(roles.organizationId, actor.organizationId))
        .orderBy(asc(roles.rankLevel), asc(roles.name));

      const roleIds = roleRows.map((r) => r.id);
      const rpRows =
        roleIds.length > 0
          ? await tx
              .select({
                roleId: rolePermissions.roleId,
                code: permissions.code,
              })
              .from(rolePermissions)
              .innerJoin(
                permissions,
                eq(rolePermissions.permissionId, permissions.id)
              )
              .where(inArray(rolePermissions.roleId, roleIds))
          : [];

      const permsByRole = new Map<string, string[]>();
      for (const row of rpRows) {
        const list = permsByRole.get(row.roleId) ?? [];
        list.push(row.code);
        permsByRole.set(row.roleId, list);
      }

      return roleRows.map((r) => ({
        ...r,
        permissions: permsByRole.get(r.id) ?? [],
      }));
    });
  }

  async createRole(actor: RequestActor, dto: CreateRoleDto, ip?: string) {
    assertCanManageRole(actor, dto.rankLevel, dto.permissionCodes);

    return this.db.withActor(actor, async (tx) => {
      const existing = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(
          and(
            eq(roles.organizationId, actor.organizationId),
            eq(roles.code, dto.code)
          )
        )
        .limit(1);
      if (existing[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          `Role with code "${dto.code}" already exists in this organization.`,
          HttpStatus.CONFLICT
        );
      }

      const inserted = await tx
        .insert(roles)
        .values({
          organizationId: actor.organizationId,
          code: dto.code,
          name: dto.name,
          description: dto.description ?? null,
          rankLevel: dto.rankLevel,
          canViewConfidentialComp:
            actor.canViewConfidentialComp && dto.canViewConfidentialComp,
          isSystem: false,
        })
        .returning();

      const role = inserted[0];
      if (!role) throw new Error("Failed to insert role");

      if (dto.permissionCodes.length > 0) {
        const permRows = await tx
          .select({ id: permissions.id })
          .from(permissions)
          .where(inArray(permissions.code, dto.permissionCodes));

        for (const p of permRows) {
          await tx
            .insert(rolePermissions)
            .values({ roleId: role.id, permissionId: p.id })
            .onConflictDoNothing();
        }
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "core.role_created",
        resourceType: "role",
        resourceId: role.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return { ...role, permissions: dto.permissionCodes };
    });
  }

  async updateRolePermissions(
    actor: RequestActor,
    roleId: string,
    dto: UpdateRolePermissionsDto,
    ip?: string
  ) {
    const affectedUserIds: string[] = [];

    const result = await this.db.withActor(actor, async (tx) => {
      const existing = await tx
        .select()
        .from(roles)
        .where(
          and(
            eq(roles.id, roleId),
            eq(roles.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      const role = existing[0];
      if (!role) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Role not found.",
          HttpStatus.NOT_FOUND
        );
      }

      assertCanManageRole(actor, role.rankLevel, dto.permissionCodes);

      await tx
        .update(roles)
        .set({
          ...(dto.name ? { name: dto.name } : {}),
          ...(dto.description !== undefined
            ? { description: dto.description }
            : {}),
          ...(dto.canViewConfidentialComp !== undefined &&
          actor.canViewConfidentialComp
            ? { canViewConfidentialComp: dto.canViewConfidentialComp }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(roles.id, role.id));

      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, role.id));
      if (dto.permissionCodes.length > 0) {
        const permRows = await tx
          .select({ id: permissions.id })
          .from(permissions)
          .where(inArray(permissions.code, dto.permissionCodes));
        for (const p of permRows) {
          await tx
            .insert(rolePermissions)
            .values({ roleId: role.id, permissionId: p.id })
            .onConflictDoNothing();
        }
      }

      // Bump permVersion for every user assigned to this role -> instant revocation across all pods!
      const assigned = await tx
        .select({ userId: userRoles.userId })
        .from(userRoles)
        .where(eq(userRoles.roleId, role.id));
      for (const a of assigned) affectedUserIds.push(a.userId);

      if (affectedUserIds.length > 0) {
        await tx
          .update(users)
          .set({ permVersion: sql`${users.permVersion} + 1` })
          .where(inArray(users.id, affectedUserIds));
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "core.role_permissions_updated",
        resourceType: "role",
        resourceId: role.id,
        ipAddress: ip ?? null,
        diffJson: {
          permissionCount: dto.permissionCodes.length,
          affectedUsers: affectedUserIds.length,
        },
      });

      return { id: role.id, permissions: dto.permissionCodes };
    });

    for (const uid of affectedUserIds) {
      await this.redis.publishRbacInvalidation(uid);
    }
    return result;
  }

  // ---- Users & Scopes ----
  async listUsers(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const userRows = await tx
        .select({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          mobileNumber: users.mobileNumber,
          status: users.status,
          mfaEnabled: users.mfaEnabled,
          mustChangePassword: users.mustChangePassword,
          lastLoginAt: users.lastLoginAt,
          createdAt: users.createdAt,
        })
        .from(users)
        .where(eq(users.organizationId, actor.organizationId))
        .orderBy(desc(users.createdAt));

      const userIds = userRows.map((u) => u.id);
      const urRows =
        userIds.length > 0
          ? await tx
              .select({
                userId: userRoles.userId,
                roleId: roles.id,
                roleCode: roles.code,
                roleName: roles.name,
                rankLevel: roles.rankLevel,
              })
              .from(userRoles)
              .innerJoin(roles, eq(userRoles.roleId, roles.id))
              .where(inArray(userRoles.userId, userIds))
          : [];

      const scopeRows =
        userIds.length > 0
          ? await tx
              .select({
                userId: userGeoScopes.userId,
                scopeType: userGeoScopes.scopeType,
                scopeEntityId: userGeoScopes.scopeEntityId,
              })
              .from(userGeoScopes)
              .where(inArray(userGeoScopes.userId, userIds))
          : [];

      return userRows
        .map((u) => {
          const uRoles = urRows.filter((r) => r.userId === u.id);
          const maxRank = uRoles.reduce((m, r) => Math.max(m, r.rankLevel), 0);
          return {
            ...u,
            maxRank,
            roles: uRoles,
            scopes: scopeRows.filter((s) => s.userId === u.id),
          };
        })
        // Rank ceiling filter: non-admin users never enumerate equal/higher rank accounts
        .filter(
          (u) =>
            u.id === actor.userId ||
            (actor.maxRank >= 7
              ? u.maxRank <= actor.maxRank
              : u.maxRank < actor.maxRank)
        );
    });
  }

  async createUser(actor: RequestActor, dto: CreateUserDto, ip?: string) {
    const strength = validatePasswordStrength(dto.temporaryPassword);
    if (!strength.valid) {
      throw new AppHttpException(
        APP_ERROR_CODE.WEAK_PASSWORD,
        strength.reasons.join("; "),
        HttpStatus.BAD_REQUEST
      );
    }

    return this.db.withActor(actor, async (tx) => {
      const targetRoles = await tx
        .select()
        .from(roles)
        .where(
          and(
            inArray(roles.id, dto.roleIds),
            eq(roles.organizationId, actor.organizationId)
          )
        );
      if (targetRoles.length !== dto.roleIds.length) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "One or more role IDs are invalid.",
          HttpStatus.BAD_REQUEST
        );
      }

      for (const r of targetRoles) {
        assertCanManageRole(actor, r.rankLevel);
      }

      const emailLower = dto.email.toLowerCase();
      const dupUser = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, emailLower))
        .limit(1);
      if (dupUser[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          "A user account with this email already exists.",
          HttpStatus.CONFLICT
        );
      }

      const passwordHash = await hashPassword(dto.temporaryPassword);
      const inserted = await tx
        .insert(users)
        .values({
          organizationId: actor.organizationId,
          email: emailLower,
          fullName: dto.fullName,
          mobileNumber: dto.mobileNumber ?? null,
          passwordHash,
          passwordHistoryHashes: [passwordHash],
          mustChangePassword: true,
          status: "active",
        })
        .returning({
          id: users.id,
          email: users.email,
          fullName: users.fullName,
          status: users.status,
        });

      const created = inserted[0];
      if (!created) throw new Error("Failed to create user");

      for (const r of targetRoles) {
        await tx.insert(userRoles).values({
          organizationId: actor.organizationId,
          userId: created.id,
          roleId: r.id,
        });
      }

      await tx.insert(userGeoScopes).values({
        organizationId: actor.organizationId,
        userId: created.id,
        scopeType: dto.scopeType,
        scopeEntityId: dto.scopeEntityId ?? null,
      });

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "core.user_created",
        resourceType: "user",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: { email: created.email, roleIds: dto.roleIds },
      });

      return created;
    });
  }

  async assignUserRolesAndScopes(
    actor: RequestActor,
    userId: string,
    dto: AssignUserRolesDto,
    ip?: string
  ) {
    await this.db.withActor(actor, async (tx) => {
      // Prevent modifying or downgrading peer/higher-rank users (and self-modification)
      const currentTargetRoles = await tx
        .select({ rankLevel: roles.rankLevel })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.userId, userId));
      const currentTargetMaxRank = currentTargetRoles.reduce(
        (m, r) => Math.max(m, r.rankLevel),
        0
      );
      assertAccessAllowed(
        actor,
        {
          organizationId: actor.organizationId,
          sensitivityRank: currentTargetMaxRank,
        },
        { allowSelf: false }
      );

      const targetRoles = await tx
        .select()
        .from(roles)
        .where(
          and(
            inArray(roles.id, dto.roleIds),
            eq(roles.organizationId, actor.organizationId)
          )
        );
      for (const r of targetRoles) {
        assertCanManageRole(actor, r.rankLevel);
      }

      await tx.delete(userRoles).where(eq(userRoles.userId, userId));
      for (const r of targetRoles) {
        await tx.insert(userRoles).values({
          organizationId: actor.organizationId,
          userId,
          roleId: r.id,
        });
      }

      await tx.delete(userGeoScopes).where(eq(userGeoScopes.userId, userId));
      await tx.insert(userGeoScopes).values({
        organizationId: actor.organizationId,
        userId,
        scopeType: dto.scopeType,
        scopeEntityId: dto.scopeEntityId ?? null,
      });

      await tx
        .update(users)
        .set({ permVersion: sql`${users.permVersion} + 1` })
        .where(eq(users.id, userId));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "core.user_roles_updated",
        resourceType: "user",
        resourceId: userId,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
    });

    await this.redis.publishRbacInvalidation(userId);
    return { success: true };
  }

  // ---- RLS-Protected Directory & Payroll Canary Endpoints ----
  async listScopedEmployees(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) =>
      tx
        .select({
          id: employees.id,
          employeeCode: employees.employeeCode,
          fullName: employees.fullName,
          workEmail: employees.workEmail,
          employeeStatus: employees.employeeStatus,
          locationId: employees.locationId,
          sensitivityRank: employees.sensitivityRank,
        })
        .from(employees)
        .orderBy(asc(employees.employeeCode))
    );
  }

  async listScopedPayrollItems(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) =>
      tx
        .select({
          id: payrollRunItems.id,
          employeeId: payrollRunItems.employeeId,
          year: payrollRunItems.year,
          month: payrollRunItems.month,
          status: payrollRunItems.status,
          totalEarnings: payrollRunItems.totalEarnings,
          totalDeductions: payrollRunItems.totalDeductions,
          netPay: payrollRunItems.netPay,
        })
        .from(payrollRunItems)
        .orderBy(desc(payrollRunItems.year), desc(payrollRunItems.month))
    );
  }

  // ---- Atomic Sequence Generator ----
  async nextSequence(actor: RequestActor, dto: NextSequenceDto) {
    return this.db.withActor(actor, async (tx) => {
      const orgRows = await tx
        .select({ prefix: organizations.employeeCodePrefix })
        .from(organizations)
        .where(eq(organizations.id, actor.organizationId))
        .limit(1);
      const prefix = dto.prefix ?? orgRows[0]?.prefix ?? "SEQ";

      const result = await tx.execute<{ current_value: string; padding: number }>(
        sql`INSERT INTO tenant_sequences (organization_id, sequence_key, prefix, current_value, padding)
            VALUES (${actor.organizationId}, ${dto.sequenceKey}, ${prefix}, 1, 4)
            ON CONFLICT (organization_id, sequence_key, prefix)
            DO UPDATE SET current_value = tenant_sequences.current_value + 1, updated_at = now()
            RETURNING current_value, padding`
      );
      const row = result.rows[0];
      const nextVal = Number(row?.current_value ?? 1);
      const pad = Number(row?.padding ?? 4);
      return {
        sequenceKey: dto.sequenceKey,
        value: nextVal,
        formatted: `${prefix}-${String(nextVal).padStart(pad, "0")}`,
      };
    });
  }

  // ---- Private S3 Presigned Upload / Download ----
  async presignUpload(actor: RequestActor, dto: PresignedUploadRequestDto) {
    const s3Key = this.storage.buildTenantS3Key(
      actor.organizationId,
      dto.originalName
    );
    const uploadUrl = await this.storage.createPresignedPutUrl(
      s3Key,
      dto.mimeType,
      dto.sizeBytes
    );

    const fileRow = await this.db.withActor(actor, async (tx) => {
      const inserted = await tx
        .insert(storedFiles)
        .values({
          organizationId: actor.organizationId,
          s3Key,
          originalName: dto.originalName,
          mimeType: dto.mimeType,
          sizeBytes: dto.sizeBytes,
          ownerUserId: actor.userId,
          entityType: dto.entityType ?? null,
          entityId: dto.entityId ?? null,
        })
        .returning({ id: storedFiles.id, s3Key: storedFiles.s3Key });
      return inserted[0];
    });

    return {
      fileId: fileRow?.id,
      uploadUrl,
      expiresInSeconds: 300,
    };
  }

  async presignDownload(actor: RequestActor, fileId: string) {
    const row = await this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(storedFiles)
        .where(
          and(
            eq(storedFiles.id, fileId),
            eq(storedFiles.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      return rows[0];
    });
    if (!row) {
      throw new AppHttpException(
        APP_ERROR_CODE.NOT_FOUND,
        "File not found.",
        HttpStatus.NOT_FOUND
      );
    }
    const downloadUrl = await this.storage.createPresignedGetUrl(row.s3Key, 300);
    return { fileId: row.id, originalName: row.originalName, downloadUrl };
  }

  // ---- Background Jobs & SSE Realtime Tickets ----
  async listJobs(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) =>
      tx
        .select()
        .from(backgroundJobs)
        .where(eq(backgroundJobs.organizationId, actor.organizationId))
        .orderBy(desc(backgroundJobs.createdAt))
        .limit(50)
    );
  }

  async triggerDemoJob(actor: RequestActor) {
    const jobRow = await this.db.withActor(actor, async (tx) => {
      const inserted = await tx
        .insert(backgroundJobs)
        .values({
          organizationId: actor.organizationId,
          queueName: "core-jobs",
          jobType: "demo.health_batch",
          status: "queued",
          totalItems: 10,
          requestedBy: actor.userId,
        })
        .returning();
      return inserted[0];
    });
    if (!jobRow) throw new Error("Failed to enqueue job");

    const bullJob = await this.redis.jobsQueue.add("demo.health_batch", {
      jobRecordId: jobRow.id,
      organizationId: actor.organizationId,
      userId: actor.userId,
    });

    await this.db.withActor(actor, async (tx) => {
      await tx
        .update(backgroundJobs)
        .set({ bullmqJobId: String(bullJob.id) })
        .where(eq(backgroundJobs.id, jobRow.id));
    });

    return { ...jobRow, bullmqJobId: String(bullJob.id) };
  }

  async issueRealtimeTicket(actor: RequestActor) {
    const ticket = generateOpaqueToken(24);
    await this.redis.createRealtimeTicket(ticket, {
      userId: actor.userId,
      organizationId: actor.organizationId,
    });
    return { ticket, expiresInSeconds: 30 };
  }

  // ---- Excel Sample Workbook Generator (Phase 0 Engine Proof) ----
  async buildSampleUsersWorkbook(): Promise<Buffer> {
    const wb = new ExcelJS.Workbook();
    const dataSheet = wb.addWorksheet("Data");
    dataSheet.columns = [
      { header: "Full Name", key: "fullName", width: 28 },
      { header: "Email", key: "email", width: 32 },
      { header: "Mobile Number", key: "mobile", width: 18 },
      { header: "Role Code", key: "roleCode", width: 20 },
      { header: "Scope Type", key: "scopeType", width: 16 },
    ];
    dataSheet.addRow({
      fullName: "Sample Employee",
      email: "sample.employee@company.com",
      mobile: "+919876543210",
      roleCode: "EMPLOYEE",
      scopeType: "SELF",
    });

    const helpSheet = wb.addWorksheet("Instructions");
    helpSheet.columns = [
      { header: "Column", key: "col", width: 20 },
      { header: "Rules", key: "rules", width: 64 },
    ];
    helpSheet.addRow({
      col: "Role Code",
      rules:
        "Valid codes: EMPLOYEE, SITE_MANAGER, LINE_MANAGER, REGIONAL_MANAGER, HR_EXECUTIVE, PAYROLL_SPECIALIST",
    });
    helpSheet.addRow({
      col: "Scope Type",
      rules: "Valid values: SELF, SUBTREE, LOCATION, CLUSTER, AREA, REGION, ORG",
    });

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  // ---- Immutable Security Audit Trail & Live SHA-256 Chain Verifier ----
  async listAuditLogs(actor: RequestActor, limit = 50) {
    return this.db.withActor(actor, async (tx) =>
      tx
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.organizationId, actor.organizationId))
        .orderBy(desc(securityAuditLogs.occurredAt))
        .limit(Math.min(limit, 200))
    );
  }

  async verifyOrgAuditChain(actor: RequestActor) {
    const rows = await this.db.withActor(actor, async (tx) =>
      tx
        .select()
        .from(securityAuditLogs)
        .where(eq(securityAuditLogs.organizationId, actor.organizationId))
        .orderBy(asc(securityAuditLogs.occurredAt))
    );

    const verification = verifyAuditChain(
      rows.map((r) => ({
        prevRowHash: r.prevRowHash,
        rowHash: r.rowHash,
        organizationId: r.organizationId,
        occurredAtIso: r.occurredAt.toISOString(),
        actorUserId: r.actorUserId,
        impersonatedUserId: r.impersonatedUserId,
        action: r.action,
        resourceType: r.resourceType,
        resourceId: r.resourceId,
        httpStatus: r.httpStatus,
        diffJson: r.diffJson,
      }))
    );

    return {
      totalRowsChecked: rows.length,
      ...verification,
    };
  }
}
