import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  AddExperienceSchema,
  AddFamilyNomineeSchema,
  AddQualificationSchema,
  AssignCardSchema,
  BulkEmployeeImportCommitSchema,
  BulkEmployeeImportPreviewSchema,
  CreateEmployeeSchema,
  UnmaskPiiSchema,
  UpdateEmployeeSchema,
  UpdateSelfProfileSchema,
  type AddExperienceDto,
  type AddFamilyNomineeDto,
  type AddQualificationDto,
  type AssignCardDto,
  type BulkEmployeeImportCommitDto,
  type BulkEmployeeImportPreviewDto,
  type CreateEmployeeDto,
  type UnmaskPiiDto,
  type UpdateEmployeeDto,
  type UpdateSelfProfileDto,
} from "@hrms/contracts";
import {
  CurrentActor,
  RequirePermission,
  type RequestActor,
} from "../../common/decorators/security.decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { EmployeesService } from "./employees.service.js";

@ApiTags("hr-employees")
@Controller("v1/hr")
export class EmployeesController {
  constructor(
    @Inject(EmployeesService) private readonly employeesService: EmployeesService
  ) {}

  @Get("employees")
  @RequirePermission("hr.employees:read")
  async list(
    @CurrentActor() actor: RequestActor,
    @Query("search") search?: string,
    @Query("status") status?: string,
    @Query("departmentId") departmentId?: string,
    @Query("locationId") locationId?: string
  ) {
    return {
      employees: await this.employeesService.listEmployees(actor, {
        search,
        status,
        departmentId,
        locationId,
      }),
    };
  }

  @Get("employees/me")
  @RequirePermission("self.profile:read")
  getMe(@CurrentActor() actor: RequestActor) {
    return this.employeesService.getMyProfile(actor);
  }

  @Patch("employees/me")
  @RequirePermission("self.profile:update")
  updateMe(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(UpdateSelfProfileSchema)) dto: UpdateSelfProfileDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.updateMyProfile(actor, dto, req.ip);
  }

  @Post("employees")
  @RequirePermission("hr.employees:manage")
  create(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateEmployeeSchema)) dto: CreateEmployeeDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.createEmployee(actor, dto, req.ip);
  }

  @Get("employees/:id")
  @RequirePermission("hr.employees:read")
  getOne(@CurrentActor() actor: RequestActor, @Param("id") id: string) {
    return this.employeesService.getEmployee360(actor, id);
  }

  @Patch("employees/:id")
  @RequirePermission("hr.employees:manage")
  update(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UpdateEmployeeSchema)) dto: UpdateEmployeeDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.updateEmployee(actor, id, dto, req.ip);
  }

  @Post("employees/:id/pii/unmask")
  @RequirePermission("hr.employees:read")
  unmaskPii(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(UnmaskPiiSchema)) dto: UnmaskPiiDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.unmaskPii(actor, id, dto, req.ip);
  }

  @Post("employees/:id/family")
  @RequirePermission("hr.employees:manage")
  addFamily(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AddFamilyNomineeSchema)) dto: AddFamilyNomineeDto
  ) {
    return this.employeesService.addFamilyMember(actor, id, dto);
  }

  @Post("employees/:id/qualifications")
  @RequirePermission("hr.employees:manage")
  addQualification(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AddQualificationSchema)) dto: AddQualificationDto
  ) {
    return this.employeesService.addQualification(actor, id, dto);
  }

  @Post("employees/:id/experiences")
  @RequirePermission("hr.employees:manage")
  addExperience(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AddExperienceSchema)) dto: AddExperienceDto
  ) {
    return this.employeesService.addExperience(actor, id, dto);
  }

  @Post("employees/:id/cards")
  @RequirePermission("hr.employees:manage")
  assignCard(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AssignCardSchema)) dto: AssignCardDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.assignBiometricCard(actor, id, dto, req.ip);
  }

  @Get("org-chart")
  @RequirePermission("self.profile:read")
  async orgChart(
    @CurrentActor() actor: RequestActor,
    @Query("scope") scope?: string
  ) {
    const effectiveScope =
      scope === "self" || !actor.permissions.includes("hr.employees:read")
        ? "self"
        : "org";
    return {
      scope: effectiveScope,
      nodes: await this.employeesService.getOrgChart(actor, effectiveScope),
    };
  }

  @Get("imports/employees/sample")
  @RequirePermission("hr.employees:manage")
  async downloadSample(
    @CurrentActor() actor: RequestActor,
    @Res() reply: FastifyReply
  ) {
    const buffer = await this.employeesService.buildSampleEmployeesWorkbook(actor);
    void reply
      .header(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      )
      .header(
        "Content-Disposition",
        'attachment; filename="employees-import-sample.xlsx"'
      )
      .send(buffer);
  }

  @Post("imports/employees/preview")
  @RequirePermission("hr.employees:manage")
  previewImport(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(BulkEmployeeImportPreviewSchema))
    dto: BulkEmployeeImportPreviewDto
  ) {
    return this.employeesService.previewEmployeeImport(actor, dto);
  }

  @Post("imports/employees/commit")
  @RequirePermission("hr.employees:manage")
  commitImport(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(BulkEmployeeImportCommitSchema))
    dto: BulkEmployeeImportCommitDto,
    @Req() req: FastifyRequest
  ) {
    return this.employeesService.commitEmployeeImport(actor, dto.batchId, req.ip);
  }

  @Get("reports/master-sheet")
  @RequirePermission("hr.employees:export")
  async exportMasterSheet(
    @CurrentActor() actor: RequestActor,
    @Req() req: FastifyRequest,
    @Res() reply: FastifyReply
  ) {
    const buffer = await this.employeesService.exportMasterSheetWorkbook(
      actor,
      req.ip
    );
    void reply
      .header(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      )
      .header(
        "Content-Disposition",
        'attachment; filename="employee-master-sheet.xlsx"'
      )
      .send(buffer);
  }

  @Get("reports/headcount")
  @RequirePermission("hr.employees:read")
  headcount(@CurrentActor() actor: RequestActor) {
    return this.employeesService.getHeadcountAnalytics(actor);
  }
}
