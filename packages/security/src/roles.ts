export const ROLE_RANK = {
  CANDIDATE: 0,
  EMPLOYEE: 1,
  SITE_MANAGER: 2,
  LINE_MANAGER: 3,
  REGIONAL_MANAGER: 4,
  HR_EXECUTIVE: 5,
  PAYROLL_SPECIALIST: 6,
  ORG_ADMIN: 7,
  SUPER_ADMIN: 8,
} as const;

export type RoleRankLevel = (typeof ROLE_RANK)[keyof typeof ROLE_RANK];

export type ScopeType =
  | "SELF"
  | "SUBTREE"
  | "LOCATION"
  | "CLUSTER"
  | "AREA"
  | "REGION"
  | "DEPARTMENT"
  | "ORG";

export interface SystemRoleDefinition {
  code: string;
  name: string;
  description: string;
  rankLevel: RoleRankLevel;
  canViewConfidentialComp: boolean;
  defaultScope: ScopeType;
  requiresMfa: boolean;
}

export const SYSTEM_ROLES: readonly SystemRoleDefinition[] = [
  {
    code: "CANDIDATE",
    name: "External Candidate",
    description: "Pre-joining and offer acceptance portal access only",
    rankLevel: ROLE_RANK.CANDIDATE,
    canViewConfidentialComp: false,
    defaultScope: "SELF",
    requiresMfa: false,
  },
  {
    code: "OFFROLL_WORKER",
    name: "Off-Roll / Contractor Worker",
    description: "Self-service access for off-roll workforce",
    rankLevel: ROLE_RANK.CANDIDATE,
    canViewConfidentialComp: false,
    defaultScope: "SELF",
    requiresMfa: false,
  },
  {
    code: "EMPLOYEE",
    name: "Employee",
    description: "Standard self-service access (own attendance, payslips, tax, leave)",
    rankLevel: ROLE_RANK.EMPLOYEE,
    canViewConfidentialComp: false,
    defaultScope: "SELF",
    requiresMfa: false,
  },
  {
    code: "SITE_MANAGER",
    name: "Site / Store / Shift Manager",
    description: "Assigned location roster, attendance, and local hiring",
    rankLevel: ROLE_RANK.SITE_MANAGER,
    canViewConfidentialComp: false,
    defaultScope: "LOCATION",
    requiresMfa: false,
  },
  {
    code: "LINE_MANAGER",
    name: "Line / Team Manager",
    description: "Direct and indirect reporting subtree approvals and attendance",
    rankLevel: ROLE_RANK.LINE_MANAGER,
    canViewConfidentialComp: false,
    defaultScope: "SUBTREE",
    requiresMfa: false,
  },
  {
    code: "REGIONAL_MANAGER",
    name: "Area / Cluster / Regional Manager",
    description: "Multi-site geographic oversight, KPIs, and approvals",
    rankLevel: ROLE_RANK.REGIONAL_MANAGER,
    canViewConfidentialComp: false,
    defaultScope: "REGION",
    requiresMfa: false,
  },
  {
    code: "HR_EXECUTIVE",
    name: "HR Executive / Recruiter",
    description: "Employee lifecycle and recruitment operations for L0–L4 workforce",
    rankLevel: ROLE_RANK.HR_EXECUTIVE,
    canViewConfidentialComp: false,
    defaultScope: "ORG",
    requiresMfa: false,
  },
  {
    code: "PAYROLL_SPECIALIST",
    name: "Payroll & Tax Specialist",
    description: "Payroll processing, reimbursements, statutory returns, and tax verification",
    rankLevel: ROLE_RANK.PAYROLL_SPECIALIST,
    canViewConfidentialComp: false,
    defaultScope: "ORG",
    requiresMfa: true,
  },
  {
    code: "ORG_ADMIN",
    name: "HR / Finance Head / Org Admin",
    description: "Full organization administration and executive compensation governance",
    rankLevel: ROLE_RANK.ORG_ADMIN,
    canViewConfidentialComp: true,
    defaultScope: "ORG",
    requiresMfa: true,
  },
  {
    code: "SUPER_ADMIN",
    name: "Platform Super Admin",
    description: "Multi-tenant platform governance with break-glass JIT auditing",
    rankLevel: ROLE_RANK.SUPER_ADMIN,
    canViewConfidentialComp: true,
    defaultScope: "ORG",
    requiresMfa: true,
  },
];

export interface ActorSecurityProfile {
  userId: string;
  organizationId: string;
  employeeId: string | null;
  maxRank: RoleRankLevel;
  canViewConfidentialComp: boolean;
  isPlatformSuperAdmin: boolean;
  scopeType: ScopeType;
  orgPath: string | null;
  allowedLocationIds: string[];
  permissions: readonly string[];
  permVersion: number;
}

