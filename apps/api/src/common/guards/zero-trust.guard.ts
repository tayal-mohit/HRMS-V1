import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
} from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { FastifyRequest } from "fastify";
import { eq, inArray } from "drizzle-orm";
import { APP_ERROR_CODE } from "@hrms/contracts";
import {
  employees,
  permissions,
  rolePermissions,
  roles,
  userGeoScopes,
  userRoles,
  users,
} from "@hrms/db";
import {
  ROLE_RANK,
  verifyAccessToken,
  verifyCsrfToken,
  type ActorSecurityProfile,
  type RoleRankLevel,
  type ScopeType,
} from "@hrms/security";
import { loadApiEnv } from "../../config/env.js";
import {
  ALLOW_MUST_CHANGE_PASSWORD_KEY,
  IS_PUBLIC_KEY,
  REQUIRE_PERMISSION_KEY,
  SKIP_CSRF_KEY,
  type RequestActor,
} from "../decorators/security.decorators.js";
import { AppHttpException } from "../errors/app.exception.js";
import { DbService } from "../services/db.service.js";
import { RedisService } from "../services/redis.service.js";

const STATE_CHANGING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Layer 2 + Layer 3 + Layer 4 Global DENY-BY-DEFAULT Zero-Trust Guard.
 * Every non-@Public() route MUST declare @RequirePermission(...) or fails closed with 403.
 */
