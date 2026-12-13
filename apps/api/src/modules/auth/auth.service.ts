import crypto from "node:crypto";
import { HttpStatus, Inject, Injectable } from "@nestjs/common";
import { and, eq, inArray } from "drizzle-orm";
import {
  APP_ERROR_CODE,
  type AdminResetPasswordDto,
  type AuthenticatedUserDto,
  type ChangePasswordDto,
  type LoginDto,
} from "@hrms/contracts";
import {
  authSessions,
  employees,
  organizations,
  permissions,
  rolePermissions,
  roles,
  userGeoScopes,
  userRoles,
  users,
} from "@hrms/db";
import {
  ROLE_RANK,
  assertAccessAllowed,
  buildTotpUri,
  createCsrfToken,
  decryptPiiString,
  encryptPiiField,
  generateOpaqueToken,
  generateTotpSecret,
  hashOpaqueToken,
  hashPassword,
  isPasswordInHistory,
  signAccessToken,
  validatePasswordStrength,
  verifyPassword,
  verifyTotpCode,
  type RoleRankLevel,
} from "@hrms/security";
import type { RequestActor } from "../../common/decorators/security.decorators.js";
import { AppHttpException } from "../../common/errors/app.exception.js";
import { AuditService } from "../../common/services/audit.service.js";
import { DbService } from "../../common/services/db.service.js";
import { RedisService } from "../../common/services/redis.service.js";
import { loadApiEnv } from "../../config/env.js";

const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MINUTES = 15;

export interface IssuedAuthTokens {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  user: AuthenticatedUserDto;
}

