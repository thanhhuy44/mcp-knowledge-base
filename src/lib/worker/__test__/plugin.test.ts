// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as PluginApi from "@/lib/worker/plugin";

interface WorkerPluginTestContext {
  plugin: typeof PluginApi;
}

interface FakeNitroApp {
  hooks: {
    hook: (name: string, handler: () => void) => () => void;
  };
}

const originalEnv = {
  VITEST: process.env.VITEST,
  NODE_ENV: process.env.NODE_ENV,
};

const restoreEnv = (): void => {
  for (const key of ["VITEST", "NODE_ENV"] as const) {
    const value = originalEnv[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
};

const withEnv = (
  overrides: { VITEST?: string; NODE_ENV?: string },
  action: () => void,
): void => {
  try {
    for (const key of ["VITEST", "NODE_ENV"] as const) {
      const value = overrides[key];
      if (value === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = value;
      }
    }
    action();
  } finally {
    restoreEnv();
  }
};

const createFakeApp = (): {
  app: FakeNitroApp;
  hook: ReturnType<typeof vi.fn>;
  closeHandlers: Array<() => void>;
} => {
  const closeHandlers: Array<() => void> = [];
  const hook = vi.fn((name: string, handler: () => void): (() => void) => {
    if (name === "close") {
      closeHandlers.push(handler);
    }
    return () => {};
  });
  return {
    app: { hooks: { hook } },
    hook,
    closeHandlers,
  };
};

let context: WorkerPluginTestContext | undefined;

const requireContext = async (): Promise<WorkerPluginTestContext> => {
  if (!context) {
    const pluginModule = await import("@/lib/worker/plugin");
    context = { plugin: pluginModule };
  }
  return context;
};

afterEach(() => {
  restoreEnv();
});

describe("ingestion worker Nitro plugin", () => {
  it("skips starting the worker under Vitest and test NODE_ENV", async () => {
    const { plugin: pluginModule } = await requireContext();
    const starter = vi.fn((): (() => void) => vi.fn());

    for (const env of [
      { VITEST: "true", NODE_ENV: "production" },
      { VITEST: undefined, NODE_ENV: "test" },
    ]) {
      const { app, hook } = createFakeApp();
      withEnv(env, () => {
        const plugin = pluginModule.createIngestionWorkerPlugin(starter);
        plugin(app as unknown as Parameters<typeof plugin>[0]);
      });
      expect(starter).not.toHaveBeenCalled();
      expect(hook).not.toHaveBeenCalled();
    }
  });

  it("starts once in production and registers the returned stop as the close hook", async () => {
    const { plugin: pluginModule } = await requireContext();
    const stop = vi.fn();
    const starter = vi.fn((): (() => void) => stop);
    const { app, hook, closeHandlers } = createFakeApp();

    withEnv({ VITEST: undefined, NODE_ENV: "production" }, () => {
      const plugin = pluginModule.createIngestionWorkerPlugin(starter);
      plugin(app as unknown as Parameters<typeof plugin>[0]);
    });

    expect(starter).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledTimes(1);
    expect(hook).toHaveBeenCalledWith("close", stop);
    expect(closeHandlers).toEqual([stop]);
    closeHandlers[0]?.();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it("exports a default Nitro plugin function", async () => {
    const { plugin: pluginModule } = await requireContext();

    expect(typeof pluginModule.default).toBe("function");
  });
});
