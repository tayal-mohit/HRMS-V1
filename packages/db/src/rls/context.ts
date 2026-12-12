import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { sql } from "drizzle-orm";
import type { Pool, PoolClient } from "pg";
import type { RoleRankLevel, ScopeType } from "@hrms/security";
import * as schema from "../schema/index.js";

export type HrmsDb = NodePgDatabase<typeof schema>;

export interface DbSecurityContext {
  organizationId: string;
  userId?: string | null;
  employeeId?: string | null;
  actorRank: RoleRankLevel;
  scopeType: ScopeType;
  actorOrgPath?: string | null;
  allowedLocationIds?: readonly string[];
  canViewConfidentialComp?: boolean;
  authLookup?: boolean;
}

async function applyLocalContext(
  client: PoolClient,
  ctx: DbSecurityContext
): Promise<void> {
  await client.query(
    `SELECT
      set_config('app.org_id', $1, true),
      set_config('app.user_id', $2, true),
      set_config('app.employee_id', $3, true),
      set_config('app.actor_rank', $4, true),
      set_config('app.scope_type', $5, true),
      set_config('app.actor_org_path', $6, true),
      set_config('app.allowed_loc_ids', $7, true),
      set_config('app.can_exec_comp', $8, true),
      set_config('app.auth_lookup', $9, true)`,
    [
      ctx.organizationId,
      ctx.userId ?? "",
      ctx.employeeId ?? "",
      String(ctx.actorRank),
      ctx.scopeType,
      ctx.actorOrgPath ?? "",
      (ctx.allowedLocationIds ?? []).join(","),
      ctx.canViewConfidentialComp ? "true" : "false",
      ctx.authLookup ? "true" : "false",
    ]
  );
}

/**
 * Executes a database unit-of-work inside an ACID transaction with PostgreSQL
 * SET LOCAL RLS session variables bound strictly to the authenticated actor.
 */
export async function withSecurityContext<T>(
  pool: Pool,
  ctx: DbSecurityContext,
  fn: (tx: HrmsDb, client: PoolClient) => Promise<T>
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await applyLocalContext(client, ctx);
    const tx = drizzle(client, { schema });
    const result = await fn(tx, client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/**
 * Restricted transaction helper strictly for pre-authentication lookups
 * (login email lookup, refresh-token family verification).
 */
export async function withAuthLookupContext<T>(
  pool: Pool,
  fn: (tx: HrmsDb, client: PoolClient) => Promise<T>
): Promise<T> {
  return withSecurityContext(
    pool,
    {
      organizationId: "",
      actorRank: 0,
      scopeType: "SELF",
      authLookup: true,
    },
    fn
  );
}

export async function pingDatabase(pool: Pool): Promise<boolean> {
  const db = drizzle(pool, { schema });
  const res = await db.execute(sql`SELECT 1 AS ok`);
  return res.rows.length > 0;
}
