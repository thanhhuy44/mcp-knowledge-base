// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as WorkerApi from "@/lib/ingest/worker";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

interface WorkerTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  worker: typeof WorkerApi;
}

interface CreateJobInput {
  workspaceId: string;
  sourceId: string;
  runAt: Date;
  status?: "queued" | "running";
  lockedAt?: Date | null;
  attempts?: number;
  maxAttempts?: number;
}

let context: WorkerTestContext | undefined;

const requireContext = (): WorkerTestContext => {
  if (!context) {
    throw new Error("Worker integration test context is not initialized");
  }
  return context;
};

const createWorkspace = async (
  active: WorkerTestContext,
  email: string,
): Promise<{ userId: string; workspaceId: string }> => {
  const [insertedUser] = await active.db
    .insert(active.schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Worker Test User",
      email,
    })
    .returning();

  if (!insertedUser) {
    throw new Error("Failed to insert test user");
  }

  const [workspace] = await active.db
    .insert(active.schema.workspaces)
    .values({ ownerUserId: insertedUser.id })
    .returning();

  if (!workspace) {
    throw new Error("Failed to insert test workspace");
  }

  return { userId: insertedUser.id, workspaceId: workspace.id };
};

const createSource = async (
  active: WorkerTestContext,
  workspaceId: string,
  rawText: string,
): Promise<SchemaApi.Source> => {
  const [source] = await active.db
    .insert(active.schema.sources)
    .values({
      workspaceId,
      title: "Worker Handbook",
      kind: "paste",
      rawText,
    })
    .returning();

  if (!source) {
    throw new Error("Failed to insert test source");
  }

  return source;
};

const createJob = async (
  active: WorkerTestContext,
  input: CreateJobInput,
): Promise<SchemaApi.IngestionJob> => {
  const [job] = await active.db
    .insert(active.schema.ingestionJobs)
    .values({
      workspaceId: input.workspaceId,
      sourceId: input.sourceId,
      status: input.status ?? "queued",
      runAt: input.runAt,
      lockedAt: input.lockedAt ?? null,
      attempts: input.attempts ?? 0,
      maxAttempts: input.maxAttempts ?? 3,
    })
    .returning();

  if (!job) {
    throw new Error("Failed to insert test job");
  }

  return job;
};

const getSource = async (
  active: WorkerTestContext,
  sourceId: string,
): Promise<SchemaApi.Source> => {
  const [source] = await active.db
    .select()
    .from(active.schema.sources)
    .where(eq(active.schema.sources.id, sourceId));

  if (!source) {
    throw new Error("Source not found in test database");
  }

  return source;
};

const getJob = async (
  active: WorkerTestContext,
  jobId: string,
): Promise<SchemaApi.IngestionJob> => {
  const [job] = await active.db
    .select()
    .from(active.schema.ingestionJobs)
    .where(eq(active.schema.ingestionJobs.id, jobId));

  if (!job) {
    throw new Error("Job not found in test database");
  }

  return job;
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [dbModule, schemaModule, workerModule] = await Promise.all([
      import("@/db"),
      import("@/db/schema"),
      import("@/lib/ingest/worker"),
    ]);
    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      worker: workerModule,
    };
  } catch (error) {
    await database.close();
    throw error;
  }
});

beforeEach(async () => {
  await requireContext().database.reset();
});

afterAll(async () => {
  if (!context) {
    return;
  }
  const activeContext = context;
  context = undefined;
  try {
    await activeContext.db.$client.end();
  } finally {
    await activeContext.database.close();
  }
});

