import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { and, asc, desc, eq, sql } from "drizzle-orm";
import {
  APP_ERROR_CODE,
  type AbscondingActionDto,
  type AcknowledgeLetterDto,
  type ActionConfirmationDto,
  type AddPipEventDto,
  type CompleteFnfDto,
  type CreateAbscondingDto,
  type CreateConfirmationDto,
  type CreatePipDto,
  type CreatePromotionDto,
  type CreateTransferDto,
  type IssueLetterDto,
  type ReviewResignationDto,
  type SubmitResignationDto,
  type UpdateClearanceReviewDto,
  type WithdrawResignationDto,
  type WorkflowDecisionDto,
} from "@hrms/contracts";
import {
  addDaysIso,
  calculateNoticeAndShortfall,
  evaluateAbscondingStage,
  renderLetterTemplate,
  type AbscondingHrDecision,
} from "@hrms/calc-engine";
import {
  abscondingCases,
  authSessions,
  clearanceSetups,
  departments,
  designations,
  employeeClearanceReviews,
  employeeClearances,
  employeeConfirmations,
  employeeTransfers,
  employees,
  letterIssuances,
  letterTemplates,
  locations,
  organizations,
  pipCases,
  pipTimelineEvents,
  promotionRequests,
  resignations,
  users,
  type HrmsDb,
} from "@hrms/db";
import { assertNoSelfApproval } from "@hrms/security";
import type { RequestActor } from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { AuditService } from "../../common/services/audit.service.js";
import { DbService } from "../../common/services/db.service.js";
import { RedisService } from "../../common/services/redis.service.js";
import { EmployeesService } from "./employees.service.js";

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

