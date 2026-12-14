import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { and, asc, eq } from "drizzle-orm";
import {
  APP_ERROR_CODE,
  type CreateAreaDto,
  type CreateBandDto,
  type CreateClusterDto,
  type CreateContractorDto,
  type CreateDepartmentDto,
  type CreateDesignationDto,
  type CreateGradeDto,
  type CreateLetterTemplateDto,
  type CreateLocationDto,
  type CreateNoticePeriodDto,
  type CreateRegionDto,
  type CreateResignationReasonDto,
  type CreateSubDepartmentDto,
} from "@hrms/contracts";
import {
  areas,
  bands,
  cityCategories,
  clearanceSetups,
  clusters,
  contractors,
  departments,
  designations,
  exitStatuses,
  financialYears,
  grades,
  letterTemplates,
  locations,
  noticePeriodMasters,
  promotionCycles,
  regions,
  resignationReasons,
  states,
  subDepartments,
} from "@hrms/db";
import type { RequestActor } from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { AuditService } from "../../common/services/audit.service.js";
import { DbService } from "../../common/services/db.service.js";

function mapPgUniqueError(err: unknown, label: string): never {
  const code = (err as { code?: string; cause?: { code?: string } })?.code ??
    (err as { cause?: { code?: string } })?.cause?.code;
  if (code === "23505") {
    throw new AppHttpException(
      APP_ERROR_CODE.CONFLICT,
      `${label} with this code already exists in your organization.`,
      HttpStatus.CONFLICT
    );
  }
  throw err;
}

@Injectable()
export class MastersService {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  async getOverview(actor: RequestActor) {
    return this.db.withActor(actor, async (tx) => {
      const [
        allStates,
        orgCityCats,
        orgRegions,
        orgAreas,
        orgClusters,
        orgLocations,
        orgDepartments,
        orgSubDepts,
        orgBands,
        orgGrades,
        orgDesignations,
        orgNoticePeriods,
        orgResigReasons,
        orgExitStatuses,
        orgClearanceSetups,
        orgLetterTemplates,
        orgContractors,
        orgFys,
        orgPromoCycles,
      ] = await Promise.all([
        tx.select().from(states).orderBy(asc(states.name)),
        tx.select().from(cityCategories).orderBy(asc(cityCategories.name)),
        tx.select().from(regions).orderBy(asc(regions.name)),
        tx.select().from(areas).orderBy(asc(areas.name)),
        tx.select().from(clusters).orderBy(asc(clusters.name)),
        tx.select().from(locations).orderBy(asc(locations.name)),
        tx.select().from(departments).orderBy(asc(departments.name)),
        tx.select().from(subDepartments).orderBy(asc(subDepartments.name)),
        tx.select().from(bands).orderBy(asc(bands.level), asc(bands.name)),
        tx.select().from(grades).orderBy(asc(grades.minSensitivityRank), asc(grades.name)),
        tx.select().from(designations).orderBy(asc(designations.name)),
        tx.select().from(noticePeriodMasters).orderBy(asc(noticePeriodMasters.name)),
        tx.select().from(resignationReasons).orderBy(asc(resignationReasons.name)),
        tx.select().from(exitStatuses).orderBy(asc(exitStatuses.name)),
        tx.select().from(clearanceSetups).orderBy(asc(clearanceSetups.displayOrder)),
        tx.select().from(letterTemplates).orderBy(asc(letterTemplates.name)),
        tx.select().from(contractors).orderBy(asc(contractors.name)),
        tx.select().from(financialYears).orderBy(asc(financialYears.startDate)),
        tx.select().from(promotionCycles).orderBy(asc(promotionCycles.startDate)),
      ]);

      return {
        states: allStates,
        cityCategories: orgCityCats,
        regions: orgRegions,
        areas: orgAreas,
        clusters: orgClusters,
        locations: orgLocations,
        departments: orgDepartments,
        subDepartments: orgSubDepts,
        bands: orgBands,
        grades: orgGrades,
        designations: orgDesignations,
        noticePeriods: orgNoticePeriods,
        resignationReasons: orgResigReasons,
        exitStatuses: orgExitStatuses,
        clearanceSetups: orgClearanceSetups,
        letterTemplates: orgLetterTemplates,
        contractors: orgContractors,
        financialYears: orgFys,
        promotionCycles: orgPromoCycles,
      };
    });
  }

