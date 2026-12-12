import { eq } from "drizzle-orm";
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSION_CATALOG,
  SYSTEM_ROLES,
} from "@hrms/security";
import type { HrmsDb } from "../rls/context.js";
import {
  organizations,
  permissions,
  rolePermissions,
  roles,
} from "../schema/index.js";

export interface ProvisionTenantInput {
  code: string;
  name: string;
  legalName: string;
  domains?: string[];
  primaryHex?: string;
}

/**
 * Idempotently seeds the global static Permission Catalog.
 */
export async function seedPermissionCatalog(db: HrmsDb): Promise<Map<string, string>> {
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
 * (L0–L8) and their default Permission grants. Zero client-specific hardcoding!
 */
export async function provisionTenantOrganization(
  db: HrmsDb,
  input: ProvisionTenantInput
): Promise<{ organizationId: string; roleIdsByCode: Map<string, string> }> {
  const permIdByCode = await seedPermissionCatalog(db);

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

  const roleIdsByCode = new Map<string, string>();
  for (const sysRole of SYSTEM_ROLES) {
    const existingRole = await db
      .select({ id: roles.id })
      .from(roles)
      .where(eq(roles.code, sysRole.code))
      .limit(20);

    // Filter matching org
    const orgRoles = await db
      .select({ id: roles.id, code: roles.code })
      .from(roles)
      .where(eq(roles.organizationId, organizationId));
    const found = orgRoles.find((r) => r.code === sysRole.code);
    void existingRole;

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

  return { organizationId, roleIdsByCode };
}
