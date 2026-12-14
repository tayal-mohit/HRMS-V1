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
import { organizations, storedFiles, employees } from "./core.js";

export const states = pgTable("states", {
  id: uuid("id").defaultRandom().primaryKey(),
  countryCode: varchar("country_code", { length: 2 }).notNull().default("IN"),
  code: varchar("code", { length: 16 }).notNull().unique(),
  name: varchar("name", { length: 120 }).notNull(),
  isUnionTerritory: boolean("is_union_territory").notNull().default(false),
});

export const cityCategories = pgTable(
  "city_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    isMetroHra: boolean("is_metro_hra").notNull().default(false),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("city_categories_org_code_idx").on(t.organizationId, t.code)]
);

export const cities = pgTable(
  "cities",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    stateId: uuid("state_id")
      .notNull()
      .references(() => states.id),
    cityCategoryId: uuid("city_category_id").references(() => cityCategories.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    tier: varchar("tier", { length: 8 }).notNull().default("2"),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("cities_org_state_name_idx").on(t.organizationId, t.stateId, t.name),
  ]
);

export const regions = pgTable(
  "regions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    regionalManagerId: uuid("regional_manager_id").references(() => employees.id),
    regionalHrId: uuid("regional_hr_id").references(() => employees.id),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("regions_org_code_idx").on(t.organizationId, t.code)]
);

export const areas = pgTable(
  "areas",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    regionId: uuid("region_id")
      .notNull()
      .references(() => regions.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    areaManagerId: uuid("area_manager_id").references(() => employees.id),
    fallbackApproverId: uuid("fallback_approver_id").references(() => employees.id),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("areas_org_code_idx").on(t.organizationId, t.code)]
);

export const clusters = pgTable(
  "clusters",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    regionId: uuid("region_id")
      .notNull()
      .references(() => regions.id),
    areaId: uuid("area_id")
      .notNull()
      .references(() => areas.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    clusterManagerId: uuid("cluster_manager_id").references(() => employees.id),
    fallbackApproverId: uuid("fallback_approver_id").references(() => employees.id),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("clusters_org_code_idx").on(t.organizationId, t.code)]
);

export const locations = pgTable(
  "locations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    regionId: uuid("region_id").references(() => regions.id),
    areaId: uuid("area_id").references(() => areas.id),
    clusterId: uuid("cluster_id").references(() => clusters.id),
    code: varchar("code", { length: 32 }).notNull(),
    shortCode: varchar("short_code", { length: 16 }),
    name: varchar("name", { length: 160 }).notNull(),
    locationType: varchar("location_type", { length: 24 }).notNull().default("branch"),
    cityCategoryId: uuid("city_category_id").references(() => cityCategories.id),
    stateId: uuid("state_id").references(() => states.id),
    city: varchar("city", { length: 120 }),
    address: text("address"),
    postalCode: varchar("postal_code", { length: 16 }),
    openingDate: date("opening_date"),
    pfApplicable: boolean("pf_applicable").notNull().default(true),
    esicApplicable: boolean("esic_applicable").notNull().default(true),
    lwfApplicable: boolean("lwf_applicable").notNull().default(true),
    ptaxApplicable: boolean("ptax_applicable").notNull().default(true),
    locationEmail: varchar("location_email", { length: 255 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("locations_org_code_idx").on(t.organizationId, t.code),
    index("locations_org_idx").on(t.organizationId),
  ]
);

export const geoFences = pgTable("geo_fences", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  locationId: uuid("location_id")
    .notNull()
    .references(() => locations.id, { onDelete: "cascade" }),
  name: varchar("name", { length: 120 }).notNull(),
  latitude: numeric("latitude", { precision: 10, scale: 6 }).notNull(),
  longitude: numeric("longitude", { precision: 10, scale: 6 }).notNull(),
  radiusMeters: integer("radius_meters").notNull().default(150),
  requireApproval: boolean("require_approval").notNull().default(false),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
});