@Injectable()
export class LifecycleService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(AuditService) private readonly audit: AuditService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(EmployeesService) private readonly employeesService: EmployeesService
  ) {}

  private async nextLetterRef(tx: HrmsDb, orgId: string): Promise<string> {
    const orgRows = await tx
      .select({ code: organizations.code })
      .from(organizations)
      .where(eq(organizations.id, orgId))
      .limit(1);
    const prefix = `${orgRows[0]?.code ?? "ORG"}-LTR`;
    const res = await tx.execute<{ current_value: string; padding: number }>(
      sql`INSERT INTO tenant_sequences (organization_id, sequence_key, prefix, current_value, padding)
          VALUES (${orgId}, 'letter_ref', ${prefix}, 10, 4)
          ON CONFLICT (organization_id, sequence_key, prefix)
          DO UPDATE SET current_value = tenant_sequences.current_value + 1, updated_at = now()
          RETURNING current_value, padding`
    );
    const row = res.rows[0];
    return `${prefix}-${String(Number(row?.current_value ?? 10)).padStart(Number(row?.padding ?? 4), "0")}`;
  }

  private async getEmployeeNamesMap(tx: HrmsDb): Promise<Map<string, { fullName: string; employeeCode: string }>> {
    const rows = await tx
      .select({
        id: employees.id,
        fullName: employees.fullName,
        employeeCode: employees.employeeCode,
      })
      .from(employees);
    return new Map(rows.map((r) => [r.id, r]));
  }

  // ---- 1. TRANSFERS (Permanent & Deputation with Atomic ltree Subtree Rebuild) ----
  async listTransfers(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap, locs, depts] = await Promise.all([
        tx.select().from(employeeTransfers).orderBy(desc(employeeTransfers.createdAt)),
        this.getEmployeeNamesMap(tx),
        tx.select({ id: locations.id, name: locations.name }).from(locations),
        tx.select({ id: departments.id, name: departments.name }).from(departments),
      ]);
      const locMap = new Map(locs.map((l) => [l.id, l.name]));
      const deptMap = new Map(depts.map((d) => [d.id, d.name]));

      return rows.map((t) => ({
        ...t,
        employeeName: empMap.get(t.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(t.employeeId)?.employeeCode ?? "",
        fromLocationName: t.fromLocationId ? (locMap.get(t.fromLocationId) ?? null) : null,
        toLocationName: t.toLocationId ? (locMap.get(t.toLocationId) ?? null) : null,
        fromDepartmentName: t.fromDepartmentId ? (deptMap.get(t.fromDepartmentId) ?? null) : null,
        toDepartmentName: t.toDepartmentId ? (deptMap.get(t.toDepartmentId) ?? null) : null,
      }));
    });
  }

  async createTransfer(actor: RequestActor, dto: CreateTransferDto, ip?: string) {
    if (dto.category === "deputation" && (!dto.toDate || dto.toDate < dto.fromDate)) {
      throw new AppHttpException(
        APP_ERROR_CODE.VALIDATION_FAILED,
        "Deputation transfer requires a valid toDate >= fromDate.",
        HttpStatus.BAD_REQUEST
      );
    }

    return this.db.withActor(actor, async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, dto.employeeId))
        .limit(1);
      const emp = empRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Target employee not found in your scope.",
          HttpStatus.NOT_FOUND
        );
      }

      const inserted = await tx
        .insert(employeeTransfers)
        .values({
          organizationId: actor.organizationId,
          employeeId: emp.id,
          category: dto.category,
          fromLocationId: emp.locationId,
          toLocationId: dto.toLocationId ?? emp.locationId,
          fromDepartmentId: emp.departmentId,
          toDepartmentId: dto.toDepartmentId ?? emp.departmentId,
          fromDesignationId: emp.designationId,
          toDesignationId: dto.toDesignationId ?? emp.designationId,
          fromReportingManagerId: emp.reportingManagerId,
          newReportingManagerId: dto.newReportingManagerId ?? emp.reportingManagerId,
          fromDate: dto.fromDate,
          toDate: dto.category === "permanent" ? null : (dto.toDate ?? null),
          allowanceAmount:
            dto.category === "permanent" ? "0.00" : dto.allowanceAmount.toFixed(2),
          reason: dto.reason,
          status: "pending_approval",
          requestedBy: actor.userId,
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to create transfer");

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.transfer_requested",
        resourceType: "employee_transfer",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
      return created;
    });
  }

  async decideTransfer(
    actor: RequestActor,
    transferId: string,
    approve: boolean,
    dto: WorkflowDecisionDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(employeeTransfers)
        .where(eq(employeeTransfers.id, transferId))
        .limit(1);
      const tr = rows[0];
      if (!tr) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Transfer request not found.",
          HttpStatus.NOT_FOUND
        );
      }
      if (tr.status !== "pending_approval") {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          `Transfer is already ${tr.status}.`,
          HttpStatus.CONFLICT
        );
      }

      // Segregation of Duties: actor can NEVER approve their own transfer!
      assertNoSelfApproval(actor, tr.employeeId);

      if (!approve) {
        const updated = await tx
          .update(employeeTransfers)
          .set({
            status: "rejected",
            approvedBy: actor.userId,
            approvedAt: new Date(),
            rejectionReason: dto.comments ?? "Rejected",
            updatedAt: new Date(),
          })
          .where(eq(employeeTransfers.id, tr.id))
          .returning();
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "hr.transfer_rejected",
          resourceType: "employee_transfer",
          resourceId: tr.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return updated[0];
      }

      // Apply transfer atomically to employee + rebuild PostgreSQL ltree org_path subtree!
      await tx
        .update(employees)
        .set({
          ...(tr.toLocationId ? { locationId: tr.toLocationId } : {}),
          ...(tr.toDepartmentId ? { departmentId: tr.toDepartmentId } : {}),
          ...(tr.toDesignationId ? { designationId: tr.toDesignationId } : {}),
          ...(tr.newReportingManagerId !== tr.fromReportingManagerId
            ? { reportingManagerId: tr.newReportingManagerId }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(employees.id, tr.employeeId));

      if (tr.newReportingManagerId !== tr.fromReportingManagerId) {
        await this.employeesService.rebuildSubtreePaths(
          tx,
          actor.organizationId,
          tr.employeeId,
          tr.newReportingManagerId
        );
      }

      const updated = await tx
        .update(employeeTransfers)
        .set({
          status: "completed",
          approvedBy: actor.userId,
          approvedAt: new Date(),
          appliedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(employeeTransfers.id, tr.id))
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.transfer_approved_and_applied",
        resourceType: "employee_transfer",
        resourceId: tr.id,
        ipAddress: ip ?? null,
        diffJson: { employeeId: tr.employeeId, toLocationId: tr.toLocationId },
      });

      return updated[0];
    });
  }

  // ---- 2. PROBATION / INTERNSHIP CONFIRMATIONS ----
  async listConfirmations(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap] = await Promise.all([
        tx
          .select()
          .from(employeeConfirmations)
          .orderBy(desc(employeeConfirmations.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);
      return rows.map((c) => ({
        ...c,
        employeeName: empMap.get(c.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(c.employeeId)?.employeeCode ?? "",
      }));
    });
  }

  async createConfirmation(actor: RequestActor, dto: CreateConfirmationDto) {
    return this.db.withActor(actor, async (tx) => {
      const inserted = await tx
        .insert(employeeConfirmations)
        .values({
          organizationId: actor.organizationId,
          employeeId: dto.employeeId,
          confirmationType: dto.confirmationType,
          dueDate: dto.dueDate,
          approvalStatus: "pending",
        })
        .returning();
      return inserted[0];
    });
  }

  async actionConfirmation(
    actor: RequestActor,
    confirmationId: string,
    dto: ActionConfirmationDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(employeeConfirmations)
        .where(eq(employeeConfirmations.id, confirmationId))
        .limit(1);
      const conf = rows[0];
      if (!conf) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Confirmation record not found.",
          HttpStatus.NOT_FOUND
        );
      }

      assertNoSelfApproval(actor, conf.employeeId);

      const now = todayIso();
      let nextStatus = conf.approvalStatus;
      let nextDueDate = conf.dueDate;
      let nextConfirmationDate = conf.confirmationDate;
      let isExtended = conf.isExtended;
      let extendedByDays = conf.extendedByDays ?? 0;

      if (dto.action === "recommend") {
        nextStatus = "recommended";
      } else if (dto.action === "confirm") {
        nextStatus = "confirmed";
        nextConfirmationDate = now;
        await tx
          .update(employees)
          .set({
            dateOfConfirmation: now,
            employmentType: "full_time",
            updatedAt: new Date(),
          })
          .where(eq(employees.id, conf.employeeId));
      } else if (dto.action === "extend") {
        const addDays = dto.extendedByDays ?? 30;
        nextStatus = "extended";
        isExtended = true;
        extendedByDays = (conf.extendedByDays ?? 0) + addDays;
        nextDueDate = addDaysIso(conf.dueDate, addDays);
        await tx
          .update(employees)
          .set({ probationEndDate: nextDueDate, updatedAt: new Date() })
          .where(eq(employees.id, conf.employeeId));
      } else if (dto.action === "reject") {
        nextStatus = "rejected";
      }

      const updated = await tx
        .update(employeeConfirmations)
        .set({
          approvalStatus: nextStatus,
          dueDate: nextDueDate,
          confirmationDate: nextConfirmationDate,
          isExtended,
          extendedByDays,
          ...(dto.rating !== undefined ? { rating: dto.rating.toFixed(2) } : {}),
          ...(dto.action === "recommend"
            ? { recommendedBy: actor.userId, managerFeedback: dto.feedback ?? null }
            : { confirmedBy: actor.userId, hrRemark: dto.feedback ?? null }),
          updatedAt: new Date(),
        })
        .where(eq(employeeConfirmations.id, conf.id))
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: `hr.confirmation_${dto.action}`,
        resourceType: "employee_confirmation",
        resourceId: conf.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return updated[0];
    });
  }

  // ---- 3. PROMOTIONS ----
  async listPromotions(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap, desigs] = await Promise.all([
        tx
          .select()
          .from(promotionRequests)
          .orderBy(desc(promotionRequests.createdAt)),
        this.getEmployeeNamesMap(tx),
        tx.select({ id: designations.id, name: designations.name }).from(designations),
      ]);
      const dMap = new Map(desigs.map((d) => [d.id, d.name]));
      return rows.map((p) => ({
        ...p,
        employeeName: empMap.get(p.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(p.employeeId)?.employeeCode ?? "",
        currentDesignationName: p.currentDesignationId
          ? (dMap.get(p.currentDesignationId) ?? null)
          : null,
        targetDesignationName: p.targetDesignationId
          ? (dMap.get(p.targetDesignationId) ?? null)
          : null,
      }));
    });
  }

  async createPromotion(actor: RequestActor, dto: CreatePromotionDto, ip?: string) {
    return this.db.withActor(actor, async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, dto.employeeId))
        .limit(1);
      const emp = empRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Employee not found.",
          HttpStatus.NOT_FOUND
        );
      }

      const inserted = await tx
        .insert(promotionRequests)
        .values({
          organizationId: actor.organizationId,
          employeeId: emp.id,
          promotionCycleId: dto.promotionCycleId ?? null,
          source: "manual",
          currentDesignationId: emp.designationId,
          currentGradeId: emp.gradeId,
          targetDesignationId: dto.targetDesignationId,
          targetGradeId: dto.targetGradeId ?? emp.gradeId,
          justification: dto.justification,
          keyAchievements: dto.keyAchievements ?? null,
          preferredEffectiveDate: dto.preferredEffectiveDate,
          status: "submitted",
          requestedBy: actor.userId,
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to create promotion request");

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.promotion_requested",
        resourceType: "promotion_request",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
      return created;
    });
  }

  async decidePromotion(
    actor: RequestActor,
    promotionId: string,
    approve: boolean,
    dto: WorkflowDecisionDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(promotionRequests)
        .where(eq(promotionRequests.id, promotionId))
        .limit(1);
      const promo = rows[0];
      if (!promo) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Promotion request not found.",
          HttpStatus.NOT_FOUND
        );
      }
      assertNoSelfApproval(actor, promo.employeeId);

      const effDate = dto.effectiveDate ?? promo.preferredEffectiveDate;
      if (approve) {
        await tx
          .update(employees)
          .set({
            ...(promo.targetDesignationId
              ? { designationId: promo.targetDesignationId }
              : {}),
            ...(promo.targetGradeId ? { gradeId: promo.targetGradeId } : {}),
            designationEffectiveDate: effDate,
            promotionDate: effDate,
            updatedAt: new Date(),
          })
          .where(eq(employees.id, promo.employeeId));
      }

      const updated = await tx
        .update(promotionRequests)
        .set({
          status: approve ? "completed" : "rejected",
          approvedEffectiveDate: approve ? effDate : null,
          approvedBy: actor.userId,
          approvedAt: new Date(),
          rejectionReason: approve ? null : (dto.comments ?? "Rejected"),
          updatedAt: new Date(),
        })
        .where(eq(promotionRequests.id, promo.id))
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: approve ? "hr.promotion_approved" : "hr.promotion_rejected",
        resourceType: "promotion_request",
        resourceId: promo.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
      return updated[0];
    });
  }

  // ---- 4. PERFORMANCE IMPROVEMENT PLANS (PIP) ----
  async listPips(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, events, empMap] = await Promise.all([
        tx.select().from(pipCases).orderBy(desc(pipCases.createdAt)),
        tx.select().from(pipTimelineEvents).orderBy(asc(pipTimelineEvents.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);
      const evByPip = new Map<string, typeof events>();
      for (const ev of events) {
        const arr = evByPip.get(ev.pipCaseId) ?? [];
        arr.push(ev);
        evByPip.set(ev.pipCaseId, arr);
      }
      return rows.map((p) => ({
        ...p,
        employeeName: empMap.get(p.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(p.employeeId)?.employeeCode ?? "",
        events: evByPip.get(p.id) ?? [],
      }));
    });
  }

  async createPip(actor: RequestActor, dto: CreatePipDto, ip?: string) {
    return this.db.withActor(actor, async (tx) => {
      assertNoSelfApproval(actor, dto.employeeId);
      const inserted = await tx
        .insert(pipCases)
        .values({
          organizationId: actor.organizationId,
          employeeId: dto.employeeId,
          startDate: dto.startDate,
          endDate: dto.endDate,
          reason: dto.reason,
          improvementGoals: dto.improvementGoals,
          milestones: dto.milestones,
          status: "active",
          initiatedBy: actor.userId,
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to create PIP case");

      await tx.insert(pipTimelineEvents).values({
        organizationId: actor.organizationId,
        pipCaseId: created.id,
        employeeId: dto.employeeId,
        eventType: "check_in",
        actorUserId: actor.userId,
        notes: `PIP initiated (${dto.startDate} to ${dto.endDate}): ${dto.reason}`,
      });

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.pip_created",
        resourceType: "pip_case",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: { employeeId: dto.employeeId, startDate: dto.startDate, endDate: dto.endDate },
      });
      return created;
    });
  }

  async addPipEvent(
    actor: RequestActor,
    pipId: string,
    dto: AddPipEventDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(pipCases)
        .where(eq(pipCases.id, pipId))
        .limit(1);
      const pip = rows[0];
      if (!pip) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "PIP case not found.",
          HttpStatus.NOT_FOUND
        );
      }

      const evInserted = await tx
        .insert(pipTimelineEvents)
        .values({
          organizationId: actor.organizationId,
          pipCaseId: pip.id,
          employeeId: pip.employeeId,
          eventType: dto.eventType,
          actorUserId: actor.userId,
          notes: dto.notes,
        })
        .returning();

      if (dto.eventType === "closure" && dto.outcome) {
        await tx
          .update(pipCases)
          .set({
            status: dto.outcome === "separated" ? "terminated" : "completed",
            outcome: dto.outcome,
            closedBy: actor.userId,
            closedAt: new Date(),
            updatedAt: new Date(),
          })
          .where(eq(pipCases.id, pip.id));
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.pip_event_added",
        resourceType: "pip_case",
        resourceId: pip.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return evInserted[0];
    });
  }

  // ---- 5. RESIGNATIONS, CLEARANCE (NO-DUES) & FnF ----
  async listResignations(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap] = await Promise.all([
        tx.select().from(resignations).orderBy(desc(resignations.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);
      return rows.map((r) => ({
        ...r,
        employeeName: empMap.get(r.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(r.employeeId)?.employeeCode ?? "",
      }));
    });
  }

  async submitResignation(
    actor: RequestActor,
    dto: SubmitResignationDto,
    ip?: string
  ) {
    const targetEmpId = dto.employeeId ?? actor.employeeId;
    if (!targetEmpId) {
      throw new AppHttpException(
        APP_ERROR_CODE.VALIDATION_FAILED,
        "Employee ID is required to submit resignation.",
        HttpStatus.BAD_REQUEST
      );
    }

    const onBehalf = Boolean(dto.employeeId && dto.employeeId !== actor.employeeId);
    if (onBehalf && !actor.permissions.includes("hr.employees:manage") && actor.maxRank < 7) {
      throw new AppHttpException(
        APP_ERROR_CODE.FORBIDDEN_PERMISSION,
        "Only HR can submit a resignation on behalf of another employee.",
        HttpStatus.FORBIDDEN
      );
    }

    return this.db.withActor(actor, async (tx) => {
      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, targetEmpId))
        .limit(1);
      const emp = empRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Employee not found.",
          HttpStatus.NOT_FOUND
        );
      }

      const submissionDate = todayIso();
      const calc = calculateNoticeAndShortfall(
        submissionDate,
        dto.requestedRelievingDate,
        emp.noticePeriodDays
      );

      const inserted = await tx
        .insert(resignations)
        .values({
          organizationId: actor.organizationId,
          employeeId: emp.id,
          submittedBy: actor.userId,
          submittedOnBehalf: onBehalf,
          reasonId: dto.reasonId ?? null,
          comments: dto.comments ?? null,
          submissionDate,
          requestedRelievingDate: dto.requestedRelievingDate,
          noticePeriodDays: emp.noticePeriodDays,
          minimumRelievingDate: calc.minimumRelievingDate,
          shortfallDays: calc.shortfallDays,
          lastWorkingDay: calc.effectiveLastWorkingDay,
          status: "submitted",
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to submit resignation");

      await tx
        .update(employees)
        .set({
          appliedForResignation: true,
          resignDate: submissionDate,
          lastWorkingDay: calc.effectiveLastWorkingDay,
          updatedAt: new Date(),
        })
        .where(eq(employees.id, emp.id));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.resignation_submitted",
        resourceType: "resignation",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: {
          employeeId: emp.id,
          shortfallDays: calc.shortfallDays,
          lastWorkingDay: calc.effectiveLastWorkingDay,
        },
      });

      return created;
    });
  }

  async reviewResignation(
    actor: RequestActor,
    resignationId: string,
    dto: ReviewResignationDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(resignations)
        .where(eq(resignations.id, resignationId))
        .limit(1);
      const resig = rows[0];
      if (!resig) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Resignation record not found.",
          HttpStatus.NOT_FOUND
        );
      }

      // Segregation of Duties: NEVER self-approve own resignation!
      assertNoSelfApproval(actor, resig.employeeId);

      const nextLwd = dto.lastWorkingDay ?? resig.lastWorkingDay;
      let nextStatus = resig.status;
      const patch: Record<string, unknown> = {
        lastWorkingDay: nextLwd,
        updatedAt: new Date(),
      };

      if (dto.action === "manager_approve") {
        nextStatus = "manager_approved";
        patch.managerReviewedBy = actor.userId;
        patch.managerComments = dto.comments ?? null;
        patch.managerReviewedAt = new Date();
      } else if (dto.action === "manager_reject") {
        nextStatus = "manager_rejected";
        patch.managerReviewedBy = actor.userId;
        patch.managerComments = dto.comments ?? null;
        patch.managerReviewedAt = new Date();
      } else if (dto.action === "hr_approve") {
        if (!actor.permissions.includes("hr.clearance:manage") && actor.maxRank < 7) {
          throw new AppHttpException(
            APP_ERROR_CODE.FORBIDDEN_PERMISSION,
            "Only HR can finalize resignation approval and initiate clearance.",
            HttpStatus.FORBIDDEN
          );
        }
        nextStatus = "hr_approved";
        patch.hrReviewedBy = actor.userId;
        patch.hrComments = dto.comments ?? null;
        patch.hrReviewedAt = new Date();
        patch.desirableStatus = dto.desirableStatus ?? "desirable";
      } else if (dto.action === "hr_reject") {
        nextStatus = "hr_rejected";
        patch.hrReviewedBy = actor.userId;
        patch.hrComments = dto.comments ?? null;
        patch.hrReviewedAt = new Date();
      }

      patch.status = nextStatus;

      const updated = await tx
        .update(resignations)
        .set(patch)
        .where(eq(resignations.id, resig.id))
        .returning();

      // On HR Approval -> move employee to `on_notice` & auto-spawn Multi-Dept Clearance (No-Dues)!
      if (dto.action === "hr_approve") {
        await tx
          .update(employees)
          .set({
            employeeStatus: "on_notice",
            lastWorkingDay: nextLwd,
            desirableExitStatus: dto.desirableStatus ?? "desirable",
            fnfStatus: "pending",
            updatedAt: new Date(),
          })
          .where(eq(employees.id, resig.employeeId));

        const existingClearance = await tx
          .select({ id: employeeClearances.id })
          .from(employeeClearances)
          .where(eq(employeeClearances.resignationId, resig.id))
          .limit(1);

        if (!existingClearance[0]) {
          const clRows = await tx
            .insert(employeeClearances)
            .values({
              organizationId: actor.organizationId,
              employeeId: resig.employeeId,
              resignationId: resig.id,
              status: "in_progress",
              fnfStatus: "pending",
            })
            .returning();
          const clearance = clRows[0];
          if (clearance) {
            const setups = await tx
              .select()
              .from(clearanceSetups)
              .orderBy(asc(clearanceSetups.displayOrder));
            const deptNames =
              setups.length > 0
                ? setups.map((s) => s.departmentName)
                : ["Reporting Manager", "IT & Access Control", "Finance & Payroll", "Human Resources"];

            for (const deptName of deptNames) {
              await tx.insert(employeeClearanceReviews).values({
                organizationId: actor.organizationId,
                clearanceId: clearance.id,
                employeeId: resig.employeeId,
                departmentName: deptName,
                status: "pending",
              });
            }
          }
        }
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: `hr.resignation_${dto.action}`,
        resourceType: "resignation",
        resourceId: resig.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return updated[0];
    });
  }

  async withdrawResignation(
    actor: RequestActor,
    resignationId: string,
    dto: WithdrawResignationDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(resignations)
        .where(eq(resignations.id, resignationId))
        .limit(1);
      const resig = rows[0];
      if (!resig) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Resignation not found.",
          HttpStatus.NOT_FOUND
        );
      }
      if (resig.status === "hr_approved") {
        throw new AppHttpException(
          APP_ERROR_CODE.CONFLICT,
          "Cannot self-withdraw after HR approval; contact HR.",
          HttpStatus.CONFLICT
        );
      }

      const updated = await tx
        .update(resignations)
        .set({
          status: "withdrawn",
          isWithdrawn: true,
          withdrawnReason: dto.reason,
          updatedAt: new Date(),
        })
        .where(eq(resignations.id, resig.id))
        .returning();

      await tx
        .update(employees)
        .set({
          appliedForResignation: false,
          employeeStatus: "active",
          resignDate: null,
          lastWorkingDay: null,
          updatedAt: new Date(),
        })
        .where(eq(employees.id, resig.employeeId));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.resignation_withdrawn",
        resourceType: "resignation",
        resourceId: resig.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });

      return updated[0];
    });
  }

  // ---- 6. CLEARANCE (NO-DUES) & FULL & FINAL (FnF) ----
  async listClearances(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [clearances, reviews, empMap] = await Promise.all([
        tx
          .select()
          .from(employeeClearances)
          .orderBy(desc(employeeClearances.createdAt)),
        tx
          .select()
          .from(employeeClearanceReviews)
          .orderBy(asc(employeeClearanceReviews.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);

      const revByCl = new Map<string, typeof reviews>();
      for (const r of reviews) {
        const list = revByCl.get(r.clearanceId) ?? [];
        list.push(r);
        revByCl.set(r.clearanceId, list);
      }

      return clearances.map((c) => ({
        ...c,
        employeeName: empMap.get(c.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(c.employeeId)?.employeeCode ?? "",
        reviews: revByCl.get(c.id) ?? [],
      }));
    });
  }

  async updateClearanceReview(
    actor: RequestActor,
    clearanceId: string,
    reviewId: string,
    dto: UpdateClearanceReviewDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(employeeClearanceReviews)
        .where(
          and(
            eq(employeeClearanceReviews.id, reviewId),
            eq(employeeClearanceReviews.clearanceId, clearanceId)
          )
        )
        .limit(1);
      const rev = rows[0];
      if (!rev) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Clearance review task not found.",
          HttpStatus.NOT_FOUND
        );
      }
      assertNoSelfApproval(actor, rev.employeeId);

      const updated = await tx
        .update(employeeClearanceReviews)
        .set({
          status: dto.status,
          recoveryAmount: dto.recoveryAmount.toFixed(2),
          remark: dto.remark ?? null,
          reviewerUserId: actor.userId,
          reviewedAt: new Date(),
        })
        .where(eq(employeeClearanceReviews.id, rev.id))
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.clearance_dept_signoff",
        resourceType: "employee_clearance",
        resourceId: clearanceId,
        ipAddress: ip ?? null,
        diffJson: { departmentName: rev.departmentName, ...dto },
      });

      return updated[0];
    });
  }

  async completeFnf(
    actor: RequestActor,
    clearanceId: string,
    dto: CompleteFnfDto,
    ip?: string
  ) {
    let exitedUserId: string | null = null;

    const result = await this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(employeeClearances)
        .where(eq(employeeClearances.id, clearanceId))
        .limit(1);
      const cl = rows[0];
      if (!cl) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Clearance record not found.",
          HttpStatus.NOT_FOUND
        );
      }
      assertNoSelfApproval(actor, cl.employeeId);

      const reviews = await tx
        .select()
        .from(employeeClearanceReviews)
        .where(eq(employeeClearanceReviews.clearanceId, cl.id));

      const pendingDepts = reviews
        .filter((r) => r.status !== "cleared" && r.status !== "cleared_with_recovery")
        .map((r) => r.departmentName);
      if (pendingDepts.length > 0) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          `Cannot complete FnF while departmental clearances are pending: ${pendingDepts.join(", ")}`,
          HttpStatus.BAD_REQUEST
        );
      }

      const deptRecoveries = reviews.reduce(
        (sum, r) => sum + Number(r.recoveryAmount),
        0
      );
      const totalRecovery = deptRecoveries + dto.fnfRecoveryAmount;

      const updatedCl = await tx
        .update(employeeClearances)
        .set({
          status: "completed",
          noticePeriodResolution: dto.noticePeriodResolution,
          fnfStatus: "completed",
          fnfRecoveryAmount: totalRecovery.toFixed(2),
          fnfRecoveryRemark: dto.fnfRecoveryRemark ?? null,
          fnfPersonalEmail: dto.fnfPersonalEmail || null,
          completedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(employeeClearances.id, cl.id))
        .returning();

      const empRows = await tx
        .select()
        .from(employees)
        .where(eq(employees.id, cl.employeeId))
        .limit(1);
      const emp = empRows[0];

      if (emp) {
        const relievingDate = emp.lastWorkingDay ?? todayIso();
        await tx
          .update(employees)
          .set({
            employeeStatus: "exited",
            relievingDate,
            fnfStatus: "completed",
            isAlumni: true,
            isRehireable: dto.isRehireable,
            updatedAt: new Date(),
          })
          .where(eq(employees.id, emp.id));

        // Atomic session revocation & user deactivation for exited employee!
        if (emp.userId) {
          exitedUserId = emp.userId;
          await tx
            .update(users)
            .set({
              status: "inactive",
              permVersion: sql`${users.permVersion} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(users.id, emp.userId));
          await tx
            .update(authSessions)
            .set({ isRevoked: true, revokedReason: "EMPLOYEE_EXITED_FNF" })
            .where(eq(authSessions.userId, emp.userId));
        }

        // Auto-issue Relieving Letter from tenant default template
        const relTpl = await tx
          .select()
          .from(letterTemplates)
          .where(
            and(
              eq(letterTemplates.organizationId, actor.organizationId),
              eq(letterTemplates.templateType, "relieving")
            )
          )
          .limit(1);

        if (relTpl[0]) {
          const orgRows = await tx
            .select()
            .from(organizations)
            .where(eq(organizations.id, actor.organizationId))
            .limit(1);
          const desigRows = emp.designationId
            ? await tx
                .select({ name: designations.name })
                .from(designations)
                .where(eq(designations.id, emp.designationId))
                .limit(1)
            : [];
          const refNo = await this.nextLetterRef(tx, actor.organizationId);
          const html = renderLetterTemplate(relTpl[0].bodyHtml, {
            issueDate: todayIso(),
            letterRefNo: refNo,
            employeeName: emp.fullName,
            employeeCode: emp.employeeCode,
            organizationName: orgRows[0]?.name ?? "",
            organizationLegalName: orgRows[0]?.legalName ?? "",
            designationName: desigRows[0]?.name ?? "Employee",
            joiningDate: emp.joiningDate,
            lastWorkingDay: relievingDate,
          });
          await tx.insert(letterIssuances).values({
            organizationId: actor.organizationId,
            employeeId: emp.id,
            letterTemplateId: relTpl[0].id,
            letterRefNo: refNo,
            letterType: "relieving",
            title: `Relieving Letter — ${emp.fullName}`,
            renderedHtml: html,
            acknowledgementRequired: false,
            signatureRequired: false,
            status: "sent",
            issuedBy: actor.userId,
          });
        }
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.fnf_completed_employee_exited",
        resourceType: "employee_clearance",
        resourceId: cl.id,
        ipAddress: ip ?? null,
        diffJson: {
          employeeId: cl.employeeId,
          totalRecovery,
          isRehireable: dto.isRehireable,
        },
      });

      return updatedCl[0];
    });

    if (exitedUserId) {
      await this.redis.publishRbacInvalidation(exitedUserId);
    }
    return result;
  }

  // ---- 7. ABSCONDING CASES (Hard Safety Rule: Never Auto-Terminate Without HR Decision!) ----
  async listAbsconding(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap] = await Promise.all([
        tx.select().from(abscondingCases).orderBy(desc(abscondingCases.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);
      return rows.map((a) => ({
        ...a,
        employeeName: empMap.get(a.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(a.employeeId)?.employeeCode ?? "",
      }));
    });
  }

  async createAbsconding(
    actor: RequestActor,
    dto: CreateAbscondingDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      assertNoSelfApproval(actor, dto.employeeId);
      const evaluation = evaluateAbscondingStage({
        consecutiveAbsentDays: dto.consecutiveAbsentDays,
        hrDecision: "pending",
        employeeReturned: false,
      });

      const inserted = await tx
        .insert(abscondingCases)
        .values({
          organizationId: actor.organizationId,
          employeeId: dto.employeeId,
          absenceStartDate: dto.absenceStartDate,
          consecutiveAbsentDays: dto.consecutiveAbsentDays,
          stage: evaluation.nextStage,
          hrDecision: "pending",
          timeline: [
            {
              at: new Date().toISOString(),
              stage: evaluation.nextStage,
              note: dto.remarks ?? "Absconding case logged",
              actorId: actor.userId,
            },
          ],
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to create absconding case");

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.absconding_created",
        resourceType: "absconding_case",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
      return { ...created, evaluation };
    });
  }

  async actionAbsconding(
    actor: RequestActor,
    caseId: string,
    dto: AbscondingActionDto,
    ip?: string
  ) {
    let terminatedUserId: string | null = null;

    const result = await this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(abscondingCases)
        .where(eq(abscondingCases.id, caseId))
        .limit(1);
      const ac = rows[0];
      if (!ac) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Absconding case not found.",
          HttpStatus.NOT_FOUND
        );
      }
      assertNoSelfApproval(actor, ac.employeeId);

      const nextDays = dto.consecutiveAbsentDays ?? ac.consecutiveAbsentDays;
      const nextDecision: AbscondingHrDecision =
        dto.action === "hr_decision" && dto.hrDecision
          ? dto.hrDecision
          : (ac.hrDecision as AbscondingHrDecision);
      const returned = dto.action === "mark_returned";

      const evaluation = evaluateAbscondingStage({
        consecutiveAbsentDays: nextDays,
        hrDecision: nextDecision,
        employeeReturned: returned,
      });

      const timeline = [
        ...ac.timeline,
        {
          at: new Date().toISOString(),
          stage: evaluation.nextStage,
          note:
            dto.remarks ??
            `Action=${dto.action}, days=${nextDays}, hrDecision=${nextDecision}`,
          actorId: actor.userId,
        },
      ];

      const updated = await tx
        .update(abscondingCases)
        .set({
          consecutiveAbsentDays: nextDays,
          stage: evaluation.nextStage,
          hrDecision: nextDecision,
          hrDecisionBy: dto.action === "hr_decision" ? actor.userId : ac.hrDecisionBy,
          hrDecisionRemarks: dto.remarks ?? ac.hrDecisionRemarks,
          lastWorkingDay: evaluation.canTerminate ? ac.absenceStartDate : ac.lastWorkingDay,
          timeline,
          updatedAt: new Date(),
        })
        .where(eq(abscondingCases.id, ac.id))
        .returning();

      if (evaluation.canTerminate) {
        const empRows = await tx
          .select({ userId: employees.userId })
          .from(employees)
          .where(eq(employees.id, ac.employeeId))
          .limit(1);
        await tx
          .update(employees)
          .set({
            employeeStatus: "terminated",
            abscondedDate: ac.absenceStartDate,
            lastWorkingDay: ac.absenceStartDate,
            isRehireable: false,
            isAlumni: true,
            updatedAt: new Date(),
          })
          .where(eq(employees.id, ac.employeeId));

        if (empRows[0]?.userId) {
          terminatedUserId = empRows[0].userId;
          await tx
            .update(users)
            .set({ status: "inactive", permVersion: sql`${users.permVersion} + 1` })
            .where(eq(users.id, empRows[0].userId));
          await tx
            .update(authSessions)
            .set({ isRevoked: true, revokedReason: "ABSCONDING_TERMINATED" })
            .where(eq(authSessions.userId, empRows[0].userId));
        }
      }

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: `hr.absconding_${dto.action}`,
        resourceType: "absconding_case",
        resourceId: ac.id,
        ipAddress: ip ?? null,
        diffJson: { ...dto, evaluation },
      });

      return { ...updated[0], evaluation };
    });

    if (terminatedUserId) {
      await this.redis.publishRbacInvalidation(terminatedUserId);
    }
    return result;
  }

  // ---- 8. DYNAMIC LETTER ISSUANCE & EMPLOYEE DIGITAL ACKNOWLEDGEMENT ----
  async listLetters(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [rows, empMap] = await Promise.all([
        tx.select().from(letterIssuances).orderBy(desc(letterIssuances.createdAt)),
        this.getEmployeeNamesMap(tx),
      ]);
      return rows.map((l) => ({
        ...l,
        employeeName: empMap.get(l.employeeId)?.fullName ?? "Unknown",
        employeeCode: empMap.get(l.employeeId)?.employeeCode ?? "",
      }));
    });
  }

  async issueLetter(actor: RequestActor, dto: IssueLetterDto, ip?: string) {
    return this.db.withActor(actor, async (tx) => {
      const [empRows, tplRows, orgRows] = await Promise.all([
        tx.select().from(employees).where(eq(employees.id, dto.employeeId)).limit(1),
        tx
          .select()
          .from(letterTemplates)
          .where(eq(letterTemplates.id, dto.letterTemplateId))
          .limit(1),
        tx
          .select()
          .from(organizations)
          .where(eq(organizations.id, actor.organizationId))
          .limit(1),
      ]);

      const emp = empRows[0];
      const tpl = tplRows[0];
      if (!emp) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Employee not found in your scope.",
          HttpStatus.NOT_FOUND
        );
      }
      if (!tpl) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Letter template not found.",
          HttpStatus.NOT_FOUND
        );
      }

      const [deptRows, desigRows, locRows] = await Promise.all([
        emp.departmentId
          ? tx.select({ name: departments.name }).from(departments).where(eq(departments.id, emp.departmentId)).limit(1)
          : Promise.resolve([]),
        emp.designationId
          ? tx.select({ name: designations.name }).from(designations).where(eq(designations.id, emp.designationId)).limit(1)
          : Promise.resolve([]),
        emp.locationId
          ? tx.select({ name: locations.name }).from(locations).where(eq(locations.id, emp.locationId)).limit(1)
          : Promise.resolve([]),
      ]);

      const letterRefNo = await this.nextLetterRef(tx, actor.organizationId);
      const issueDate = todayIso();
      const vars: Record<string, string | number | null | undefined> = {
        issueDate,
        effectiveDate: dto.effectiveDate ?? issueDate,
        letterRefNo,
        employeeName: emp.fullName,
        employeeCode: emp.employeeCode,
        joiningDate: emp.joiningDate,
        lastWorkingDay: emp.lastWorkingDay ?? "",
        noticePeriodDays: emp.noticePeriodDays,
        organizationName: orgRows[0]?.name ?? "",
        organizationLegalName: orgRows[0]?.legalName ?? "",
        departmentName: deptRows[0]?.name ?? "",
        designationName: desigRows[0]?.name ?? "",
        locationName: locRows[0]?.name ?? "",
        ...(dto.customVariables ?? {}),
      };

      const renderedHtml = renderLetterTemplate(tpl.bodyHtml, vars);
      const title = renderLetterTemplate(tpl.subject ?? tpl.name, vars);

      const inserted = await tx
        .insert(letterIssuances)
        .values({
          organizationId: actor.organizationId,
          employeeId: emp.id,
          letterTemplateId: tpl.id,
          letterRefNo,
          letterType: tpl.templateType,
          title,
          renderedHtml,
          acknowledgementRequired: tpl.acknowledgementRequired,
          signatureRequired: tpl.signatureRequired,
          status: "sent",
          issuedBy: actor.userId,
        })
        .returning();
      const created = inserted[0];
      if (!created) throw new Error("Failed to issue letter");

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.letter_issued",
        resourceType: "letter_issuance",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: { employeeCode: emp.employeeCode, templateCode: tpl.code, letterRefNo },
      });

      return created;
    });
  }

  async acknowledgeLetter(
    actor: RequestActor,
    letterId: string,
    dto: AcknowledgeLetterDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select()
        .from(letterIssuances)
        .where(eq(letterIssuances.id, letterId))
        .limit(1);
      const letter = rows[0];
      if (!letter) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Letter not found.",
          HttpStatus.NOT_FOUND
        );
      }
      if (letter.employeeId !== actor.employeeId) {
        throw new AppHttpException(
          APP_ERROR_CODE.FORBIDDEN_PERMISSION,
          "Only the recipient employee can digitally acknowledge this letter.",
          HttpStatus.FORBIDDEN
        );
      }
      if (letter.signatureRequired && !dto.signatureText?.trim()) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          "Typed digital signature is required to acknowledge this letter.",
          HttpStatus.BAD_REQUEST
        );
      }

      const updated = await tx
        .update(letterIssuances)
        .set({
          status: "acknowledged",
          acknowledgedAt: new Date(),
          signatureText: dto.signatureText?.trim() ?? actor.fullName,
        })
        .where(eq(letterIssuances.id, letter.id))
        .returning();

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "hr.letter_acknowledged",
        resourceType: "letter_issuance",
        resourceId: letter.id,
        ipAddress: ip ?? null,
        diffJson: { letterRefNo: letter.letterRefNo },
      });

      return updated[0];
    });
  }
}
