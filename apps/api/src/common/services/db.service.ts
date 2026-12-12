import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import type { Pool, PoolClient } from "pg";
import {
  createPgPool,
  pingDatabase,
  withAuthLookupContext,
  withSecurityContext,
  type DbSecurityContext,
  type HrmsDb,
} from "@hrms/db";
import type { ActorSecurityProfile } from "@hrms/security";
import { loadApiEnv } from "../../config/env.js";

@Injectable()
export class DbService implements OnModuleDestroy {
  private readonly pool: Pool;

  constructor() {
    const env = loadApiEnv();
    this.pool = createPgPool(env.DATABASE_URL, 20);
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }

  async ping(): Promise<boolean> {
    return pingDatabase(this.pool);
  }

  async withActor<T>(
    actor: ActorSecurityProfile,
    fn: (tx: HrmsDb, client: PoolClient) => Promise<T>
  ): Promise<T> {
    const ctx: DbSecurityContext = {
      organizationId: actor.organizationId,
      userId: actor.userId,
      employeeId: actor.employeeId,
      actorRank: actor.maxRank,
      scopeType: actor.scopeType,
      actorOrgPath: actor.orgPath,
      allowedLocationIds: actor.allowedLocationIds,
      canViewConfidentialComp: actor.canViewConfidentialComp,
    };
    return withSecurityContext(this.pool, ctx, fn);
  }

  async withAuthLookup<T>(
    fn: (tx: HrmsDb, client: PoolClient) => Promise<T>
  ): Promise<T> {
    return withAuthLookupContext(this.pool, fn);
  }
}
