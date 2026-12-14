import { Body, Controller, Get, Inject, Post, Req } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import {
  CreateAreaSchema,
  CreateBandSchema,
  CreateClusterSchema,
  CreateContractorSchema,
  CreateDepartmentSchema,
  CreateDesignationSchema,
  CreateGradeSchema,
  CreateLetterTemplateSchema,
  CreateLocationSchema,
  CreateNoticePeriodSchema,
  CreateRegionSchema,
  CreateResignationReasonSchema,
  CreateSubDepartmentSchema,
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
  CurrentActor,
  RequirePermission,
  type RequestActor,
} from "../../common/decorators/security.decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { MastersService } from "./masters.service.js";

@ApiTags("masters")
@Controller("v1/masters")
export class MastersController {
  constructor(@Inject(MastersService) private readonly masters: MastersService) {}

  @Get("overview")
  @RequirePermission("core.org:read")
  getOverview(@CurrentActor() actor: RequestActor) {
    return this.masters.getOverview(actor);
  }

  @Post("regions")
  @RequirePermission("core.masters:manage")
  createRegion(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateRegionSchema)) dto: CreateRegionDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createRegion(actor, dto, req.ip);
  }

  @Post("areas")
  @RequirePermission("core.masters:manage")
  createArea(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateAreaSchema)) dto: CreateAreaDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createArea(actor, dto, req.ip);
  }

  @Post("clusters")
  @RequirePermission("core.masters:manage")
  createCluster(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateClusterSchema)) dto: CreateClusterDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createCluster(actor, dto, req.ip);
  }

  @Post("locations")
  @RequirePermission("core.masters:manage")
  createLocation(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateLocationSchema)) dto: CreateLocationDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createLocation(actor, dto, req.ip);
  }

  @Post("departments")
  @RequirePermission("core.masters:manage")
  createDepartment(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateDepartmentSchema)) dto: CreateDepartmentDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createDepartment(actor, dto, req.ip);
  }

  @Post("sub-departments")
  @RequirePermission("core.masters:manage")
  createSubDepartment(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateSubDepartmentSchema))
    dto: CreateSubDepartmentDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createSubDepartment(actor, dto, req.ip);
  }

  @Post("bands")
  @RequirePermission("core.masters:manage")
  createBand(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateBandSchema)) dto: CreateBandDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createBand(actor, dto, req.ip);
  }

  @Post("grades")
  @RequirePermission("core.masters:manage")
  createGrade(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateGradeSchema)) dto: CreateGradeDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createGrade(actor, dto, req.ip);
  }

  @Post("designations")
  @RequirePermission("core.masters:manage")
  createDesignation(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateDesignationSchema))
    dto: CreateDesignationDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createDesignation(actor, dto, req.ip);
  }

  @Post("notice-periods")
  @RequirePermission("core.masters:manage")
  createNoticePeriod(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateNoticePeriodSchema))
    dto: CreateNoticePeriodDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createNoticePeriod(actor, dto, req.ip);
  }

  @Post("resignation-reasons")
  @RequirePermission("core.masters:manage")
  createResignationReason(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateResignationReasonSchema))
    dto: CreateResignationReasonDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createResignationReason(actor, dto, req.ip);
  }

  @Post("letter-templates")
  @RequirePermission("core.masters:manage")
  createLetterTemplate(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateLetterTemplateSchema))
    dto: CreateLetterTemplateDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createLetterTemplate(actor, dto, req.ip);
  }

  @Post("contractors")
  @RequirePermission("core.masters:manage")
  createContractor(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateContractorSchema)) dto: CreateContractorDto,
    @Req() req: FastifyRequest
  ) {
    return this.masters.createContractor(actor, dto, req.ip);
  }
}