export const departments = pgTable(
  "departments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    departmentType: varchar("department_type", { length: 24 })
      .notNull()
      .default("branch"),
    costCentreCode: varchar("cost_centre_code", { length: 40 }),
    deptHeadIds: uuid("dept_head_ids").array().notNull().default([]),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("departments_org_code_idx").on(t.organizationId, t.code)]
);

export const subDepartments = pgTable(
  "sub_departments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    uniqueIndex("sub_depts_org_dept_code_idx").on(
      t.organizationId,
      t.departmentId,
      t.code
    ),
  ]
);

export const departmentFunctionHeads = pgTable(
  "department_function_heads",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    departmentId: uuid("department_id")
      .notNull()
      .references(() => departments.id, { onDelete: "cascade" }),
    locationId: uuid("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    functionHeadIds: uuid("function_head_ids").array().notNull().default([]),
    benchmark: numeric("benchmark", { precision: 10, scale: 2 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex("dept_fn_heads_unique_idx").on(
      t.organizationId,
      t.departmentId,
      t.locationId
    ),
  ]
);

export const bands = pgTable(
  "bands",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    level: smallint("level").notNull().default(1),
    description: text("description"),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("bands_org_code_idx").on(t.organizationId, t.code)]
);

export const grades = pgTable(
  "grades",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    bandId: uuid("band_id").references(() => bands.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    minSensitivityRank: smallint("min_sensitivity_rank").notNull().default(1),
    isConfidentialCompDefault: boolean("is_confidential_comp_default")
      .notNull()
      .default(false),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("grades_org_code_idx").on(t.organizationId, t.code)]
);

export const designationCategories = pgTable(
  "designation_categories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 100 }).notNull(),
    description: text("description"),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("desig_cat_org_code_idx").on(t.organizationId, t.code)]
);

export const designations = pgTable(
  "designations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    departmentId: uuid("department_id").references(() => departments.id),
    bandId: uuid("band_id").references(() => bands.id),
    designationCategoryId: uuid("designation_category_id").references(
      () => designationCategories.id
    ),
    reportsToDesignationId: uuid("reports_to_designation_id"),
    keyResponsibilities: text("key_responsibilities"),
    requiresBgv: boolean("requires_bgv").notNull().default(false),
    backdatedJoiningLimitDays: smallint("backdated_joining_limit_days")
      .notNull()
      .default(7),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("designations_org_code_idx").on(t.organizationId, t.code)]
);

export const skills = pgTable(
  "skills",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    category: varchar("category", { length: 80 }),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("skills_org_code_idx").on(t.organizationId, t.code)]
);

export const languages = pgTable(
  "languages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 16 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("languages_org_code_idx").on(t.organizationId, t.code)]
);

export const employeeMetaFields = pgTable(
  "employee_meta_fields",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    fieldKey: varchar("field_key", { length: 64 }).notNull(),
    label: varchar("label", { length: 120 }).notNull(),
    fieldType: varchar("field_type", { length: 24 }).notNull().default("text"),
    options: jsonb("options").$type<string[]>().notNull().default([]),
    section: varchar("section", { length: 24 }).notNull().default("other"),
    isRequired: boolean("is_required").notNull().default(false),
    showInSalaryRegister: boolean("show_in_salary_register")
      .notNull()
      .default(false),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("emp_meta_fields_org_key_idx").on(t.organizationId, t.fieldKey)]
);

export const financialYears = pgTable(
  "financial_years",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 16 }).notNull(),
    name: varchar("name", { length: 80 }).notNull(),
    startDate: date("start_date").notNull(),
    endDate: date("end_date").notNull(),
    isCurrent: boolean("is_current").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("fy_org_code_idx").on(t.organizationId, t.code)]
);

