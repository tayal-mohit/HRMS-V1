import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import ExcelJS from "exceljs";
import {
  APP_ERROR_CODE,
  CreateEmployeeSchema,
  type AddExperienceDto,
  type AddFamilyNomineeDto,
  type AddQualificationDto,
  type AssignCardDto,
  type BulkEmployeeImportPreviewDto,
  type CreateEmployeeDto,
  type UnmaskPiiDto,
  type UpdateEmployeeDto,
  type UpdateSelfProfileDto,
} from "@hrms/contracts";
import {
  buildEmployeeOrgPath,
  computeProbationEndDate,
  rewriteSubtreeOrgPath,
} from "@hrms/calc-engine";
import {
  departments,
  designations,
  employeeCardHistory,
  employeeConfirmations,
  employeeDocuments,
  employeeExperiences,
  employeeFamilyNominees,
  employeePiiVault,
  employeeQualifications,
  employeeTransfers,
  employees,
  grades,
  importBatchErrors,
  importBatches,
  letterIssuances,
  locations,
  organizations,
  pipCases,
  promotionRequests,
  resignations,
  roles,
  userGeoScopes,
  userRoles,
  users,
  type HrmsDb,
} from "@hrms/db";
import {
  assertAccessAllowed,
  assertCanManageRole,
  computeBlindIndex,
  decryptPiiString,
  encryptPiiField,
  hashPassword,
  maskAadhaar,
  maskBankAccount,
  maskPan,
} from "@hrms/security";
import type { RequestActor } from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { AuditService } from "../../common/services/audit.service.js";
import { DbService } from "../../common/services/db.service.js";
import { loadApiEnv } from "../../config/env.js";

/**
 * In-memory validated staging map for Phase 1 bulk import preview -> commit
 * (keyed by batchId + organizationId so cross-tenant commit is impossible).
 */
const stagedImportRows = new Map<
  string,
  { organizationId: string; rows: CreateEmployeeDto[] }
>();

@Injectable()
export class EmployeesService {
  private readonly env = loadApiEnv();

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  private async resolveNextEmployeeCode(
    tx: HrmsDb,
    organizationId: string
  ): Promise<string> {
    const orgRows = await tx
      .select({ prefix: organizations.employeeCodePrefix })
      .from(organizations)
      .where(eq(organizations.id, organizationId))
      .limit(1);
    const prefix = orgRows[0]?.prefix ?? "EMP";

    const result = await tx.execute<{ current_value: string; padding: number }>(
      sql`INSERT INTO tenant_sequences (organization_id, sequence_key, prefix, current_value, padding)
          VALUES (${organizationId}, 'employee_code', ${prefix}, 100, 4)
          ON CONFLICT (organization_id, sequence_key, prefix)
          DO UPDATE SET current_value = tenant_sequences.current_value + 1, updated_at = now()
          RETURNING current_value, padding`
    );
    const row = result.rows[0];
    const nextVal = Number(row?.current_value ?? 100);
    const pad = Number(row?.padding ?? 4);
    return `${prefix}-${String(nextVal).padStart(pad, "0")}`;
  }

