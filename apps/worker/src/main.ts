import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Worker } from "bullmq";
import { Redis } from "ioredis";
import pino from "pino";
import { createPgPool } from "@hrms/db";
import {
  processCoreJob,
  type CoreJobPayload,
} from "./processors/core-jobs.processor.js";

const workerDir = path.dirname(fileURLToPath(import.meta.url));
const rootEnvPath = path.resolve(workerDir, "../../../.env");
if (fs.existsSync(rootEnvPath) && typeof process.loadEnvFile === "function") {
  process.loadEnvFile(rootEnvPath);
}

const logger = pino({
  level: process.env.NODE_ENV === "production" ? "info" : "debug",
});

async function bootstrapWorker(): Promise<void> {
  const redisUrl = process.env.REDIS_URL ?? "redis://localhost:6379";
  const dbUrl =
    process.env.DATABASE_URL ??
    "postgresql://hrms_app:hrms_app_dev_password@localhost:5432/hrms";

  const pool = createPgPool(dbUrl, 10);
  const publisher = new Redis(redisUrl, { maxRetriesPerRequest: null });
  const parsedRedis = new URL(redisUrl);
  const bullConn = {
    host: parsedRedis.hostname,
    port: Number(parsedRedis.port || 6379),
    db:
      parsedRedis.pathname.length > 1
        ? Number(parsedRedis.pathname.slice(1))
        : 0,
    ...(parsedRedis.password
      ? { password: decodeURIComponent(parsedRedis.password) }
      : {}),
  };

  const coreWorker = new Worker<CoreJobPayload>(
    "core-jobs",
    async (job) => processCoreJob(job, pool, publisher),
    {
      connection: bullConn,
      concurrency: 4,
    }
  );

  coreWorker.on("completed", (job) => {
    logger.info({ jobId: job.id, name: job.name }, "Background job completed");
  });

  coreWorker.on("failed", (job, err) => {
    logger.error(
      { jobId: job?.id, name: job?.name, err: err.message },
      "Background job failed"
    );
  });

  coreWorker.on("error", (err) => {
    logger.error({ err: err.message }, "BullMQ worker connection error");
  });

  const shutdown = async () => {
    logger.info("Shutting down HRMS BullMQ worker...");
    await coreWorker.close();
    await publisher.quit();
    await pool.end();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  logger.info("HRMS BullMQ worker listening on queue [core-jobs]");
}

bootstrapWorker().catch((err: unknown) => {
  console.error("Worker startup error:", err);
  process.exit(1);
});
