import type { Job } from "bullmq";
import type { Pool } from "pg";
import type { Redis } from "ioredis";
import { eq } from "drizzle-orm";
import { backgroundJobs, withSecurityContext } from "@hrms/db";
import { ROLE_RANK } from "@hrms/security";

export interface CoreJobPayload {
  jobRecordId: string;
  organizationId: string;
  userId: string;
}

const REALTIME_EVENTS_CHANNEL = "hrms:realtime:events";

export async function processCoreJob(
  job: Job<CoreJobPayload>,
  pool: Pool,
  redis: Redis
): Promise<{ processed: number }> {
  const { jobRecordId, organizationId, userId } = job.data;

  const updateProgress = async (
    status: string,
    processedItems: number,
    totalItems: number
  ) => {
    await withSecurityContext(
      pool,
      {
        organizationId,
        userId,
        actorRank: ROLE_RANK.ORG_ADMIN,
        scopeType: "ORG",
      },
      async (tx) => {
        await tx
          .update(backgroundJobs)
          .set({
            status,
            processedItems,
            totalItems,
            ...(status === "processing" && processedItems === 0
              ? { startedAt: new Date() }
              : {}),
            ...(status === "completed" ? { completedAt: new Date() } : {}),
          })
          .where(eq(backgroundJobs.id, jobRecordId));
      }
    );

    await redis.publish(
      REALTIME_EVENTS_CHANNEL,
      JSON.stringify({
        organizationId,
        userId,
        type: "job.progress",
        payload: { jobId: jobRecordId, status, processedItems, totalItems },
      })
    );
  };

  const total = 10;
  await updateProgress("processing", 0, total);

  for (let i = 1; i <= total; i += 1) {
    await new Promise((r) => setTimeout(r, 150));
    await job.updateProgress(Math.round((i / total) * 100));
    await updateProgress(i === total ? "completed" : "processing", i, total);
  }

  return { processed: total };
}
