import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

type RuntimeEnv = Record<string, string | boolean | number | undefined>;

interface CreateAppEnvOptions {
  runtimeEnv: RuntimeEnv;
  isServer?: boolean;
}

const strictBoolean = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((value): boolean => value === true || value === "true");

const httpUrl = z.url({ protocol: /^https?$/ });

const positiveInt = z.coerce.number().int().positive();

const providerSchema = z.enum(["mock", "openai-compatible"]);

const serverSchema = {
  DATABASE_URL: z.string().min(1),
  BETTER_AUTH_SECRET: z.string().min(1),
  BETTER_AUTH_URL: httpUrl.default("http://localhost:3000"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  EMBEDDING_PROVIDER: providerSchema.default("mock"),
  EMBEDDING_BASE_URL: httpUrl.optional(),
  EMBEDDING_API_KEY: z.string().min(1).optional(),
  EMBEDDING_MODEL: z.string().min(1).optional(),
  CHAT_PROVIDER: providerSchema.default("mock"),
  CHAT_BASE_URL: httpUrl.optional(),
  CHAT_API_KEY: z.string().min(1).optional(),
  CHAT_MODEL: z.string().min(1).optional(),
  CHAT_MAX_OUTPUT_TOKENS: positiveInt.default(600),
  INGEST_POLL_MS: positiveInt.default(1000),
  INGEST_MAX_ATTEMPTS: positiveInt.default(3),
  INGEST_RETRY_BASE_MS: positiveInt.default(2000),
  URL_FETCH_TIMEOUT_MS: positiveInt.default(10000),
  ALLOW_PRIVATE_URLS: strictBoolean.default(false),
  SEED_DEMO_EMAIL: z.email().default("demo@mcp-kb.local"),
  SEED_DEMO_PASSWORD: z.string().min(1).default("demo-password-2027"),
} as const;

const clientSchema = {
  VITE_APP_TITLE: z.string().min(1).optional(),
} as const;

type ServerEnvValues = z.infer<z.ZodObject<typeof serverSchema>>;
type ClientEnvValues = z.infer<z.ZodObject<typeof clientSchema>>;
type OptionalUndefinedKeys<T> = {
  [K in keyof T as undefined extends T[K] ? K : never]?: T[K];
} & {
  [K in keyof T as undefined extends T[K] ? never : K]: T[K];
};

export type AppEnv = Readonly<
  OptionalUndefinedKeys<ServerEnvValues & ClientEnvValues>
>;

const requireProviderSettings = (
  value: ServerEnvValues,
  ctx: z.RefinementCtx,
): void => {
  if (value.EMBEDDING_PROVIDER !== "mock") {
    if (!value.EMBEDDING_BASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["EMBEDDING_BASE_URL"],
        message:
          "EMBEDDING_BASE_URL is required when EMBEDDING_PROVIDER is not mock",
      });
    }
    if (!value.EMBEDDING_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["EMBEDDING_API_KEY"],
        message:
          "EMBEDDING_API_KEY is required when EMBEDDING_PROVIDER is not mock",
      });
    }
    if (!value.EMBEDDING_MODEL) {
      ctx.addIssue({
        code: "custom",
        path: ["EMBEDDING_MODEL"],
        message:
          "EMBEDDING_MODEL is required when EMBEDDING_PROVIDER is not mock",
      });
    }
  }

  if (value.CHAT_PROVIDER !== "mock") {
    if (!value.CHAT_BASE_URL) {
      ctx.addIssue({
        code: "custom",
        path: ["CHAT_BASE_URL"],
        message: "CHAT_BASE_URL is required when CHAT_PROVIDER is not mock",
      });
    }
    if (!value.CHAT_API_KEY) {
      ctx.addIssue({
        code: "custom",
        path: ["CHAT_API_KEY"],
        message: "CHAT_API_KEY is required when CHAT_PROVIDER is not mock",
      });
    }
    if (!value.CHAT_MODEL) {
      ctx.addIssue({
        code: "custom",
        path: ["CHAT_MODEL"],
        message: "CHAT_MODEL is required when CHAT_PROVIDER is not mock",
      });
    }
  }
};

export const createAppEnv = (options: CreateAppEnvOptions): AppEnv => {
  return createEnv({
    server: serverSchema,
    clientPrefix: "VITE_",
    client: clientSchema,
    runtimeEnv: options.runtimeEnv,
    isServer: options.isServer ?? typeof window === "undefined",
    createFinalSchema: (shape, isServer) =>
      z.object(shape).superRefine((value, ctx) => {
        if (isServer) {
          requireProviderSettings(value, ctx);
        }
      }),
    emptyStringAsUndefined: true,
  });
};

const isServerRuntime = typeof window === "undefined";

export const env: AppEnv = createAppEnv({
  runtimeEnv: isServerRuntime
    ? { ...import.meta.env, ...process.env }
    : { ...import.meta.env },
  isServer: isServerRuntime,
});
