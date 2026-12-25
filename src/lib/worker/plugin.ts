import { definePlugin } from "nitro";

import { startIngestionWorker } from "@/lib/ingest/worker";

type WorkerStarter = () => () => void;

export const createIngestionWorkerPlugin = (
  starter: WorkerStarter = startIngestionWorker,
): ReturnType<typeof definePlugin> => {
  return definePlugin((nitroApp) => {
    if (process.env.VITEST || process.env.NODE_ENV === "test") {
      return;
    }

    const stop = starter();
    nitroApp.hooks.hook("close", stop);
  });
};

export default createIngestionWorkerPlugin();
