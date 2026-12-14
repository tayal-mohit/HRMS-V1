import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Post,
  Put,
  Req,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyRequest } from "fastify";
import {
  AbscondingActionSchema,
  AcknowledgeLetterSchema,
  ActionConfirmationSchema,
  AddPipEventSchema,
  CompleteFnfSchema,
  CreateAbscondingSchema,
  CreateConfirmationSchema,
  CreatePipSchema,
  CreatePromotionSchema,
  CreateTransferSchema,
  IssueLetterSchema,
  ReviewResignationSchema,
  SubmitResignationSchema,
  UpdateClearanceReviewSchema,
  WithdrawResignationSchema,
  WorkflowDecisionSchema,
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
  CurrentActor,
  RequirePermission,
  type RequestActor,
} from "../../common/decorators/security.decorators.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { LifecycleService } from "./lifecycle.service.js";

@ApiTags("hr-lifecycle")
@Controller("v1/hr")
export class LifecycleController {
  constructor(
    @Inject(LifecycleService) private readonly lifecycle: LifecycleService
  ) {}

  // ---- Transfers ----
  @Get("transfers")
  @RequirePermission("hr.employees:read")
  async listTransfers(@CurrentActor() actor: RequestActor) {
    return { transfers: await this.lifecycle.listTransfers(actor) };
  }