export const noticePeriodMasters = pgTable("notice_period_masters", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: varchar("name", { length: 120 }).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  designationId: uuid("designation_id").references(() => designations.id),
  employmentType: varchar("employment_type", { length: 24 })
    .notNull()
    .default("full_time"),
  noticeDays: smallint("notice_days").notNull().default(30),
  probationNoticeDays: smallint("probation_notice_days").notNull().default(15),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const resignationReasons = pgTable(
  "resignation_reasons",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 140 }).notNull(),
    isVoluntary: boolean("is_voluntary").notNull().default(true),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("resig_reasons_org_code_idx").on(t.organizationId, t.code)]
);

export const exitStatuses = pgTable(
  "exit_statuses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 120 }).notNull(),
    isRehireableDefault: boolean("is_rehireable_default").notNull().default(true),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("exit_statuses_org_code_idx").on(t.organizationId, t.code)]
);

export const clearanceSetups = pgTable("clearance_setups", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  departmentName: varchar("department_name", { length: 120 }).notNull(),
  departmentId: uuid("department_id").references(() => departments.id),
  reviewerRoleCode: varchar("reviewer_role_code", { length: 64 })
    .notNull()
    .default("HR_EXECUTIVE"),
  checklistItems: jsonb("checklist_items").$type<string[]>().notNull().default([]),
  displayOrder: smallint("display_order").notNull().default(1),
  isMandatory: boolean("is_mandatory").notNull().default(true),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const letterTemplates = pgTable(
  "letter_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 48 }).notNull(),
    name: varchar("name", { length: 160 }).notNull(),
    templateType: varchar("template_type", { length: 32 }).notNull(),
    languageCode: varchar("language_code", { length: 16 }).notNull().default("en"),
    subject: varchar("subject", { length: 200 }),
    bodyHtml: text("body_html").notNull(),
    acknowledgementRequired: boolean("acknowledgement_required")
      .notNull()
      .default(false),
    signatureRequired: boolean("signature_required").notNull().default(false),
    isDefault: boolean("is_default").notNull().default(false),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex("letter_templates_org_code_idx").on(t.organizationId, t.code)]
);

export const contractors = pgTable(
  "contractors",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id),
    code: varchar("code", { length: 32 }).notNull(),
    name: varchar("name", { length: 180 }).notNull(),
    tinNumber: varchar("tin_number", { length: 40 }),
    licenseNumber: varchar("license_number", { length: 64 }),
    licenseValidityDate: date("license_validity_date"),
    labourLicenseNo: varchar("labour_license_no", { length: 64 }),
    clraNo: varchar("clra_no", { length: 64 }),
    esicNo: varchar("esic_no", { length: 64 }),
    agreementStartDate: date("agreement_start_date"),
    agreementEndDate: date("agreement_end_date"),
    address: text("address"),
    contactName: varchar("contact_name", { length: 120 }),
    contactPhone: varchar("contact_phone", { length: 24 }),
    contactEmail: varchar("contact_email", { length: 255 }),
    assignedLocationIds: uuid("assigned_location_ids").array().notNull().default([]),
    status: varchar("status", { length: 20 }).notNull().default("active"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("contractors_org_code_idx").on(t.organizationId, t.code)]
);

export const hrPolicyCategories = pgTable("hr_policy_categories", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  name: varchar("name", { length: 120 }).notNull(),
  displayOrder: smallint("display_order").notNull().default(1),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
});

export const hrPolicies = pgTable("hr_policies", {
  id: uuid("id").defaultRandom().primaryKey(),
  organizationId: uuid("organization_id")
    .notNull()
    .references(() => organizations.id),
  categoryId: uuid("category_id").references(() => hrPolicyCategories.id),
  title: varchar("title", { length: 200 }).notNull(),
  summary: text("summary"),
  contentHtml: text("content_html"),
  fileId: uuid("file_id").references(() => storedFiles.id),
  version: varchar("version", { length: 20 }).notNull().default("1.0"),
  effectiveFrom: date("effective_from"),
  status: varchar("status", { length: 20 }).notNull().default("active"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});