  async createRegion(actor: RequestActor, dto: CreateRegionDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(regions)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create region");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.region_created",
          resourceType: "region",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Region");
    }
  }

  async createArea(actor: RequestActor, dto: CreateAreaDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const reg = await tx
          .select({ id: regions.id })
          .from(regions)
          .where(and(eq(regions.id, dto.regionId), eq(regions.organizationId, actor.organizationId)))
          .limit(1);
        if (!reg[0]) {
          throw new AppHttpException(
            APP_ERROR_CODE.NOT_FOUND,
            "Parent region not found in your organization.",
            HttpStatus.BAD_REQUEST
          );
        }
        const rows = await tx
          .insert(areas)
          .values({
            organizationId: actor.organizationId,
            regionId: dto.regionId,
            code: dto.code,
            name: dto.name,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create area");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.area_created",
          resourceType: "area",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Area");
    }
  }

  async createCluster(actor: RequestActor, dto: CreateClusterDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(clusters)
          .values({
            organizationId: actor.organizationId,
            regionId: dto.regionId,
            areaId: dto.areaId,
            code: dto.code,
            name: dto.name,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create cluster");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.cluster_created",
          resourceType: "cluster",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Cluster");
    }
  }

  async createLocation(actor: RequestActor, dto: CreateLocationDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(locations)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            shortCode: dto.shortCode ?? dto.code.slice(0, 6),
            name: dto.name,
            locationType: dto.locationType,
            regionId: dto.regionId ?? null,
            areaId: dto.areaId ?? null,
            clusterId: dto.clusterId ?? null,
            stateId: dto.stateId ?? null,
            cityCategoryId: dto.cityCategoryId ?? null,
            city: dto.city ?? null,
            address: dto.address ?? null,
            postalCode: dto.postalCode ?? null,
            pfApplicable: dto.pfApplicable,
            esicApplicable: dto.esicApplicable,
            lwfApplicable: dto.lwfApplicable,
            ptaxApplicable: dto.ptaxApplicable,
            locationEmail: dto.locationEmail || null,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create location");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.location_created",
          resourceType: "location",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Location");
    }
  }

  async createDepartment(
    actor: RequestActor,
    dto: CreateDepartmentDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(departments)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            departmentType: dto.departmentType,
            costCentreCode: dto.costCentreCode ?? null,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create department");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.department_created",
          resourceType: "department",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Department");
    }
  }

  async createSubDepartment(
    actor: RequestActor,
    dto: CreateSubDepartmentDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(subDepartments)
          .values({
            organizationId: actor.organizationId,
            departmentId: dto.departmentId,
            code: dto.code,
            name: dto.name,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create sub-department");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.sub_department_created",
          resourceType: "sub_department",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Sub-department");
    }
  }

  async createBand(actor: RequestActor, dto: CreateBandDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(bands)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            level: dto.level,
            description: dto.description ?? null,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create band");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.band_created",
          resourceType: "band",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Band");
    }
  }

  async createGrade(actor: RequestActor, dto: CreateGradeDto, ip?: string) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(grades)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            bandId: dto.bandId ?? null,
            minSensitivityRank: dto.minSensitivityRank,
            isConfidentialCompDefault: dto.isConfidentialCompDefault,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create grade");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.grade_created",
          resourceType: "grade",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Grade");
    }
  }

  async createDesignation(
    actor: RequestActor,
    dto: CreateDesignationDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(designations)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            departmentId: dto.departmentId ?? null,
            bandId: dto.bandId ?? null,
            requiresBgv: dto.requiresBgv,
            keyResponsibilities: dto.keyResponsibilities ?? null,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create designation");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.designation_created",
          resourceType: "designation",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Designation");
    }
  }

  async createNoticePeriod(
    actor: RequestActor,
    dto: CreateNoticePeriodDto,
    ip?: string
  ) {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .insert(noticePeriodMasters)
        .values({
          organizationId: actor.organizationId,
          name: dto.name,
          departmentId: dto.departmentId ?? null,
          designationId: dto.designationId ?? null,
          employmentType: dto.employmentType,
          noticeDays: dto.noticeDays,
          probationNoticeDays: dto.probationNoticeDays,
        })
        .returning();
      const created = rows[0];
      if (!created) throw new Error("Failed to create notice period");
      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "masters.notice_period_created",
        resourceType: "notice_period_master",
        resourceId: created.id,
        ipAddress: ip ?? null,
        diffJson: dto,
      });
      return created;
    });
  }

  async createResignationReason(
    actor: RequestActor,
    dto: CreateResignationReasonDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(resignationReasons)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            isVoluntary: dto.isVoluntary,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create resignation reason");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.resignation_reason_created",
          resourceType: "resignation_reason",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Resignation reason");
    }
  }

  async createLetterTemplate(
    actor: RequestActor,
    dto: CreateLetterTemplateDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(letterTemplates)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            templateType: dto.templateType,
            languageCode: dto.languageCode,
            subject: dto.subject ?? null,
            bodyHtml: dto.bodyHtml,
            acknowledgementRequired: dto.acknowledgementRequired,
            signatureRequired: dto.signatureRequired,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create letter template");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.letter_template_created",
          resourceType: "letter_template",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: { code: dto.code, name: dto.name, templateType: dto.templateType },
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Letter template");
    }
  }

  async createContractor(
    actor: RequestActor,
    dto: CreateContractorDto,
    ip?: string
  ) {
    try {
      return await this.db.withActor(actor, async (tx) => {
        const rows = await tx
          .insert(contractors)
          .values({
            organizationId: actor.organizationId,
            code: dto.code,
            name: dto.name,
            licenseNumber: dto.licenseNumber ?? null,
            contactName: dto.contactName ?? null,
            contactPhone: dto.contactPhone ?? null,
            contactEmail: dto.contactEmail || null,
            address: dto.address ?? null,
          })
          .returning();
        const created = rows[0];
        if (!created) throw new Error("Failed to create contractor");
        await this.audit.log(tx, {
          organizationId: actor.organizationId,
          actorUserId: actor.userId,
          action: "masters.contractor_created",
          resourceType: "contractor",
          resourceId: created.id,
          ipAddress: ip ?? null,
          diffJson: dto,
        });
        return created;
      });
    } catch (err) {
      mapPgUniqueError(err, "Contractor");
    }
  }
}
