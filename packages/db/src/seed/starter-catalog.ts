import { and, eq } from "drizzle-orm";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  ROLE_RANK,
  SYSTEM_ROLES,
} from "@hrms/security";
import type { HrmsDb } from "../rls/context.js";
import {
  areas,
  bands,
  cityCategories,
  clearanceSetups,
  clusters,
  contractors,
  departments,
  designations,
  exitStatuses,
  financialYears,
  grades,
  letterTemplates,
  locations,
  noticePeriodMasters,
  organizations,
  permissions,
  promotionCycles,
  regions,
  resignationReasons,
  rolePermissions,
  roles,
  states,
} from "../schema/index.js";

export interface ProvisionTenantInput {
  code: string;
  name: string;
  legalName: string;
  domains?: string[];
  primaryHex?: string;
  fixedLocationIds?: { primary?: string; secondary?: string };
}

export interface ProvisionedTenantMasters {
  organizationId: string;
  roleIdsByCode: Map<string, string>;
  regionId: string;
  areaId: string;
  clusterId: string;
  locationIdsByCode: Map<string, string>;
  departmentIdsByCode: Map<string, string>;
  bandIdsByCode: Map<string, string>;
  gradeIdsByCode: Map<string, string>;
  designationIdsByCode: Map<string, string>;
  resignationReasonIdsByCode: Map<string, string>;
  letterTemplateIdsByCode: Map<string, string>;
  promotionCycleId: string;
  contractorId: string;
}

const INDIAN_STATES = [
  { code: "DL", name: "Delhi", isUnionTerritory: true },
  { code: "MH", name: "Maharashtra", isUnionTerritory: false },
  { code: "KA", name: "Karnataka", isUnionTerritory: false },
  { code: "HR", name: "Haryana", isUnionTerritory: false },
  { code: "UP", name: "Uttar Pradesh", isUnionTerritory: false },
  { code: "GJ", name: "Gujarat", isUnionTerritory: false },
  { code: "TN", name: "Tamil Nadu", isUnionTerritory: false },
  { code: "TS", name: "Telangana", isUnionTerritory: false },
  { code: "WB", name: "West Bengal", isUnionTerritory: false },
  { code: "RJ", name: "Rajasthan", isUnionTerritory: false },
];

export async function seedGlobalStates(db: HrmsDb): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const st of INDIAN_STATES) {
    const existing = await db
      .select({ id: states.id })
      .from(states)
      .where(eq(states.code, st.code))
      .limit(1);
    if (existing[0]) {
      map.set(st.code, existing[0].id);
      continue;
    }
    const inserted = await db
      .insert(states)
      .values(st)
      .returning({ id: states.id });
    if (inserted[0]) map.set(st.code, inserted[0].id);
  }
  return map;
}

/**
 * Idempotently seeds the global static Permission Catalog.
 */
export async function seedPermissionCatalog(
  db: HrmsDb
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  for (const perm of PERMISSION_CATALOG) {
    const existing = await db
      .select({ id: permissions.id })
      .from(permissions)
      .where(eq(permissions.code, perm.code))
      .limit(1);

    if (existing[0]) {
      map.set(perm.code, existing[0].id);
      continue;
    }

    const inserted = await db
      .insert(permissions)
      .values({
        code: perm.code,
        module: perm.module,
        resource: perm.resource,
        action: perm.action,
        minRank: perm.minRank,
        description: perm.description,
      })
      .returning({ id: permissions.id });

    if (inserted[0]) {
      map.set(perm.code, inserted[0].id);
    }
  }
  return map;
}

/**
 * Provisions a brand-new multi-tenant Organization with all 10 system Role Tiers
 * (L0–L8), Permission grants, and complete starter M0/M1 masters. Zero client hardcoding!
 */
