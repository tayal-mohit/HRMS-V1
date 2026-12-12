import { describe, expect, it } from "vitest";
import {
  AUDIT_GENESIS_HASH,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_RANK,
  SYSTEM_ROLES,
  SecurityPolicyError,
  assertAccessAllowed,
  assertCanManageRole,
  assertNoSelfApproval,
  computeAuditRowHash,
  verifyAuditChain,
  type ActorSecurityProfile,
  type RoleRankLevel,
} from "@hrms/security";

const ORG_A = "00000000-0000-4000-8000-000000000001";
const ORG_B = "00000000-0000-4000-8000-000000000002";

function makeActor(
  overrides: Partial<ActorSecurityProfile> & { maxRank: RoleRankLevel }
): ActorSecurityProfile {
  return {
    userId: "user-actor",
    organizationId: ORG_A,
    employeeId: "emp-actor",
    canViewConfidentialComp: false,
    isPlatformSuperAdmin: overrides.maxRank === ROLE_RANK.SUPER_ADMIN,
    scopeType: "SELF",
    orgPath: "root.cxo.mgr1",
    allowedLocationIds: [],
    permissions: [],
    permVersion: 1,
    ...overrides,
  };
}

describe("9-Role × 5-Scope Zero-Trust Security Policy Matrix", () => {
  it("defines all 9 authority ranks (L0..L8) with strict ascending rank levels", () => {
    expect(ROLE_RANK.CANDIDATE).toBe(0);
    expect(ROLE_RANK.EMPLOYEE).toBe(1);
    expect(ROLE_RANK.SITE_MANAGER).toBe(2);
    expect(ROLE_RANK.LINE_MANAGER).toBe(3);
    expect(ROLE_RANK.REGIONAL_MANAGER).toBe(4);
    expect(ROLE_RANK.HR_EXECUTIVE).toBe(5);
    expect(ROLE_RANK.PAYROLL_SPECIALIST).toBe(6);
    expect(ROLE_RANK.ORG_ADMIN).toBe(7);
    expect(ROLE_RANK.SUPER_ADMIN).toBe(8);

    const roleCodes = SYSTEM_ROLES.map((r) => r.code);
    expect(roleCodes).toContain("CANDIDATE");
    expect(roleCodes).toContain("ORG_ADMIN");
    expect(roleCodes).toContain("SUPER_ADMIN");
  });

  it("RBAC-01/02: L1 Employee can view self, denied peer L1 and higher ranks", () => {
    const emp = makeActor({
      maxRank: ROLE_RANK.EMPLOYEE,
      employeeId: "emp-1",
    });

    // Self allowed
    expect(() =>
      assertAccessAllowed(emp, {
        organizationId: ORG_A,
        employeeId: "emp-1",
        sensitivityRank: ROLE_RANK.EMPLOYEE,
      })
    ).not.toThrow();

    // Peer L1 denied
    expect(() =>
      assertAccessAllowed(emp, {
        organizationId: ORG_A,
        employeeId: "emp-2",
        sensitivityRank: ROLE_RANK.EMPLOYEE,
      })
    ).toThrow(SecurityPolicyError);

    // Higher rank CXO denied
    expect(() =>
      assertAccessAllowed(emp, {
        organizationId: ORG_A,
        employeeId: "emp-cxo",
        sensitivityRank: ROLE_RANK.ORG_ADMIN,
        isConfidentialComp: true,
      })
    ).toThrow(SecurityPolicyError);
  });

  it("RBAC-05: L5 HR Executive can read L0-L4, blocked from peer L5, L6 Payroll, and L7 CXO", () => {
    const hr = makeActor({
      maxRank: ROLE_RANK.HR_EXECUTIVE,
      employeeId: "emp-hr",
      scopeType: "ORG",
    });

    for (const rank of [
      ROLE_RANK.CANDIDATE,
      ROLE_RANK.EMPLOYEE,
      ROLE_RANK.SITE_MANAGER,
      ROLE_RANK.LINE_MANAGER,
      ROLE_RANK.REGIONAL_MANAGER,
    ]) {
      expect(() =>
        assertAccessAllowed(hr, {
          organizationId: ORG_A,
          employeeId: `emp-r${rank}`,
          sensitivityRank: rank,
        })
      ).not.toThrow();
    }

    for (const blockedRank of [
      ROLE_RANK.HR_EXECUTIVE,
      ROLE_RANK.PAYROLL_SPECIALIST,
      ROLE_RANK.ORG_ADMIN,
    ]) {
      expect(() =>
        assertAccessAllowed(hr, {
          organizationId: ORG_A,
          employeeId: `emp-other-${blockedRank}`,
          sensitivityRank: blockedRank,
        })
      ).toThrow(/RANK_CEILING|peer or higher-rank/i);
    }
  });

  it("RBAC-06: Executive Compensation Shield blocks L6 Payroll Specialist & unflagged L7", () => {
    const payroll = makeActor({
      maxRank: ROLE_RANK.PAYROLL_SPECIALIST,
      employeeId: "emp-pay",
      canViewConfidentialComp: false,
      scopeType: "ORG",
    });

    // Standard L5 employee comp is allowed for L6
    expect(() =>
      assertAccessAllowed(
        payroll,
        {
          organizationId: ORG_A,
          employeeId: "emp-hr",
          sensitivityRank: ROLE_RANK.HR_EXECUTIVE,
          isConfidentialComp: false,
        },
        { requirePayrollCompAccess: true }
      )
    ).not.toThrow();

    // Confidential L5 employee comp is BLOCKED for L6 without flag
    expect(() =>
      assertAccessAllowed(
        payroll,
        {
          organizationId: ORG_A,
          employeeId: "emp-special-l5",
          sensitivityRank: ROLE_RANK.HR_EXECUTIVE,
          isConfidentialComp: true,
        },
        { requirePayrollCompAccess: true }
      )
    ).toThrow(SecurityPolicyError);

    // L7 without canViewConfidentialComp is also blocked on executive comp
    const restrictedAdmin = makeActor({
      maxRank: ROLE_RANK.ORG_ADMIN,
      employeeId: "emp-admin-2",
      canViewConfidentialComp: false,
      scopeType: "ORG",
    });
    expect(() =>
      assertAccessAllowed(
        restrictedAdmin,
        {
          organizationId: ORG_A,
          employeeId: "emp-cxo",
          sensitivityRank: ROLE_RANK.ORG_ADMIN,
          isConfidentialComp: true,
        },
        { requirePayrollCompAccess: true }
      )
    ).toThrow(SecurityPolicyError);

    // L7 WITH canViewConfidentialComp succeeds in own tenant
    const cxo = makeActor({
      maxRank: ROLE_RANK.ORG_ADMIN,
      employeeId: "emp-cxo-2",
      canViewConfidentialComp: true,
      scopeType: "ORG",
    });
    expect(() =>
      assertAccessAllowed(
        cxo,
        {
          organizationId: ORG_A,
          employeeId: "emp-cxo",
          sensitivityRank: ROLE_RANK.ORG_ADMIN,
          isConfidentialComp: true,
        },
        { requirePayrollCompAccess: true }
      )
    ).not.toThrow();
  });

  it("RBAC-07: Cross-Tenant boundary blocks even L7 Org Admin from Org B", () => {
    const orgAAdmin = makeActor({
      maxRank: ROLE_RANK.ORG_ADMIN,
      organizationId: ORG_A,
      canViewConfidentialComp: true,
      scopeType: "ORG",
    });

    expect(() =>
      assertAccessAllowed(orgAAdmin, {
        organizationId: ORG_B,
        employeeId: "emp-org-b",
        sensitivityRank: ROLE_RANK.EMPLOYEE,
      })
    ).toThrow(/Cross-organization/i);
  });

  it("enforces Segregation of Duties (no self-approval) and Role Privilege Escalation Guard", () => {
    const manager = makeActor({
      maxRank: ROLE_RANK.LINE_MANAGER,
      employeeId: "emp-mgr-1",
      permissions: DEFAULT_ROLE_PERMISSIONS.LINE_MANAGER ?? [],
    });

    // Self-approval always blocked
    expect(() => assertNoSelfApproval(manager, "emp-mgr-1")).toThrow(
      SecurityPolicyError
    );
    expect(() => assertNoSelfApproval(manager, "emp-sub-1")).not.toThrow();

    // Privilege escalation: L5 HR cannot create L5, L6, or L7 roles
    const hr = makeActor({
      maxRank: ROLE_RANK.HR_EXECUTIVE,
      permissions: DEFAULT_ROLE_PERMISSIONS.HR_EXECUTIVE ?? [],
    });
    expect(() =>
      assertCanManageRole(hr, ROLE_RANK.HR_EXECUTIVE, ["hr.employees:read"])
    ).toThrow(SecurityPolicyError);
    expect(() =>
      assertCanManageRole(hr, ROLE_RANK.ORG_ADMIN, ["core.org:manage"])
    ).toThrow(SecurityPolicyError);
    // Cannot grant permission actor doesn't hold
    expect(() =>
      assertCanManageRole(hr, ROLE_RANK.EMPLOYEE, ["payroll.run:execute"])
    ).toThrow(SecurityPolicyError);
    // Lower rank with subset of own permissions succeeds
    expect(() =>
      assertCanManageRole(hr, ROLE_RANK.EMPLOYEE, ["self.profile:read"])
    ).not.toThrow();
  });

  it("detects audit chain tampering via SHA-256 hash chain verification", () => {
    const ts1 = "2026-04-01T10:00:00.000Z";
    const ts2 = "2026-04-01T10:05:00.000Z";

    const row1Payload = {
      prevRowHash: AUDIT_GENESIS_HASH,
      organizationId: ORG_A,
      occurredAtIso: ts1,
      actorUserId: "u1",
      impersonatedUserId: null,
      action: "auth.login_success",
      resourceType: "auth_session",
      resourceId: "s1",
      httpStatus: 200,
      diffJson: { mfa: false },
    };
    const hash1 = computeAuditRowHash(row1Payload);

    const row2Payload = {
      prevRowHash: hash1,
      organizationId: ORG_A,
      occurredAtIso: ts2,
      actorUserId: "u1",
      impersonatedUserId: null,
      action: "core.role_created",
      resourceType: "role",
      resourceId: "r1",
      httpStatus: 201,
      diffJson: { code: "TEAM_LEAD", rank: 2 },
    };
    const hash2 = computeAuditRowHash(row2Payload);

    expect(
      verifyAuditChain([
        { ...row1Payload, rowHash: hash1 },
        { ...row2Payload, rowHash: hash2 },
      ])
    ).toEqual({ valid: true, brokenAtIndex: null });

    // Tamper with row 1 diffJson
    expect(
      verifyAuditChain([
        { ...row1Payload, diffJson: { mfa: true }, rowHash: hash1 },
        { ...row2Payload, rowHash: hash2 },
      ])
    ).toEqual({ valid: false, brokenAtIndex: 0 });
  });
});
