import { Controller, Get, Inject } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Public } from "../../common/decorators/security.decorators.js";
import { DbService } from "../../common/services/db.service.js";
import { RedisService } from "../../common/services/redis.service.js";

@ApiTags("health")
@Controller("v1")
export class HealthController {
  constructor(
    @Inject(DbService) private readonly db: DbService,
    @Inject(RedisService) private readonly redis: RedisService
  ) {}

  @Public()
  @Get("healthz")
  healthz() {
    return { status: "ok", timestamp: new Date().toISOString() };
  }

  @Public()
  @Get("readyz")
  async readyz() {
    const [pgOk, redisOk] = await Promise.all([
      this.db.ping().catch(() => false),
      this.redis.ping().catch(() => false),
    ]);
    return {
      status: pgOk && redisOk ? "ready" : "degraded",
      checks: { postgres: pgOk, redis: redisOk },
    };
  }
}
