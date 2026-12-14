import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { and, eq } from "drizzle-orm";
import {
  ROLE_RANK,
  computeBlindIndex,
  encryptPiiField,
  hashPassword,
} from "@hrms/security";
import { createDrizzle } from "../client.js";
import {
  employeeCardHistory,
  employeeConfirmations,
  employeeFamilyNominees,
  employeePiiVault,
  employeeQualifications,
  employees,
  letterIssuances,
  payrollRunItems,
  userGeoScopes,
  userRoles,
  users,
} from "../schema/index.js";
import { provisionTenantOrganization } from "./starter-catalog.js";

export const DEV_LOC_1 = "11111111-1111-4111-8111-111111111101";
export const DEV_LOC_2 = "11111111-1111-4111-8111-111111111102";

export async function seedDevEnvironments(
  migrationConnectionString: string
): Promise<void> {
  const pool = new Pool({ connectionString: migrationConnectionString });
  const db = createDrizzle(pool);

  const piiKey =
    process.env.PII_MASTER_KEY_BASE64 ??
    "MDEyMzQ1Njc4OWFiY2RlZjAxMjM0NTY3ODlhYmNkZWY=";
  const pepper =
    process.env.PII_HMAC_PEPPER ??
    "dev-only-change-in-production-hmac-pepper-64-chars-minimum-value";

  try {
    // 1. Provision Org A ("Acme Enterprise") & Org B ("Globex Corp") with full M0 masters
    const orgA = await provisionTenantOrganization(db, {
      code: "ACME",
      name: "Acme Enterprise",
      legalName: "Acme Enterprise Private Limited",
      domains: ["acme.local"],
      primaryHex: "#2563EB",
      fixedLocationIds: { primary: DEV_LOC_1, secondary: DEV_LOC_2 },
    });

    const orgB = await provisionTenantOrganization(db, {
      code: "GLOBEX",
      name: "Globex Corporation",
      legalName: "Globex India Private Limited",
      domains: ["globex.local"],
      primaryHex: "#059669",
    });

    const defaultPasswordHash = await hashPassword("Admin@12345!");

    const personas = [
      {
        org: orgA,
        email: "cxo@acme.local",
        firstName: "Aarav",
        lastName: "Mehta",
        name: "Aarav Mehta (CXO / Org Admin)",
        roleCode: "ORG_ADMIN",
        empCode: "ACME-0001",
        locCode: "LOC_HQ",
        deptCode: "EXEC",
        desigCode: "CXO",
        gradeCode: "G7",
        bandCode: "B5",
        managerEmpCode: null,
        orgPath: "root.cxo",
        rank: ROLE_RANK.ORG_ADMIN,
        confidential: true,
        isLeadership: true,
        scopeType: "ORG",
        salary: "350000.00",
        status: "paid",
        joiningDate: "2022-04-01",
        noticeDays: 90,
      },
      {
        org: orgA,
        email: "payroll@acme.local",
        firstName: "Priya",
        lastName: "Nair",
        name: "Priya Nair (Payroll & Tax Specialist)",
        roleCode: "PAYROLL_SPECIALIST",
        empCode: "ACME-0002",
        locCode: "LOC_HQ",
        deptCode: "FIN",
        desigCode: "PAY_MGR",
        gradeCode: "G6",
        bandCode: "B4",
        managerEmpCode: "ACME-0001",
        orgPath: "root.cxo.payroll",
        rank: ROLE_RANK.PAYROLL_SPECIALIST,
        confidential: false,
        isLeadership: true,
        scopeType: "ORG",
        salary: "120000.00",
        status: "finalized",
        joiningDate: "2023-01-15",
        noticeDays: 60,
      },
      {
        org: orgA,
        email: "hr@acme.local",
        firstName: "Neha",
        lastName: "Sharma",
        name: "Neha Sharma (HR Executive)",
        roleCode: "HR_EXECUTIVE",
        empCode: "ACME-0003",
        locCode: "LOC_HQ",
        deptCode: "HR",
        desigCode: "HR_EXEC",
        gradeCode: "G5",
        bandCode: "B3",
        managerEmpCode: "ACME-0001",
        orgPath: "root.cxo.hr",
        rank: ROLE_RANK.HR_EXECUTIVE,
        confidential: false,
        isLeadership: false,
        scopeType: "ORG",
        salary: "85000.00",
        status: "paid",
        joiningDate: "2023-06-01",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "manager@acme.local",
        firstName: "Rohan",
        lastName: "Verma",
        name: "Rohan Verma (Line Manager)",
        roleCode: "LINE_MANAGER",
        empCode: "ACME-0004",
        locCode: "LOC_HQ",
        deptCode: "OPS",
        desigCode: "OPS_MGR",
        gradeCode: "G3",
        bandCode: "B3",
        managerEmpCode: "ACME-0001",
        orgPath: "root.cxo.mgr1",
        rank: ROLE_RANK.LINE_MANAGER,
        confidential: false,
        isLeadership: true,
        scopeType: "SUBTREE",
        salary: "95000.00",
        status: "paid",
        joiningDate: "2023-08-10",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "sitemgr1@acme.local",
        firstName: "Kiran",
        lastName: "Rao",
        name: "Kiran Rao (Site 1 Manager)",
        roleCode: "SITE_MANAGER",
        empCode: "ACME-0005",
        locCode: "LOC_HQ",
        deptCode: "OPS",
        desigCode: "SITE_MGR",
        gradeCode: "G2",
        bandCode: "B2",
        managerEmpCode: "ACME-0004",
        orgPath: "root.cxo.mgr1.sm1",
        rank: ROLE_RANK.SITE_MANAGER,
        confidential: false,
        isLeadership: false,
        scopeType: "LOCATION",
        scopeEntityId: DEV_LOC_1,
        salary: "60000.00",
        status: "paid",
        joiningDate: "2024-02-01",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "sitemgr2@acme.local",
        firstName: "Vikram",
        lastName: "Joshi",
        name: "Vikram Joshi (Site 2 Manager)",
        roleCode: "SITE_MANAGER",
        empCode: "ACME-0006",
        locCode: "LOC_MUM",
        deptCode: "OPS",
        desigCode: "SITE_MGR",
        gradeCode: "G2",
        bandCode: "B2",
        managerEmpCode: "ACME-0001",
        orgPath: "root.cxo.mgr2.sm2",
        rank: ROLE_RANK.SITE_MANAGER,
        confidential: false,
        isLeadership: false,
        scopeType: "LOCATION",
        scopeEntityId: DEV_LOC_2,
        salary: "60000.00",
        status: "draft",
        joiningDate: "2024-03-01",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "employee@acme.local",
        firstName: "Ananya",
        lastName: "Das",
        name: "Ananya Das (Employee - Site 1)",
        roleCode: "EMPLOYEE",
        empCode: "ACME-0007",
        locCode: "LOC_HQ",
        deptCode: "OPS",
        desigCode: "ASSOC",
        gradeCode: "G1",
        bandCode: "B1",
        managerEmpCode: "ACME-0005",
        orgPath: "root.cxo.mgr1.sm1.emp1",
        rank: ROLE_RANK.EMPLOYEE,
        confidential: false,
        isLeadership: false,
        scopeType: "SELF",
        salary: "42000.00",
        status: "paid",
        joiningDate: "2025-11-01",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "employee2@acme.local",
        firstName: "Dev",
        lastName: "Patel",
        name: "Dev Patel (Employee - Site 2)",
        roleCode: "EMPLOYEE",
        empCode: "ACME-0008",
        locCode: "LOC_MUM",
        deptCode: "OPS",
        desigCode: "ASSOC",
        gradeCode: "G1",
        bandCode: "B1",
        managerEmpCode: "ACME-0006",
        orgPath: "root.cxo.mgr2.sm2.emp2",
        rank: ROLE_RANK.EMPLOYEE,
        confidential: false,
        isLeadership: false,
        scopeType: "SELF",
        salary: "38000.00",
        status: "draft",
        joiningDate: "2026-01-15",
        noticeDays: 30,
      },
      {
        org: orgA,
        email: "candidate@acme.local",
        firstName: "Meera",
        lastName: "Iyer",
        name: "Meera Iyer (External Candidate)",
        roleCode: "CANDIDATE",
        empCode: "ACME-C001",
        locCode: "LOC_HQ",
        deptCode: "ENG",
        desigCode: "SWE",
        gradeCode: "G1",
        bandCode: "B1",
        managerEmpCode: null,
        orgPath: "root.candidates.c1",
        rank: ROLE_RANK.CANDIDATE,
        confidential: false,
        isLeadership: false,
        scopeType: "SELF",
        salary: "0.00",
        status: "draft",
        joiningDate: "2026-04-01",
        noticeDays: 30,
      },
      {
        org: orgB,
        email: "admin@globex.local",
        firstName: "Suresh",
        lastName: "Menon",
        name: "Suresh Menon (Org B Admin)",
        roleCode: "ORG_ADMIN",
        empCode: "GLOBEX-0001",
        locCode: "LOC_HQ",
        deptCode: "EXEC",
        desigCode: "CXO",
        gradeCode: "G7",
        bandCode: "B5",
        managerEmpCode: null,
        orgPath: "root.globex_admin",
        rank: ROLE_RANK.ORG_ADMIN,
        confidential: true,
        isLeadership: true,
        scopeType: "ORG",
        salary: "290000.00",
        status: "paid",
        joiningDate: "2022-01-01",
        noticeDays: 90,
      },
    ];

    const empIdByCode = new Map<string, string>();
    const userIdByCode = new Map<string, string>();

    for (let i = 0; i < personas.length; i += 1) {
      const p = personas[i];
      if (!p) continue;

      const existingUser = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, p.email))
        .limit(1);

      let userId: string;
      if (existingUser[0]) {
        userId = existingUser[0].id;
      } else {
        const inserted = await db
          .insert(users)
          .values({
            organizationId: p.org.organizationId,
            email: p.email,
            passwordHash: defaultPasswordHash,
            passwordHistoryHashes: [defaultPasswordHash],
            fullName: p.name,
            emailVerified: true,
            status: "active",
          })
          .returning({ id: users.id });
        if (!inserted[0]) continue;
        userId = inserted[0].id;
      }
      userIdByCode.set(p.empCode, userId);

      const roleId = p.org.roleIdsByCode.get(p.roleCode);
      if (roleId) {
        await db
          .insert(userRoles)
          .values({
            organizationId: p.org.organizationId,
            userId,
            roleId,
          })
          .onConflictDoNothing();
      }

      const existingScope = await db
        .select({ id: userGeoScopes.id })
        .from(userGeoScopes)
        .where(eq(userGeoScopes.userId, userId))
        .limit(1);
      if (!existingScope[0]) {
        await db.insert(userGeoScopes).values({
          organizationId: p.org.organizationId,
          userId,
          scopeType: p.scopeType,
          scopeEntityId: p.scopeEntityId ?? null,
        });
      }

      const locId = p.org.locationIdsByCode.get(p.locCode) ?? DEV_LOC_1;
      const deptId = p.org.departmentIdsByCode.get(p.deptCode) ?? null;
      const desigId = p.org.designationIdsByCode.get(p.desigCode) ?? null;
      const gradeId = p.org.gradeIdsByCode.get(p.gradeCode) ?? null;
      const bandId = p.org.bandIdsByCode.get(p.bandCode) ?? null;

      const existingEmp = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.employeeCode, p.empCode))
        .limit(1);

      let empId: string;
      if (existingEmp[0]) {
        empId = existingEmp[0].id;
        // Backfill Phase 1 M0/M1 foreign keys & metadata cleanly for existing Phase 0 seeded rows
        await db
          .update(employees)
          .set({
            firstName: p.firstName,
            lastName: p.lastName,
            locationId: locId,
            permanentLocationId: locId,
            regionId: p.org.regionId,
            areaId: p.org.areaId,
            clusterId: p.org.clusterId,
            departmentId: deptId,
            designationId: desigId,
            gradeId,
            bandId,
            joiningDate: p.joiningDate,
            noticePeriodDays: p.noticeDays,
            isLeadership: p.isLeadership,
            mobileNumber: `+91981000${String(1000 + i)}`,
            currentCardNo: `CARD-${1000 + i}`,
          })
          .where(eq(employees.id, empId));
      } else {
        const inserted = await db
          .insert(employees)
          .values({
            organizationId: p.org.organizationId,
            userId,
            employeeCode: p.empCode,
            firstName: p.firstName,
            lastName: p.lastName,
            fullName: p.name,
            workEmail: p.email,
            mobileNumber: `+91981000${String(1000 + i)}`,
            locationId: locId,
            permanentLocationId: locId,
            regionId: p.org.regionId,
            areaId: p.org.areaId,
            clusterId: p.org.clusterId,
            departmentId: deptId,
            designationId: desigId,
            gradeId,
            bandId,
            orgPath: p.orgPath,
            joiningDate: p.joiningDate,
            noticePeriodDays: p.noticeDays,
            currentCardNo: `CARD-${1000 + i}`,
            isLeadership: p.isLeadership,
            sensitivityRank: p.rank,
            isConfidentialComp: p.confidential,
          })
          .returning({ id: employees.id });
        if (!inserted[0]) continue;
        empId = inserted[0].id;
      }
      empIdByCode.set(p.empCode, empId);

      // Encrypted PII Vault entry
      const aadhaarPlain = `40005000${String(1000 + i)}`;
      const panPlain = `ABCDE${String(1000 + i)}F`;
      const bankPlain = `0011223344${String(1000 + i)}`;
      await db
        .insert(employeePiiVault)
        .values({
          employeeId: empId,
          organizationId: p.org.organizationId,
          aadhaarEnc: encryptPiiField(aadhaarPlain, piiKey, "v1").ciphertext,
          aadhaarHash: computeBlindIndex(aadhaarPlain, pepper),
          aadhaarLast4: aadhaarPlain.slice(-4),
          nameOnAadhaar: `${p.firstName} ${p.lastName}`,
          panEnc: encryptPiiField(panPlain, piiKey, "v1").ciphertext,
          panHash: computeBlindIndex(panPlain, pepper),
          panMasked: `XXXXX${panPlain.slice(5, 9)}X`,
          bankAccountEnc: encryptPiiField(bankPlain, piiKey, "v1").ciphertext,
          bankAccountLast4: bankPlain.slice(-4),
          bankName: "HDFC Bank",
          bankBranch: "Connaught Place",
          bankIfsc: "HDFC0001234",
          nameAsPerBank: `${p.firstName} ${p.lastName}`,
          uanNumber: `10090080${String(1000 + i)}`,
        })
        .onConflictDoNothing();

      // Ensure card history entry exists
      const existingCard = await db
        .select({ id: employeeCardHistory.id })
        .from(employeeCardHistory)
        .where(eq(employeeCardHistory.employeeId, empId))
        .limit(1);
      if (!existingCard[0]) {
        await db.insert(employeeCardHistory).values({
          organizationId: p.org.organizationId,
          employeeId: empId,
          cardNo: `CARD-${1000 + i}`,
          normalizedCardNo: `CARD-${1000 + i}`,
          effectiveFrom: p.joiningDate,
          reason: "Initial onboarding card issuance",
        });
      }

      if (p.rank >= ROLE_RANK.EMPLOYEE) {
        await db
          .insert(payrollRunItems)
          .values({
            organizationId: p.org.organizationId,
            employeeId: empId,
            year: 2026,
            month: 4,
            status: p.status,
            totalEarnings: p.salary,
            totalDeductions: "2500.00",
            netPay: (Number(p.salary) - 2500).toFixed(2),
          })
          .onConflictDoNothing();
      }
    }

    // 2. Wire real Reporting Manager hierarchy across seeded employees
    for (const p of personas) {
      if (!p.managerEmpCode) continue;
      const empId = empIdByCode.get(p.empCode);
      const mgrId = empIdByCode.get(p.managerEmpCode);
      if (empId && mgrId) {
        await db
          .update(employees)
          .set({ reportingManagerId: mgrId })
          .where(eq(employees.id, empId));
      }
    }

    // 3. Seed sample Employee 360 records, Confirmation, and Letter for Ananya (ACME-0007)
    const emp1Id = empIdByCode.get("ACME-0007");
    const cxoUserId = userIdByCode.get("ACME-0001");
    if (emp1Id) {
      const hasFam = await db
        .select({ id: employeeFamilyNominees.id })
        .from(employeeFamilyNominees)
        .where(eq(employeeFamilyNominees.employeeId, emp1Id))
        .limit(1);
      if (!hasFam[0]) {
        await db.insert(employeeFamilyNominees).values({
          organizationId: orgA.organizationId,
          employeeId: emp1Id,
          relation: "Mother",
          fullName: "Sunita Das",
          isNominee: true,
          nomineeSharePct: "100.00",
          isDependent: true,
        });
      }

      const hasQual = await db
        .select({ id: employeeQualifications.id })
        .from(employeeQualifications)
        .where(eq(employeeQualifications.employeeId, emp1Id))
        .limit(1);
      if (!hasQual[0]) {
        await db.insert(employeeQualifications).values({
          organizationId: orgA.organizationId,
          employeeId: emp1Id,
          degree: "B.Com (Honours)",
          institution: "University of Delhi",
          passingYear: 2023,
          percentageOrCgpa: "8.4 CGPA",
        });
      }

      const hasConf = await db
        .select({ id: employeeConfirmations.id })
        .from(employeeConfirmations)
        .where(eq(employeeConfirmations.employeeId, emp1Id))
        .limit(1);
      if (!hasConf[0]) {
        await db.insert(employeeConfirmations).values({
          organizationId: orgA.organizationId,
          employeeId: emp1Id,
          confirmationType: "probation",
          dueDate: "2026-05-01",
          approvalStatus: "pending",
        });
      }

      const hasLetter = await db
        .select({ id: letterIssuances.id })
        .from(letterIssuances)
        .where(
          and(
            eq(letterIssuances.employeeId, emp1Id),
            eq(letterIssuances.letterType, "appointment")
          )
        )
        .limit(1);
      if (!hasLetter[0]) {
        await db.insert(letterIssuances).values({
          organizationId: orgA.organizationId,
          employeeId: emp1Id,
          letterTemplateId: orgA.letterTemplateIdsByCode.get("APPOINTMENT_EN") ?? null,
          letterRefNo: "ACME-LTR-0001",
          letterType: "appointment",
          title: "Appointment Letter — Acme Enterprise",
          renderedHtml:
            "<h1>Appointment Letter</h1><p>Dear <strong>Ananya Das</strong> (ACME-0007), welcome to <strong>Acme Enterprise Private Limited</strong> as Operations Associate at Delhi HQ.</p>",
          acknowledgementRequired: true,
          signatureRequired: true,
          status: "sent",
          issuedBy: cxoUserId ?? null,
        });
      }
    }
  } finally {
    await pool.end();
  }
}

if (process.argv[1] && process.argv[1].endsWith("seed-dev.ts")) {
  const seedDir = path.dirname(fileURLToPath(import.meta.url));
  const rootEnvPath = path.resolve(seedDir, "../../../../.env");
  if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
    process.loadEnvFile(rootEnvPath);
  }
  const url =
    process.env.DATABASE_MIGRATION_URL ??
    "postgresql://hrms_admin:hrms_admin_dev_password@localhost:5432/hrms";
  seedDevEnvironments(url)
    .then(() => {
      process.stdout.write("Dev multi-tenant seed completed successfully.\n");
      process.exit(0);
    })
    .catch((err: unknown) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