export interface TargetRecordSecurity {
  organizationId: string;
  employeeId?: string | null;
  sensitivityRank: number;
  isConfidentialComp?: boolean;
}

export type SecurityViolationCode =
  | "TENANT_MISMATCH"
  | "RANK_CEILING_VIOLATION"
  | "EXECUTIVE_COMP_SHIELD"
  | "SELF_APPROVAL_FORBIDDEN"
  | "RANK_ESCALATION_DENIED"
  | "PERMISSION_ESCALATION_DENIED";

export class SecurityPolicyError extends Error {
  constructor(
    public readonly code: SecurityViolationCode,
    message: string
  ) {
    super(message);
    this.name = "SecurityPolicyError";
  }
}

/**
 * Enforces Tenant, No-Upward-Access Rank Ceiling, and Executive Compensation Shield invariants.
 */
export function assertAccessAllowed(
  actor: ActorSecurityProfile,
  target: TargetRecordSecurity,
  options: { requirePayrollCompAccess?: boolean; allowSelf?: boolean } = {}
): void {
  const { requirePayrollCompAccess = false, allowSelf = true } = options;

  // 1. Tenant Invariant (absolute, except platform super admin L8)
  if (
    !actor.isPlatformSuperAdmin &&
    actor.organizationId !== target.organizationId
  ) {
    throw new SecurityPolicyError(
      "TENANT_MISMATCH",
      "Cross-organization access is strictly forbidden."
    );
  }

  // 2. Self-access check
  const isSelf =
    Boolean(actor.employeeId) &&
    Boolean(target.employeeId) &&
    actor.employeeId === target.employeeId;
  if (isSelf && allowSelf) {
    return;
  }

  // 3. No-Upward-Access Rank Ceiling Invariant
  if (actor.maxRank >= ROLE_RANK.ORG_ADMIN) {
    if (target.sensitivityRank > actor.maxRank) {
      throw new SecurityPolicyError(
        "RANK_CEILING_VIOLATION",
        "Cannot access records belonging to a higher authority tier."
      );
    }
  } else {
    // Operational & managerial tiers L0-L6 MUST be strictly greater than target rank
    if (target.sensitivityRank >= actor.maxRank) {
      throw new SecurityPolicyError(
        "RANK_CEILING_VIOLATION",
        "Cannot access peer or higher-rank employee records."
      );
    }
  }

  // 4. Executive Compensation Shield
  if (
    requirePayrollCompAccess &&
    target.isConfidentialComp &&
    !actor.canViewConfidentialComp
  ) {
    throw new SecurityPolicyError(
      "EXECUTIVE_COMP_SHIELD",
      "Confidential executive compensation access requires explicit authorization."
    );
  }
}

/**
 * Enforces Segregation of Duties (SoD): actors can never approve their own requests.
 */
export function assertNoSelfApproval(
  actor: Pick<ActorSecurityProfile, "employeeId">,
  subjectEmployeeId: string
): void {
  if (actor.employeeId && actor.employeeId === subjectEmployeeId) {
    throw new SecurityPolicyError(
      "SELF_APPROVAL_FORBIDDEN",
      "Segregation of duties violation: self-approval is not permitted."
    );
  }
}

/**
 * Role Privilege Escalation Guard:
 * - No user can create/modify/assign a role at or above their own rank (except L8 platform super admin).
 * - No user can grant permissions they do not themselves hold (except L7/L8 admins within their rank).
 */
export function assertCanManageRole(
  actor: Pick<
    ActorSecurityProfile,
    "maxRank" | "isPlatformSuperAdmin" | "permissions"
  >,
  targetRoleRank: number,
  requestedPermissions: readonly string[] = []
): void {
  if (!actor.isPlatformSuperAdmin && targetRoleRank >= actor.maxRank) {
    throw new SecurityPolicyError(
      "RANK_ESCALATION_DENIED",
      "Cannot create, edit, or assign a role with rank equal to or above your own."
    );
  }

  if (!actor.isPlatformSuperAdmin && actor.maxRank < ROLE_RANK.ORG_ADMIN) {
    const actorPermSet = new Set(actor.permissions);
    const missing = requestedPermissions.filter((p) => !actorPermSet.has(p));
    if (missing.length > 0) {
      throw new SecurityPolicyError(
        "PERMISSION_ESCALATION_DENIED",
        `Cannot grant permissions you do not hold: ${missing.join(", ")}`
      );
    }
  }
}