@Injectable()
export class AuthService {
  private readonly env = loadApiEnv();

  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService,
    @Inject(AuditService) private readonly audit: AuditService
  ) {}

  async login(
    dto: LoginDto,
    meta: { ip?: string; userAgent?: string }
  ): Promise<IssuedAuthTokens> {
    const emailNormalized = dto.email.toLowerCase();

    const outcome = await this.db.withAuthLookup<
      | { ok: true; tokens: IssuedAuthTokens }
      | { ok: false; error: AppHttpException }
    >(async (tx, client) => {
      const userRows = await tx
        .select()
        .from(users)
        .where(eq(users.email, emailNormalized))
        .limit(1);
      const user = userRows[0];

      if (!user || user.status !== "active") {
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.INVALID_CREDENTIALS,
            "Invalid email or password.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      // Bind tenant context inside transaction so audit logging stays strictly org-scoped
      await client.query("SELECT set_config('app.org_id', $1, true)", [
        user.organizationId,
      ]);

      // Progressive lockout check
      if (user.loginLockedUntil && user.loginLockedUntil > new Date()) {
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.ACCOUNT_LOCKED,
            "Account temporarily locked due to repeated failed attempts. Try again later.",
            HttpStatus.LOCKED
          ),
        };
      }

      const passwordOk = await verifyPassword(dto.password, user.passwordHash);
      if (!passwordOk) {
        const nextFails = user.failedLoginAttempts + 1;
        const lockUntil =
          nextFails >= MAX_FAILED_ATTEMPTS
            ? new Date(Date.now() + LOCKOUT_MINUTES * 60_000)
            : null;
        await tx
          .update(users)
          .set({
            failedLoginAttempts: nextFails,
            loginLockedUntil: lockUntil,
            updatedAt: new Date(),
          })
          .where(eq(users.id, user.id));

        await this.audit.log(tx, {
          organizationId: user.organizationId,
          actorUserId: user.id,
          action: "auth.login_failed",
          resourceType: "user",
          resourceId: user.id,
          httpStatus: HttpStatus.UNAUTHORIZED,
          ipAddress: meta.ip ?? null,
          diffJson: { failedAttempts: nextFails, locked: Boolean(lockUntil) },
        });

        // Return error instead of throwing inside tx so lockout & audit log COMMIT
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.INVALID_CREDENTIALS,
            "Invalid email or password.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      // Verify TOTP MFA if enrolled
      if (user.mfaEnabled && user.mfaSecretEnc) {
        if (!dto.totpCode) {
          return {
            ok: false,
            error: new AppHttpException(
              APP_ERROR_CODE.MFA_REQUIRED,
              "A 6-digit MFA authenticator code is required.",
              HttpStatus.FORBIDDEN
            ),
          };
        }
        const secret = decryptPiiString(
          user.mfaSecretEnc,
          this.env.PII_MASTER_KEY_BASE64,
          "v1"
        );
        if (!verifyTotpCode(secret, dto.totpCode)) {
          return {
            ok: false,
            error: new AppHttpException(
              APP_ERROR_CODE.INVALID_CREDENTIALS,
              "Invalid MFA code.",
              HttpStatus.UNAUTHORIZED
            ),
          };
        }
      }

      // Reset lockout counters & issue rotating session family
      await tx
        .update(users)
        .set({
          failedLoginAttempts: 0,
          loginLockedUntil: null,
          lastLoginAt: new Date(),
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      const familyId = crypto.randomUUID();
      const refreshToken = generateOpaqueToken(40);
      const refreshHash = hashOpaqueToken(refreshToken);
      const expiresAt = new Date(
        Date.now() + this.env.JWT_REFRESH_TTL_SECONDS * 1000
      );

      const sessionInserted = await tx
        .insert(authSessions)
        .values({
          organizationId: user.organizationId,
          userId: user.id,
          familyId,
          refreshTokenHash: refreshHash,
          ipAddress: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
          mfaVerified: user.mfaEnabled,
          expiresAt,
        })
        .returning({ id: authSessions.id });

      const sessionId = sessionInserted[0]?.id;
      if (!sessionId) throw new Error("Failed to create auth session");

      const profileDto = await this.buildAuthenticatedUserDto(tx, user.id);

      const accessToken = await signAccessToken(
        {
          sub: user.id,
          orgId: user.organizationId,
          empId: profileDto.employeeId,
          rank: profileDto.maxRank as RoleRankLevel,
          pv: user.permVersion,
          sid: sessionId,
          mcp: user.mustChangePassword,
          mfa: user.mfaEnabled,
          sa: user.isPlatformSuperAdmin,
        },
        this.env.jwtPrivateKeyPem,
        this.env.JWT_ACCESS_TTL_SECONDS
      );

      const csrfToken = createCsrfToken(sessionId, this.env.CSRF_HMAC_SECRET);

      await this.audit.log(tx, {
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: "auth.login_success",
        resourceType: "auth_session",
        resourceId: sessionId,
        httpStatus: 200,
        ipAddress: meta.ip ?? null,
        diffJson: { mfa: user.mfaEnabled },
      });

      return {
        ok: true,
        tokens: { accessToken, refreshToken, csrfToken, user: profileDto },
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }
    return outcome.tokens;
  }

  /**
   * Rotating Refresh Token exchange with Theft / Reuse Detection:
   * Presenting an already-rotated refresh token revokes the entire session family.
   */
  async refreshSession(
    rawRefreshToken: string,
    meta: { ip?: string; userAgent?: string }
  ): Promise<IssuedAuthTokens> {
    const hash = hashOpaqueToken(rawRefreshToken);

    const outcome = await this.db.withAuthLookup<
      | { ok: true; tokens: IssuedAuthTokens }
      | { ok: false; error: AppHttpException }
    >(async (tx, client) => {
      const rows = await tx
        .select()
        .from(authSessions)
        .where(eq(authSessions.refreshTokenHash, hash))
        .limit(1);
      const session = rows[0];

      if (!session) {
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.UNAUTHORIZED,
            "Invalid refresh token.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      await client.query("SELECT set_config('app.org_id', $1, true)", [
        session.organizationId,
      ]);

      if (session.isRevoked) {
        // Reuse detection: revoke ALL sessions in the same token family & COMMIT!
        await tx
          .update(authSessions)
          .set({ isRevoked: true, revokedReason: "TOKEN_REUSE_DETECTED" })
          .where(eq(authSessions.familyId, session.familyId));

        await this.audit.log(tx, {
          organizationId: session.organizationId,
          actorUserId: session.userId,
          action: "auth.token_reuse_detected",
          resourceType: "auth_session",
          resourceId: session.familyId,
          httpStatus: HttpStatus.UNAUTHORIZED,
          ipAddress: meta.ip ?? null,
        });

        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.TOKEN_REUSE_DETECTED,
            "Refresh token reuse detected. All sessions in this family were revoked.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      if (session.expiresAt < new Date()) {
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.UNAUTHORIZED,
            "Refresh session expired.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      // Mark old refresh token rotated
      await tx
        .update(authSessions)
        .set({ isRevoked: true, revokedReason: "ROTATED" })
        .where(eq(authSessions.id, session.id));

      const userRows = await tx
        .select()
        .from(users)
        .where(eq(users.id, session.userId))
        .limit(1);
      const user = userRows[0];
      if (!user || user.status !== "active") {
        return {
          ok: false,
          error: new AppHttpException(
            APP_ERROR_CODE.SESSION_REVOKED,
            "User account is inactive.",
            HttpStatus.UNAUTHORIZED
          ),
        };
      }

      const nextRefresh = generateOpaqueToken(40);
      const nextHash = hashOpaqueToken(nextRefresh);
      const expiresAt = new Date(
        Date.now() + this.env.JWT_REFRESH_TTL_SECONDS * 1000
      );

      const newSessionRows = await tx
        .insert(authSessions)
        .values({
          organizationId: user.organizationId,
          userId: user.id,
          familyId: session.familyId,
          refreshTokenHash: nextHash,
          ipAddress: meta.ip ?? null,
          userAgent: meta.userAgent ?? null,
          mfaVerified: session.mfaVerified,
          expiresAt,
        })
        .returning({ id: authSessions.id });

      const newSessionId = newSessionRows[0]?.id;
      if (!newSessionId) throw new Error("Failed to rotate session");

      const profileDto = await this.buildAuthenticatedUserDto(tx, user.id);
      const accessToken = await signAccessToken(
        {
          sub: user.id,
          orgId: user.organizationId,
          empId: profileDto.employeeId,
          rank: profileDto.maxRank as RoleRankLevel,
          pv: user.permVersion,
          sid: newSessionId,
          mcp: user.mustChangePassword,
          mfa: session.mfaVerified,
          sa: user.isPlatformSuperAdmin,
        },
        this.env.jwtPrivateKeyPem,
        this.env.JWT_ACCESS_TTL_SECONDS
      );

      const csrfToken = createCsrfToken(
        newSessionId,
        this.env.CSRF_HMAC_SECRET
      );

      return {
        ok: true,
        tokens: {
          accessToken,
          refreshToken: nextRefresh,
          csrfToken,
          user: profileDto,
        },
      };
    });

    if (!outcome.ok) {
      throw outcome.error;
    }
    return outcome.tokens;
  }

  async logout(actor: RequestActor, ip?: string): Promise<void> {
    const remainingTtl = Math.max(
      1,
      actor.exp - Math.floor(Date.now() / 1000)
    );
    await this.redis.denyTokenJti(actor.jti, remainingTtl);

    await this.db.withActor(actor, async (tx) => {
      await tx
        .update(authSessions)
        .set({ isRevoked: true, revokedReason: "USER_LOGOUT" })
        .where(eq(authSessions.id, actor.sessionId));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "auth.logout",
        resourceType: "auth_session",
        resourceId: actor.sessionId,
        ipAddress: ip ?? null,
      });
    });
  }

  async getMe(actor: RequestActor): Promise<AuthenticatedUserDto> {
    return this.db.withAuthLookup((tx) =>
      this.buildAuthenticatedUserDto(tx, actor.userId)
    );
  }

  async changePassword(
    actor: RequestActor,
    dto: ChangePasswordDto,
    ip?: string
  ): Promise<void> {
    const strength = validatePasswordStrength(dto.newPassword);
    if (!strength.valid) {
      throw new AppHttpException(
        APP_ERROR_CODE.WEAK_PASSWORD,
        strength.reasons.join("; "),
        HttpStatus.BAD_REQUEST
      );
    }

    await this.db.withAuthLookup(async (tx) => {
      const rows = await tx
        .select()
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);
      const user = rows[0];
      if (!user) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "User not found.",
          HttpStatus.NOT_FOUND
        );
      }

      if (!(await verifyPassword(dto.currentPassword, user.passwordHash))) {
        throw new AppHttpException(
          APP_ERROR_CODE.INVALID_CREDENTIALS,
          "Current password is incorrect.",
          HttpStatus.UNAUTHORIZED
        );
      }

      if (await isPasswordInHistory(dto.newPassword, user.passwordHistoryHashes)) {
        throw new AppHttpException(
          APP_ERROR_CODE.PASSWORD_REUSED,
          "New password cannot match any of your last 5 passwords.",
          HttpStatus.BAD_REQUEST
        );
      }

      const newHash = await hashPassword(dto.newPassword);
      const nextHistory = [newHash, ...user.passwordHistoryHashes].slice(0, 5);

      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          passwordHistoryHashes: nextHistory,
          mustChangePassword: false,
          updatedAt: new Date(),
        })
        .where(eq(users.id, user.id));

      await this.audit.log(tx, {
        organizationId: user.organizationId,
        actorUserId: user.id,
        action: "auth.password_changed",
        resourceType: "user",
        resourceId: user.id,
        ipAddress: ip ?? null,
      });
    });
  }

  async enrollMfa(actor: RequestActor): Promise<{ secret: string; otpauthUri: string }> {
    const secret = generateTotpSecret();
    const enc = encryptPiiField(secret, this.env.PII_MASTER_KEY_BASE64, "v1");

    await this.db.withActor(actor, async (tx) => {
      await tx
        .update(users)
        .set({ mfaSecretEnc: enc.ciphertext, updatedAt: new Date() })
        .where(eq(users.id, actor.userId));
    });

    return {
      secret,
      otpauthUri: buildTotpUri(secret, actor.email, "HRMS Platform"),
    };
  }

  async verifyAndEnableMfa(
    actor: RequestActor,
    code: string,
    ip?: string
  ): Promise<{ mfaEnabled: boolean }> {
    return this.db.withActor(actor, async (tx) => {
      const rows = await tx
        .select({ mfaSecretEnc: users.mfaSecretEnc })
        .from(users)
        .where(eq(users.id, actor.userId))
        .limit(1);
      const secretEnc = rows[0]?.mfaSecretEnc;
      if (!secretEnc) {
        throw new AppHttpException(
          APP_ERROR_CODE.VALIDATION_FAILED,
          "MFA enrollment has not been initiated.",
          HttpStatus.BAD_REQUEST
        );
      }
      const secret = decryptPiiString(
        secretEnc,
        this.env.PII_MASTER_KEY_BASE64,
        "v1"
      );
      if (!verifyTotpCode(secret, code)) {
        throw new AppHttpException(
          APP_ERROR_CODE.INVALID_CREDENTIALS,
          "Invalid 6-digit authenticator code.",
          HttpStatus.BAD_REQUEST
        );
      }

      await tx
        .update(users)
        .set({ mfaEnabled: true, updatedAt: new Date() })
        .where(eq(users.id, actor.userId));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "auth.mfa_enabled",
        resourceType: "user",
        resourceId: actor.userId,
        ipAddress: ip ?? null,
      });

      return { mfaEnabled: true };
    });
  }

  async adminResetPassword(
    actor: RequestActor,
    dto: AdminResetPasswordDto,
    ip?: string
  ): Promise<void> {
    const strength = validatePasswordStrength(dto.temporaryPassword);
    if (!strength.valid) {
      throw new AppHttpException(
        APP_ERROR_CODE.WEAK_PASSWORD,
        strength.reasons.join("; "),
        HttpStatus.BAD_REQUEST
      );
    }

    await this.db.withActor(actor, async (tx) => {
      const targetRows = await tx
        .select({
          id: users.id,
          organizationId: users.organizationId,
          permVersion: users.permVersion,
        })
        .from(users)
        .where(
          and(
            eq(users.id, dto.userId),
            eq(users.organizationId, actor.organizationId)
          )
        )
        .limit(1);
      const target = targetRows[0];
      if (!target) {
        throw new AppHttpException(
          APP_ERROR_CODE.NOT_FOUND,
          "Target user not found in your organization.",
          HttpStatus.NOT_FOUND
        );
      }

      const targetRoleRows = await tx
        .select({ rankLevel: roles.rankLevel })
        .from(userRoles)
        .innerJoin(roles, eq(userRoles.roleId, roles.id))
        .where(eq(userRoles.userId, target.id));
      const targetMaxRank = targetRoleRows.reduce(
        (m, r) => Math.max(m, r.rankLevel),
        0
      );

      // Strict upward protection: even an L7 admin cannot reset an L8 super admin!
      assertAccessAllowed(
        actor,
        {
          organizationId: target.organizationId,
          sensitivityRank: targetMaxRank,
        },
        { allowSelf: false }
      );

      const newHash = await hashPassword(dto.temporaryPassword);
      await tx
        .update(users)
        .set({
          passwordHash: newHash,
          mustChangePassword: true,
          permVersion: target.permVersion + 1,
          failedLoginAttempts: 0,
          loginLockedUntil: null,
          updatedAt: new Date(),
        })
        .where(eq(users.id, target.id));

      await tx
        .update(authSessions)
        .set({ isRevoked: true, revokedReason: "ADMIN_PASSWORD_RESET" })
        .where(eq(authSessions.userId, target.id));

      await this.audit.log(tx, {
        organizationId: actor.organizationId,
        actorUserId: actor.userId,
        action: "auth.admin_password_reset",
        resourceType: "user",
        resourceId: target.id,
        reason: dto.reason,
        ipAddress: ip ?? null,
      });
    });

    await this.redis.publishRbacInvalidation(dto.userId);
  }

  private async buildAuthenticatedUserDto(
    tx: Parameters<Parameters<DbService["withAuthLookup"]>[0]>[0],
    userId: string
  ): Promise<AuthenticatedUserDto> {
    const userRows = await tx
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);
    const user = userRows[0];
    if (!user) throw new Error("User missing");

    const orgRows = await tx
      .select()
      .from(organizations)
      .where(eq(organizations.id, user.organizationId))
      .limit(1);
    const org = orgRows[0];
    if (!org) throw new Error("Organization missing");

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
    const maxRank = user.isPlatformSuperAdmin
      ? ROLE_RANK.SUPER_ADMIN
      : assignedRoles.reduce((m, r) => Math.max(m, r.rankLevel), 0);
    const canViewConfidentialComp =
      user.isPlatformSuperAdmin ||
      assignedRoles.some((r) => r.canViewConfidentialComp);

    const permCodes =
      roleIds.length > 0
        ? [
            ...new Set(
              (
                await tx
                  .select({ code: permissions.code })
                  .from(rolePermissions)
                  .innerJoin(
                    permissions,
                    eq(rolePermissions.permissionId, permissions.id)
                  )
                  .where(inArray(rolePermissions.roleId, roleIds))
              ).map((p) => p.code)
            ),
          ]
        : [];

    const scopeRows = await tx
      .select({ scopeType: userGeoScopes.scopeType })
      .from(userGeoScopes)
      .where(eq(userGeoScopes.userId, user.id))
      .limit(1);

    const empRows = await tx
      .select({ id: employees.id })
      .from(employees)
      .where(eq(employees.userId, user.id))
      .limit(1);

    return {
      userId: user.id,
      organizationId: org.id,
      organizationName: org.name,
      employeeId: empRows[0]?.id ?? null,
      email: user.email,
      fullName: user.fullName,
      maxRank,
      canViewConfidentialComp,
      scopeType: scopeRows[0]?.scopeType ?? "SELF",
      mfaEnabled: user.mfaEnabled,
      mustChangePassword: user.mustChangePassword,
      permissions: permCodes,
      brandTheme: org.brandTheme,
      hierarchyLabels: org.hierarchyLabels,
      idleTimeoutMins: org.policySettings.idleTimeoutMins,
    };
  }
}
