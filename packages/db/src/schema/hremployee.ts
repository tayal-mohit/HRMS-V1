import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  smallint,
  integer,
  numeric,
  date,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";
import { organizations, users, employees, storedFiles } from "./core.js";
import {
  departments,
  designations,
  grades,
  letterTemplates,
  locations,
  resignationReasons,
} from "./masters.js";

export const employeeFamilyNominees = pgTable("employee_family_nominees", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  relation: varchar("relation", { length: 40 }).notNull(),
  fullName: varchar("full_name", { length: 180 }).notNull(),
  dob: date("dob"),
  gender: varchar("gender", { length: 20 }),
  isNominee: boolean("is_nominee").notNull().default(false),
  nomineeSharePct: numeric("nominee_share_pct", { precision: 5, scale: 2 })
    .notNull()
    .default("0.00"),
  isDependent: boolean("is_dependent").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeQualifications = pgTable("employee_qualifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  degree: varchar("degree", { length: 120 }).notNull(),
  institution: varchar("institution", { length: 180 }).notNull(),
  boardUniversity: varchar("board_university", { length: 180 }),
  passingYear: smallint("passing_year"),
  percentageOrCgpa: varchar("percentage_or_cgpa", { length: 24 }),
  certificateFileId: uuid("certificate_file_id").references(() => storedFiles.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeExperiences = pgTable("employee_experiences", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  companyName: varchar("company_name", { length: 180 }).notNull(),
  designation: varchar("designation", { length: 120 }).notNull(),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date"),
  lastCtc: numeric("last_ctc", { precision: 14, scale: 2 }),
  refereeName: varchar("referee_name", { length: 120 }),
  refereeEmail: varchar("referee_email", { length: 255 }),
  refereePhone: varchar("referee_phone", { length: 24 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeDocuments = pgTable("employee_documents", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  documentType: varchar("document_type", { length: 48 }).notNull(),
  title: varchar("title", { length: 180 }).notNull(),
  fileId: uuid("file_id").references(() => storedFiles.id),
  acknowledgementRequired: boolean("acknowledgement_required")
    .notNull()
    .default(false),
  signatureRequired: boolean("signature_required").notNull().default(false),
  acknowledged: boolean("acknowledged").notNull().default(false),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeCardHistory = pgTable(
  "employee_card_history",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id, { onDelete: "cascade" }),
    cardNo: varchar("card_no", { length: 64 }).notNull(),
    normalizedCardNo: varchar("normalized_card_no", { length: 64 }).notNull(),
    effectiveFrom: date("effective_from").notNull(),
    effectiveTo: date("effective_to"),
    reason: text("reason"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("emp_card_hist_org_card_idx").on(t.organizationId, t.normalizedCardNo),
  ]
);

export const employeeTransfers = pgTable("employee_transfers", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  category: varchar("category", { length: 20 }).notNull().default("permanent"),
  fromLocationId: uuid("from_location_id").references(() => locations.id),
  toLocationId: uuid("to_location_id").references(() => locations.id),
  fromDepartmentId: uuid("from_department_id").references(() => departments.id),
  toDepartmentId: uuid("to_department_id").references(() => departments.id),
  fromDesignationId: uuid("from_designation_id").references(() => designations.id),
  toDesignationId: uuid("to_designation_id").references(() => designations.id),
  fromReportingManagerId: uuid("from_reporting_manager_id").references(
    () => employees.id
  ),
  newReportingManagerId: uuid("new_reporting_manager_id").references(
    () => employees.id
  ),
  fromDate: date("from_date").notNull(),
  toDate: date("to_date"),
  allowanceAmount: numeric("allowance_amount", { precision: 14, scale: 2 })
    .notNull()
    .default("0.00"),
  reason: text("reason").notNull(),
  status: varchar("status", { length: 24 }).notNull().default("pending_approval"),
  requestedBy: uuid("requested_by").references(() => users.id),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeConfirmations = pgTable("employee_confirmations", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  confirmationType: varchar("confirmation_type", { length: 20 })
    .notNull()
    .default("probation"),
  dueDate: date("due_date").notNull(),
  approvalStatus: varchar("approval_status", { length: 24 })
    .notNull()
    .default("pending"),
  confirmationDate: date("confirmation_date"),
  isExtended: boolean("is_extended").notNull().default(false),
  extendedByDays: smallint("extended_by_days").default(0),
  rating: numeric("rating", { precision: 4, scale: 2 }),
  managerFeedback: text("manager_feedback"),
  hrRemark: text("hr_remark"),
  recommendedBy: uuid("recommended_by").references(() => users.id),
  confirmedBy: uuid("confirmed_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const promotionCycles = pgTable(
  "promotion_cycles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("open"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("promo_cycles_org_code_idx").on(t.organizationId, t.code)]
);

export const promotionRules = pgTable("promotion_rules", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: varchar("name", { length: 140 }).notNull(),
  fromGradeId: uuid("from_grade_id").references(() => grades.id),
  toGradeId: uuid("to_grade_id").references(() => grades.id),
  fromDesignationId: uuid("from_designation_id").references(() => designations.id),
  toDesignationId: uuid("to_designation_id").references(() => designations.id),
  minMonthsInGrade: smallint("min_months_in_grade").notNull().default(12),
  minAssessmentScore: numeric("min_assessment_score", { precision: 5, scale: 2 }),
  requireNoActivePip: boolean("require_no_active_pip").notNull().default(true),
  minAttendancePct: numeric("min_attendance_pct", { precision: 5, scale: 2 }),
  triggerAction: varchar("trigger_action", { length: 24 })
    .notNull()
    .default("create_request"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const promotionRequests = pgTable("promotion_requests", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  promotionCycleId: uuid("promotion_cycle_id").references(() => promotionCycles.id),
  source: varchar("source", { length: 20 }).notNull().default("manual"),
  currentDesignationId: uuid("current_designation_id").references(
    () => designations.id
  ),
  currentGradeId: uuid("current_grade_id").references(() => grades.id),
  targetDesignationId: uuid("target_designation_id").references(
    () => designations.id
  ),
  targetGradeId: uuid("target_grade_id").references(() => grades.id),
  justification: text("justification").notNull(),
  keyAchievements: text("key_achievements"),
  preferredEffectiveDate: date("preferred_effective_date").notNull(),
  approvedEffectiveDate: date("approved_effective_date"),
  status: varchar("status", { length: 24 }).notNull().default("submitted"),
  requestedBy: uuid("requested_by").references(() => users.id),
  approvedBy: uuid("approved_by").references(() => users.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  rejectionReason: text("rejection_reason"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pipCases = pgTable("pip_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  reason: text("reason").notNull(),
  improvementGoals: text("improvement_goals").notNull(),
  milestones: jsonb("milestones")
    .$type<Array<{ title: string; dueDate: string; done: boolean }>>()
    .notNull()
    .default([]),
  status: varchar("status", { length: 24 }).notNull().default("active"),
  outcome: varchar("outcome", { length: 24 }),
  initiatedBy: uuid("initiated_by").references(() => users.id),
  closedBy: uuid("closed_by").references(() => users.id),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const pipTimelineEvents = pgTable("pip_timeline_events", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  pipCaseId: uuid("pip_case_id")
    .notNull()
    .references(() => pipCases.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  eventType: varchar("event_type", { length: 32 }).notNull(),
  actorUserId: uuid("actor_user_id").references(() => users.id),
  notes: text("notes").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const resignations = pgTable("resignations", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  submittedBy: uuid("submitted_by").references(() => users.id),
  submittedOnBehalf: boolean("submitted_on_behalf").notNull().default(false),
  reasonId: uuid("reason_id").references(() => resignationReasons.id),
  comments: text("comments"),
  submissionDate: date("submission_date").notNull(),
  requestedRelievingDate: date("requested_relieving_date").notNull(),
  noticePeriodDays: smallint("notice_period_days").notNull().default(30),
  minimumRelievingDate: date("minimum_relieving_date").notNull(),
  shortfallDays: smallint("shortfall_days").notNull().default(0),
  lastWorkingDay: date("last_working_day").notNull(),
  status: varchar("status", { length: 28 }).notNull().default("submitted"),
  managerReviewedBy: uuid("manager_reviewed_by").references(() => users.id),
  managerComments: text("manager_comments"),
  managerReviewedAt: timestamp("manager_reviewed_at", { withTimezone: true }),
  hrReviewedBy: uuid("hr_reviewed_by").references(() => users.id),
  hrComments: text("hr_comments"),
  hrReviewedAt: timestamp("hr_reviewed_at", { withTimezone: true }),
  isWithdrawn: boolean("is_withdrawn").notNull().default(false),
  withdrawnReason: text("withdrawn_reason"),
  desirableStatus: varchar("desirable_status", { length: 20 }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const abscondingCases = pgTable("absconding_cases", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  absenceStartDate: date("absence_start_date").notNull(),
  consecutiveAbsentDays: integer("consecutive_absent_days").notNull().default(5),
  stage: varchar("stage", { length: 28 }).notNull().default("detected"),
  hrDecision: varchar("hr_decision", { length: 28 }).notNull().default("pending"),
  hrDecisionBy: uuid("hr_decision_by").references(() => users.id),
  hrDecisionRemarks: text("hr_decision_remarks"),
  lastWorkingDay: date("last_working_day"),
  timeline: jsonb("timeline")
    .$type<Array<{ at: string; stage: string; note: string; actorId?: string }>>()
    .notNull()
    .default([]),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeClearances = pgTable("employee_clearances", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  resignationId: uuid("resignation_id").references(() => resignations.id),
  status: varchar("status", { length: 24 }).notNull().default("in_progress"),
  noticePeriodResolution: varchar("notice_period_resolution", { length: 24 })
    .notNull()
    .default("full_served"),
  fnfStatus: varchar("fnf_status", { length: 24 }).notNull().default("pending"),
  fnfRecoveryAmount: numeric("fnf_recovery_amount", { precision: 14, scale: 2 })
    .notNull()
    .default("0.00"),
  fnfRecoveryRemark: text("fnf_recovery_remark"),
  fnfPersonalEmail: varchar("fnf_personal_email", { length: 255 }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const employeeClearanceReviews = pgTable("employee_clearance_reviews", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  clearanceId: uuid("clearance_id")
    .notNull()
    .references(() => employeeClearances.id, { onDelete: "cascade" }),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  departmentName: varchar("department_name", { length: 120 }).notNull(),
  reviewerUserId: uuid("reviewer_user_id").references(() => users.id),
  status: varchar("status", { length: 28 }).notNull().default("pending"),
  recoveryAmount: numeric("recovery_amount", { precision: 14, scale: 2 })
    .notNull()
    .default("0.00"),
  remark: text("remark"),
  reviewedAt: timestamp("reviewed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const letterIssuances = pgTable("letter_issuances", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  employeeId: uuid("employee_id")
    .notNull()
    .references(() => employees.id, { onDelete: "cascade" }),
  letterTemplateId: uuid("letter_template_id").references(() => letterTemplates.id),
  letterRefNo: varchar("letter_ref_no", { length: 64 }),
  letterType: varchar("letter_type", { length: 32 }).notNull(),
  title: varchar("title", { length: 200 }).notNull(),
  renderedHtml: text("rendered_html").notNull(),
  acknowledgementRequired: boolean("acknowledgement_required")
    .notNull()
    .default(true),
  signatureRequired: boolean("signature_required").notNull().default(false),
  status: varchar("status", { length: 24 }).notNull().default("sent"),
  acknowledgedAt: timestamp("acknowledged_at", { withTimezone: true }),
  signatureText: varchar("signature_text", { length: 200 }),
  issuedBy: uuid("issued_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});
