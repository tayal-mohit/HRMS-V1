import { Module } from "@nestjs/common";
import { APP_FILTER, APP_GUARD } from "@nestjs/core";
import { GlobalHttpExceptionFilter } from "./common/filters/http-exception.filter.js";
import { ZeroTrustGuard } from "./common/guards/zero-trust.guard.js";
import { AuditService } from "./common/services/audit.service.js";
import { DbService } from "./common/services/db.service.js";
import { RedisService } from "./common/services/redis.service.js";
import { StorageService } from "./common/services/storage.service.js";
import { AuthController } from "./modules/auth/auth.controller.js";
import { AuthService } from "./modules/auth/auth.service.js";
import { CoreController } from "./modules/core/core.controller.js";
import { CoreService } from "./modules/core/core.service.js";
import { HealthController } from "./modules/health/health.controller.js";
import { EmployeesController } from "./modules/hremployee/employees.controller.js";
import { EmployeesService } from "./modules/hremployee/employees.service.js";
import { LifecycleController } from "./modules/hremployee/lifecycle.controller.js";
import { LifecycleService } from "./modules/hremployee/lifecycle.service.js";
import { MastersController } from "./modules/masters/masters.controller.js";
import { MastersService } from "./modules/masters/masters.service.js";

@Module({
  controllers: [
    HealthController,
    AuthController,
    CoreController,
    MastersController,
    EmployeesController,
    LifecycleController,
  ],
  providers: [
    DbService,
    RedisService,
    AuditService,
    StorageService,
    AuthService,
    CoreService,
    MastersService,
    EmployeesService,
    LifecycleService,
    { provide: APP_GUARD, useClass: ZeroTrustGuard },
    { provide: APP_FILTER, useClass: GlobalHttpExceptionFilter },
  ],
})
export class AppModule {}