describe("ingestion worker", () => {
  it("skips a row locked by another transaction and processes the next queued job", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "worker-skip-locked@example.com",
    );
    const now = Date.now();
    const sourceOldest = await createSource(
      active,
      workspaceId,
      "Oldest queued refund policy source text.",
    );
    const sourceNext = await createSource(
      active,
      workspaceId,
      "Next queued refund policy source text.",
    );
    const jobOldest = await createJob(active, {
      workspaceId,
      sourceId: sourceOldest.id,
      runAt: new Date(now - 5000),
    });
    const jobNext = await createJob(active, {
      workspaceId,
      sourceId: sourceNext.id,
      runAt: new Date(now - 1000),
    });

    const lockClient = await active.db.$client.connect();
    try {
      await lockClient.query("BEGIN");
      await lockClient.query(
        "SELECT id FROM ingestion_jobs WHERE id = $1 FOR UPDATE",
        [jobOldest.id],
      );

      const processedNext = await active.worker.runIngestionOnce();

      expect(processedNext).toBe(true);
      expect((await getSource(active, sourceNext.id)).status).toBe("ready");
      expect((await getSource(active, sourceOldest.id)).status).toBe("pending");
      const nextJob = await getJob(active, jobNext.id);
      expect(nextJob.status).toBe("done");
      expect(nextJob.attempts).toBe(1);
      expect(nextJob.lockedAt).toBeNull();
      const oldestJobDuringLock = await getJob(active, jobOldest.id);
      expect(oldestJobDuringLock.status).toBe("queued");
      expect(oldestJobDuringLock.attempts).toBe(0);
      expect(oldestJobDuringLock.lockedAt).toBeNull();

      await lockClient.query("ROLLBACK");
    } finally {
      lockClient.release();
    }

    const processedOldest = await active.worker.runIngestionOnce();

    expect(processedOldest).toBe(true);
    expect((await getSource(active, sourceOldest.id)).status).toBe("ready");
    const oldestJobAfter = await getJob(active, jobOldest.id);
    expect(oldestJobAfter.status).toBe("done");
    expect(oldestJobAfter.attempts).toBe(1);
    expect(oldestJobAfter.lockedAt).toBeNull();

    await expect(active.worker.runIngestionOnce()).resolves.toBe(false);
  });

  it("never processes the same queued job from simultaneous runIngestionOnce calls", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "worker-simultaneous@example.com",
    );
    const source = await createSource(
      active,
      workspaceId,
      "Single refund policy source for simultaneous claims.",
    );
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
      runAt: new Date(Date.now() - 1000),
    });

    const results = await Promise.all([
      active.worker.runIngestionOnce(),
      active.worker.runIngestionOnce(),
    ]);

    expect(results.filter((processed) => processed)).toHaveLength(1);
    expect(results.filter((processed) => !processed)).toHaveLength(1);
    const updatedJob = await getJob(active, job.id);
    expect(updatedJob.status).toBe("done");
    expect(updatedJob.attempts).toBe(1);
    expect(updatedJob.lockedAt).toBeNull();
    expect((await getSource(active, source.id)).status).toBe("ready");
  });

  it("does not reclaim a freshly locked running job", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "worker-fresh-lock@example.com",
    );
    const source = await createSource(
      active,
      workspaceId,
      "Freshly locked source should not be reclaimed.",
    );
    const lockedAt = new Date(Date.now() - 30_000);
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
      runAt: new Date(Date.now() - 60_000),
      status: "running",
      lockedAt,
      attempts: 1,
    });

    await expect(active.worker.runIngestionOnce()).resolves.toBe(false);

    const unchangedJob = await getJob(active, job.id);
    expect(unchangedJob.status).toBe("running");
    expect(unchangedJob.attempts).toBe(1);
    expect(unchangedJob.lockedAt).toEqual(lockedAt);
    expect((await getSource(active, source.id)).status).toBe("pending");
  });

  it("reclaims a stale running job back to queued without claiming when runAt is in the future", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "worker-stale-requeue@example.com",
    );
    const source = await createSource(
      active,
      workspaceId,
      "Stale job source queued for later.",
    );
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
      runAt: new Date(Date.now() + 60_000),
      status: "running",
      lockedAt: new Date(Date.now() - (2 * 60 * 1000 + 60_000)),
      attempts: 1,
    });

    await expect(active.worker.runIngestionOnce()).resolves.toBe(false);

    const reclaimedJob = await getJob(active, job.id);
    expect(reclaimedJob.status).toBe("queued");
    expect(reclaimedJob.lockedAt).toBeNull();
    expect(reclaimedJob.attempts).toBe(1);
    expect(reclaimedJob.runAt).toEqual(job.runAt);
    expect((await getSource(active, source.id)).status).toBe("pending");
  });

  it("reclaims and claims a stale running job older than two minutes", async () => {
    const active = requireContext();
    const { workspaceId } = await createWorkspace(
      active,
      "worker-stale-claim@example.com",
    );
    const source = await createSource(
      active,
      workspaceId,
      "Stale locked source should be reclaimed and processed.",
    );
    const job = await createJob(active, {
      workspaceId,
      sourceId: source.id,
      runAt: new Date(Date.now() - 60_000),
      status: "running",
      lockedAt: new Date(Date.now() - (2 * 60 * 1000 + 1_000)),
      attempts: 1,
    });

    await expect(active.worker.runIngestionOnce()).resolves.toBe(true);

    const completedJob = await getJob(active, job.id);
    expect(completedJob.status).toBe("done");
    expect(completedJob.attempts).toBe(2);
    expect(completedJob.lockedAt).toBeNull();
    expect(completedJob.lastError).toBeNull();
    const processedSource = await getSource(active, source.id);
    expect(processedSource.status).toBe("ready");
    expect(processedSource.chunkCount).toBeGreaterThan(0);
  });
});
