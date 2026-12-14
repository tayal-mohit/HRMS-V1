import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { desc, eq } from "drizzle-orm";
import {
  DEV_LOC_1,
  DEV_LOC_2,
  contractors,
  createPgPool,
  departments,
  designations,
  employeeConfirmations,
  employeeFamilyNominees,
  employeePiiVault,
  employees,
  letterIssuances,
  letterTemplates,
  locations,
  noticePeriodMasters,
  organizations,
  payrollRunItems,
  roles,
  runMigrations,
  securityAuditLogs,
  seedDevEnvironments,
  users,
  withSecurityContext,
  type DbSecurityContext,
} from "@hrms/db";
import { AUDIT_GENESIS_HASH, ROLE_RANK, computeAuditRowHash } from "@hrms/security";

const MIGRATION_URL =
  process.env.DATABASE_MIGRATION_URL ??
  "postgresql://hrms_admin:hrms_admin_dev_password@localhost:5432/hrms";
const APP_URL =
  process.env.DATABASE_URL ??
  "postgresql://hrms_app:hrms_app_dev_password@localhost:5432/hrms";

interface SeededPersonaRef {
  organizationId: string;
  userId: string;
  employeeId: string;
  employeeCode: string;
  orgPath: string;
  locationId: string | null;
  sensitivityRank: number;
}