export async function provisionTenantOrganization(
  db: HrmsDb,
  input: ProvisionTenantInput
): Promise<ProvisionedTenantMasters> {
  const permIdByCode = await seedPermissionCatalog(db);
  const stateIds = await seedGlobalStates(db);

  const existingOrg = await db
    .select({ id: organizations.id })
    .from(organizations)
    .where(eq(organizations.code, input.code))
    .limit(1);

  let organizationId: string;
  if (existingOrg[0]) {
    organizationId = existingOrg[0].id;
  } else {
    const inserted = await db
      .insert(organizations)
      .values({
        code: input.code,
        name: input.name,
        legalName: input.legalName,
        domains: input.domains ?? [],
        employeeCodePrefix: input.code.slice(0, 6).toUpperCase(),
        brandTheme: {
          primaryHex: input.primaryHex ?? "#2563EB",
          accentHex: "#0F172A",
          darkModeDefault: false,
        },
      })
      .returning({ id: organizations.id });
    if (!inserted[0]) throw new Error("Failed to create tenant organization");
    organizationId = inserted[0].id;
  }

  // 1. Seed 10 System Roles & Permission Grants
  const roleIdsByCode = new Map<string, string>();
  const existingOrgRoles = await db
    .select({ id: roles.id, code: roles.code })
    .from(roles)
    .where(eq(roles.organizationId, organizationId));

  for (const sysRole of SYSTEM_ROLES) {
    const found = existingOrgRoles.find((r) => r.code === sysRole.code);
    let roleId: string;
    if (found) {
      roleId = found.id;
    } else {
      const inserted = await db
        .insert(roles)
        .values({
          organizationId,
          code: sysRole.code,
          name: sysRole.name,
          description: sysRole.description,
          rankLevel: sysRole.rankLevel,
          canViewConfidentialComp: sysRole.canViewConfidentialComp,
          isSystem: true,
        })
        .returning({ id: roles.id });
      if (!inserted[0]) throw new Error(`Failed to seed role ${sysRole.code}`);
      roleId = inserted[0].id;
    }
    roleIdsByCode.set(sysRole.code, roleId);

    const grants = DEFAULT_ROLE_PERMISSIONS[sysRole.code] ?? [];
    for (const permCode of grants) {
      const permId = permIdByCode.get(permCode);
      if (!permId) continue;
      await db
        .insert(rolePermissions)
        .values({ roleId, permissionId: permId })
        .onConflictDoNothing();
    }
  }

  // 2. Seed Financial Year 2026-27
  await db
    .insert(financialYears)
    .values({
      organizationId,
      code: "FY2026-27",
      name: "Financial Year 2026–2027",
      startDate: "2026-04-01",
      endDate: "2027-03-31",
      isCurrent: true,
    })
    .onConflictDoNothing();

  // 3. Seed City Categories
  const cityCatSpecs = [
    { code: "METRO", name: "Metro (50% HRA)", isMetroHra: true },
    { code: "TIER1", name: "Tier-1 City", isMetroHra: false },
    { code: "TIER2", name: "Tier-2 City", isMetroHra: false },
  ];
  let metroCatId: string | undefined;
  for (const cc of cityCatSpecs) {
    await db
      .insert(cityCategories)
      .values({ organizationId, ...cc })
      .onConflictDoNothing();
    const row = await db
      .select({ id: cityCategories.id })
      .from(cityCategories)
      .where(
        and(
          eq(cityCategories.organizationId, organizationId),
          eq(cityCategories.code, cc.code)
        )
      )
      .limit(1);
    if (cc.code === "METRO") metroCatId = row[0]?.id;
  }

  // 4. Seed 4-Level Geography Hierarchy (Region -> Area -> Cluster -> Locations)
  await db
    .insert(regions)
    .values({ organizationId, code: "NORTH_WEST", name: "North & West Region" })
    .onConflictDoNothing();
  const regRow = await db
    .select({ id: regions.id })
    .from(regions)
    .where(and(eq(regions.organizationId, organizationId), eq(regions.code, "NORTH_WEST")))
    .limit(1);
  const regionId = regRow[0]?.id;
  if (!regionId) throw new Error("Failed to seed region");

  await db
    .insert(areas)
    .values({ organizationId, regionId, code: "METRO_AREA", name: "Metro Operations Area" })
    .onConflictDoNothing();
  const areaRow = await db
    .select({ id: areas.id })
    .from(areas)
    .where(and(eq(areas.organizationId, organizationId), eq(areas.code, "METRO_AREA")))
    .limit(1);
  const areaId = areaRow[0]?.id;
  if (!areaId) throw new Error("Failed to seed area");

  await db
    .insert(clusters)
    .values({
      organizationId,
      regionId,
      areaId,
      code: "CORE_CLUSTER",
      name: "Core Metro Cluster",
    })
    .onConflictDoNothing();
  const clusterRow = await db
    .select({ id: clusters.id })
    .from(clusters)
    .where(and(eq(clusters.organizationId, organizationId), eq(clusters.code, "CORE_CLUSTER")))
    .limit(1);
  const clusterId = clusterRow[0]?.id;
  if (!clusterId) throw new Error("Failed to seed cluster");

  const locationIdsByCode = new Map<string, string>();
  const locSpecs = [
    {
      id: input.fixedLocationIds?.primary,
      code: "LOC_HQ",
      shortCode: "HQ",
      name: `${input.name} — Delhi HQ`,
      locationType: "headquarters",
      stateId: stateIds.get("DL") ?? null,
      cityCategoryId: metroCatId ?? null,
      city: "New Delhi",
      postalCode: "110001",
    },
    {
      id: input.fixedLocationIds?.secondary,
      code: "LOC_MUM",
      shortCode: "MUM",
      name: `${input.name} — Mumbai Hub`,
      locationType: "branch",
      stateId: stateIds.get("MH") ?? null,
      cityCategoryId: metroCatId ?? null,
      city: "Mumbai",
      postalCode: "400001",
    },
  ];
  for (const loc of locSpecs) {
    const existingLoc = await db
      .select({ id: locations.id })
      .from(locations)
      .where(and(eq(locations.organizationId, organizationId), eq(locations.code, loc.code)))
      .limit(1);
    if (existingLoc[0]) {
      locationIdsByCode.set(loc.code, existingLoc[0].id);
    } else {
      const inserted = await db
        .insert(locations)
        .values({
          ...(loc.id ? { id: loc.id } : {}),
          organizationId,
          regionId,
          areaId,
          clusterId,
          code: loc.code,
          shortCode: loc.shortCode,
          name: loc.name,
          locationType: loc.locationType,
          stateId: loc.stateId,
          cityCategoryId: loc.cityCategoryId,
          city: loc.city,
          postalCode: loc.postalCode,
        })
        .returning({ id: locations.id });
      if (inserted[0]) locationIdsByCode.set(loc.code, inserted[0].id);
    }
  }

  // 5. Seed Departments
  const departmentIdsByCode = new Map<string, string>();
  const deptSpecs = [
    { code: "EXEC", name: "Executive Leadership", departmentType: "headquarters", costCentreCode: "CC-100" },
    { code: "HR", name: "Human Resources", departmentType: "headquarters", costCentreCode: "CC-200" },
    { code: "FIN", name: "Finance & Payroll", departmentType: "headquarters", costCentreCode: "CC-300" },
    { code: "OPS", name: "Operations", departmentType: "branch", costCentreCode: "CC-400" },
    { code: "ENG", name: "Technology & Engineering", departmentType: "headquarters", costCentreCode: "CC-500" },
  ];
  for (const d of deptSpecs) {
    await db
      .insert(departments)
      .values({ organizationId, ...d })
      .onConflictDoNothing();
    const row = await db
      .select({ id: departments.id })
      .from(departments)
      .where(and(eq(departments.organizationId, organizationId), eq(departments.code, d.code)))
      .limit(1);
    if (row[0]) departmentIdsByCode.set(d.code, row[0].id);
  }

  // 6. Seed Bands & Grades
  const bandIdsByCode = new Map<string, string>();
  const bandSpecs = [
    { code: "B1", name: "Associate", level: 1 },
    { code: "B2", name: "Specialist / Lead", level: 2 },
    { code: "B3", name: "Management", level: 3 },
    { code: "B4", name: "Senior Leadership", level: 4 },
    { code: "B5", name: "Executive / CXO", level: 5 },
  ];
  for (const b of bandSpecs) {
    await db.insert(bands).values({ organizationId, ...b }).onConflictDoNothing();
    const row = await db
      .select({ id: bands.id })
      .from(bands)
      .where(and(eq(bands.organizationId, organizationId), eq(bands.code, b.code)))
      .limit(1);
    if (row[0]) bandIdsByCode.set(b.code, row[0].id);
  }

  const gradeIdsByCode = new Map<string, string>();
  const gradeSpecs = [
    { code: "G1", name: "Grade 1 — Associate", bandCode: "B1", minSensitivityRank: ROLE_RANK.EMPLOYEE, isConfidentialCompDefault: false },
    { code: "G2", name: "Grade 2 — Site Lead", bandCode: "B2", minSensitivityRank: ROLE_RANK.SITE_MANAGER, isConfidentialCompDefault: false },
    { code: "G3", name: "Grade 3 — Manager", bandCode: "B3", minSensitivityRank: ROLE_RANK.LINE_MANAGER, isConfidentialCompDefault: false },
    { code: "G5", name: "Grade 5 — HR Specialist", bandCode: "B3", minSensitivityRank: ROLE_RANK.HR_EXECUTIVE, isConfidentialCompDefault: false },
    { code: "G6", name: "Grade 6 — Payroll Manager", bandCode: "B4", minSensitivityRank: ROLE_RANK.PAYROLL_SPECIALIST, isConfidentialCompDefault: false },
    { code: "G7", name: "Grade 7 — Executive CXO", bandCode: "B5", minSensitivityRank: ROLE_RANK.ORG_ADMIN, isConfidentialCompDefault: true },
  ];
  for (const g of gradeSpecs) {
    await db
      .insert(grades)
      .values({
        organizationId,
        bandId: bandIdsByCode.get(g.bandCode) ?? null,
        code: g.code,
        name: g.name,
        minSensitivityRank: g.minSensitivityRank,
        isConfidentialCompDefault: g.isConfidentialCompDefault,
      })
      .onConflictDoNothing();
    const row = await db
      .select({ id: grades.id })
      .from(grades)
      .where(and(eq(grades.organizationId, organizationId), eq(grades.code, g.code)))
      .limit(1);
    if (row[0]) gradeIdsByCode.set(g.code, row[0].id);
  }

  // 7. Seed Designations
  const designationIdsByCode = new Map<string, string>();
  const desigSpecs = [
    { code: "CXO", name: "Chief Executive Officer", deptCode: "EXEC", bandCode: "B5", requiresBgv: true },
    { code: "PAY_MGR", name: "Payroll & Tax Manager", deptCode: "FIN", bandCode: "B4", requiresBgv: true },
    { code: "HR_EXEC", name: "HR Executive", deptCode: "HR", bandCode: "B3", requiresBgv: true },
    { code: "OPS_MGR", name: "Operations Manager", deptCode: "OPS", bandCode: "B3", requiresBgv: true },
    { code: "SITE_MGR", name: "Site Manager", deptCode: "OPS", bandCode: "B2", requiresBgv: true },
    { code: "ASSOC", name: "Operations Associate", deptCode: "OPS", bandCode: "B1", requiresBgv: false },
    { code: "SWE", name: "Software Engineer", deptCode: "ENG", bandCode: "B2", requiresBgv: true },
  ];
  for (const ds of desigSpecs) {
    await db
      .insert(designations)
      .values({
        organizationId,
        code: ds.code,
        name: ds.name,
        departmentId: departmentIdsByCode.get(ds.deptCode) ?? null,
        bandId: bandIdsByCode.get(ds.bandCode) ?? null,
        requiresBgv: ds.requiresBgv,
      })
      .onConflictDoNothing();
    const row = await db
      .select({ id: designations.id })
      .from(designations)
      .where(and(eq(designations.organizationId, organizationId), eq(designations.code, ds.code)))
      .limit(1);
    if (row[0]) designationIdsByCode.set(ds.code, row[0].id);
  }

  // 8. Seed Notice Periods, Resignation Reasons, Exit Statuses, Clearance Setups
  const existingNotice = await db
    .select({ id: noticePeriodMasters.id })
    .from(noticePeriodMasters)
    .where(eq(noticePeriodMasters.organizationId, organizationId))
    .limit(1);
  if (!existingNotice[0]) {
    await db.insert(noticePeriodMasters).values([
      {
        organizationId,
        name: "Standard Full-Time Notice (30 Days)",
        employmentType: "full_time",
        noticeDays: 30,
        probationNoticeDays: 15,
      },
      {
        organizationId,
        name: "Executive Leadership Notice (90 Days)",
        departmentId: departmentIdsByCode.get("EXEC") ?? null,
        employmentType: "full_time",
        noticeDays: 90,
        probationNoticeDays: 30,
      },
    ]);
  }

  const resignationReasonIdsByCode = new Map<string, string>();
  const reasonSpecs = [
    { code: "BETTER_OPP", name: "Better Career Opportunity", isVoluntary: true },
    { code: "HIGHER_STUDIES", name: "Higher Education / Studies", isVoluntary: true },
    { code: "RELOCATION", name: "Personal Relocation", isVoluntary: true },
    { code: "PERSONAL", name: "Personal / Family Reasons", isVoluntary: true },
    { code: "HEALTH", name: "Health Reasons", isVoluntary: true },
  ];
  for (const r of reasonSpecs) {
    await db
      .insert(resignationReasons)
      .values({ organizationId, ...r })
      .onConflictDoNothing();
    const row = await db
      .select({ id: resignationReasons.id })
      .from(resignationReasons)
      .where(
        and(
          eq(resignationReasons.organizationId, organizationId),
          eq(resignationReasons.code, r.code)
        )
      )
      .limit(1);
    if (row[0]) resignationReasonIdsByCode.set(r.code, row[0].id);
  }

  for (const es of [
    { code: "RESIGNED", name: "Voluntary Resignation", isRehireableDefault: true },
    { code: "TERMINATED", name: "Terminated", isRehireableDefault: false },
    { code: "ABSCONDED", name: "Absconded", isRehireableDefault: false },
    { code: "RETIRED", name: "Retired", isRehireableDefault: true },
  ]) {
    await db
      .insert(exitStatuses)
      .values({ organizationId, ...es })
      .onConflictDoNothing();
  }

  const existingClearance = await db
    .select({ id: clearanceSetups.id })
    .from(clearanceSetups)
    .where(eq(clearanceSetups.organizationId, organizationId))
    .limit(1);
  if (!existingClearance[0]) {
    await db.insert(clearanceSetups).values([
      {
        organizationId,
        departmentName: "Reporting Manager",
        reviewerRoleCode: "LINE_MANAGER",
        checklistItems: ["Knowledge transfer completed", "Active responsibilities handed over"],
        displayOrder: 1,
      },
      {
        organizationId,
        departmentName: "IT & Access Control",
        reviewerRoleCode: "ORG_ADMIN",
        checklistItems: ["Work email & VPN revoked", "Laptop / credentials returned"],
        displayOrder: 2,
      },
      {
        organizationId,
        departmentName: "Finance & Payroll",
        reviewerRoleCode: "PAYROLL_SPECIALIST",
        checklistItems: ["Salary advances reconciled", "Reimbursement claims settled"],
        displayOrder: 3,
      },
      {
        organizationId,
        departmentName: "Human Resources",
        reviewerRoleCode: "HR_EXECUTIVE",
        checklistItems: ["ID badge collected", "Exit interview & FnF verified"],
        displayOrder: 4,
      },
    ]);
  }

  // 9. Seed Letter Templates (English + Devanagari Hindi UTF-8 support)
  const letterTemplateIdsByCode = new Map<string, string>();
  const tplSpecs = [
    {
      code: "APPOINTMENT_EN",
      name: "Appointment Letter (English)",
      templateType: "appointment",
      languageCode: "en",
      subject: "Appointment Letter — {{organizationName}}",
      acknowledgementRequired: true,
      signatureRequired: true,
      isDefault: true,
      bodyHtml: `<h1>Appointment Letter</h1>
<p>Date: <strong>{{issueDate}}</strong> | Ref: <strong>{{letterRefNo}}</strong></p>
<p>Dear <strong>{{employeeName}}</strong> ({{employeeCode}}),</p>
<p>We are delighted to confirm your appointment as <strong>{{designationName}}</strong> in the <strong>{{departmentName}}</strong> department at <strong>{{locationName}}</strong>, effective <strong>{{joiningDate}}</strong>.</p>
<p>Your employment with <strong>{{organizationLegalName}}</strong> is subject to a notice period of <strong>{{noticePeriodDays}} days</strong> and standard organization policies.</p>
<p>Welcome aboard!<br/>Human Resources · {{organizationName}}</p>`,
    },
    {
      code: "CONFIRMATION_EN",
      name: "Probation Confirmation Letter",
      templateType: "confirmation",
      languageCode: "en",
      subject: "Confirmation of Employment — {{organizationName}}",
      acknowledgementRequired: true,
      signatureRequired: false,
      isDefault: true,
      bodyHtml: `<h1>Confirmation of Employment</h1>
<p>Date: <strong>{{issueDate}}</strong> | Ref: <strong>{{letterRefNo}}</strong></p>
<p>Dear <strong>{{employeeName}}</strong> ({{employeeCode}}),</p>
<p>Congratulations! Following the successful completion of your probation period, we are pleased to confirm your employment as <strong>{{designationName}}</strong> with <strong>{{organizationLegalName}}</strong> effective <strong>{{effectiveDate}}</strong>.</p>
<p>Best wishes,<br/>Human Resources · {{organizationName}}</p>`,
    },
    {
      code: "PROMOTION_EN",
      name: "Promotion Letter",
      templateType: "promotion",
      languageCode: "en",
      subject: "Promotion & Role Elevation — {{organizationName}}",
      acknowledgementRequired: true,
      signatureRequired: true,
      isDefault: true,
      bodyHtml: `<h1>Promotion Letter</h1>
<p>Date: <strong>{{issueDate}}</strong> | Ref: <strong>{{letterRefNo}}</strong></p>
<p>Dear <strong>{{employeeName}}</strong> ({{employeeCode}}),</p>
<p>In recognition of your outstanding performance, we are pleased to promote you to <strong>{{designationName}}</strong> effective <strong>{{effectiveDate}}</strong>.</p>
<p>Congratulations,<br/>Human Resources · {{organizationName}}</p>`,
    },
    {
      code: "TRANSFER_EN",
      name: "Employee Transfer Order",
      templateType: "transfer",
      languageCode: "en",
      subject: "Official Transfer Order — {{organizationName}}",
      acknowledgementRequired: true,
      signatureRequired: false,
      isDefault: true,
      bodyHtml: `<h1>Transfer Order</h1>
<p>Date: <strong>{{issueDate}}</strong> | Ref: <strong>{{letterRefNo}}</strong></p>
<p>Dear <strong>{{employeeName}}</strong> ({{employeeCode}}),</p>
<p>Your transfer to <strong>{{locationName}}</strong> ({{departmentName}}) has been approved effective <strong>{{effectiveDate}}</strong>.</p>
<p>Regards,<br/>Human Resources · {{organizationName}}</p>`,
    },
    {
      code: "RELIEVING_EN",
      name: "Relieving & Experience Letter",
      templateType: "relieving",
      languageCode: "en",
      subject: "Relieving & Experience Certificate — {{organizationName}}",
      acknowledgementRequired: false,
      signatureRequired: false,
      isDefault: true,
      bodyHtml: `<h1>Relieving &amp; Experience Letter</h1>
<p>Date: <strong>{{issueDate}}</strong> | Ref: <strong>{{letterRefNo}}</strong></p>
<p>This is to certify that <strong>{{employeeName}}</strong> ({{employeeCode}}) was employed with <strong>{{organizationLegalName}}</strong> as <strong>{{designationName}}</strong> from <strong>{{joiningDate}}</strong> until <strong>{{lastWorkingDay}}</strong>.</p>
<p>All full &amp; final dues and departmental clearances have been settled. We wish them every success in future endeavors.</p>`,
    },
    {
      code: "ABSCONDING_HI",
      name: "Absconding Warning Notice (Hindi / Devanagari)",
      templateType: "absconding",
      languageCode: "hi",
      subject: "अनुपस्थिति चेतावनी सूचना / Uninformed Absence Notice",
      acknowledgementRequired: true,
      signatureRequired: false,
      isDefault: true,
      bodyHtml: `<h1>अनुपस्थिति चेतावनी सूचना (Absence Warning Notice)</h1>
<p>दिनांक: <strong>{{issueDate}}</strong> | संदर्भ: <strong>{{letterRefNo}}</strong></p>
<p>प्रिय <strong>{{employeeName}}</strong> ({{employeeCode}}),</p>
<p>आप बिना किसी पूर्व सूचना या स्वीकृत अवकाश के कार्यस्थल से लगातार अनुपस्थित हैं। कृपया इस सूचना की प्राप्ति के 48 घंटों के भीतर मानव संसाधन विभाग ({{organizationName}}) से संपर्क करें।</p>`,
    },
  ];
  for (const tpl of tplSpecs) {
    await db
      .insert(letterTemplates)
      .values({ organizationId, ...tpl })
      .onConflictDoNothing();
    const row = await db
      .select({ id: letterTemplates.id })
      .from(letterTemplates)
      .where(
        and(
          eq(letterTemplates.organizationId, organizationId),
          eq(letterTemplates.code, tpl.code)
        )
      )
      .limit(1);
    if (row[0]) letterTemplateIdsByCode.set(tpl.code, row[0].id);
  }

  // 10. Seed Promotion Cycle & Starter Contractor
  await db
    .insert(promotionCycles)
    .values({
      organizationId,
      code: "ANNUAL-2026",
      name: "Annual Promotion Cycle 2026",
      startDate: "2026-04-01",
      endDate: "2027-03-31",
      status: "open",
    })
    .onConflictDoNothing();
  const cycleRow = await db
    .select({ id: promotionCycles.id })
    .from(promotionCycles)
    .where(
      and(
        eq(promotionCycles.organizationId, organizationId),
        eq(promotionCycles.code, "ANNUAL-2026")
      )
    )
    .limit(1);
  const promotionCycleId = cycleRow[0]?.id ?? "";

  await db
    .insert(contractors)
    .values({
      organizationId,
      code: "APEX_STAFF",
      name: "Apex Workforce Solutions Pvt Ltd",
      contactName: "Rajesh Kulkarni",
      contactPhone: "+919811100222",
      contactEmail: "ops@apexworkforce.example",
      assignedLocationIds: [...locationIdsByCode.values()],
    })
    .onConflictDoNothing();
  const contractorRow = await db
    .select({ id: contractors.id })
    .from(contractors)
    .where(
      and(
        eq(contractors.organizationId, organizationId),
        eq(contractors.code, "APEX_STAFF")
      )
    )
    .limit(1);
  const contractorId = contractorRow[0]?.id ?? "";

  return {
    organizationId,
    roleIdsByCode,
    regionId,
    areaId,
    clusterId,
    locationIdsByCode,
    departmentIdsByCode,
    bandIdsByCode,
    gradeIdsByCode,
    designationIdsByCode,
    resignationReasonIdsByCode,
    letterTemplateIdsByCode,
    promotionCycleId,
    contractorId,
  };
}
