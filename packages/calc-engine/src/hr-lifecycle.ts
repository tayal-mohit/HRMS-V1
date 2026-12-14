/**
 * Pure, deterministic HR Employee Lifecycle business rules engine (M1).
 * Zero DB/IO side effects — tested directly with Vitest + fast-check.
 */

const MS_PER_DAY = 86_400_000;

function parseIsoDateUtc(isoDate: string): Date {
  const parts = isoDate.split("-").map(Number);
  const year = parts[0] ?? 1970;
  const month = parts[1] ?? 1;
  const day = parts[2] ?? 1;
  return new Date(Date.UTC(year, month - 1, day));
}

function formatIsoDateUtc(d: Date): string {
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function addDaysIso(isoDate: string, days: number): string {
  const base = parseIsoDateUtc(isoDate);
  return formatIsoDateUtc(new Date(base.getTime() + days * MS_PER_DAY));
}

export function diffDaysIso(fromIso: string, toIso: string): number {
  const a = parseIsoDateUtc(fromIso).getTime();
  const b = parseIsoDateUtc(toIso).getTime();
  return Math.round((b - a) / MS_PER_DAY);
}

/**
 * Sanitizes an identifier into a valid PostgreSQL `ltree` label ([A-Za-z0-9_]+).
 */
export function toLtreeLabel(raw: string): string {
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9_]/g, "_").replace(/_+/g, "_").replace(/^_|_$/g, "");
  return cleaned.length > 0 ? cleaned.slice(0, 48) : "node";
}

/**
 * Builds a deterministic PostgreSQL `ltree` org_path under an optional manager's org_path.
 */
export function buildEmployeeOrgPath(
  managerOrgPath: string | null | undefined,
  employeeCodeOrSlug: string
): string {
  const label = toLtreeLabel(employeeCodeOrSlug);
  const parent = managerOrgPath?.trim();
  if (!parent) return `root.${label}`;
  return `${parent}.${label}`;
}

/**
 * Rewrites a descendant's `ltree` org_path when its ancestor transfers to a new manager.
 */
export function rewriteSubtreeOrgPath(
  currentPath: string,
  oldAncestorPath: string,
  newAncestorPath: string
): string {
  if (currentPath === oldAncestorPath) {
    return newAncestorPath;
  }
  const prefix = `${oldAncestorPath}.`;
  if (currentPath.startsWith(prefix)) {
    return `${newAncestorPath}.${currentPath.slice(prefix.length)}`;
  }
  return currentPath;
}

/**
 * Computes probation or internship end date including any approved extensions.
 */
export function computeProbationEndDate(
  joiningDateIso: string,
  baseDays: number,
  extensionDays = 0
): string {
  const total = Math.max(0, baseDays) + Math.max(0, extensionDays);
  return addDaysIso(joiningDateIso, total);
}

/**
 * Computes mandatory minimum relieving date & shortfall days for Resignation / FnF.
 * - `minimumRelievingDate = submissionDate + noticePeriodDays`
 * - `shortfallDays = max(0, minimumRelievingDate - requestedRelievingDate)`
 */
export function calculateNoticeAndShortfall(
  submissionDateIso: string,
  requestedRelievingDateIso: string,
  noticePeriodDays: number
): {
  minimumRelievingDate: string;
  shortfallDays: number;
  effectiveLastWorkingDay: string;
} {
  const safeNotice = Math.max(0, Math.floor(noticePeriodDays));
  const minimumRelievingDate = addDaysIso(submissionDateIso, safeNotice);
  const shortfallDays = Math.max(
    0,
    diffDaysIso(requestedRelievingDateIso, minimumRelievingDate)
  );
  // Default effective LWD is requested date if >= submission date, else submission date
  const effectiveLastWorkingDay =
    diffDaysIso(submissionDateIso, requestedRelievingDateIso) >= 0
      ? requestedRelievingDateIso
      : submissionDateIso;

  return {
    minimumRelievingDate,
    shortfallDays,
    effectiveLastWorkingDay,
  };
}

export interface AbscondingMilestones {
  dayDetect: number;
  dayEscalate: number;
  dayHrReview: number;
  dayLetter: number;
  dayTerminate: number;
}

export const DEFAULT_ABSCONDING_MILESTONES: AbscondingMilestones = {
  dayDetect: 5,
  dayEscalate: 7,
  dayHrReview: 10,
  dayLetter: 14,
  dayTerminate: 16,
};