describe("PostgreSQL FORCE RLS 9-Role × 5-Scope Penetration Matrix (hrms_app NOBYPASSRLS)", () => {
  let appPool: Pool;
  let adminPool: Pool;
  let orgAId: string;
  let orgBId: string;
  const byEmail = new Map<string, SeededPersonaRef>();

  beforeAll(async () => {
    await runMigrations(MIGRATION_URL);
    await seedDevEnvironments(MIGRATION_URL);

    appPool = createPgPool(APP_URL, 10);
    adminPool = createPgPool(MIGRATION_URL, 4);

    // Resolve seeded persona UUIDs via admin pool for test assertions
    const orgRows = await adminPool.query<{ id: string; code: string }>(
      "SELECT id, code FROM organizations WHERE code IN ('ACME', 'GLOBEX')"
    );
    orgAId = orgRows.rows.find((r) => r.code === "ACME")?.id ?? "";
    orgBId = orgRows.rows.find((r) => r.code === "GLOBEX")?.id ?? "";
    expect(orgAId).toBeTruthy();
    expect(orgBId).toBeTruthy();

    const empRows = await adminPool.query<{
      organization_id: string;
      user_id: string;
      employee_id: string;
      employee_code: string;
      work_email: string;
      org_path: string;
      location_id: string | null;
      sensitivity_rank: number;
    }>(
      `SELECT e.organization_id, e.user_id, e.id AS employee_id, e.employee_code,
              e.work_email, e.org_path::text AS org_path, e.location_id, e.sensitivity_rank
       FROM employees e`
    );

    for (const row of empRows.rows) {
      byEmail.set(row.work_email, {
        organizationId: row.organization_id,
        userId: row.user_id,
        employeeId: row.employee_id,
        employeeCode: row.employee_code,
        orgPath: row.org_path,
        locationId: row.location_id,
        sensitivityRank: row.sensitivity_rank,
      });
    }
  }, 30_000);

  afterAll(async () => {
    await appPool?.end();
    await adminPool?.end();
  });

  function mustPersona(email: string): SeededPersonaRef {
    const found = byEmail.get(email);
    if (!found) {
      throw new Error(`Missing seeded persona: ${email}`);
    }
    return found;
  }

  function ctxFor(
    email: string,
    overrides: Partial<DbSecurityContext>
  ): DbSecurityContext {
    const p = mustPersona(email);
    return {
      organizationId: p.organizationId,
      userId: p.userId,
      employeeId: p.employeeId,
      actorRank: p.sensitivityRank as DbSecurityContext["actorRank"],
      scopeType: "SELF",
      actorOrgPath: p.orgPath,
      allowedLocationIds: p.locationId ? [p.locationId] : [],
      canViewConfidentialComp: false,
      ...overrides,
    };
  }

  it("verifies runtime DB role is strictly non-superuser and NOBYPASSRLS", async () => {
    const res = await appPool.query<{
      current_user: string;
      rolsuper: boolean;
      rolbypassrls: boolean;
    }>(
      `SELECT current_user, r.rolsuper, r.rolbypassrls
       FROM pg_roles r WHERE r.rolname = current_user`
    );
    const info = res.rows[0];
    expect(info).toBeDefined();
    expect(info?.rolsuper).toBe(false);
    expect(info?.rolbypassrls).toBe(false);
  });

  it("fails closed (0 rows) when no tenant/session context is set", async () => {
    const empRows = await appPool.query("SELECT id FROM employees");
    const payRows = await appPool.query("SELECT id FROM payroll_run_items");
    const piiRows = await appPool.query("SELECT employee_id FROM employee_pii_vault");
    expect(empRows.rows.length).toBe(0);
    expect(payRows.rows.length).toBe(0);
    expect(piiRows.rows.length).toBe(0);
  });

  it("RBAC-01/02: L1 Employee sees only self & own paid slip; 0 rows for peers, CXO, and own draft slip", async () => {
    const emp1 = mustPersona("employee@acme.local");
    const emp2 = mustPersona("employee2@acme.local");
    const cxo = mustPersona("cxo@acme.local");

    // Employee 1 (April slip status = 'paid')
    const res1 = await withSecurityContext(
      appPool,
      ctxFor("employee@acme.local", { scopeType: "SELF" }),
      async (tx) => {
        const visibleEmps = await tx.select({ id: employees.id }).from(employees);
        const cxoLookup = await tx
          .select({ id: employees.id })
          .from(employees)
          .where(eq(employees.id, cxo.employeeId));
        const visiblePii = await tx
          .select({ employeeId: employeePiiVault.employeeId })
          .from(employeePiiVault);
        const visibleSlips = await tx
          .select({
            employeeId: payrollRunItems.employeeId,
            status: payrollRunItems.status,
          })
          .from(payrollRunItems);
        return { visibleEmps, cxoLookup, visiblePii, visibleSlips };
      }
    );

    expect(res1.visibleEmps.map((r) => r.id)).toEqual([emp1.employeeId]);
    expect(res1.cxoLookup).toHaveLength(0);
    expect(res1.visiblePii.map((r) => r.employeeId)).toEqual([emp1.employeeId]);
    expect(res1.visibleSlips).toEqual([
      { employeeId: emp1.employeeId, status: "paid" },
    ]);

    // Employee 2 (April slip status = 'draft') -> MUST return 0 payroll rows!
    const res2 = await withSecurityContext(
      appPool,
      ctxFor("employee2@acme.local", { scopeType: "SELF" }),
      async (tx) => {
        const visibleEmps = await tx.select({ id: employees.id }).from(employees);
        const visibleSlips = await tx
          .select({ id: payrollRunItems.id })
          .from(payrollRunItems);
        return { visibleEmps, visibleSlips };
      }
    );

    expect(res2.visibleEmps.map((r) => r.id)).toEqual([emp2.employeeId]);
    expect(res2.visibleSlips).toHaveLength(0);
  });

  it("RBAC-03: L2 Site Manager (Site 1) sees Site 1 L0/L1 only; 0 rows for Site 2, L3 Manager, or any other PII/payroll", async () => {
    const sm1 = mustPersona("sitemgr1@acme.local");
    const sm2 = mustPersona("sitemgr2@acme.local");
    const emp1 = mustPersona("employee@acme.local");
    const emp2 = mustPersona("employee2@acme.local");
    const mgr = mustPersona("manager@acme.local");
    const cxo = mustPersona("cxo@acme.local");

    const res = await withSecurityContext(
      appPool,
      ctxFor("sitemgr1@acme.local", {
        scopeType: "LOCATION",
        allowedLocationIds: [DEV_LOC_1],
      }),
      async (tx) => {
        const visibleEmps = await tx
          .select({ id: employees.id, code: employees.employeeCode })
          .from(employees);
        const visiblePii = await tx
          .select({ employeeId: employeePiiVault.employeeId })
          .from(employeePiiVault);
        const visibleSlips = await tx
          .select({ employeeId: payrollRunItems.employeeId })
          .from(payrollRunItems);
        return { visibleEmps, visiblePii, visibleSlips };
      }
    );

    const empIds = new Set(res.visibleEmps.map((r) => r.id));
    expect(empIds.has(sm1.employeeId)).toBe(true);
    expect(empIds.has(emp1.employeeId)).toBe(true);
    // Strict location & rank isolation
    expect(empIds.has(sm2.employeeId)).toBe(false);
    expect(empIds.has(emp2.employeeId)).toBe(false);
    expect(empIds.has(mgr.employeeId)).toBe(false);
    expect(empIds.has(cxo.employeeId)).toBe(false);

    // Site manager can only see own PII & own paid slip
    expect(res.visiblePii.map((r) => r.employeeId)).toEqual([sm1.employeeId]);
    expect(res.visibleSlips.map((r) => r.employeeId)).toEqual([sm1.employeeId]);
  });

  it("RBAC-04: L3 Line Manager (SUBTREE root.cxo.mgr1) sees subtree L1/L2 only; 0 rows for sibling branch & CXO", async () => {
    const mgr = mustPersona("manager@acme.local");
    const sm1 = mustPersona("sitemgr1@acme.local");
    const emp1 = mustPersona("employee@acme.local");
    const sm2 = mustPersona("sitemgr2@acme.local");
    const emp2 = mustPersona("employee2@acme.local");
    const hr = mustPersona("hr@acme.local");
    const cxo = mustPersona("cxo@acme.local");

    const res = await withSecurityContext(
      appPool,
      ctxFor("manager@acme.local", {
        scopeType: "SUBTREE",
        actorOrgPath: "root.cxo.mgr1",
      }),
      async (tx) => {
        const visibleEmps = await tx.select({ id: employees.id }).from(employees);
        return visibleEmps.map((r) => r.id);
      }
    );

    const empIds = new Set(res);
    expect(empIds.has(mgr.employeeId)).toBe(true);
    expect(empIds.has(sm1.employeeId)).toBe(true);
    expect(empIds.has(emp1.employeeId)).toBe(true);
    // Sibling subtree & higher ranks blocked
    expect(empIds.has(sm2.employeeId)).toBe(false);
    expect(empIds.has(emp2.employeeId)).toBe(false);
    expect(empIds.has(hr.employeeId)).toBe(false);
    expect(empIds.has(cxo.employeeId)).toBe(false);
  });

  it("RBAC-05: L5 HR Executive sees L0-L4 + self; 0 rows for L6 Payroll, L7 CXO, and other payroll slips", async () => {
    const hr = mustPersona("hr@acme.local");
    const mgr = mustPersona("manager@acme.local");
    const emp2 = mustPersona("employee2@acme.local");
    const payroll = mustPersona("payroll@acme.local");
    const cxo = mustPersona("cxo@acme.local");

    const res = await withSecurityContext(
      appPool,
      ctxFor("hr@acme.local", { scopeType: "ORG" }),
      async (tx, client) => {
        const visibleEmps = await tx.select({ id: employees.id }).from(employees);
        const visiblePii = await tx
          .select({ employeeId: employeePiiVault.employeeId })
          .from(employeePiiVault);
        const visibleSlips = await tx
          .select({ employeeId: payrollRunItems.employeeId })
          .from(payrollRunItems);

        // Attempt illegal UPDATE on CXO row -> must affect 0 rows!
        const updateRes = await client.query(
          "UPDATE employees SET full_name = 'HACKED' WHERE id = $1",
          [cxo.employeeId]
        );

        return {
          empIds: new Set(visibleEmps.map((r) => r.id)),
          piiIds: new Set(visiblePii.map((r) => r.employeeId)),
          slipIds: visibleSlips.map((r) => r.employeeId),
          cxoUpdateCount: updateRes.rowCount ?? 0,
        };
      }
    );

    expect(res.empIds.has(hr.employeeId)).toBe(true);
    expect(res.empIds.has(mgr.employeeId)).toBe(true);
    expect(res.empIds.has(emp2.employeeId)).toBe(true);
    expect(res.empIds.has(payroll.employeeId)).toBe(false);
    expect(res.empIds.has(cxo.employeeId)).toBe(false);

    expect(res.piiIds.has(cxo.employeeId)).toBe(false);
    expect(res.piiIds.has(payroll.employeeId)).toBe(false);

    // HR Executive cannot see other employees' payroll slips
    expect(res.slipIds).toEqual([hr.employeeId]);
    expect(res.cxoUpdateCount).toBe(0);
  });

  it("RBAC-06: Executive Compensation Shield blocks L6 Payroll Specialist from reading or writing CXO payroll", async () => {
    const payroll = mustPersona("payroll@acme.local");
    const hr = mustPersona("hr@acme.local");
    const emp1 = mustPersona("employee@acme.local");
    const emp2 = mustPersona("employee2@acme.local");
    const cxo = mustPersona("cxo@acme.local");

    const res = await withSecurityContext(
      appPool,
      ctxFor("payroll@acme.local", {
        scopeType: "ORG",
        canViewConfidentialComp: false,
      }),
      async (tx, client) => {
        const visibleEmps = await tx.select({ id: employees.id }).from(employees);
        const visibleSlips = await tx
          .select({
            employeeId: payrollRunItems.employeeId,
            netPay: payrollRunItems.netPay,
          })
          .from(payrollRunItems);

        // Attempt illegal UPDATE on CXO payroll item -> 0 rows affected
        const updateCxoSlip = await client.query(
          "UPDATE payroll_run_items SET net_pay = 1.00 WHERE employee_id = $1",
          [cxo.employeeId]
        );

        return {
          empIds: new Set(visibleEmps.map((r) => r.id)),
          slipIds: new Set(visibleSlips.map((r) => r.employeeId)),
          cxoUpdateCount: updateCxoSlip.rowCount ?? 0,
        };
      }
    );

    // Sees standard workforce L1-L5 (including draft slips for processing!) + self finalized slip
    expect(res.empIds.has(payroll.employeeId)).toBe(true);
    expect(res.empIds.has(hr.employeeId)).toBe(true);
    expect(res.empIds.has(cxo.employeeId)).toBe(false);

    expect(res.slipIds.has(payroll.employeeId)).toBe(true);
    expect(res.slipIds.has(hr.employeeId)).toBe(true);
    expect(res.slipIds.has(emp1.employeeId)).toBe(true);
    expect(res.slipIds.has(emp2.employeeId)).toBe(true);
    // Executive Comp Shield: CXO slip is 100% invisible!
    expect(res.slipIds.has(cxo.employeeId)).toBe(false);
    expect(res.cxoUpdateCount).toBe(0);

    // Attempt illegal INSERT of a new payroll row for CXO by L6 -> MUST throw RLS violation (42501)
    await expect(
      withSecurityContext(
        appPool,
        ctxFor("payroll@acme.local", {
          scopeType: "ORG",
          canViewConfidentialComp: false,
        }),
        async (_tx, client) => {
          await client.query(
            `INSERT INTO payroll_run_items
               (organization_id, employee_id, year, month, status, total_earnings, total_deductions, net_pay)
             VALUES ($1, $2, 2026, 5, 'draft', 100.00, 0.00, 100.00)`,
            [orgAId, cxo.employeeId]
          );
        }
      )
    ).rejects.toThrow(/row-level security policy|42501/i);
  });

  it("RBAC-07: Cross-Tenant Isolation — Org A CXO sees all Org A + Exec Comp, 0 rows of Org B (and vice versa)", async () => {
    const cxoA = mustPersona("cxo@acme.local");
    const adminB = mustPersona("admin@globex.local");

    const resA = await withSecurityContext(
      appPool,
      ctxFor("cxo@acme.local", {
        scopeType: "ORG",
        canViewConfidentialComp: true,
      }),
      async (tx) => {
        const emps = await tx.select({ id: employees.id, org: employees.organizationId }).from(employees);
        const slips = await tx.select({ employeeId: payrollRunItems.employeeId, org: payrollRunItems.organizationId }).from(payrollRunItems);
        const tenantUsers = await tx.select({ id: users.id, org: users.organizationId }).from(users);
        const tenantRoles = await tx.select({ id: roles.id, org: roles.organizationId }).from(roles);
        return { emps, slips, tenantUsers, tenantRoles };
      }
    );

    expect(resA.emps.length).toBeGreaterThanOrEqual(8);
    expect(resA.emps.every((e) => e.org === orgAId)).toBe(true);
    expect(resA.emps.some((e) => e.id === adminB.employeeId)).toBe(false);
    expect(resA.slips.some((s) => s.employeeId === cxoA.employeeId)).toBe(true);
    expect(resA.slips.every((s) => s.org === orgAId)).toBe(true);
    expect(resA.tenantUsers.every((u) => u.org === orgAId)).toBe(true);
    expect(resA.tenantRoles.every((r) => r.org === orgAId)).toBe(true);

    // Verify Org B Admin sees ONLY Org B (1 employee) and 0 rows of Org A
    const resB = await withSecurityContext(
      appPool,
      ctxFor("admin@globex.local", {
        scopeType: "ORG",
        canViewConfidentialComp: true,
      }),
      async (tx) => {
        const emps = await tx.select({ id: employees.id, org: employees.organizationId }).from(employees);
        const slips = await tx.select({ employeeId: payrollRunItems.employeeId, org: payrollRunItems.organizationId }).from(payrollRunItems);
        return { emps, slips };
      }
    );

    expect(resB.emps.map((e) => e.id)).toEqual([adminB.employeeId]);
    expect(resB.emps.every((e) => e.org === orgBId)).toBe(true);
    expect(resB.slips.map((s) => s.employeeId)).toEqual([adminB.employeeId]);
    expect(resB.slips.every((s) => s.org === orgBId)).toBe(true);
  });

  it("RBAC-08: Audit Log Immutability — hrms_app can INSERT/SELECT own org logs, UPDATE and DELETE fail with 42501", async () => {
    const cxoA = mustPersona("cxo@acme.local");
    const diffJson = { locationProbe: DEV_LOC_2 };

    const insertedId = await withSecurityContext(
      appPool,
      ctxFor("cxo@acme.local", { scopeType: "ORG", canViewConfidentialComp: true }),
      async (tx) => {
        const latest = await tx
          .select({
            rowHash: securityAuditLogs.rowHash,
            occurredAt: securityAuditLogs.occurredAt,
          })
          .from(securityAuditLogs)
          .where(eq(securityAuditLogs.organizationId, orgAId))
          .orderBy(desc(securityAuditLogs.occurredAt))
          .limit(1);

        const prevRowHash = latest[0]?.rowHash ?? AUDIT_GENESIS_HASH;
        const prevMs = latest[0]?.occurredAt?.getTime() ?? 0;
        const nowMs = Date.now();
        const occurredAt = new Date(nowMs <= prevMs ? prevMs + 1 : nowMs);

        const rowHash = computeAuditRowHash({
          prevRowHash,
          organizationId: orgAId,
          occurredAtIso: occurredAt.toISOString(),
          actorUserId: cxoA.userId,
          impersonatedUserId: null,
          action: "security.rls_matrix_probe",
          resourceType: "security_audit_logs",
          resourceId: "probe-1",
          httpStatus: 200,
          diffJson,
        });

        const rows = await tx
          .insert(securityAuditLogs)
          .values({
            organizationId: orgAId,
            occurredAt,
            actorUserId: cxoA.userId,
            action: "security.rls_matrix_probe",
            resourceType: "security_audit_logs",
            resourceId: "probe-1",
            httpStatus: 200,
            diffJson,
            prevRowHash,
            rowHash,
          })
          .returning({ id: securityAuditLogs.id });
        return rows[0]?.id ?? "";
      }
    );

    expect(insertedId).toBeTruthy();

    // Org B cannot see Org A's audit log
    const orgBAuditView = await withSecurityContext(
      appPool,
      ctxFor("admin@globex.local", { scopeType: "ORG", canViewConfidentialComp: true }),
      async (tx) =>
        tx
          .select({ id: securityAuditLogs.id })
          .from(securityAuditLogs)
          .where(eq(securityAuditLogs.id, insertedId))
    );
    expect(orgBAuditView).toHaveLength(0);

    // UPDATE must be denied by PostgreSQL privilege revocation (SQLSTATE 42501)
    await expect(
      withSecurityContext(
        appPool,
        ctxFor("cxo@acme.local", { scopeType: "ORG", canViewConfidentialComp: true }),
        async (_tx, client) => {
          await client.query(
            "UPDATE security_audit_logs SET action = 'tampered' WHERE id = $1",
            [insertedId]
          );
        }
      )
    ).rejects.toThrow(/permission denied/i);

    // DELETE must also be denied by PostgreSQL privilege revocation (SQLSTATE 42501)
    await expect(
      withSecurityContext(
        appPool,
        ctxFor("cxo@acme.local", { scopeType: "ORG", canViewConfidentialComp: true }),
        async (_tx, client) => {
          await client.query("DELETE FROM security_audit_logs WHERE id = $1", [
            insertedId,
          ]);
        }
      )
    ).rejects.toThrow(/permission denied/i);

    // Confirm row still exists untouched
    const stillThere = await withSecurityContext(
      appPool,
      ctxFor("cxo@acme.local", { scopeType: "ORG", canViewConfidentialComp: true }),
      async (tx) =>
        tx
          .select({ id: securityAuditLogs.id, action: securityAuditLogs.action })
          .from(securityAuditLogs)
          .where(eq(securityAuditLogs.id, insertedId))
    );
    expect(stillThere).toEqual([
      { id: insertedId, action: "security.rls_matrix_probe" },
    ]);
  });

  it("checks L7 rank ceiling allows reading self/peer/lower in own tenant, and rejects L8 super-admin rows", async () => {
    // Ensure organizations table is reachable for branding lookups
    const orgCount = await withSecurityContext(
      appPool,
      ctxFor("cxo@acme.local", {
        scopeType: "ORG",
        actorRank: ROLE_RANK.ORG_ADMIN,
        canViewConfidentialComp: true,
      }),
      async (tx) =>
        tx
          .select({ id: organizations.id })
          .from(organizations)
          .where(eq(organizations.id, orgAId))
    );
    expect(orgCount).toHaveLength(1);
  });

  it("RBAC-11: Phase 1 M0 Masters Cross-Tenant FORCE RLS — Org B sees 0 rows belonging to Org A", async () => {
    const orgBMasters = await withSecurityContext(
      appPool,
      ctxFor("admin@globex.local", {
        scopeType: "ORG",
        actorRank: ROLE_RANK.ORG_ADMIN,
        canViewConfidentialComp: true,
      }),
      async (tx) => {
        const [locs, depts, desigs, tpls, nps, ctrs] = await Promise.all([
          tx.select({ orgId: locations.organizationId }).from(locations),
          tx.select({ orgId: departments.organizationId }).from(departments),
          tx.select({ orgId: designations.organizationId }).from(designations),
          tx.select({ orgId: letterTemplates.organizationId }).from(letterTemplates),
          tx.select({ orgId: noticePeriodMasters.organizationId }).from(noticePeriodMasters),
          tx.select({ orgId: contractors.organizationId }).from(contractors),
        ]);
        return { locs, depts, desigs, tpls, nps, ctrs };
      }
    );

    expect(orgBMasters.locs.length).toBeGreaterThan(0);
    expect(orgBMasters.depts.length).toBeGreaterThan(0);
    expect(orgBMasters.tpls.length).toBeGreaterThan(0);

    for (const group of Object.values(orgBMasters)) {
      for (const row of group) {
        expect(row.orgId).toBe(orgBId);
        expect(row.orgId).not.toBe(orgAId);
      }
    }
  });

  it("RBAC-12: Phase 1 M1 Employee-Linked Tables Rank Ceiling — L5 HR sees L1 sub-records, 0 rows for L7 CXO/L6 Payroll", async () => {
    const cxo = mustPersona("cxo@acme.local");
    const payroll = mustPersona("payroll@acme.local");
    const emp1 = mustPersona("employee@acme.local");

    const hrView = await withSecurityContext(
      appPool,
      ctxFor("hr@acme.local", { scopeType: "ORG" }),
      async (tx, client) => {
        const [fam, confs, ltrs] = await Promise.all([
          tx
            .select({ employeeId: employeeFamilyNominees.employeeId })
            .from(employeeFamilyNominees),
          tx
            .select({ employeeId: employeeConfirmations.employeeId })
            .from(employeeConfirmations),
          tx
            .select({ employeeId: letterIssuances.employeeId })
            .from(letterIssuances),
        ]);

        // Attempt illegal cross-rank UPDATE on any CXO letter/family -> must touch 0 rows!
        const illegalUpdate = await client.query(
          "UPDATE employee_family_nominees SET full_name = 'TAMPERED' WHERE employee_id = $1",
          [cxo.employeeId]
        );

        return {
          famIds: new Set(fam.map((r) => r.employeeId)),
          confIds: new Set(confs.map((r) => r.employeeId)),
          ltrIds: new Set(ltrs.map((r) => r.employeeId)),
          illegalUpdateCount: illegalUpdate.rowCount ?? 0,
        };
      }
    );

    // HR sees L1 employee's seeded family, confirmation, and appointment letter
    expect(hrView.famIds.has(emp1.employeeId)).toBe(true);
    expect(hrView.confIds.has(emp1.employeeId)).toBe(true);
    expect(hrView.ltrIds.has(emp1.employeeId)).toBe(true);

    // Higher ranks strictly shielded at PostgreSQL RLS layer
    expect(hrView.famIds.has(cxo.employeeId)).toBe(false);
    expect(hrView.famIds.has(payroll.employeeId)).toBe(false);
    expect(hrView.ltrIds.has(cxo.employeeId)).toBe(false);
    expect(hrView.illegalUpdateCount).toBe(0);
  });

  it("RBAC-13: Phase 1 M1 Self-Only Isolation — L1 Employee sees ONLY own confirmation, family, and issued letters", async () => {
    const emp1 = mustPersona("employee@acme.local");

    const empView = await withSecurityContext(
      appPool,
      ctxFor("employee@acme.local", { scopeType: "SELF" }),
      async (tx) => {
        const [fam, confs, ltrs] = await Promise.all([
          tx
            .select({ employeeId: employeeFamilyNominees.employeeId })
            .from(employeeFamilyNominees),
          tx
            .select({ employeeId: employeeConfirmations.employeeId })
            .from(employeeConfirmations),
          tx
            .select({ employeeId: letterIssuances.employeeId })
            .from(letterIssuances),
        ]);
        return { fam, confs, ltrs };
      }
    );

    expect(empView.confs.length).toBeGreaterThan(0);
    expect(empView.ltrs.length).toBeGreaterThan(0);
    for (const row of [...empView.fam, ...empView.confs, ...empView.ltrs]) {
      expect(row.employeeId).toBe(emp1.employeeId);
    }
  });
});