@Injectable()
export class ZeroTrustGuard implements CanActivate {
  private readonly env = loadApiEnv();

  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const handler = context.getHandler();
    const cls = context.getClass();

    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      handler,
      cls,
    ]);
    if (isPublic) return true;

    const req = context
      .switchToHttp()
      .getRequest<FastifyRequest & { actor?: RequestActor }>();
    const cookies = (req as unknown as { cookies?: Record<string, string> })
      .cookies;
    const accessToken = cookies?.[this.env.accessCookieName];

    if (!accessToken) {
      throw new AppHttpException(
        APP_ERROR_CODE.UNAUTHORIZED,
        "Authentication required.",
        HttpStatus.UNAUTHORIZED
      );
    }

    let claims;
    try {
      claims = await verifyAccessToken(accessToken, this.env.jwtPublicKeyPem);
    } catch {
      throw new AppHttpException(
        APP_ERROR_CODE.UNAUTHORIZED,
        "Access token is invalid or expired.",
        HttpStatus.UNAUTHORIZED
      );
    }

    // Check immediate Redis token denylist
    if (await this.redis.isTokenJtiDenied(claims.jti)) {
      throw new AppHttpException(
        APP_ERROR_CODE.SESSION_REVOKED,
        "Session has been revoked.",
        HttpStatus.UNAUTHORIZED
      );
    }

    // CSRF double-submit check on all state-changing HTTP methods
    const skipCsrf = this.reflector.getAllAndOverride<boolean>(SKIP_CSRF_KEY, [
      handler,
      cls,
    ]);
    if (!skipCsrf && STATE_CHANGING_METHODS.has(req.method.toUpperCase())) {
      const headerCsrf = String(req.headers["x-csrf-token"] ?? "");
      const cookieCsrf = cookies?.[this.env.csrfCookieName] ?? "";
      if (
        !headerCsrf ||
        headerCsrf !== cookieCsrf ||
        !verifyCsrfToken(headerCsrf, claims.sid, this.env.CSRF_HMAC_SECRET)
      ) {
        throw new AppHttpException(
          APP_ERROR_CODE.CSRF_INVALID,
          "Invalid or missing CSRF token.",
          HttpStatus.FORBIDDEN
        );
      }
    }

    // Resolve live ActorSecurityProfile from Redis cache (keyed by permVersion) or DB
    const { profile, userMeta } = await this.loadFreshActorProfile(
      claims.sub,
      claims.pv
    );

    // Forced password change lock
    const allowDuringMcp = this.reflector.getAllAndOverride<boolean>(
      ALLOW_MUST_CHANGE_PASSWORD_KEY,
      [handler, cls]
    );
    if (userMeta.mustChangePassword && !allowDuringMcp) {
      throw new AppHttpException(
        APP_ERROR_CODE.MUST_CHANGE_PASSWORD,
        "You must change your temporary password before continuing.",
        HttpStatus.FORBIDDEN
      );
    }

    // Attach verified actor onto request
    req.actor = {
      ...profile,
      sessionId: claims.sid,
      jti: claims.jti,
      exp: claims.exp,
      mustChangePassword: userMeta.mustChangePassword,
      mfaVerified: claims.mfa,
      email: userMeta.email,
      fullName: userMeta.fullName,
    };

    // Global DENY-BY-DEFAULT declarative permission check
    const requiredPermission = this.reflector.getAllAndOverride<string>(
      REQUIRE_PERMISSION_KEY,
      [handler, cls]
    );
    if (!requiredPermission) {
      throw new AppHttpException(
        APP_ERROR_CODE.FORBIDDEN_PERMISSION,
        "Endpoint denied by default: missing declarative permission guard.",
        HttpStatus.FORBIDDEN
      );
    }

    if (
      !profile.isPlatformSuperAdmin &&
      !profile.permissions.includes(requiredPermission)
    ) {
      throw new AppHttpException(
        APP_ERROR_CODE.FORBIDDEN_PERMISSION,
        `Missing required permission: ${requiredPermission}`,
        HttpStatus.FORBIDDEN
      );
    }

    return true;
  }

  private async loadFreshActorProfile(
    userId: string,
    tokenPermVersion: number
  ): Promise<{
    profile: ActorSecurityProfile;
    userMeta: {
      email: string;
      fullName: string;
      mustChangePassword: boolean;
    };
  }> {
    return this.db.withAuthLookup(async (tx) => {
      const userRows = await tx
        .select({
          id: users.id,
          organizationId: users.organizationId,
          email: users.email,
          fullName: users.fullName,
          status: users.status,
          permVersion: users.permVersion,
          mustChangePassword: users.mustChangePassword,
          isPlatformSuperAdmin: users.isPlatformSuperAdmin,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);

      const user = userRows[0];
      if (!user || user.status !== "active") {
        throw new AppHttpException(
          APP_ERROR_CODE.SESSION_REVOKED,
          "User account is inactive or no longer exists.",
          HttpStatus.UNAUTHORIZED
        );
      }

      // Instant revocation when permVersion has been bumped (fixes SEC-12)
      const cached =
        user.permVersion === tokenPermVersion
          ? await this.redis.getCachedActorProfile(user.id, user.permVersion)
          : null;

      if (cached) {
        return {
          profile: cached,
          userMeta: {
            email: user.email,
            fullName: user.fullName,
            mustChangePassword: user.mustChangePassword,
          },
        };
      }

      const assignedRoles = await tx
        .select({
          roleId: roles.id,
          rankLevel: roles.rankLevel,
          canViewConfidentialComp: roles.canViewConfidentialComp,
        })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.userId, user.id));

      const roleIds = assignedRoles.map((r) => r.roleId);
      let maxRank: RoleRankLevel = user.isPlatformSuperAdmin
        ? ROLE_RANK.SUPER_ADMIN
        : ROLE_RANK.CANDIDATE;
      let canViewConfidentialComp = user.isPlatformSuperAdmin;

      for (const r of assignedRoles) {
        if (r.rankLevel > maxRank) {
          maxRank = r.rankLevel as RoleRankLevel;
        }
        if (r.canViewConfidentialComp) {
          canViewConfidentialComp = true;
        }
      }

      const permCodes =
        roleIds.length > 0
          ? (
              await tx
                .select({ code: permissions.code })
                .from(rolePermissions)
                .innerJoin(
                  permissions,
                  eq(rolePermissions.permissionId, permissions.id)
                )
                .where(inArray(rolePermissions.roleId, roleIds))
            ).map((p) => p.code)
          : [];

      const scopes = await tx
        .select({
          scopeType: userGeoScopes.scopeType,
          scopeEntityId: userGeoScopes.scopeEntityId,
        })
        .from(userGeoScopes)
        .where(eq(userGeoScopes.userId, user.id));

      const empRows = await tx
        .select({ id: employees.id, orgPath: employees.orgPath })
        .from(employees)
        .where(eq(employees.userId, user.id))
        .limit(1);

      const primaryScope = (scopes[0]?.scopeType as ScopeType | undefined) ?? "SELF";
      const allowedLocationIds = scopes
        .map((s) => s.scopeEntityId)
        .filter((id): id is string => Boolean(id));

      const profile: ActorSecurityProfile = {
        userId: user.id,
        organizationId: user.organizationId,
        employeeId: empRows[0]?.id ?? null,
        maxRank,
        canViewConfidentialComp,
        isPlatformSuperAdmin: user.isPlatformSuperAdmin,
        scopeType: user.isPlatformSuperAdmin ? "ORG" : primaryScope,
        orgPath: empRows[0]?.orgPath ?? null,
        allowedLocationIds,
        permissions: [...new Set(permCodes)],
        permVersion: user.permVersion,
      };

      await this.redis.setCachedActorProfile(profile);

      return {
        profile,
        userMeta: {
          email: user.email,
          fullName: user.fullName,
          mustChangePassword: user.mustChangePassword,
        },
      };
    });
  }
}
