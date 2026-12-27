import { and, asc, eq, lt, lte, sql } from "drizzle-orm";

import { db } from "@/db";
import { type IngestionJob, ingestionJobs, sources } from "@/db/schema";
import type { EmbeddingProvider } from "@/lib/ai/types";

import { ingestClaimedJobSource, type UrlFetcher } from "./pipeline";

export const DEFAULT_POLL_MS = 1000;
export const STALE_JOB_LOCK_MS = 2 * 60 * 1000;

const parsePollMs = (rawValue: string | undefined): number => {
  const trimmed = rawValue?.trim();
  if (!trimmed || !/^\d+$/u.test(trimmed)) {
    return DEFAULT_POLL_MS;
  }

  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : DEFAULT_POLL_MS;
};

const resolvePollMs = (pollMs: number | undefined): number => {
  if (pollMs !== undefined && Number.isInteger(pollMs) && pollMs > 0) {
    return pollMs;
  }

  return parsePollMs(process.env.INGEST_POLL_MS);
};

const claimNextJob = async (): Promise<IngestionJob | null> => {
  return db.transaction(async (tx) => {
    const now = new Date();
    const staleBefore = new Date(now.getTime() - STALE_JOB_LOCK_MS);

    await tx
      .update(ingestionJobs)
      .set({
        status: "queued",
        lockedAt: null,
        updatedAt: now,
      })
      .where(
        and(
          eq(ingestionJobs.status, "running"),
          lt(ingestionJobs.lockedAt, staleBefore),
        ),
      );

    const [candidate] = await tx
      .select()
      .from(ingestionJobs)
      .where(
        and(eq(ingestionJobs.status, "queued"), lte(ingestionJobs.runAt, now)),
      )
      .orderBy(asc(ingestionJobs.runAt))
      .limit(1)
      .for("update", { skipLocked: true });

    if (!candidate) {
      return null;
    }

    const [claimed] = await tx
      .update(ingestionJobs)
      .set({
        status: "running",
        lockedAt: now,
        attempts: sql`${ingestionJobs.attempts} + 1`,
        updatedAt: now,
      })
      .where(eq(ingestionJobs.id, candidate.id))
      .returning();

    return claimed ?? null;
  });
};

export const runIngestionOnce = async (options?: {
  embeddingProvider?: EmbeddingProvider;
  urlFetch?: UrlFetcher;
}): Promise<boolean> => {
  const job = await claimNextJob();

  if (!job) {
    return false;
  }

  const [source] = await db
    .select({ id: sources.id })
    .from(sources)
    .where(eq(sources.id, job.sourceId));

  if (!source) {
    await db
      .update(ingestionJobs)
      .set({
        status: "done",
        lockedAt: null,
        updatedAt: new Date(),
      })
      .where(eq(ingestionJobs.id, job.id));
    return true;
  }

  try {
    await ingestClaimedJobSource({
      jobId: job.id,
      sourceId: job.sourceId,
      embeddingProvider: options?.embeddingProvider,
      urlFetch: options?.urlFetch,
    });
  } catch {
    // The pipeline records the terminal failure on the source and job.
  }

  return true;
};

let activeStop: (() => void) | undefined;

export const startIngestionWorker = (options?: {
  pollMs?: number;
}): (() => void) => {
  if (activeStop) {
    return activeStop;
  }

  const pollMs = resolvePollMs(options?.pollMs);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const schedule = (delay: number): void => {
    if (stopped) {
      return;
    }
    timer = setTimeout(() => {
      timer = undefined;
      void runTick();
    }, delay);
  };

  const runTick = async (): Promise<void> => {
    if (stopped) {
      return;
    }

    try {
      await runIngestionOnce();
    } catch {
      // Keep polling after unexpected loop errors.
    }

    if (!stopped) {
      schedule(pollMs);
    }
  };

  const stop = (): void => {
    if (stopped) {
      return;
    }
    stopped = true;
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
    if (activeStop === stop) {
      activeStop = undefined;
    }
  };

  activeStop = stop;
  schedule(0);
  return stop;
};