  @Post("transfers")
  @RequirePermission("hr.employees:manage")
  createTransfer(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateTransferSchema)) dto: CreateTransferDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.createTransfer(actor, dto, req.ip);
  }

  @Post("transfers/:id/approve")
  @RequirePermission("hr.lifecycle:approve")
  approveTransfer(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(WorkflowDecisionSchema)) dto: WorkflowDecisionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.decideTransfer(actor, id, true, dto, req.ip);
  }

  @Post("transfers/:id/reject")
  @RequirePermission("hr.lifecycle:approve")
  rejectTransfer(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(WorkflowDecisionSchema)) dto: WorkflowDecisionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.decideTransfer(actor, id, false, dto, req.ip);
  }

  // ---- Confirmations ----
  @Get("confirmations")
  @RequirePermission("hr.employees:read")
  async listConfirmations(@CurrentActor() actor: RequestActor) {
    return { confirmations: await this.lifecycle.listConfirmations(actor) };
  }

  @Post("confirmations")
  @RequirePermission("hr.employees:manage")
  createConfirmation(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateConfirmationSchema))
    dto: CreateConfirmationDto
  ) {
    return this.lifecycle.createConfirmation(actor, dto);
  }

  @Post("confirmations/:id/action")
  @RequirePermission("hr.lifecycle:approve")
  actionConfirmation(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(ActionConfirmationSchema))
    dto: ActionConfirmationDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.actionConfirmation(actor, id, dto, req.ip);
  }

  // ---- Promotions ----
  @Get("promotions")
  @RequirePermission("hr.employees:read")
  async listPromotions(@CurrentActor() actor: RequestActor) {
    return { promotions: await this.lifecycle.listPromotions(actor) };
  }

  @Post("promotions")
  @RequirePermission("hr.lifecycle:approve")
  createPromotion(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreatePromotionSchema)) dto: CreatePromotionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.createPromotion(actor, dto, req.ip);
  }

  @Post("promotions/:id/approve")
  @RequirePermission("hr.employees:manage")
  approvePromotion(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(WorkflowDecisionSchema)) dto: WorkflowDecisionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.decidePromotion(actor, id, true, dto, req.ip);
  }

  @Post("promotions/:id/reject")
  @RequirePermission("hr.employees:manage")
  rejectPromotion(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(WorkflowDecisionSchema)) dto: WorkflowDecisionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.decidePromotion(actor, id, false, dto, req.ip);
  }

  // ---- PIPs ----
  @Get("pips")
  @RequirePermission("self.profile:read")
  async listPips(@CurrentActor() actor: RequestActor) {
    return { pips: await this.lifecycle.listPips(actor) };
  }

  @Post("pips")
  @RequirePermission("hr.lifecycle:approve")
  createPip(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreatePipSchema)) dto: CreatePipDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.createPip(actor, dto, req.ip);
  }

  @Post("pips/:id/events")
  @RequirePermission("hr.lifecycle:approve")
  addPipEvent(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AddPipEventSchema)) dto: AddPipEventDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.addPipEvent(actor, id, dto, req.ip);
  }

  // ---- Resignations ----
  @Get("resignations")
  @RequirePermission("self.profile:read")
  async listResignations(@CurrentActor() actor: RequestActor) {
    return { resignations: await this.lifecycle.listResignations(actor) };
  }

  @Post("resignations")
  @RequirePermission("self.resignation:create")
  submitResignation(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(SubmitResignationSchema))
    dto: SubmitResignationDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.submitResignation(actor, dto, req.ip);
  }

  @Post("resignations/:id/review")
  @RequirePermission("hr.lifecycle:approve")
  reviewResignation(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(ReviewResignationSchema))
    dto: ReviewResignationDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.reviewResignation(actor, id, dto, req.ip);
  }

  @Post("resignations/:id/withdraw")
  @RequirePermission("self.resignation:create")
  withdrawResignation(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(WithdrawResignationSchema))
    dto: WithdrawResignationDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.withdrawResignation(actor, id, dto, req.ip);
  }

  // ---- Multi-Dept Clearances & FnF ----
  @Get("clearances")
  @RequirePermission("hr.employees:read")
  async listClearances(@CurrentActor() actor: RequestActor) {
    return { clearances: await this.lifecycle.listClearances(actor) };
  }

  @Put("clearances/:id/reviews/:reviewId")
  @RequirePermission("hr.lifecycle:approve")
  updateClearanceReview(
    @CurrentActor() actor: RequestActor,
    @Param("id") clearanceId: string,
    @Param("reviewId") reviewId: string,
    @Body(new ZodValidationPipe(UpdateClearanceReviewSchema))
    dto: UpdateClearanceReviewDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.updateClearanceReview(
      actor,
      clearanceId,
      reviewId,
      dto,
      req.ip
    );
  }

  @Post("clearances/:id/fnf")
  @RequirePermission("hr.clearance:manage")
  completeFnf(
    @CurrentActor() actor: RequestActor,
    @Param("id") clearanceId: string,
    @Body(new ZodValidationPipe(CompleteFnfSchema)) dto: CompleteFnfDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.completeFnf(actor, clearanceId, dto, req.ip);
  }

  // ---- Absconding Cases ----
  @Get("absconding")
  @RequirePermission("hr.employees:read")
  async listAbsconding(@CurrentActor() actor: RequestActor) {
    return { cases: await this.lifecycle.listAbsconding(actor) };
  }

  @Post("absconding")
  @RequirePermission("hr.clearance:manage")
  createAbsconding(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(CreateAbscondingSchema))
    dto: CreateAbscondingDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.createAbsconding(actor, dto, req.ip);
  }

  @Post("absconding/:id/action")
  @RequirePermission("hr.clearance:manage")
  actionAbsconding(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AbscondingActionSchema))
    dto: AbscondingActionDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.actionAbsconding(actor, id, dto, req.ip);
  }

  // ---- Dynamic Letters & Employee Digital Acknowledgement ----
  @Get("letters")
  @RequirePermission("self.documents:read")
  async listLetters(@CurrentActor() actor: RequestActor) {
    return { letters: await this.lifecycle.listLetters(actor) };
  }

  @Post("letters/issue")
  @RequirePermission("hr.clearance:manage")
  issueLetter(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(IssueLetterSchema)) dto: IssueLetterDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.issueLetter(actor, dto, req.ip);
  }

  @Post("letters/:id/acknowledge")
  @RequirePermission("self.letters:update")
  acknowledgeLetter(
    @CurrentActor() actor: RequestActor,
    @Param("id") id: string,
    @Body(new ZodValidationPipe(AcknowledgeLetterSchema))
    dto: AcknowledgeLetterDto,
    @Req() req: FastifyRequest
  ) {
    return this.lifecycle.acknowledgeLetter(actor, id, dto, req.ip);
  }
}
