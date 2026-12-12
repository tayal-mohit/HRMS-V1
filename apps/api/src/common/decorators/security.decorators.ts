import {
  SetMetadata,
  createParamDecorator,
  type ExecutionContext,
} from "@nestjs/common";
import type { ActorSecurityProfile } from "@hrms/security";

export const IS_PUBLIC_KEY = "hrms:is_public";
export const REQUIRE_PERMISSION_KEY = "hrms:require_permission";
export const ALLOW_MUST_CHANGE_PASSWORD_KEY = "hrms:allow_mcp";
export const SKIP_CSRF_KEY = "hrms:skip_csrf";

export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
export const RequirePermission = (permissionCode: string) =>
  SetMetadata(REQUIRE_PERMISSION_KEY, permissionCode);
export const AllowDuringPasswordChange = () =>
  SetMetadata(ALLOW_MUST_CHANGE_PASSWORD_KEY, true);
export const SkipCsrf = () => SetMetadata(SKIP_CSRF_KEY, true);

export interface RequestActor extends ActorSecurityProfile {
  sessionId: string;
  jti: string;
  exp: number;
  mustChangePassword: boolean;
  mfaVerified: boolean;
  email: string;
  fullName: string;
}

export const CurrentActor = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): RequestActor => {
    const req = ctx.switchToHttp().getRequest<{ actor?: RequestActor }>();
    if (!req.actor) {
      throw new Error("CurrentActor used on an unauthenticated route.");
    }
    return req.actor;
  }
);
