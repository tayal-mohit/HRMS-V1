import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
  Res,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  AssignUserRolesSchema,
  CreateRoleSchema,
  CreateUserSchema,
  NextSequenceSchema,
  PresignedUploadRequestSchema,
  UpdateOrganizationSettingsSchema,
  UpdateRolePermissionsSchema,
  type AssignUserRolesDto,
  type CreateRoleDto,
  type CreateUserDto,
  type NextSequenceDto,
  type PresignedUploadRequestDto,
  type UpdateOrganizationSettingsDto,
  type UpdateRolePermissionsDto,
} from "@hrms/contracts";
import {
  CurrentActor,
  RequirePermission,
  type RequestActor,
} from "../../common/decorators/security.decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { CoreService } from "./core.service.js";

@ApiTags("core")
@Controller("v1/core")
export class CoreController {
  constructor(@Inject(CoreService) private readonly core: CoreService) {}

  @Get("organization")
  @RequirePermission("core.org:read")
  getOrganization(@CurrentActor() actor: RequestActor) {
    return this.core.getOrganization(actor);
  }

  @Patch("organization")
  @RequirePermission("core.org:manage")
  updateOrganization(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(UpdateOrganizationSettingsSchema))
    dto: UpdateOrganizationSettingsDto,
    @Req() req: FastifyRequest
  ) {
    return this.core.updateOrganization(actor, dto, req.ip);
  }

  @Get("permissions")
  @RequirePermission("core.roles:read")
  listPermissions() {
    return { permissions: this.core.listPermissions() };
  }

  @Get("roles")
  @RequirePermission("core.roles:read")
  async listRoles(@CurrentActor() actor: RequestActor) {
    return { roles: await this.core.listRoles(actor) };
  }

  @Post("roles")
  @RequirePermission("core.roles:manage")
  createRole(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateRoleSchema)) dto: CreateRoleDto,
    @Req() req: FastifyRequest
  ) {
    return this.core.createRole(actor, dto, req.ip);
  }

  @Put("roles/:id")
  @RequirePermission("core.roles:manage")
  updateRole(
    @CurrentActor() actor: RequestActor,
    @Param("id") roleId: string,
    @Body(new ZodValidationPipe(UpdateRolePermissionsSchema))
    dto: UpdateRolePermissionsDto,
    @Req() req: FastifyRequest
  ) {
    return this.core.updateRolePermissions(actor, roleId, dto, req.ip);
  }

  @Get("users")
  @RequirePermission("core.users:read")
  async listUsers(@CurrentActor() actor: RequestActor) {
    return { users: await this.core.listUsers(actor) };
  }

  @Post("users")
  @RequirePermission("core.users:manage")
  createUser(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateUserSchema)) dto: CreateUserDto,
    @Req() req: FastifyRequest
  ) {
    return this.core.createUser(actor, dto, req.ip);
  }

  @Put("users/:id/roles-and-scopes")
  @RequirePermission("core.roles:manage")
  assignRoles(
    @CurrentActor() actor: RequestActor,
    @Param("id") userId: string,
    @Body(new ZodValidationPipe(AssignUserRolesSchema)) dto: AssignUserRolesDto,
    @Req() req: FastifyRequest
  ) {
    return this.core.assignUserRolesAndScopes(actor, userId, dto, req.ip);
  }

  // RLS-protected Phase 0 canary directory & payroll endpoints
  @Get("employees")
  @RequirePermission("hr.employees:read")
  async listScopedEmployees(@CurrentActor() actor: RequestActor) {
    return { employees: await this.core.listScopedEmployees(actor) };
  }

  @Get("payroll-items")
  @RequirePermission("self.payslip:read")
  async listScopedPayrollItems(@CurrentActor() actor: RequestActor) {
    return { items: await this.core.listScopedPayrollItems(actor) };
  }

  @Post("sequences/next")
  @RequirePermission("core.masters:manage")
  nextSequence(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(NextSequenceSchema)) dto: NextSequenceDto
  ) {
    return this.core.nextSequence(actor, dto);
  }

  @Post("files/presign-upload")
  @RequirePermission("self.profile:read")
  presignUpload(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(PresignedUploadRequestSchema))
    dto: PresignedUploadRequestDto
  ) {
    return this.core.presignUpload(actor, dto);
  }

  @Get("files/:id/presign-download")
  @RequirePermission("self.profile:read")
  presignDownload(
    @CurrentActor() actor: RequestActor,
    @Param("id") fileId: string
  ) {
    return this.core.presignDownload(actor, fileId);
  }

  @Get("jobs")
  @RequirePermission("core.jobs:read")
  async listJobs(@CurrentActor() actor: RequestActor) {
    return { jobs: await this.core.listJobs(actor) };
  }

  @Post("jobs/demo")
  @RequirePermission("core.jobs:manage")
  triggerDemoJob(@CurrentActor() actor: RequestActor) {
    return this.core.triggerDemoJob(actor);
  }

  @Post("realtime/ticket")
  @RequirePermission("self.profile:read")
  issueRealtimeTicket(@CurrentActor() actor: RequestActor) {
    return this.core.issueRealtimeTicket(actor);
  }

  @Get("imports/sample-users")
  @RequirePermission("core.users:manage")
  async downloadSampleUsers(@Res() reply: FastifyReply) {
    const buffer = await this.core.buildSampleUsersWorkbook();
    void reply
      .header(
        "Content-Type",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
      )
      .header("Content-Disposition", 'attachment; filename="users-sample.xlsx"')
      .send(buffer);
  }

  @Get("audit-logs")
  @RequirePermission("core.audit:read")
  async listAuditLogs(
    @CurrentActor() actor: RequestActor,
    @Query("limit") limit?: string
  ) {
    return {
      logs: await this.core.listAuditLogs(actor, Number(limit) || 50),
    };
  }

  @Get("audit-logs/verify-chain")
  @RequirePermission("core.audit:read")
  verifyChain(@CurrentActor() actor: RequestActor) {
    return this.core.verifyOrgAuditChain(actor);
  }
}
