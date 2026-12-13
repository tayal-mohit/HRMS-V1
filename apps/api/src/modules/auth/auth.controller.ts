import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import type { FastifyReply, FastifyRequest } from "fastify";
import {
  APP_ERROR_CODE,
  AdminResetPasswordSchema,
  ChangePasswordSchema,
  LoginSchema,
  MfaVerifyEnrollSchema,
  type AdminResetPasswordDto,
  type ChangePasswordDto,
  type LoginDto,
  type MfaVerifyEnrollDto,
} from "@hrms/contracts";
import {
  AllowDuringPasswordChange,
  CurrentActor,
  Public,
  RequirePermission,
  type RequestActor,
} from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { ZodValidationPipe } from "../../common/pipes/zod-validation.pipe.js";
import { loadApiEnv } from "../../config/env.js";
import { AuthService, type IssuedAuthTokens } from "./auth.service.js";

type ReplyWithCookie = FastifyReply & {
  setCookie: (
    name: string,
    value: string,
    opts: Record<string, unknown>
  ) => FastifyReply;
  clearCookie: (name: string, opts?: Record<string, unknown>) => FastifyReply;
};

@ApiTags("auth")
@Controller("v1/auth")
export class AuthController {
  private readonly env = loadApiEnv();

  constructor(@Inject(AuthService) private readonly authService: AuthService) {}

  private attachCookies(reply: ReplyWithCookie, issued: IssuedAuthTokens): void {
    const secure = this.env.COOKIE_SECURE || this.env.NODE_ENV === "production";
    reply.setCookie(this.env.accessCookieName, issued.accessToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: this.env.JWT_ACCESS_TTL_SECONDS,
    });
    reply.setCookie(this.env.refreshCookieName, issued.refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      path: "/api/v1/auth/refresh",
      maxAge: this.env.JWT_REFRESH_TTL_SECONDS,
    });
    reply.setCookie(this.env.csrfCookieName, issued.csrfToken, {
      httpOnly: false, // readable by SPA for X-CSRF-Token double-submit
      secure,
      sameSite: "lax",
      path: "/",
      maxAge: this.env.JWT_REFRESH_TTL_SECONDS,
    });
  }

  private clearCookies(reply: ReplyWithCookie): void {
    reply.clearCookie(this.env.accessCookieName, { path: "/" });
    reply.clearCookie(this.env.refreshCookieName, {
      path: "/api/v1/auth/refresh",
    });
    reply.clearCookie(this.env.csrfCookieName, { path: "/" });
  }

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(LoginSchema)) dto: LoginDto,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: ReplyWithCookie
  ) {
    const issued = await this.authService.login(dto, {
      ip: req.ip,
      userAgent: req.headers["user-agent"],
    });
    this.attachCookies(reply, issued);
    return { user: issued.user };
  }

  @Public()
  @Post("refresh")
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() req: FastifyRequest & { cookies?: Record<string, string> },
    @Res({ passthrough: true }) reply: ReplyWithCookie
  ) {
    const rawRefresh = req.cookies?.[this.env.refreshCookieName];
    if (!rawRefresh) {
      throw new AppHttpException(
        APP_ERROR_CODE.UNAUTHORIZED,
        "Missing refresh cookie.",
        HttpStatus.UNAUTHORIZED
      );
    }
    const issued = await this.authService.refreshSession(rawRefresh, {
      ip: req.ip,
      userAgent: req.headers["user-agent"],
    });
    this.attachCookies(reply, issued);
    return { user: issued.user };
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("self.profile:read")
  @AllowDuringPasswordChange()
  async logout(
    @CurrentActor() actor: RequestActor,
    @Req() req: FastifyRequest,
    @Res({ passthrough: true }) reply: ReplyWithCookie
  ) {
    await this.authService.logout(actor, req.ip);
    this.clearCookies(reply);
    return { success: true };
  }

  @Get("me")
  @RequirePermission("self.profile:read")
  @AllowDuringPasswordChange()
  async me(@CurrentActor() actor: RequestActor) {
    return { user: await this.authService.getMe(actor) };
  }

  @Post("change-password")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("self.profile:read")
  @AllowDuringPasswordChange()
  async changePassword(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(ChangePasswordSchema)) dto: ChangePasswordDto,
    @Req() req: FastifyRequest
  ) {
    await this.authService.changePassword(actor, dto, req.ip);
    return { success: true };
  }

  @Post("mfa/enroll")
  @RequirePermission("self.profile:read")
  async enrollMfa(@CurrentActor() actor: RequestActor) {
    return this.authService.enrollMfa(actor);
  }

  @Post("mfa/verify")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("self.profile:read")
  async verifyMfa(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(MfaVerifyEnrollSchema))
    dto: MfaVerifyEnrollDto,
    @Req() req: FastifyRequest
  ) {
    return this.authService.verifyAndEnableMfa(actor, dto.code, req.ip);
  }

  @Post("admin/reset-password")
  @HttpCode(HttpStatus.OK)
  @RequirePermission("core.users:manage")
  async adminResetPassword(
    @CurrentActor() actor: RequestActor,
    @Body(new ZodValidationPipe(AdminResetPasswordSchema))
    dto: AdminResetPasswordDto,
    @Req() req: FastifyRequest
  ) {
    await this.authService.adminResetPassword(actor, dto, req.ip);
    return { success: true };
  }
}
