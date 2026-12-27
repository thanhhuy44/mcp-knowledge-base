// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as WorkerApi from "@/lib/ingest/worker";

afterEach(() => {
  vi.useRealTimers();
});

describe("startIngestionWorker", () => {
  it("returns the active stop function, clears its timer, and allows restart after stop", async () => {
    vi.useFakeTimers();
    const workerModule: typeof WorkerApi = await import("@/lib/ingest/worker");

    const firstStop = workerModule.startIngestionWorker({ pollMs: 60_000 });
    const secondStop = workerModule.startIngestionWorker({ pollMs: 60_000 });

    expect(secondStop).toBe(firstStop);
    expect(vi.getTimerCount()).toBe(1);

    firstStop();
    expect(vi.getTimerCount()).toBe(0);

    const restartStop = workerModule.startIngestionWorker({ pollMs: 60_000 });
    expect(restartStop).not.toBe(firstStop);
    expect(vi.getTimerCount()).toBe(1);

    firstStop();
    expect(vi.getTimerCount()).toBe(1);

    restartStop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
