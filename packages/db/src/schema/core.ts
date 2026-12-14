import {
  pgTable,
  uuid,
  varchar,
  text,
  boolean,
  smallint,
  integer,
  bigint,
  numeric,
  date,
  timestamp,
  jsonb,
  customType,
  primaryKey,
  uniqueIndex,
  index,
} from "drizzle-orm/pg-core";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

const ltree = customType<{ data: string; driverData: string }>({
  dataType() {
    return "ltree";
  },
});

export interface OrganizationBrandTheme {
  primaryHex: string;
  accentHex: string;
  darkModeDefault: boolean;
}

export interface OrganizationHierarchyLabels {
  region: string;
  area: string;
  cluster: string;
  location: string;
}

export interface OrganizationFeatureFlags {
  biometricSync: boolean;
  facePunch: boolean;
  reimbursements: boolean;
  incomeTax: boolean;
  recruitment: boolean;
  offroll: boolean;
  aiAts: boolean;
  bgv: boolean;
}

export interface OrganizationPolicySettings {
  idleTimeoutMins: number;
  salaryApprovalRequired: boolean;
  applicantSignatureRequired: boolean;
  salaryDecimalPlaces: number;
  faceMatchThreshold: number;
  livenessTtlMs: number;
  defaultNoticePeriodDays: number;
  reapplyRestrictionMonths: number;
}

export const organizations = pgTable("organizations", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(),
  name: varchar("name", { length: 200 }).notNull(),
  legalName: varchar("legal_name", { length: 200 }).notNull(),
  domains: text("domains").array().notNull().default([]),
  status: varchar("status", { length: 24 }).notNull().default("active"),
  baseCurrency: varchar("base_currency", { length: 3 }).notNull().default("INR"),
  defaultTimezone: varchar("default_timezone", { length: 64 })
    .notNull()
    .default("Asia/Kolkata"),
  payrollCycleStartDay: smallint("payroll_cycle_start_day").notNull().default(1),
  payrollCycleEndDay: smallint("payroll_cycle_end_day").notNull().default(31),
  employeeCodePrefix: varchar("employee_code_prefix", { length: 16 })
    .notNull()
    .default("EMP"),
  brandTheme: jsonb("brand_theme")
    .$type<OrganizationBrandTheme>()
    .notNull()
    .default({
      primaryHex: "#2563EB",
      accentHex: "#0F172A",
      darkModeDefault: false,
    }),
  hierarchyLabels: jsonb("hierarchy_labels")
    .$type<OrganizationHierarchyLabels>()
    .notNull()
    .default({
      region: "Region",
      area: "Area",
      cluster: "Cluster",
      location: "Location",
    }),
  featureFlags: jsonb("feature_flags")
    .$type<OrganizationFeatureFlags>()
    .notNull()
    .default({
      biometricSync: true,
      facePunch: true,
      reimbursements: true,
      incomeTax: true,
      recruitment: true,
      offroll: true,
      aiAts: false,
      bgv: false,
    }),
  policySettings: jsonb("policy_settings")
    .$type<OrganizationPolicySettings>()
    .notNull()
    .default({
      idleTimeoutMins: 15,
      salaryApprovalRequired: true,
      applicantSignatureRequired: true,
      salaryDecimalPlaces: 0,
      faceMatchThreshold: 0.6,
      livenessTtlMs: 120000,
      defaultNoticePeriodDays: 30,
      reapplyRestrictionMonths: 6,
    }),
  notificationConfig: jsonb("notification_config")
    .$type<Record<string, unknown>>()
    .notNull()
    .default({}),
  integrationCredentialsEnc: bytea("integration_credentials_enc"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    email: varchar("email", { length: 255 }).notNull(),
    mobileNumber: varchar("mobile_number", { length: 20 }),
    passwordHash: text("password_hash").notNull(),
    passwordHistoryHashes: text("password_history_hashes")
      .array()
      .notNull()
      .default([]),
    fullName: varchar("full_name", { length: 200 }).notNull(),
    status: varchar("status", { length: 32 }).notNull().default("active"),
    emailVerified: boolean("email_verified").notNull().default(false),
    mfaEnabled: boolean("mfa_enabled").notNull().default(false),
    mfaSecretEnc: bytea("mfa_secret_enc"),
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    failedLoginAttempts: smallint("failed_login_attempts").notNull().default(0),
    loginLockedUntil: timestamp("login_locked_until", { withTimezone: true }),
    permVersion: integer("perm_version").notNull().default(1),
    isPlatformSuperAdmin: boolean("is_platform_super_admin")
      .notNull()
      .default(false),
    lastLoginAt: timestamp("last_login_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("users_email_unique_idx").on(t.email),
    index("users_org_idx").on(t.organizationId),
  ]
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    familyId: uuid("family_id").notNull(),
    refreshTokenHash: varchar("refresh_token_hash", { length: 128 })
      .notNull()
      .unique(),
    deviceFingerprint: varchar("device_fingerprint", { length: 256 }),
    ipAddress: varchar("ip_address", { length: 64 }),
    userAgent: text("user_agent"),
    mfaVerified: boolean("mfa_verified").notNull().default(false),
    isRevoked: boolean("is_revoked").notNull().default(false),
    revokedReason: varchar("revoked_reason", { length: 120 }),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).defaultNow().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index("auth_sessions_user_idx").on(t.userId),
    index("auth_sessions_family_idx").on(t.familyId),
  ]
);

