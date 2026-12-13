import { Injectable, type OnModuleDestroy } from "@nestjs/common";
import { Redis } from "ioredis";
import { Queue } from "bullmq";
import type { ActorSecurityProfile } from "@hrms/security";
import { loadApiEnv } from "../../config/env.js";

export const RBAC_INVALIDATE_CHANNEL = "hrms:rbac:invalidate";
export const REALTIME_EVENTS_CHANNEL = "hrms:realtime:events";

@Injectable()
export class RedisService implements OnModuleDestroy {
  readonly client: Redis;
  readonly subscriber: Redis;
  readonly jobsQueue: Queue;

  constructor() {
    const env = loadApiEnv();
    const parsed = new URL(env.REDIS_URL);
    const bullConn = {
      host: parsed.hostname,
      port: Number(parsed.port || 6379),
      db: parsed.pathname.length > 1 ? Number(parsed.pathname.slice(1)) : 0,
      ...(parsed.password
        ? { password: decodeURIComponent(parsed.password) }
        : {}),
    };
    this.client = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.subscriber = new Redis(env.REDIS_URL, { maxRetriesPerRequest: null });
    this.jobsQueue = new Queue("core-jobs", {
      connection: bullConn,
    });
  }

  async onModuleDestroy(): Promise<void> {
    await this.jobsQueue.close().catch(() => undefined);
    await this.subscriber.quit().catch(() => undefined);
    await this.client.quit().catch(() => undefined);
  }

  async ping(): Promise<boolean> {
    return (await this.client.ping()) === "PONG";
  }

  // ---- Distributed RBAC Cache (TTL 5m, instant invalidation via permVersion) ----
  async getCachedActorProfile(
    userId: string,
    permVersion: number
  ): Promise<ActorSecurityProfile | null> {
    const raw = await this.client.get(`rbac:user:${userId}:v${permVersion}`);
    if (!raw) return null;
    return JSON.parse(raw) as ActorSecurityProfile;
  }

  async setCachedActorProfile(profile: ActorSecurityProfile): Promise<void> {
    await this.client.set(
      `rbac:user:${profile.userId}:v${profile.permVersion}`,
      JSON.stringify(profile),
      "EX",
      300
    );
  }

  async publishRbacInvalidation(userId: string): Promise<void> {
    await this.client.publish(
      RBAC_INVALIDATE_CHANNEL,
      JSON.stringify({ userId, at: Date.now() })
    );
  }

  // ---- JWT Access Token Denylist (for immediate logout / admin reset) ----
  async denyTokenJti(jti: string, ttlSeconds: number): Promise<void> {
    if (ttlSeconds <= 0) return;
    await this.client.set(`auth:deny:jti:${jti}`, "1", "EX", ttlSeconds);
  }

  async isTokenJtiDenied(jti: string): Promise<boolean> {
    return (await this.client.exists(`auth:deny:jti:${jti}`)) === 1;
  }

  // ---- Ephemeral 30s single-use SSE / Realtime Tickets (fixes SEC-15) ----
  async createRealtimeTicket(
    ticket: string,
    payload: { userId: string; organizationId: string }
  ): Promise<void> {
    await this.client.set(
      `realtime:ticket:${ticket}`,
      JSON.stringify(payload),
      "EX",
      30
    );
  }

  async consumeRealtimeTicket(
    ticket: string
  ): Promise<{ userId: string; organizationId: string } | null> {
    const key = `realtime:ticket:${ticket}`;
    const raw = await this.client.getdel(key);
    if (!raw) return null;
    return JSON.parse(raw) as { userId: string; organizationId: string };
  }

  // ---- Publish SSE progress event ----
  async publishRealtimeEvent(event: {
    organizationId: string;
    userId?: string;
    type: string;
    payload: unknown;
  }): Promise<void> {
    await this.client.publish(REALTIME_EVENTS_CHANNEL, JSON.stringify(event));
  }
}
