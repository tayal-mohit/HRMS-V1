import { ROLE_RANK, type RoleRankLevel } from "./roles.js";

export interface PermissionDefinition {
  code: string;
  module:
    | "self"
    | "core"
    | "hr"
    | "pii"
    | "attendance"
    | "payroll"
    | "tax"
    | "recruitment";
  resource: string;
  action:
    | "read"
    | "create"
    | "update"
    | "delete"
    | "approve"
    | "export"
    | "unmask"
    | "manage";
  minRank: RoleRankLevel;
  description: string;
}

export const PERMISSION_CATALOG: readonly PermissionDefinition[] = [
  // Self namespace (L0/L1+)
  { code: "self.profile:read", module: "self", resource: "profile", action: "read", minRank: ROLE_RANK.CANDIDATE, description: "View own profile" },
  { code: "self.profile:update", module: "self", resource: "profile", action: "update", minRank: ROLE_RANK.EMPLOYEE, description: "Update own contact details" },
  { code: "self.documents:read", module: "self", resource: "documents", action: "read", minRank: ROLE_RANK.CANDIDATE, description: "View own letters and documents" },
  { code: "self.letters:update", module: "self", resource: "letters", action: "update", minRank: ROLE_RANK.EMPLOYEE, description: "Acknowledge & sign issued HR letters" },
  { code: "self.attendance:read", module: "self", resource: "attendance", action: "read", minRank: ROLE_RANK.EMPLOYEE, description: "View own punches, attendance & roster" },
  { code: "self.attendance:create", module: "self", resource: "attendance", action: "create", minRank: ROLE_RANK.EMPLOYEE, description: "Clock-in/out & submit leave/regularisation" },
  { code: "self.payslip:read", module: "self", resource: "payslip", action: "read", minRank: ROLE_RANK.EMPLOYEE, description: "View & download own finalized/paid payslips" },
  { code: "self.reimbursement:manage", module: "self", resource: "reimbursement", action: "manage", minRank: ROLE_RANK.EMPLOYEE, description: "Submit own reimbursement plan & monthly claims" },
  { code: "self.tax:manage", module: "self", resource: "tax", action: "manage", minRank: ROLE_RANK.EMPLOYEE, description: "Compare tax regimes & submit own declarations/proofs" },
  { code: "self.resignation:create", module: "self", resource: "resignation", action: "create", minRank: ROLE_RANK.EMPLOYEE, description: "Submit or withdraw own resignation" },
  { code: "self.referrals:create", module: "self", resource: "referrals", action: "create", minRank: ROLE_RANK.EMPLOYEE, description: "Submit referrals & apply to internal openings" },

  // Core Platform & RBAC (M0)
  { code: "core.org:read", module: "core", resource: "org", action: "read", minRank: ROLE_RANK.EMPLOYEE, description: "Read own organization branding & labels" },
  { code: "core.org:manage", module: "core", resource: "org", action: "manage", minRank: ROLE_RANK.ORG_ADMIN, description: "Manage organization branding, policies & feature flags" },
  { code: "core.masters:read", module: "core", resource: "masters", action: "read", minRank: ROLE_RANK.SITE_MANAGER, description: "Read foundational organization masters" },
  { code: "core.masters:manage", module: "core", resource: "masters", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Create and edit foundational masters" },
  { code: "core.roles:read", module: "core", resource: "roles", action: "read", minRank: ROLE_RANK.HR_EXECUTIVE, description: "View roles and permission assignments" },
  { code: "core.roles:manage", module: "core", resource: "roles", action: "manage", minRank: ROLE_RANK.ORG_ADMIN, description: "Create/edit roles and assign user roles/scopes" },
  { code: "core.users:read", module: "core", resource: "users", action: "read", minRank: ROLE_RANK.HR_EXECUTIVE, description: "List and inspect scoped user accounts" },
  { code: "core.users:manage", module: "core", resource: "users", action: "manage", minRank: ROLE_RANK.ORG_ADMIN, description: "Create/deactivate users and trigger admin password resets" },
  { code: "core.jobs:read", module: "core", resource: "jobs", action: "read", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Monitor background jobs and import batches" },
  { code: "core.jobs:manage", module: "core", resource: "jobs", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Trigger and retry background jobs" },
  { code: "core.audit:read", module: "core", resource: "audit", action: "read", minRank: ROLE_RANK.ORG_ADMIN, description: "Read immutable security audit logs" },
  { code: "core.freeze:manage", module: "core", resource: "freeze", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Create/override module freeze windows" },

  // Employee & PII (M1)
  { code: "hr.employees:read", module: "hr", resource: "employees", action: "read", minRank: ROLE_RANK.SITE_MANAGER, description: "View scoped employee directory & profiles" },
  { code: "hr.employees:manage", module: "hr", resource: "employees", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Create, edit, import and deactivate employees" },
  { code: "hr.employees:export", module: "hr", resource: "employees", action: "export", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Export Employee Master Sheet & ZIPs" },
  { code: "pii.govt_id:unmask", module: "pii", resource: "govt_id", action: "unmask", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Audited unmasking of Aadhaar and PAN" },
  { code: "pii.bank:unmask", module: "pii", resource: "bank", action: "unmask", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Audited unmasking of employee bank account numbers" },
  { code: "hr.lifecycle:approve", module: "hr", resource: "lifecycle", action: "approve", minRank: ROLE_RANK.LINE_MANAGER, description: "Approve transfers, confirmations, promotions, resignations" },
  { code: "hr.clearance:manage", module: "hr", resource: "clearance", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Manage exit clearance, absconding & letters" },

  // Attendance & Leave (M2)
  { code: "attendance.records:read", module: "attendance", resource: "records", action: "read", minRank: ROLE_RANK.SITE_MANAGER, description: "View scoped daily/monthly attendance & heatmaps" },
  { code: "attendance.records:manage", module: "attendance", resource: "records", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Manual attendance updates, recomputes & biometric sync" },
  { code: "attendance.requests:approve", module: "attendance", resource: "requests", action: "approve", minRank: ROLE_RANK.SITE_MANAGER, description: "Approve leave, EWD, WFH, on-duty & regularisations" },
  { code: "attendance.roster:manage", module: "attendance", resource: "roster", action: "manage", minRank: ROLE_RANK.SITE_MANAGER, description: "Build and publish shift rosters" },
  { code: "attendance.leave_ledger:manage", module: "attendance", resource: "leave_ledger", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Early leave grants, comp-off & ledger adjustments" },

  // Payroll & Reimbursements (M3)
  { code: "payroll.structures:read", module: "payroll", resource: "structures", action: "read", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "View pay structures and templates" },
  { code: "payroll.structures:manage", module: "payroll", resource: "structures", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Create & approve pay structures (SoD enforced)" },
  { code: "payroll.runs:read", module: "payroll", resource: "runs", action: "read", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "View monthly payroll runs and registers" },
  { code: "payroll.runs:manage", module: "payroll", resource: "runs", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Generate, hold, finalize and mark payroll paid" },
  { code: "payroll.executive:read", module: "payroll", resource: "executive", action: "read", minRank: ROLE_RANK.ORG_ADMIN, description: "View and process confidential executive compensation" },
  { code: "payroll.bank_transfer:export", module: "payroll", resource: "bank_transfer", action: "export", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Export bank transfer sheets with decrypted bank details" },
  { code: "payroll.reimbursements:manage", module: "payroll", resource: "reimbursements", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Approve reimbursement plans, claims and payouts" },

  // Income Tax (M4)
  { code: "tax.setup:manage", module: "tax", resource: "setup", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Manage FY tax slabs, sections and saving heads" },
  { code: "tax.profiles:read", module: "tax", resource: "profiles", action: "read", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "View employee income tax declarations & sheets" },
  { code: "tax.profiles:manage", module: "tax", resource: "profiles", action: "manage", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Verify proofs, raise issues, freeze/unfreeze tax profiles" },
  { code: "tax.compliance:export", module: "tax", resource: "compliance", action: "export", minRank: ROLE_RANK.PAYROLL_SPECIALIST, description: "Export Form 24Q, Annexure II & Form 16" },

  // Recruitment & Onboarding (M5)
  { code: "recruitment.openings:manage", module: "recruitment", resource: "openings", action: "manage", minRank: ROLE_RANK.SITE_MANAGER, description: "Manage budgeted seats, requisitions & job openings" },
  { code: "recruitment.ats:manage", module: "recruitment", resource: "ats", action: "manage", minRank: ROLE_RANK.SITE_MANAGER, description: "Screen applicants, schedule interviews & review feedback" },
  { code: "recruitment.offers:approve", module: "recruitment", resource: "offers", action: "approve", minRank: ROLE_RANK.REGIONAL_MANAGER, description: "Approve candidate offers and compensation breakups" },
  { code: "recruitment.onboarding:manage", module: "recruitment", resource: "onboarding", action: "manage", minRank: ROLE_RANK.HR_EXECUTIVE, description: "Manage pre-joining verification, BGV & atomic hire" },
];

export const ALL_PERMISSION_CODES = PERMISSION_CATALOG.map((p) => p.code);

const SELF_EMPLOYEE_PERMS = [
  "self.profile:read",
  "self.profile:update",
  "self.documents:read",
  "self.letters:update",
  "self.attendance:read",
  "self.attendance:create",
  "self.payslip:read",
  "self.reimbursement:manage",
  "self.tax:manage",
  "self.resignation:create",
  "self.referrals:create",
  "core.org:read",
];

export const DEFAULT_ROLE_PERMISSIONS: Record<string, readonly string[]> = {
  CANDIDATE: ["self.profile:read", "self.documents:read", "core.org:read"],
  OFFROLL_WORKER: ["self.profile:read", "self.documents:read", "self.attendance:read", "self.attendance:create", "core.org:read"],
  EMPLOYEE: SELF_EMPLOYEE_PERMS,
  SITE_MANAGER: [
    ...SELF_EMPLOYEE_PERMS,
    "core.masters:read",
    "hr.employees:read",
    "attendance.records:read",
    "attendance.requests:approve",
    "attendance.roster:manage",
    "recruitment.openings:manage",
    "recruitment.ats:manage",
  ],
  LINE_MANAGER: [
    ...SELF_EMPLOYEE_PERMS,
    "core.masters:read",
    "hr.employees:read",
    "hr.lifecycle:approve",
    "attendance.records:read",
    "attendance.requests:approve",
    "attendance.roster:manage",
  ],
  REGIONAL_MANAGER: [
    ...SELF_EMPLOYEE_PERMS,
    "core.masters:read",
    "hr.employees:read",
    "hr.lifecycle:approve",
    "attendance.records:read",
    "attendance.requests:approve",
    "recruitment.offers:approve",
  ],
  HR_EXECUTIVE: [
    ...SELF_EMPLOYEE_PERMS,
    "core.masters:read",
    "core.masters:manage",
    "core.roles:read",
    "core.users:read",
    "core.jobs:read",
    "core.jobs:manage",
    "hr.employees:read",
    "hr.employees:manage",
    "hr.employees:export",
    "pii.govt_id:unmask",
    "hr.lifecycle:approve",
    "hr.clearance:manage",
    "attendance.records:read",
    "attendance.records:manage",
    "attendance.requests:approve",
    "attendance.roster:manage",
    "attendance.leave_ledger:manage",
    "recruitment.openings:manage",
    "recruitment.ats:manage",
    "recruitment.onboarding:manage",
  ],
  PAYROLL_SPECIALIST: [
    ...SELF_EMPLOYEE_PERMS,
    "core.masters:read",
    "core.jobs:read",
    "core.jobs:manage",
    "core.freeze:manage",
    "hr.employees:read",
    "pii.bank:unmask",
    "attendance.records:read",
    "payroll.structures:read",
    "payroll.structures:manage",
    "payroll.runs:read",
    "payroll.runs:manage",
    "payroll.bank_transfer:export",
    "payroll.reimbursements:manage",
    "tax.setup:manage",
    "tax.profiles:read",
    "tax.profiles:manage",
    "tax.compliance:export",
  ],
  ORG_ADMIN: ALL_PERMISSION_CODES,
  SUPER_ADMIN: ALL_PERMISSION_CODES,
};