export const roles = pgTable(
  "roles",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 64 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    description: text("description"),
    rankLevel: smallint("rank_level").notNull(),
    canViewConfidentialComp: boolean("can_view_confidential_comp")
      .notNull()
      .default(false),
    isSystem: boolean("is_system").notNull().default(false),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("roles_org_code_idx").on(t.organizationId, t.code)]
);

export const permissions = pgTable("permissions", {
  id: uuid("id").defaultRandom().primaryKey(),
  code: varchar("code", { length: 100 }).notNull().unique(),
  module: varchar("module", { length: 32 }).notNull(),
  resource: varchar("resource", { length: 48 }).notNull(),
  action: varchar("action", { length: 24 }).notNull(),
  minRank: smallint("min_rank").notNull().default(0),
  description: text("description"),
});

export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })]
);

export const userRoles = pgTable(
  "user_roles",
  {
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    assignedAt: timestamp("assigned_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] })]
);

export const userGeoScopes = pgTable(
  "user_geo_scopes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    scopeType: varchar("scope_type", { length: 24 }).notNull(),
    scopeEntityId: uuid("scope_entity_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index("user_geo_scopes_user_idx").on(t.organizationId, t.userId)]
);

/**
 * Core Employee Anchor Table (extended in Phase 1 with full M1 columns).
 * Included in Phase 0 so PostgreSQL FORCE RLS + ltree + 9-Role security isolation
 * is verified live on Commit #1.
 */
export interface PostalAddress {
  line1?: string;
  line2?: string;
  city?: string;
  state?: string;
  country?: string;
  postalCode?: string;
}

export const employees = pgTable(
  "employees",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    userId: uuid("user_id").references(() => users.id),
    employeeCode: varchar("employee_code", { length: 40 }).notNull(),
    title: varchar("title", { length: 16 }),
    firstName: varchar("first_name", { length: 100 }),
    middleName: varchar("middle_name", { length: 100 }),
    lastName: varchar("last_name", { length: 100 }),
    fullName: varchar("full_name", { length: 200 }).notNull(),
    gender: varchar("gender", { length: 24 }),
    dob: date("dob"),
    maritalStatus: varchar("marital_status", { length: 24 }),
    bloodGroup: varchar("blood_group", { length: 12 }),
    nationality: varchar("nationality", { length: 64 }).default("Indian"),
    workEmail: varchar("work_email", { length: 255 }),
    personalEmail: varchar("personal_email", { length: 255 }),
    mobileNumber: varchar("mobile_number", { length: 20 }),
    emergencyContactName: varchar("emergency_contact_name", { length: 120 }),
    emergencyContactRelation: varchar("emergency_contact_relation", { length: 64 }),
    emergencyContactNumber: varchar("emergency_contact_number", { length: 24 }),
    currentAddress: jsonb("current_address")
      .$type<PostalAddress>()
      .notNull()
      .default({}),
    permanentAddress: jsonb("permanent_address")
      .$type<PostalAddress>()
      .notNull()
      .default({}),
    employeeStatus: varchar("employee_status", { length: 24 })
      .notNull()
      .default("active"),
    locationId: uuid("location_id"),
    permanentLocationId: uuid("permanent_location_id"),
    locationType: varchar("location_type", { length: 24 }).default("branch"),
    regionId: uuid("region_id"),
    areaId: uuid("area_id"),
    clusterId: uuid("cluster_id"),
    departmentId: uuid("department_id"),
    subDepartmentId: uuid("sub_department_id"),
    designationId: uuid("designation_id"),
    designationEffectiveDate: date("designation_effective_date"),
    gradeId: uuid("grade_id"),
    bandId: uuid("band_id"),
    reportingManagerId: uuid("reporting_manager_id"),
    orgPath: ltree("org_path").notNull().default("root"),
    employmentType: varchar("employment_type", { length: 24 })
      .notNull()
      .default("full_time"),
    workforceType: varchar("workforce_type", { length: 16 })
      .notNull()
      .default("onroll"),
    contractorId: uuid("contractor_id"),
    joiningDate: date("joining_date").notNull().defaultNow(),
    plannedProbationEndDate: date("planned_probation_end_date"),
    probationEndDate: date("probation_end_date"),
    dateOfConfirmation: date("date_of_confirmation"),
    plannedInternshipEndDate: date("planned_internship_end_date"),
    internshipEndDate: date("internship_end_date"),
    promotionDate: date("promotion_date"),
    noticePeriodDays: smallint("notice_period_days").notNull().default(30),
    currentCardNo: varchar("current_card_no", { length: 64 }),
    geotaggingMode: varchar("geotagging_mode", { length: 28 })
      .notNull()
      .default("geofence_only"),
    pfOpted: boolean("pf_opted").notNull().default(true),
    isEsiEligible: boolean("is_esi_eligible").notNull().default(false),
    isBonusApplicable: boolean("is_bonus_applicable").notNull().default(true),
    paymentMode: varchar("payment_mode", { length: 24 })
      .notNull()
      .default("bank_transfer"),
    accountType: varchar("account_type", { length: 20 })
      .notNull()
      .default("salary"),
    offrollApprovalStatus: varchar("offroll_approval_status", { length: 24 })
      .notNull()
      .default("not_applicable"),
    offrollRejectionReason: text("offroll_rejection_reason"),
    appliedForResignation: boolean("applied_for_resignation")
      .notNull()
      .default(false),
    resignDate: date("resign_date"),
    lastWorkingDay: date("last_working_day"),
    relievingDate: date("relieving_date"),
    exitStatusId: uuid("exit_status_id"),
    resignationReasonId: uuid("resignation_reason_id"),
    desirableExitStatus: varchar("desirable_exit_status", { length: 20 }),
    isVoluntaryExit: boolean("is_voluntary_exit"),
    isRehireable: boolean("is_rehireable").notNull().default(true),
    isAlumni: boolean("is_alumni").notNull().default(false),
    abscondedDate: date("absconded_date"),
    fnfStatus: varchar("fnf_status", { length: 20 }).notNull().default("none"),
    isLeadership: boolean("is_leadership").notNull().default(false),
    metaValues: jsonb("meta_values")
      .$type<Record<string, unknown>>()
      .notNull()
      .default({}),
    sensitivityRank: smallint("sensitivity_rank").notNull().default(1),
    isConfidentialComp: boolean("is_confidential_comp").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("employees_org_code_idx").on(t.organizationId, t.employeeCode),
    index("employees_org_loc_idx").on(t.organizationId, t.locationId),
  ]
);

export const employeePiiVault = pgTable("employee_pii_vault", {
  employeeId: uuid("employee_id")
    .primaryKey()
    .references(() => employees.id, { onDelete: "cascade" }),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  aadhaarEnc: bytea("aadhaar_enc"),
  aadhaarHash: varchar("aadhaar_hash", { length: 64 }),
  aadhaarLast4: varchar("aadhaar_last4", { length: 4 }),
  nameOnAadhaar: varchar("name_on_aadhaar", { length: 200 }),
  aadhaarVerified: boolean("aadhaar_verified").notNull().default(false),
  panEnc: bytea("pan_enc"),
  panHash: varchar("pan_hash", { length: 64 }),
  panMasked: varchar("pan_masked", { length: 16 }),
  panVerified: boolean("pan_verified").notNull().default(false),
  bankAccountEnc: bytea("bank_account_enc"),
  bankAccountLast4: varchar("bank_account_last4", { length: 4 }),
  bankName: varchar("bank_name", { length: 120 }),
  bankBranch: varchar("bank_branch", { length: 120 }),
  bankIfsc: varchar("bank_ifsc", { length: 16 }),
  nameAsPerBank: varchar("name_as_per_bank", { length: 200 }),
  bankVerified: boolean("bank_verified").notNull().default(false),
  uanNumber: varchar("uan_number", { length: 20 }),
  pfNumber: varchar("pf_number", { length: 40 }),
  esiNumber: varchar("esi_number", { length: 30 }),
  pranNumber: varchar("pran_number", { length: 24 }),
  passportEnc: bytea("passport_enc"),
  drivingLicenseEnc: bytea("driving_license_enc"),
  faceEmbeddingEnc: bytea("face_embedding_enc"),
  encryptionKeyVersion: varchar("encryption_key_version", { length: 32 })
    .notNull()
    .default("v1"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

/**
 * Core Payroll Run Item table anchor for Phase 0 Executive Comp Shield RLS verification
 * (full line items & runs expanded in Phase 3).
 */
export const payrollRunItems = pgTable(
  "payroll_run_items",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    employeeId: uuid("employee_id")
      .notNull()
      .references(() => employees.id),
    year: smallint("year").notNull(),
    month: smallint("month").notNull(),
    status: varchar("status", { length: 20 }).notNull().default("draft"),
    totalEarnings: numeric("total_earnings", { precision: 14, scale: 2 })
      .notNull()
      .default("0.00"),
    totalDeductions: numeric("total_deductions", { precision: 14, scale: 2 })
      .notNull()
      .default("0.00"),
    netPay: numeric("net_pay", { precision: 14, scale: 2 })
      .notNull()
      .default("0.00"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("payroll_items_emp_period_idx").on(
      t.organizationId,
      t.employeeId,
      t.year,
      t.month
    ),
  ]
);

export const tenantSequences = pgTable(
  "tenant_sequences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    sequenceKey: varchar("sequence_key", { length: 48 }).notNull(),
    prefix: varchar("prefix", { length: 32 }).notNull(),
    currentValue: bigint("current_value", { mode: "number" }).notNull().default(0),
    padding: smallint("padding").notNull().default(4),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("tenant_sequences_unique_idx").on(
      t.organizationId,
      t.sequenceKey,
      t.prefix
    ),
  ]
);

export const storedFiles = pgTable("stored_files", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  s3Key: text("s3_key").notNull().unique(),
  originalName: varchar("original_name", { length: 255 }).notNull(),
  mimeType: varchar("mime_type", { length: 120 }).notNull(),
  sizeBytes: bigint("size_bytes", { mode: "number" }).notNull(),
  sha256: varchar("sha256", { length: 64 }),
  scanStatus: varchar("scan_status", { length: 20 }).notNull().default("pending"),
  ownerUserId: uuid("owner_user_id").references(() => users.id),
  entityType: varchar("entity_type", { length: 64 }),
  entityId: uuid("entity_id"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const backgroundJobs = pgTable("background_jobs", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  queueName: varchar("queue_name", { length: 64 }).notNull(),
  jobType: varchar("job_type", { length: 64 }).notNull(),
  bullmqJobId: varchar("bullmq_job_id", { length: 128 }),
  status: varchar("status", { length: 24 }).notNull().default("queued"),
  totalItems: integer("total_items").notNull().default(0),
  processedItems: integer("processed_items").notNull().default(0),
  failedItems: integer("failed_items").notNull().default(0),
  errorSamples: jsonb("error_samples").$type<unknown[]>().notNull().default([]),
  requestedBy: uuid("requested_by").references(() => users.id),
  startedAt: timestamp("started_at", { withTimezone: true }),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const importBatches = pgTable("import_batches", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  entityType: varchar("entity_type", { length: 64 }).notNull(),
  fileId: uuid("file_id").references(() => storedFiles.id),
  stage: varchar("stage", { length: 24 }).notNull().default("uploaded"),
  totalRows: integer("total_rows").notNull().default(0),
  validRows: integer("valid_rows").notNull().default(0),
  errorRows: integer("error_rows").notNull().default(0),
  requestedBy: uuid("requested_by").references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const importBatchErrors = pgTable("import_batch_errors", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  batchId: uuid("batch_id")
    .notNull()
    .references(() => importBatches.id, { onDelete: "cascade" }),
  rowNumber: integer("row_number").notNull(),
  columnName: varchar("column_name", { length: 100 }),
  errorMessage: text("error_message").notNull(),
  rawRow: jsonb("raw_row").$type<Record<string, unknown>>(),
});

export const notifications = pgTable("notifications", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  userId: uuid("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" }),
  title: varchar("title", { length: 200 }).notNull(),
  body: text("body").notNull(),
  actionUrl: varchar("action_url", { length: 255 }),
  isRead: boolean("is_read").notNull().default(false),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const securityAuditLogs = pgTable(
  "security_audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    occurredAt: timestamp("occurred_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    actorUserId: uuid("actor_user_id"),
    impersonatedUserId: uuid("impersonated_user_id"),
    action: varchar("action", { length: 100 }).notNull(),
    resourceType: varchar("resource_type", { length: 64 }).notNull(),
    resourceId: varchar("resource_id", { length: 128 }),
    httpStatus: smallint("http_status").notNull().default(200),
    ipAddress: varchar("ip_address", { length: 64 }),
    reason: text("reason"),
    diffJson: jsonb("diff_json"),
    prevRowHash: varchar("prev_row_hash", { length: 64 }).notNull(),
    rowHash: varchar("row_hash", { length: 64 }).notNull(),
  },
  (t) => [index("audit_org_time_idx").on(t.organizationId, t.occurredAt)]
);