  /**
   * Atomically rewrites `org_path` for an employee and every descendant in their subtree.
   */
  async rebuildSubtreePaths(
    tx: HrmsDb,
    organizationId: string,
    employeeId: string,
    newManagerId: string | null
  ): Promise<string> {
    const empRows = await tx
      .select({
        id: employees.id,
        employeeCode: employees.employeeCode,
        orgPath: employees.orgPath,
      })
      .from(employees)
      .where(
        and(eq(employees.id, employeeId), eq(employees.organizationId, organizationId))
      )
      .limit(1);
    const emp = empRows[0];
    if (!emp) {
      throw new AppHttpException(
        APP_ERROR_CODE.NOT_FOUND,
        "Employee not found.",
        HttpStatus.NOT_FOUND
      );
    }

    let managerPath: string | null = null;
    if (newManagerId) {
      if (newManagerId === employeeId) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          "An employee cannot be their own reporting manager.",
          HttpStatus.BAD_REQUEST
        );
      }
      const mgrRows = await tx
        .select({ id: employees.id, orgPath: employees.orgPath })
        .from(employees)
        .where(
          and(
            eq(employees.id, newManagerId),
            eq(employees.organizationId, organizationId)
          )
        )
        .limit(1);
      const mgr = mgrRows[0];
      if (!mgr) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Reporting manager not found in your scope.",
          HttpStatus.BAD_REQUEST
        );
      }
      // Prevent reporting cycle (new manager cannot be inside employee's own subtree!)
      if (
        mgr.orgPath === emp.orgPath ||
        mgr.orgPath.startsWith(`${emp.orgPath}.`)
      ) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          "Circular reporting hierarchy is not allowed.",
          HttpStatus.BAD_REQUEST
        );
      }
      managerPath = mgr.orgPath;
    }

    const oldPath = emp.orgPath;
    const newPath = buildEmployeeOrgPath(managerPath, emp.employeeCode);
    if (oldPath === newPath) return newPath;

    // Rewrite employee + all descendants via PostgreSQL ltree operator
    const descendants = await tx
      .select({ id: employees.id, orgPath: employees.orgPath })
      .from(employees)
      .where(
        and(
          eq(employees.organizationId, organizationId),
          sql`${employees.orgPath} <@ ${oldPath}::ltree`
        )
      );

    for (const d of descendants) {
      const rewritten = rewriteSubtreeOrgPath(d.orgPath, oldPath, newPath);
      await tx
        .update(employees)
        .set({ orgPath: rewritten, updatedAt: new Date() })
        .where(eq(employees.id, d.id));
    }

    return newPath;
  }

  async listEmployees(
    actor: RequestActor,
    filters: {
      search?: string;
      status?: string;
      departmentId?: string;
      locationId?: string;
    } = {}
  ) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, locs, depts, desigs, grds] = await Promise.all([
        tx.select().from(employees).orderBy(asc(employees.employeeCode)),
        tx.select({ id: locations.id, name: locations.name, code: locations.code }).from(locations),
        tx.select({ id: departments.id, name: departments.name, code: departments.code }).from(departments),
        tx.select({ id: designations.id, name: designations.name, code: designations.code }).from(designations),
        tx.select({ id: grades.id, name: grades.name, code: grades.code }).from(grades),
      ]);

      const locMap = new Map(locs.map((l) => [l.id, l]));
      const deptMap = new Map(depts.map((d) => [d.id, d]));
      const desigMap = new Map(desigs.map((d) => [d.id, d]));
      const gradeMap = new Map(grds.map((g) => [g.id, g]));
      const empNameMap = new Map(rows.map((e) => [e.id, e.fullName]));

      const q = filters.search?.trim().toLowerCase();

      return rows
        .filter((e) => {
          if (filters.status && e.employeeStatus !== filters.status) return false;
          if (filters.departmentId && e.departmentId !== filters.departmentId) return false;
          if (filters.locationId && e.locationId !== filters.locationId) return false;
          if (q) {
            const hay = `${e.employeeCode} ${e.fullName} ${e.workEmail ?? ""} ${e.mobileNumber ?? ""}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        })
        .map((e) => ({
          id: e.id,
          userId: e.userId,
          employeeCode: e.employeeCode,
          fullName: e.fullName,
          firstName: e.firstName,
          lastName: e.lastName,
          workEmail: e.workEmail,
          mobileNumber: e.mobileNumber,
          employeeStatus: e.employeeStatus,
          employmentType: e.employmentType,
          workforceType: e.workforceType,
          joiningDate: e.joiningDate,
          noticePeriodDays: e.noticePeriodDays,
          currentCardNo: e.currentCardNo,
          orgPath: e.orgPath,
          sensitivityRank: e.sensitivityRank,
          isConfidentialComp: e.isConfidentialComp,
          isLeadership: e.isLeadership,
          locationId: e.locationId,
          locationName: e.locationId ? (locMap.get(e.locationId)?.name ?? null) : null,
          departmentId: e.departmentId,
          departmentName: e.departmentId ? (deptMap.get(e.departmentId)?.name ?? null) : null,
          designationId: e.designationId,
          designationName: e.designationId ? (desigMap.get(e.designationId)?.name ?? null) : null,
          gradeId: e.gradeId,
          gradeName: e.gradeId ? (gradeMap.get(e.gradeId)?.name ?? null) : null,
          reportingManagerId: e.reportingManagerId,
          reportingManagerName: e.reportingManagerId
            ? (empNameMap.get(e.reportingManagerId) ?? null)
            : null,
        }));
    });
  }

  async getEmployee360(actor: RequestActor, employeeId: string) {
    return this.db.withActor(actor, async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, employeeId),
            eq(employees.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      const emp = empRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Employee record not found or outside your security scope.",
          HttpStatus.NOT_FOUND
        );
      }

      const [
        piiRows,
        family,
        quals,
        exps,
        docs,
        cards,
        transfers,
        confirmations,
        promotions,
        pips,
        resigRows,
        letters,
        locRows,
        deptRows,
        desigRows,
        gradeRows,
      ] = await Promise.all([
        tx
          .select()
          .from(employeePiiVault)
          .where(eq(employeePiiVault.employeeId, emp.id))
          .limit(1),
        tx
          .select()
          .from(employeeFamilyNominees)
          .where(eq(employeeFamilyNominees.employeeId, emp.id))
          .orderBy(asc(employeeFamilyNominees.createdAt)),
        tx
          .select()
          .from(employeeQualifications)
          .where(eq(employeeQualifications.employeeId, emp.id))
          .orderBy(desc(employeeQualifications.passingYear)),
        tx
          .select()
          .from(employeeExperiences)
          .where(eq(employeeExperiences.employeeId, emp.id))
          .orderBy(desc(employeeExperiences.fromDate)),
        tx
          .select()
          .from(employeeDocuments)
          .where(eq(employeeDocuments.employeeId, emp.id))
          .orderBy(desc(employeeDocuments.createdAt)),
        tx
          .select()
          .from(employeeCardHistory)
          .where(eq(employeeCardHistory.employeeId, emp.id))
          .orderBy(desc(employeeCardHistory.effectiveFrom)),
        tx
          .select()
          .from(employeeTransfers)
          .where(eq(employeeTransfers.employeeId, emp.id))
          .orderBy(desc(employeeTransfers.createdAt)),
        tx
          .select()
          .from(employeeConfirmations)
          .where(eq(employeeConfirmations.employeeId, emp.id))
          .orderBy(desc(employeeConfirmations.createdAt)),
        tx
          .select()
          .from(promotionRequests)
          .where(eq(promotionRequests.employeeId, emp.id))
          .orderBy(desc(promotionRequests.createdAt)),
        tx
          .select()
          .from(pipCases)
          .where(eq(pipCases.employeeId, emp.id))
          .orderBy(desc(pipCases.createdAt)),
        tx
          .select()
          .from(resignations)
          .where(eq(resignations.employeeId, emp.id))
          .orderBy(desc(resignations.createdAt)),
        tx
          .select()
          .from(letterIssuances)
          .where(eq(letterIssuances.employeeId, emp.id))
          .orderBy(desc(letterIssuances.createdAt)),
        emp.locationId
          ? tx.select({ name: locations.name }).from(locations).where(eq(locations.id, emp.locationId)).limit(1)
          : Promise.resolve([]),
        emp.departmentId
          ? tx.select({ name: departments.name }).from(departments).where(eq(departments.id, emp.departmentId)).limit(1)
          : Promise.resolve([]),
        emp.designationId
          ? tx.select({ name: designations.name }).from(designations).where(eq(designations.id, emp.designationId)).limit(1)
          : Promise.resolve([]),
        emp.gradeId
          ? tx.select({ name: grades.name }).from(grades).where(eq(grades.id, emp.gradeId)).limit(1)
          : Promise.resolve([]),
      ]);

      const pii = piiRows[0];
      // Strictly masked DTO — raw encrypted bytes NEVER serialized!
      const piiSummary = pii
        ? {
            hasAadhaar: Boolean(pii.aadhaarEnc),
            aadhaarMasked: pii.aadhaarLast4 ? `XXXX-XXXX-${pii.aadhaarLast4}` : null,
            nameOnAadhaar: pii.nameOnAadhaar,
            aadhaarVerified: pii.aadhaarVerified,
            hasPan: Boolean(pii.panEnc),
            panMasked: pii.panMasked,
            panVerified: pii.panVerified,
            hasBankAccount: Boolean(pii.bankAccountEnc),
            bankAccountMasked: pii.bankAccountLast4
              ? `XXXXXXXX${pii.bankAccountLast4}`
              : null,
            bankName: pii.bankName,
            bankBranch: pii.bankBranch,
            bankIfsc: pii.bankIfsc,
            nameAsPerBank: pii.nameAsPerBank,
            bankVerified: pii.bankVerified,
            uanNumber: pii.uanNumber,
            pfNumber: pii.pfNumber,
            esiNumber: pii.esiNumber,
            pranNumber: pii.pranNumber,
          }
        : null;

      return {
        employee: {
          ...emp,
          locationName: locRows[0]?.name ?? null,
          departmentName: deptRows[0]?.name ?? null,
          designationName: desigRows[0]?.name ?? null,
          gradeName: gradeRows[0]?.name ?? null,
        },
        pii: piiSummary,
        family,
        qualifications: quals,
        experiences: exps,
        documents: docs,
        cardHistory: cards,
        transfers,
        confirmations,
        promotions,
        pips,
        resignations: resigRows,
        letters,
      };
    });
  }

  async getMyProfile(actor: RequestActor) {
    if (!actor.employeeId) {
      throw new AppHttpException(
        APP_ERROR_CODE.NOT_FOUND,
        "No employee profile is linked to this user account.",
        HttpStatus.NOT_FOUND
      );
    }
    return this.getEmployee360(actor, actor.employeeId);
  }

  async updateMyProfile(
    actor: RequestActor,
    dto: UpdateSelfProfileDto,
    ip?: string
  ) {
    if (!actor.employeeId) {
      throw new AppHttpException(
        APP_ERROR_CODE.NOT_FOUND,
        "No employee profile is linked to this user account.",
        HttpStatus.NOT_FOUND
      );
    }
    const employeeId = actor.employeeId;
    return this.db.withActor(actor, async (tx) => {
      // Self-service update is strictly whitelisted to personal contact & address only
      const updated = await tx
        .update(employees)
        .set({
          ...(dto.personalEmail !== undefined
            ? { personalEmail: dto.personalEmail || null }
            : {}),
          ...(dto.mobileNumber !== undefined ? { mobileNumber: dto.mobileNumber } : {}),
          ...(dto.emergencyContactName !== undefined
            ? { emergencyContactName: dto.emergencyContactName }
            : {}),
          ...(dto.emergencyContactRelation !== undefined
            ? { emergencyContactRelation: dto.emergencyContactRelation }
            : {}),
          ...(dto.emergencyContactNumber !== undefined
            ? { emergencyContactNumber: dto.emergencyContactNumber }
            : {}),
          ...(dto.currentAddress !== undefined
            ? { currentAddress: dto.currentAddress }
            : {}),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(employees.id, employeeId),
            eq(employees.organizationId, actor.organizationId)
          )
        )
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.self_profile_updated",
        resourceType: "employee",
        resourceId: employeeId,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return updated[0];
    });
  }

  async createEmployee(
    actor: RequestActor,
    dto: CreateEmployeeDto,
    ip?: string
  ) {
    // Rank Ceiling Guard: cannot onboard an employee at or above actor's own rank (unless L7/L8 within rank)
    assertCanManageRole(actor, dto.sensitivityRank);

    return this.db.withActor(actor, async (tx) => {
      const emailLower = dto.workEmail.toLowerCase();

      // 1. Pre-save Email Conflict Check
      const existingUser = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, emailLower))
        .limit(1);
      if (existingUser[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          `An account with email "${emailLower}" already exists.`,
          HttpStatus.CONFLICT
        );
      }

      // 2. Pre-save Aadhaar & PAN HMAC Blind-Index Conflict Check (catches duplicates & non-rehireable alumni!)
      const aadhaarClean = dto.aadhaar ? dto.aadhaar.replace(/\D/g, "") : "";
      const panClean = dto.pan ? dto.pan.trim().toUpperCase() : "";

      const aadhaarHash = aadhaarClean
        ? computeBlindIndex(aadhaarClean, this.env.PII_HMAC_PEPPER)
        : null;
      const panHash = panClean
        ? computeBlindIndex(panClean, this.env.PII_HMAC_PEPPER)
        : null;

      if (aadhaarHash) {
        const match = await tx
          .select({
            empId: employeePiiVault.employeeId,
            empCode: employees.employeeCode,
            isRehireable: employees.isRehireable,
            employeeStatus: employees.employeeStatus,
          })
          .from(employeePiiVault)
          .innerJoin(employees, eq(employeePiiVault.employeeId, employees.id))
          .where(
            and(
              eq(employeePiiVault.organizationId, actor.organizationId),
              eq(employeePiiVault.aadhaarHash, aadhaarHash)
            )
          )
          .limit(1);

        if (match[0]) {
          const suffix = !match[0].isRehireable
            ? " (FLAGGED NON-REHIREABLE ALUMNUS!)"
            : ` (existing code: ${match[0].empCode}, status: ${match[0].employeeStatus})`;
          throw new AppHttpException(
            APP_ERROR_CODE.CONFLICT,
            `Aadhaar conflict detected${suffix}.`,
            HttpStatus.CONFLICT
          );
        }
      }

      if (panHash) {
        const match = await tx
          .select({ empCode: employees.employeeCode })
          .from(employeePiiVault)
          .innerJoin(employees, eq(employeePiiVault.employeeId, employees.id))
          .where(
            and(
              eq(employeePiiVault.organizationId, actor.organizationId),
              eq(employeePiiVault.panHash, panHash)
            )
          )
          .limit(1);
        if (match[0]) {
          throw new AppHttpException(
            APP_ERROR_CODE.CONFLICT,
            `PAN conflict detected (already linked to employee ${match[0].empCode}).`,
            HttpStatus.CONFLICT
          );
        }
      }

      // 3. Resolve Employee Code & Reporting Manager ltree path
      const employeeCode =
        dto.employeeCode?.trim().toUpperCase() ||
        (await this.resolveNextEmployeeCode(tx, actor.organizationId));

      const dupCode = await tx
        .select({ id: employees.id })
        .from(employees)
        .where(
          and(
            eq(employees.organizationId, actor.organizationId),
            eq(employees.employeeCode, employeeCode)
          )
        )
        .limit(1);
      if (dupCode[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          `Employee code "${employeeCode}" already exists.`,
          HttpStatus.CONFLICT
        );
      }

      let managerOrgPath: string | null = null;
      if (dto.reportingManagerId) {
        const mgrRows = await tx
          .select({ orgPath: employees.orgPath })
          .from(employees)
          .where(
            and(
              eq(employees.id, dto.reportingManagerId),
              eq(employees.organizationId, actor.organizationId)
            )
          )
          .limit(1);
        managerOrgPath = mgrRows[0]?.orgPath ?? null;
      }

      // Resolve location hierarchy IDs if locationId provided
      let regionId: string | null = null;
      let areaId: string | null = null;
      let clusterId: string | null = null;
      let locationType = "branch";
      if (dto.locationId) {
        const locRows = await tx
          .select()
          .from(locations)
          .where(
            and(
              eq(locations.id, dto.locationId),
              eq(locations.organizationId, actor.organizationId)
            )
          )
          .limit(1);
        if (locRows[0]) {
          regionId = locRows[0].regionId;
          areaId = locRows[0].areaId;
          clusterId = locRows[0].clusterId;
          locationType = locRows[0].locationType;
        }
      }

      const fullName = [dto.firstName, dto.middleName, dto.lastName]
        .filter(Boolean)
        .join(" ");
      const orgPath = buildEmployeeOrgPath(managerOrgPath, employeeCode);
      const plannedProbationEndDate = dto.probationDays
        ? computeProbationEndDate(dto.joiningDate, dto.probationDays)
        : null;

      // 4. Auto-create User account (L1 EMPLOYEE role, mustChangePassword = true)
      const tempPass = dto.temporaryPassword ?? "Welcome@12345!";
      const passwordHash = await hashPassword(tempPass);
      const userInserted = await tx
        .insert(users)
        .values({
          organizationId: actor.organizationId,
          email: emailLower,
          mobileNumber: dto.mobileNumber,
          passwordHash,
          passwordHistoryHashes: [passwordHash],
          fullName,
          status: "active",
          emailVerified: false,
          mustChangePassword: true,
        })
        .returning({ id: users.id });
      const userId = userInserted[0]?.id;
      if (!userId) throw new Error("Failed to create user account");

      const empRole = await tx
        .select({ id: roles.id })
        .from(roles)
        .where(
          and(
            eq(roles.organizationId, actor.organizationId),
            eq(roles.code, dto.workforceType === "offroll" ? "OFFROLL_WORKER" : "EMPLOYEE")
          )
        )
        .limit(1);
      if (empRole[0]) {
        await tx
          .insert(userRoles)
          .values({
            organizationId: actor.organizationId,
            userId,
            roleId: empRole[0].id,
          })
          .onConflictDoNothing();
      }
      await tx.insert(userGeoScopes).values({
        organizationId: actor.organizationId,
        userId,
        scopeType: "SELF",
      });

      // 5. Insert Employee Record
      const empInserted = await tx
        .insert(employees)
        .values({
          organizationId: actor.organizationId,
          userId,
          employeeCode,
          title: dto.title ?? null,
          firstName: dto.firstName,
          middleName: dto.middleName ?? null,
          lastName: dto.lastName,
          fullName,
          gender: dto.gender ?? null,
          dob: dto.dob ?? null,
          maritalStatus: dto.maritalStatus ?? null,
          bloodGroup: dto.bloodGroup ?? null,
          workEmail: emailLower,
          personalEmail: dto.personalEmail || null,
          mobileNumber: dto.mobileNumber,
          departmentId: dto.departmentId ?? null,
          subDepartmentId: dto.subDepartmentId ?? null,
          designationId: dto.designationId ?? null,
          gradeId: dto.gradeId ?? null,
          bandId: dto.bandId ?? null,
          regionId,
          areaId,
          clusterId,
          locationId: dto.locationId ?? null,
          permanentLocationId: dto.locationId ?? null,
          locationType,
          reportingManagerId: dto.reportingManagerId ?? null,
          orgPath,
          employmentType: dto.employmentType,
          workforceType: dto.workforceType,
          contractorId: dto.contractorId ?? null,
          offrollApprovalStatus:
            dto.workforceType === "offroll" ? "submitted" : "not_applicable",
          joiningDate: dto.joiningDate,
          plannedProbationEndDate,
          probationEndDate: plannedProbationEndDate,
          noticePeriodDays: dto.noticePeriodDays,
          currentCardNo: dto.currentCardNo ?? null,
          sensitivityRank: dto.sensitivityRank,
          isConfidentialComp:
            actor.canViewConfidentialComp && dto.isConfidentialComp,
        })
        .returning();
      const created = empInserted[0];
      if (!created) throw new Error("Failed to insert employee");

      // 6. Encrypt & Store PII Vault (AES-256-GCM + HMAC blind indexes)
      const bankClean = dto.bankAccount?.trim() ?? "";
      await tx.insert(employeePiiVault).values({
        employeeId: created.id,
        organizationId: actor.organizationId,
        aadhaarEnc: aadhaarClean
          ? encryptPiiField(aadhaarClean, this.env.PII_MASTER_KEY_BASE64, "v1")
              .ciphertext
          : null,
        aadhaarHash,
        aadhaarLast4: aadhaarClean ? aadhaarClean.slice(-4) : null,
        nameOnAadhaar: aadhaarClean ? fullName : null,
        panEnc: panClean
          ? encryptPiiField(panClean, this.env.PII_MASTER_KEY_BASE64, "v1")
              .ciphertext
          : null,
        panHash,
        panMasked: panClean ? maskPan(panClean) : null,
        bankAccountEnc: bankClean
          ? encryptPiiField(bankClean, this.env.PII_MASTER_KEY_BASE64, "v1")
              .ciphertext
          : null,
        bankAccountLast4: bankClean ? bankClean.slice(-4) : null,
        bankName: dto.bankName ?? null,
        bankIfsc: dto.bankIfsc || null,
        nameAsPerBank: bankClean ? fullName : null,
        uanNumber: dto.uanNumber ?? null,
      });

      if (dto.currentCardNo) {
        await tx.insert(employeeCardHistory).values({
          organizationId: actor.organizationId,
          employeeId: created.id,
          cardNo: dto.currentCardNo,
          normalizedCardNo: dto.currentCardNo.trim().toUpperCase(),
          effectiveFrom: dto.joiningDate,
          reason: "Initial card assignment",
        });
      }

      if (plannedProbationEndDate) {
        await tx.insert(employeeConfirmations).values({
          organizationId: actor.organizationId,
          employeeId: created.id,
          confirmationType:
            dto.employmentType === "intern" ? "internship" : "probation",
          dueDate: plannedProbationEndDate,
          approvalStatus: "pending",
        });
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.employee_created",
        resourceType: "employee",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: {
          employeeCode,
          workEmail: emailLower,
          workforceType: dto.workforceType,
          sensitivityRank: dto.sensitivityRank,
        },
      });

      return created;
    });
  }

  async updateEmployee(
    actor: RequestActor,
    employeeId: string,
    dto: UpdateEmployeeDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const existingRows = await tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, employeeId),
            eq(employees.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      const existing = existingRows[0];
      if (!existing) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Employee not found or outside your security scope.",
          HttpStatus.NOT_FOUND
        );
      }

      assertAccessAllowed(actor, {
        organizationId: existing.organizationId,
        employeeId: existing.id,
        sensitivityRank: existing.sensitivityRank,
        isConfidentialComp: existing.isConfidentialComp,
      });

      const nextFirst = dto.firstName ?? existing.firstName;
      const nextLast = dto.lastName ?? existing.lastName;
      const nextFull =
        dto.firstName || dto.lastName
          ? [nextFirst, existing.middleName, nextLast].filter(Boolean).join(" ")
          : existing.fullName;

      const updatedRows = await tx
        .update(employees)
        .set({
          ...(dto.firstName ? { firstName: dto.firstName } : {}),
          ...(dto.lastName ? { lastName: dto.lastName } : {}),
          ...(nextFull !== existing.fullName ? { fullName: nextFull } : {}),
          ...(dto.mobileNumber !== undefined ? { mobileNumber: dto.mobileNumber } : {}),
          ...(dto.personalEmail !== undefined
            ? { personalEmail: dto.personalEmail || null }
            : {}),
          ...(dto.emergencyContactName !== undefined
            ? { emergencyContactName: dto.emergencyContactName }
            : {}),
          ...(dto.emergencyContactRelation !== undefined
            ? { emergencyContactRelation: dto.emergencyContactRelation }
            : {}),
          ...(dto.emergencyContactNumber !== undefined
            ? { emergencyContactNumber: dto.emergencyContactNumber }
            : {}),
          ...(dto.currentAddress !== undefined ? { currentAddress: dto.currentAddress } : {}),
          ...(dto.permanentAddress !== undefined ? { permanentAddress: dto.permanentAddress } : {}),
          ...(dto.departmentId !== undefined ? { departmentId: dto.departmentId } : {}),
          ...(dto.designationId !== undefined ? { designationId: dto.designationId } : {}),
          ...(dto.gradeId !== undefined ? { gradeId: dto.gradeId } : {}),
          ...(dto.locationId !== undefined ? { locationId: dto.locationId } : {}),
          ...(dto.reportingManagerId !== undefined
            ? { reportingManagerId: dto.reportingManagerId }
            : {}),
          ...(dto.employmentType !== undefined ? { employmentType: dto.employmentType } : {}),
          ...(dto.noticePeriodDays !== undefined ? { noticePeriodDays: dto.noticePeriodDays } : {}),
          ...(dto.geotaggingMode !== undefined ? { geotaggingMode: dto.geotaggingMode } : {}),
          ...(dto.pfOpted !== undefined ? { pfOpted: dto.pfOpted } : {}),
          ...(dto.isEsiEligible !== undefined ? { isEsiEligible: dto.isEsiEligible } : {}),
          updatedAt: new Date(),
        })
        .where(eq(employees.id, employeeId))
        .returning();

      // Rebuild org_path subtree atomically if reporting manager changed
      if (
        dto.reportingManagerId !== undefined &&
        dto.reportingManagerId !== existing.reportingManagerId
      ) {
        await this.rebuildSubtreePaths(
          tx,
          actor.organizationId,
          employeeId,
          dto.reportingManagerId
        );
      }

      // Update PII vault if any sensitive fields provided OR geotagging mode changed (clears enrolled face!)
      const geotagChanged =
        dto.geotaggingMode !== undefined &&
        dto.geotaggingMode !== existing.geotaggingMode;
      const hasPiiUpdates = Boolean(
        dto.aadhaar ||
          dto.pan ||
          dto.bankAccount ||
          dto.bankName !== undefined ||
          dto.bankIfsc !== undefined ||
          dto.uanNumber !== undefined ||
          geotagChanged
      );

      if (hasPiiUpdates) {
        const piiPatch: Record<string, unknown> = { updatedAt: new Date() };
        if (geotagChanged) {
          piiPatch.faceEmbeddingEnc = null;
        }
        if (dto.aadhaar) {
          const clean = dto.aadhaar.replace(/\D/g, "");
          const hash = computeBlindIndex(clean, this.env.PII_HMAC_PEPPER);
          const dup = await tx
            .select({ employeeId: employeePiiVault.employeeId })
            .from(employeePiiVault)
            .where(
              and(
                eq(employeePiiVault.organizationId, actor.organizationId),
                eq(employeePiiVault.aadhaarHash, hash),
                ne(employeePiiVault.employeeId, employeeId)
              )
            )
            .limit(1);
          if (dup[0]) {
            throw new AppHttpException(
              APP_ERROR_CODE.CONFLICT,
              "Aadhaar number already belongs to another employee.",
              HttpStatus.CONFLICT
            );
          }
          piiPatch.aadhaarEnc = encryptPiiField(
            clean,
            this.env.PII_MASTER_KEY_BASE64,
            "v1"
          ).ciphertext;
          piiPatch.aadhaarHash = hash;
          piiPatch.aadhaarLast4 = clean.slice(-4);
        }
        if (dto.pan) {
          const clean = dto.pan.trim().toUpperCase();
          piiPatch.panEnc = encryptPiiField(
            clean,
            this.env.PII_MASTER_KEY_BASE64,
            "v1"
          ).ciphertext;
          piiPatch.panHash = computeBlindIndex(clean, this.env.PII_HMAC_PEPPER);
          piiPatch.panMasked = maskPan(clean);
        }
        if (dto.bankAccount) {
          const clean = dto.bankAccount.trim();
          piiPatch.bankAccountEnc = encryptPiiField(
            clean,
            this.env.PII_MASTER_KEY_BASE64,
            "v1"
          ).ciphertext;
          piiPatch.bankAccountLast4 = clean.slice(-4);
        }
        if (dto.bankName !== undefined) piiPatch.bankName = dto.bankName;
        if (dto.bankIfsc !== undefined) piiPatch.bankIfsc = dto.bankIfsc;
        if (dto.uanNumber !== undefined) piiPatch.uanNumber = dto.uanNumber;

        await tx
          .update(employeePiiVault)
          .set(piiPatch)
          .where(eq(employeePiiVault.employeeId, employeeId));
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.employee_updated",
        resourceType: "employee",
        resourceId: employeeId,
        ipAddress: ip ?? null,
        diffJson: {
          updatedFields: Object.keys(dto).filter(
            (k) => !["aadhaar", "pan", "bankAccount"].includes(k)
          ),
          piiUpdated: hasPiiUpdates,
        },
      });

      return updatedRows[0];
    });
  }

  /**
   * Audited PII Unmask (Zero-Trust Field-Level Access Control):
   * - Aadhaar/PAN require `pii.govt_id:unmask` (L5+)
   * - Bank Account requires `pii.bank:unmask` (L6+)
   * - Strictly enforces No-Upward-Access Rank Ceiling (L5 cannot unmask L6/L7!)
   * - Appends immutable SHA-256 audit log entry with mandatory `reason`
   */
  async unmaskPii(
    actor: RequestActor,
    employeeId: string,
    dto: UnmaskPiiDto,
    ip?: string
  ) {
    const wantsGovtId =
      dto.fields.includes("aadhaar") || dto.fields.includes("pan");
    const wantsBank = dto.fields.includes("bankAccount");

    if (
      wantsGovtId &&
      !actor.isPlatformSuperAdmin &&
      !actor.permissions.includes("pii.govt_id:unmask")
    ) {
      throw new AppHttpException(
        APP_ERROR_CODE.FORBIDDEN_PERMISSION,
        "Missing permission pii.govt_id:unmask to reveal Aadhaar or PAN.",
        HttpStatus.FORBIDDEN
      );
    }

    if (
      wantsBank &&
      !actor.isPlatformSuperAdmin &&
      !actor.permissions.includes("pii.bank:unmask")
    ) {
      throw new AppHttpException(
        APP_ERROR_CODE.FORBIDDEN_PERMISSION,
        "Missing permission pii.bank:unmask to reveal Bank Account number.",
        HttpStatus.FORBIDDEN
      );
    }

    return this.db.withActor(actor, async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(
          and(
            eq(employees.id, employeeId),
            eq(employees.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      const emp = empRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.RANK_CEILING_VIOLATION,
          "Employee not accessible within your rank and scope ceiling.",
          HttpStatus.FORBIDDEN
        );
      }

      assertAccessAllowed(actor, {
        organizationId: emp.organizationId,
        employeeId: emp.id,
        sensitivityRank: emp.sensitivityRank,
        isConfidentialComp: emp.isConfidentialComp,
      });

      const piiRows = await tx
        .select()
        .from(employeePiiVault)
        .where(eq(employeePiiVault.employeeId, emp.id))
        .limit(1);
      const pii = piiRows[0];

      const unmasked: Record<string, string | null> = {};
      const key = this.env.PII_MASTER_KEY_BASE64;
      const kv = pii?.encryptionKeyVersion ?? "v1";

      if (dto.fields.includes("aadhaar")) {
        unmasked.aadhaar = pii?.aadhaarEnc
          ? decryptPiiString(pii.aadhaarEnc, key, kv)
          : null;
      }
      if (dto.fields.includes("pan")) {
        unmasked.pan = pii?.panEnc ? decryptPiiString(pii.panEnc, key, kv) : null;
      }
      if (dto.fields.includes("bankAccount")) {
        unmasked.bankAccount = pii?.bankAccountEnc
          ? decryptPiiString(pii.bankAccountEnc, key, kv)
          : null;
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "pii.unmasked",
        resourceType: "employee_pii_vault",
        resourceId: emp.id,
        ipAddress: ip ?? null,
        reason: dto.reason,
        diffJson: {
          targetEmployeeCode: emp.employeeCode,
          fieldsRevealed: dto.fields,
        },
      });

      return {
        employeeId: emp.id,
        employeeCode: emp.employeeCode,
        unmasked,
        auditedAt: new Date().toISOString(),
      };
    });
  }

  // ---- Employee Sub-Records ----
  async addFamilyMember(
    actor: RequestActor,
    employeeId: string,
    dto: AddFamilyNomineeDto
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .insert(employeeFamilyNominees)
        .values({
          organizationId: actor.organizationId,
          employeeId,
          relation: dto.relation,
          fullName: dto.fullName,
          dob: dto.dob ?? null,
          gender: dto.gender ?? null,
          isNominee: dto.isNominee,
          nomineeSharePct: dto.nomineeSharePct.toFixed(2),
          isDependent: dto.isDependent,
        })
        .returning();
      return rows[0];
    });
  }

  async addQualification(
    actor: RequestActor,
    employeeId: string,
    dto: AddQualificationDto
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .insert(employeeQualifications)
        .values({
          organizationId: actor.organizationId,
          employeeId,
          degree: dto.degree,
          institution: dto.institution,
          boardUniversity: dto.boardUniversity ?? null,
          passingYear: dto.passingYear ?? null,
          percentageOrCgpa: dto.percentageOrCgpa ?? null,
        })
        .returning();
      return rows[0];
    });
  }

  async addExperience(
    actor: RequestActor,
    employeeId: string,
    dto: AddExperienceDto
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .insert(employeeExperiences)
        .values({
          organizationId: actor.organizationId,
          employeeId,
          companyName: dto.companyName,
          designation: dto.designation,
          fromDate: dto.fromDate,
          toDate: dto.toDate ?? null,
          lastCtc: dto.lastCtc !== undefined ? dto.lastCtc.toFixed(2) : null,
          refereeName: dto.refereeName ?? null,
          refereeEmail: dto.refereeEmail || null,
          refereePhone: dto.refereePhone ?? null,
        })
        .returning();
      return rows[0];
    });
  }

  async assignBiometricCard(
    actor: RequestActor,
    employeeId: string,
    dto: AssignCardDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const normalized = dto.cardNo.trim().toUpperCase();

      // Check no duplicate active card assigned to another employee in the same org
      const activeDup = await tx
        .select({ employeeId: employeeCardHistory.employeeId })
        .from(employeeCardHistory)
        .where(
          and(
            eq(employeeCardHistory.organizationId, actor.organizationId),
            eq(employeeCardHistory.normalizedCardNo, normalized),
            sql`${employeeCardHistory.effectiveTo} IS NULL`,
            ne(employeeCardHistory.employeeId, employeeId)
          )
        )
        .limit(1);
      if (activeDup[0]) {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          `Biometric card "${normalized}" is already active for another employee.`,
          HttpStatus.CONFLICT
        );
      }

      // Mandatory chronological effective_from validation
      const latest = await tx
        .select()
        .from(employeeCardHistory)
        .where(eq(employeeCardHistory.employeeId, employeeId))
        .orderBy(desc(employeeCardHistory.effectiveFrom))
        .limit(1);
      if (latest[0] && dto.effectiveFrom <= latest[0].effectiveFrom) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          `effectiveFrom (${dto.effectiveFrom}) must be strictly after previous card date (${latest[0].effectiveFrom}).`,
          HttpStatus.BAD_REQUEST
        );
      }

      if (latest[0]) {
        await tx
          .update(employeeCardHistory)
          .set({ effectiveTo: dto.effectiveFrom })
          .where(eq(employeeCardHistory.id, latest[0].id));
      }

      const inserted = await tx
        .insert(employeeCardHistory)
        .values({
          organizationId: actor.organizationId,
          employeeId,
          cardNo: dto.cardNo.trim(),
          normalizedCardNo: normalized,
          effectiveFrom: dto.effectiveFrom,
          reason: dto.reason,
        })
        .returning();

      await tx
        .update(employees)
        .set({ currentCardNo: dto.cardNo.trim(), updatedAt: new Date() })
        .where(eq(employees.id, employeeId));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.biometric_card_assigned",
        resourceType: "employee",
        resourceId: employeeId,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return inserted[0];
    });
  }

  // ---- Interactive Org Chart (PostgreSQL ltree, zero PII/salary!) ----
  async getOrgChart(actor: RequestActor, scope: "self" | "org" = "org") {
    return this.db.withActor(actor, async (tx) => {
      const [empRows, desigs, depts, locs] = await Promise.all([
        scope === "self" && actor.orgPath
          ? tx
              .select({
                id: employees.id,
                employeeCode: employees.employeeCode,
                fullName: employees.fullName,
                reportingManagerId: employees.reportingManagerId,
                orgPath: employees.orgPath,
                designationId: employees.designationId,
                departmentId: employees.departmentId,
                locationId: employees.locationId,
                sensitivityRank: employees.sensitivityRank,
                isLeadership: employees.isLeadership,
                employeeStatus: employees.employeeStatus,
              })
              .from(employees)
              .where(sql`${employees.orgPath} <@ ${actor.orgPath}::ltree`)
              .orderBy(asc(employees.orgPath))
          : tx
              .select({
                id: employees.id,
                employeeCode: employees.employeeCode,
                fullName: employees.fullName,
                reportingManagerId: employees.reportingManagerId,
                orgPath: employees.orgPath,
                designationId: employees.designationId,
                departmentId: employees.departmentId,
                locationId: employees.locationId,
                sensitivityRank: employees.sensitivityRank,
                isLeadership: employees.isLeadership,
                employeeStatus: employees.employeeStatus,
              })
              .from(employees)
              .orderBy(asc(employees.orgPath)),
        tx.select({ id: designations.id, name: designations.name }).from(designations),
        tx.select({ id: departments.id, name: departments.name }).from(departments),
        tx.select({ id: locations.id, name: locations.name }).from(locations),
      ]);

      const desigMap = new Map(desigs.map((d) => [d.id, d.name]));
      const deptMap = new Map(depts.map((d) => [d.id, d.name]));
      const locMap = new Map(locs.map((l) => [l.id, l.name]));

      return empRows.map((e) => ({
        id: e.id,
        employeeCode: e.employeeCode,
        fullName: e.fullName,
        reportingManagerId: e.reportingManagerId,
        orgPath: e.orgPath,
        depth: e.orgPath.split(".").length - 1,
        designationName: e.designationId ? (desigMap.get(e.designationId) ?? null) : null,
        departmentName: e.departmentId ? (deptMap.get(e.departmentId) ?? null) : null,
        locationName: e.locationId ? (locMap.get(e.locationId) ?? null) : null,
        sensitivityRank: e.sensitivityRank,
        isLeadership: e.isLeadership,
        employeeStatus: e.employeeStatus,
      }));
    });
  }

  // ---- 3-Stage Bulk Employee Excel Import (Sample -> Preview -> Commit) ----
  async buildSampleEmployeesWorkbook(actor: RequestActor): Promise<Buffer> {
    const meta = await this.db.withActor(actor, async (tx) => {
      const [depts, desigs, locs] = await Promise.all([
        tx.select({ code: departments.code, name: departments.name }).from(departments),
        tx.select({ code: designations.code, name: designations.name }).from(designations),
        tx.select({ code: locations.code, name: locations.name }).from(locations),
      ]);
      return { depts, desigs, locs };
    });

    const wb = new ExcelJS.Workbook();
    const dataSheet = wb.addWorksheet("Data");
    dataSheet.columns = [
      { header: "firstName", key: "firstName", width: 18 },
      { header: "lastName", key: "lastName", width: 18 },
      { header: "workEmail", key: "workEmail", width: 30 },
      { header: "mobileNumber", key: "mobileNumber", width: 18 },
      { header: "joiningDate", key: "joiningDate", width: 14 },
      { header: "departmentCode", key: "departmentCode", width: 16 },
      { header: "designationCode", key: "designationCode", width: 16 },
      { header: "locationCode", key: "locationCode", width: 16 },
      { header: "employmentType", key: "employmentType", width: 16 },
      { header: "noticePeriodDays", key: "noticePeriodDays", width: 16 },
      { header: "pan", key: "pan", width: 14 },
    ];
    dataSheet.addRow({
      firstName: "Asha",
      lastName: "Kulkarni",
      workEmail: "asha.kulkarni@acme.local",
      mobileNumber: "+919876543210",
      joiningDate: "2026-04-15",
      departmentCode: meta.depts[0]?.code ?? "OPS",
      designationCode: meta.desigs[0]?.code ?? "ASSOC",
      locationCode: meta.locs[0]?.code ?? "LOC_HQ",
      employmentType: "full_time",
      noticePeriodDays: 30,
      pan: "ABCDE5555F",
    });

    const helpSheet = wb.addWorksheet("Instructions");
    helpSheet.columns = [
      { header: "Master", key: "master", width: 22 },
      { header: "Valid Codes For Your Organization", key: "codes", width: 70 },
    ];
    helpSheet.addRow({
      master: "departmentCode",
      codes: meta.depts.map((d) => `${d.code} (${d.name})`).join(", "),
    });
    helpSheet.addRow({
      master: "designationCode",
      codes: meta.desigs.map((d) => `${d.code} (${d.name})`).join(", "),
    });
    helpSheet.addRow({
      master: "locationCode",
      codes: meta.locs.map((l) => `${l.code} (${l.name})`).join(", "),
    });

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async previewEmployeeImport(
    actor: RequestActor,
    dto: BulkEmployeeImportPreviewDto
  ) {
    return this.db.withActor(actor, async (tx) => {
      const [depts, desigs, locs, existingUsers] = await Promise.all([
        tx.select({ id: departments.id, code: departments.code }).from(departments),
        tx.select({ id: designations.id, code: designations.code }).from(designations),
        tx.select({ id: locations.id, code: locations.code }).from(locations),
        tx.select({ email: users.email }).from(users),
      ]);

      const deptByCode = new Map(depts.map((d) => [d.code.toUpperCase(), d.id]));
      const desigByCode = new Map(desigs.map((d) => [d.code.toUpperCase(), d.id]));
      const locByCode = new Map(locs.map((l) => [l.code.toUpperCase(), l.id]));
      const existingEmails = new Set(existingUsers.map((u) => u.email.toLowerCase()));
      const seenBatchEmails = new Set<string>();

      const validRows: CreateEmployeeDto[] = [];
      const errors: Array<{
        rowNumber: number;
        columnName: string;
        errorMessage: string;
        rawRow: Record<string, unknown>;
      }> = [];

      dto.rows.forEach((raw, idx) => {
        const rowNumber = idx + 2; // 1-indexed with header row
        const deptCode = String(raw.departmentCode ?? "").trim().toUpperCase();
        const desigCode = String(raw.designationCode ?? "").trim().toUpperCase();
        const locCode = String(raw.locationCode ?? "").trim().toUpperCase();

        const deptId = deptCode ? deptByCode.get(deptCode) : undefined;
        const desigId = desigCode ? desigByCode.get(desigCode) : undefined;
        const locId = locCode ? locByCode.get(locCode) : undefined;

        if (deptCode && !deptId) {
          errors.push({
            rowNumber,
            columnName: "departmentCode",
            errorMessage: `Unknown departmentCode "${deptCode}"`,
            rawRow: raw,
          });
          return;
        }
        if (desigCode && !desigId) {
          errors.push({
            rowNumber,
            columnName: "designationCode",
            errorMessage: `Unknown designationCode "${desigCode}"`,
            rawRow: raw,
          });
          return;
        }
        if (locCode && !locId) {
          errors.push({
            rowNumber,
            columnName: "locationCode",
            errorMessage: `Unknown locationCode "${locCode}"`,
            rawRow: raw,
          });
          return;
        }

        const candidate = {
          firstName: String(raw.firstName ?? "").trim(),
          lastName: String(raw.lastName ?? "").trim(),
          workEmail: String(raw.workEmail ?? "").trim().toLowerCase(),
          mobileNumber: String(raw.mobileNumber ?? "").trim(),
          joiningDate: String(raw.joiningDate ?? "").trim(),
          departmentId: deptId ?? null,
          designationId: desigId ?? null,
          locationId: locId ?? null,
          employmentType: String(raw.employmentType ?? "full_time").trim(),
          noticePeriodDays: Number(raw.noticePeriodDays ?? 30),
          ...(raw.pan ? { pan: String(raw.pan).trim().toUpperCase() } : {}),
          ...(raw.aadhaar ? { aadhaar: String(raw.aadhaar).trim() } : {}),
        };

        const parsed = CreateEmployeeSchema.safeParse(candidate);
        if (!parsed.success) {
          const firstIssue = parsed.error.issues[0];
          errors.push({
            rowNumber,
            columnName: firstIssue?.path.join(".") || "row",
            errorMessage: firstIssue?.message ?? "Invalid row data",
            rawRow: raw,
          });
          return;
        }

        if (
          existingEmails.has(parsed.data.workEmail) ||
          seenBatchEmails.has(parsed.data.workEmail)
        ) {
          errors.push({
            rowNumber,
            columnName: "workEmail",
            errorMessage: `Duplicate email "${parsed.data.workEmail}"`,
            rawRow: raw,
          });
          return;
        }

        seenBatchEmails.add(parsed.data.workEmail);
        validRows.push(parsed.data);
      });

      const inserted = await tx
        .insert(importBatches)
        .values({
          organizationId: actor.organizationId,
          entityType: "hr.employees-new",
          stage: "validated",
          totalRows: dto.rows.length,
          validRows: validRows.length,
          errorRows: errors.length,
          requestedBy: actor.userId,
        })
        .returning();
      const batch = inserted[0];
      if (!batch) throw new Error("Failed to create import batch");

      for (const err of errors) {
        await tx.insert(importBatchErrors).values({
          organizationId: actor.organizationId,
          batchId: batch.id,
          rowNumber: err.rowNumber,
          columnName: err.columnName,
          errorMessage: err.errorMessage,
          rawRow: err.rawRow,
        });
      }

      stagedImportRows.set(batch.id, {
        organizationId: actor.organizationId,
        rows: validRows,
      });

      return {
        batchId: batch.id,
        totalRows: dto.rows.length,
        validRows: validRows.length,
        errorRows: errors.length,
        errors,
        validPreview: validRows.slice(0, 10),
      };
    });
  }

  async commitEmployeeImport(actor: RequestActor, batchId: string, ip?: string) {
    const staged = stagedImportRows.get(batchId);
    if (!staged || staged.organizationId !== actor.organizationId) {
      throw new AppHttpException(
        APP_ERROR_CODE.NOT_FOUND,
        "Validated import batch not found or expired. Re-run preview first.",
        HttpStatus.NOT_FOUND
      );
    }

    const createdCodes: string[] = [];
    const commitErrors: Array<{ email: string; error: string }> = [];

    for (const row of staged.rows) {
      try {
        const emp = await this.createEmployee(actor, row, ip);
        createdCodes.push(emp.employeeCode);
      } catch (err) {
        commitErrors.push({
          email: row.workEmail,
          error: err instanceof Error ? err.message : "Failed to import row",
        });
      }
    }

    stagedImportRows.delete(batchId);

    await this.db.withActor(actor, async (tx) => {
      await tx
        .update(importBatches)
        .set({
          stage: commitErrors.length === 0 ? "committed" : "partial",
          updatedAt: new Date(),
        })
        .where(eq(importBatches.id, batchId));
    });

    return {
      batchId,
      importedCount: createdCodes.length,
      failedCount: commitErrors.length,
      createdCodes,
      commitErrors,
    };
  }

  // ---- Reports: RLS-Scoped Master Sheet Excel & Headcount Analytics ----
  async exportMasterSheetWorkbook(actor: RequestActor, ip?: string): Promise<Buffer> {
    const data = await this.listEmployees(actor);
    const piiMap = await this.db.withActor(actor, async (tx) => {
      const piiRows = await tx.select().from(employeePiiVault);
      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.master_sheet_exported",
        resourceType: "employee",
        ipAddress: ip ?? null,
        diffJson: { exportedRows: data.length },
      });
      return new Map(piiRows.map((p) => [p.employeeId, p]));
    });

    const wb = new ExcelJS.Workbook();
    const sheet = wb.addWorksheet("Employee Master");
    sheet.columns = [
      { header: "Employee Code", key: "employeeCode", width: 16 },
      { header: "Full Name", key: "fullName", width: 26 },
      { header: "Work Email", key: "workEmail", width: 28 },
      { header: "Mobile", key: "mobileNumber", width: 16 },
      { header: "Status", key: "employeeStatus", width: 14 },
      { header: "Employment Type", key: "employmentType", width: 16 },
      { header: "Workforce", key: "workforceType", width: 12 },
      { header: "Location", key: "locationName", width: 24 },
      { header: "Department", key: "departmentName", width: 22 },
      { header: "Designation", key: "designationName", width: 24 },
      { header: "Grade", key: "gradeName", width: 20 },
      { header: "Manager", key: "reportingManagerName", width: 24 },
      { header: "Joining Date", key: "joiningDate", width: 14 },
      { header: "Aadhaar (Masked)", key: "aadhaarMasked", width: 18 },
      { header: "PAN (Masked)", key: "panMasked", width: 16 },
      { header: "Bank Account (Masked)", key: "bankMasked", width: 22 },
      { header: "IFSC", key: "bankIfsc", width: 14 },
      { header: "UAN", key: "uanNumber", width: 16 },
    ];

    for (const row of data) {
      const pii = piiMap.get(row.id);
      sheet.addRow({
        ...row,
        aadhaarMasked: pii?.aadhaarLast4
          ? maskAadhaar(`00000000${pii.aadhaarLast4}`)
          : "",
        panMasked: pii?.panMasked ?? "",
        bankMasked: pii?.bankAccountLast4
          ? maskBankAccount(`00000000${pii.bankAccountLast4}`)
          : "",
        bankIfsc: pii?.bankIfsc ?? "",
        uanNumber: pii?.uanNumber ?? "",
      });
    }

    const buf = await wb.xlsx.writeBuffer();
    return Buffer.from(buf);
  }

  async getHeadcountAnalytics(actor: RequestActor) {
    const list = await this.listEmployees(actor);
    const byDepartment: Record<string, number> = {};
    const byLocation: Record<string, number> = {};
    const byStatus: Record<string, number> = {};
    let onroll = 0;
    let offroll = 0;

    for (const e of list) {
      const dept = e.departmentName ?? "Unassigned";
      const loc = e.locationName ?? "Unassigned";
      byDepartment[dept] = (byDepartment[dept] ?? 0) + 1;
      byLocation[loc] = (byLocation[loc] ?? 0) + 1;
      byStatus[e.employeeStatus] = (byStatus[e.employeeStatus] ?? 0) + 1;
      if (e.workforceType === "offroll") offroll += 1;
      else onroll += 1;
    }

    return {
      totalHeadcount: list.length,
      onroll,
      offroll,
      byDepartment,
      byLocation,
      byStatus,
    };
  }
}
