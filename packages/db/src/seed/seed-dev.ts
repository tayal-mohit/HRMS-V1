import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { eq } from "drizzle-orm";
import {
  ROLE_RANK,
  computeBlindIndex,
  encryptPiiField,
  hashPassword,
} from "@hrms/security";
import { createDrizzle } from "../client.js";
import {
  employeePiiVault,
  employees,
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
    // 1. Provision Org A ("Acme Enterprise") & Org B ("Globex Corp") for cross-tenant testing
    const orgA = await provisionTenantOrganization(db, {
      code: "ACME",
      name: "Acme Enterprise",
      legalName: "Acme Enterprise Private Limited",
      domains: ["acme.local"],
      primaryHex: "#2563EB",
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
        name: "Aarav Mehta (CXO / Org Admin)",
        roleCode: "ORG_ADMIN",
        empCode: "ACME-0001",
        locId: DEV_LOC_1,
        orgPath: "root.cxo",
        rank: ROLE_RANK.ORG_ADMIN,
        confidential: true,
        scopeType: "ORG",
        salary: "350000.00",
        status: "paid",
      },
      {
        org: orgA,
        email: "payroll@acme.local",
        name: "Priya Nair (Payroll & Tax Specialist)",
        roleCode: "PAYROLL_SPECIALIST",
        empCode: "ACME-0002",
        locId: DEV_LOC_1,
        orgPath: "root.cxo.payroll",
        rank: ROLE_RANK.PAYROLL_SPECIALIST,
        confidential: false,
        scopeType: "ORG",
        salary: "120000.00",
        status: "finalized",
      },
      {
        org: orgA,
        email: "hr@acme.local",
        name: "Neha Sharma (HR Executive)",
        roleCode: "HR_EXECUTIVE",
        empCode: "ACME-0003",
        locId: DEV_LOC_1,
        orgPath: "root.cxo.hr",
        rank: ROLE_RANK.HR_EXECUTIVE,
        confidential: false,
        scopeType: "ORG",
        salary: "85000.00",
        status: "paid",
      },
      {
        org: orgA,
        email: "manager@acme.local",
        name: "Rohan Verma (Line Manager)",
        roleCode: "LINE_MANAGER",
        empCode: "ACME-0004",
        locId: DEV_LOC_1,
        orgPath: "root.cxo.mgr1",
        rank: ROLE_RANK.LINE_MANAGER,
        confidential: false,
        scopeType: "SUBTREE",
        salary: "95000.00",
        status: "paid",
      },
      {
        org: orgA,
        email: "sitemgr1@acme.local",
        name: "Kiran Rao (Site 1 Manager)",
        roleCode: "SITE_MANAGER",
        empCode: "ACME-0005",
        locId: DEV_LOC_1,
        orgPath: "root.cxo.mgr1.sm1",
        rank: ROLE_RANK.SITE_MANAGER,
        confidential: false,
        scopeType: "LOCATION",
        scopeEntityId: DEV_LOC_1,
        salary: "60000.00",
        status: "paid",
      },
      {
        org: orgA,
        email: "sitemgr2@acme.local",
        name: "Vikram Joshi (Site 2 Manager)",
        roleCode: "SITE_MANAGER",
        empCode: "ACME-0006",
        locId: DEV_LOC_2,
        orgPath: "root.cxo.mgr2.sm2",
        rank: ROLE_RANK.SITE_MANAGER,
        confidential: false,
        scopeType: "LOCATION",
        scopeEntityId: DEV_LOC_2,
        salary: "60000.00",
        status: "draft",
      },
      {
        org: orgA,
        email: "employee@acme.local",
        name: "Ananya Das (Employee - Site 1)",
        roleCode: "EMPLOYEE",
        empCode: "ACME-0007",
        locId: DEV_LOC_1,
        orgPath: "root.cxo.mgr1.sm1.emp1",
        rank: ROLE_RANK.EMPLOYEE,
        confidential: false,
        scopeType: "SELF",
        salary: "42000.00",
        status: "paid",
      },
      {
        org: orgA,
        email: "employee2@acme.local",
        name: "Dev Patel (Employee - Site 2)",
        roleCode: "EMPLOYEE",
        empCode: "ACME-0008",
        locId: DEV_LOC_2,
        orgPath: "root.cxo.mgr2.sm2.emp2",
        rank: ROLE_RANK.EMPLOYEE,
        confidential: false,
        scopeType: "SELF",
        salary: "38000.00",
        status: "draft",
      },
      {
        org: orgA,
        email: "candidate@acme.local",
        name: "Meera Iyer (External Candidate)",
        roleCode: "CANDIDATE",
        empCode: "ACME-C001",
        locId: DEV_LOC_1,
        orgPath: "root.candidates.c1",
        rank: ROLE_RANK.CANDIDATE,
        confidential: false,
        scopeType: "SELF",
        salary: "0.00",
        status: "draft",
      },
      {
        org: orgB,
        email: "admin@globex.local",
        name: "Suresh Menon (Org B Admin)",
        roleCode: "ORG_ADMIN",
        empCode: "GLOBEX-0001",
        locId: DEV_LOC_1,
        orgPath: "root.globex_admin",
        rank: ROLE_RANK.ORG_ADMIN,
        confidential: true,
        scopeType: "ORG",
        salary: "290000.00",
        status: "paid",
      },
    ];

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

      const existingEmp = await db
        .select({ id: employees.id })
        .from(employees)
        .where(eq(employees.employeeCode, p.empCode))
        .limit(1);

      let empId: string;
      if (existingEmp[0]) {
        empId = existingEmp[0].id;
      } else {
        const inserted = await db
          .insert(employees)
          .values({
            organizationId: p.org.organizationId,
            userId,
            employeeCode: p.empCode,
            fullName: p.name,
            workEmail: p.email,
            locationId: p.locId,
            orgPath: p.orgPath,
            sensitivityRank: p.rank,
            isConfidentialComp: p.confidential,
          })
          .returning({ id: employees.id });
        if (!inserted[0]) continue;
        empId = inserted[0].id;
      }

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
          panEnc: encryptPiiField(panPlain, piiKey, "v1").ciphertext,
          panHash: computeBlindIndex(panPlain, pepper),
          panMasked: `XXXXX${panPlain.slice(5, 9)}X`,
          bankAccountEnc: encryptPiiField(bankPlain, piiKey, "v1").ciphertext,
          bankAccountLast4: bankPlain.slice(-4),
          bankIfsc: "HDFC0001234",
        })
        .onConflictDoNothing();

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