export type AbscondingStage =
  | "detected"
  | "manager_escalated"
  | "hr_review"
  | "notice_1_sent"
  | "terminated"
  | "resolved_returned";

export type AbscondingHrDecision =
  | "pending"
  | "continue_tracking"
  | "revoke"
  | "terminate";

/**
 * Absconding Safety State Machine:
 * HARD SAFETY RULE — NEVER transitions to `terminated` unless `hrDecision === 'terminate'`.
 */
export function evaluateAbscondingStage(input: {
  consecutiveAbsentDays: number;
  hrDecision: AbscondingHrDecision;
  employeeReturned: boolean;
  milestones?: Partial<AbscondingMilestones>;
}): {
  nextStage: AbscondingStage;
  canTerminate: boolean;
  alertOverdueHrDecision: boolean;
} {
  const m: AbscondingMilestones = {
    ...DEFAULT_ABSCONDING_MILESTONES,
    ...input.milestones,
  };

  if (input.employeeReturned || input.hrDecision === "revoke") {
    return {
      nextStage: "resolved_returned",
      canTerminate: false,
      alertOverdueHrDecision: false,
    };
  }

  if (input.consecutiveAbsentDays >= m.dayTerminate) {
    if (input.hrDecision === "terminate") {
      return {
        nextStage: "terminated",
        canTerminate: true,
        alertOverdueHrDecision: false,
      };
    }
    // Hard Safety Rule: block auto-termination & raise overdue HR alert!
    return {
      nextStage: "notice_1_sent",
      canTerminate: false,
      alertOverdueHrDecision: true,
    };
  }

  if (input.consecutiveAbsentDays >= m.dayLetter) {
    return {
      nextStage: "notice_1_sent",
      canTerminate: false,
      alertOverdueHrDecision: input.hrDecision === "pending",
    };
  }

  if (input.consecutiveAbsentDays >= m.dayHrReview) {
    return {
      nextStage: "hr_review",
      canTerminate: false,
      alertOverdueHrDecision: false,
    };
  }

  if (input.consecutiveAbsentDays >= m.dayEscalate) {
    return {
      nextStage: "manager_escalated",
      canTerminate: false,
      alertOverdueHrDecision: false,
    };
  }

  return {
    nextStage: "detected",
    canTerminate: false,
    alertOverdueHrDecision: false,
  };
}

export interface PromotionRuleCriteria {
  minMonthsInGrade: number;
  requireNoActivePip: boolean;
  minAssessmentScore?: number | null;
  minAttendancePct?: number | null;
}

export function evaluatePromotionEligibility(
  candidate: {
    monthsInGrade: number;
    hasActivePip: boolean;
    assessmentScore?: number | null;
    attendancePct?: number | null;
  },
  rule: PromotionRuleCriteria
): { eligible: boolean; failedCriteria: string[] } {
  const failedCriteria: string[] = [];

  if (candidate.monthsInGrade < rule.minMonthsInGrade) {
    failedCriteria.push(
      `Requires at least ${rule.minMonthsInGrade} months in grade (current: ${candidate.monthsInGrade})`
    );
  }
  if (rule.requireNoActivePip && candidate.hasActivePip) {
    failedCriteria.push("Employee has an active Performance Improvement Plan");
  }
  if (
    rule.minAssessmentScore !== null &&
    rule.minAssessmentScore !== undefined &&
    (candidate.assessmentScore === null ||
      candidate.assessmentScore === undefined ||
      candidate.assessmentScore < rule.minAssessmentScore)
  ) {
    failedCriteria.push(
      `Assessment score below minimum threshold (${rule.minAssessmentScore})`
    );
  }
  if (
    rule.minAttendancePct !== null &&
    rule.minAttendancePct !== undefined &&
    (candidate.attendancePct === null ||
      candidate.attendancePct === undefined ||
      candidate.attendancePct < rule.minAttendancePct)
  ) {
    failedCriteria.push(
      `Attendance % below minimum threshold (${rule.minAttendancePct}%)`
    );
  }

  return {
    eligible: failedCriteria.length === 0,
    failedCriteria,
  };
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Safely interpolates `{{variable}}` placeholders in an HR letter template,
 * HTML-escaping every dynamic value to prevent stored XSS injection.
 */
export function renderLetterTemplate(
  templateHtml: string,
  variables: Record<string, string | number | null | undefined>
): string {
  return templateHtml.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
    const val = variables[key];
    if (val === null || val === undefined) return "";
    return escapeHtml(String(val));
  });
}
