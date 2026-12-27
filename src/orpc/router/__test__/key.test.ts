// @vitest-environment node
import { createRouterClient, ORPCError, type RouterClient } from "@orpc/server";
import { asc, eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type * as KeysApi from "@/lib/api-keys/keys";
import type * as AuthApi from "@/lib/auth";
import type router from "@/orpc/router";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type AppRouter = typeof router;
type KeyRouterClient = RouterClient<AppRouter>;

interface KeyRouterTestContext {
  database: IntegrationDatabase;
  db: typeof DbApi.db;
  schema: typeof SchemaApi;
  router: AppRouter;
  auth: typeof AuthApi.auth;
  keys: typeof KeysApi;
}

interface SignedUpUser {
  id: string;
  email: string;
  headers: Headers;
}

type RawProcedure = (input: unknown) => Promise<unknown>;
type KeyRow = typeof SchemaApi.apiKeys.$inferSelect;

const KEY_PATTERN = /^mkb_[A-Za-z0-9_-]{43}$/u;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/u;
const METADATA_KEYS = [
  "createdAt",
  "id",
  "keyPrefix",
  "lastUsedAt",
  "name",
  "revokedAt",
];
const MAX_ACTIVE_KEYS = 20;

let context: KeyRouterTestContext | undefined;

const requireContext = (): KeyRouterTestContext => {
  if (!context) {
    throw new Error("Key router integration test context is not initialized");
  }
  return context;
};

const asRawProcedure = <TProcedure>(procedure: TProcedure): RawProcedure => {
  return procedure as unknown as RawProcedure;
};

const expectORPCError = async (
  promise: Promise<unknown>,
  code: string,
): Promise<ORPCError<string, unknown>> => {
  let caught: unknown;
  let rejected = false;

  try {
    await promise;
  } catch (error) {
    rejected = true;
    caught = error;
  }

  if (!rejected) {
    throw new Error(`Expected ORPCError with code ${code} but call succeeded`);
  }

  expect(caught).toBeInstanceOf(ORPCError);
  const orpcError = caught as ORPCError<string, unknown>;
  expect(orpcError.code).toBe(code);
  expect(orpcError).toBeInstanceOf(Error);
  return orpcError;
};

const createClient = (
  active: KeyRouterTestContext,
  headers: Headers,
): KeyRouterClient => {
  return createRouterClient(active.router, { context: { headers } });
};

const signUp = async (
  active: KeyRouterTestContext,
  email: string,
  name = "Key Test User",
): Promise<SignedUpUser> => {
  const response = await active.auth.api.signUpEmail({
    body: { name, email, password: "password123" },
    asResponse: true,
  });

  expect(response.status).toBe(200);
  const payload = (await response.json()) as {
    user: { id: string; email: string };
  };

  const cookieHeader = response.headers
    .getSetCookie()
    .map((cookie) => cookie.split(";")[0]?.trim() ?? "")
    .filter((cookie) => cookie.length > 0)
    .join("; ");

  expect(cookieHeader.length).toBeGreaterThan(0);
  return {
    id: payload.user.id,
    email: payload.user.email,
    headers: new Headers({ cookie: cookieHeader }),
  };
};

const getWorkspaceIdForUser = async (
  active: KeyRouterTestContext,
  userId: string,
): Promise<string> => {
  const [workspace] = await active.db
    .select({ id: active.schema.workspaces.id })
    .from(active.schema.workspaces)
    .where(eq(active.schema.workspaces.ownerUserId, userId))
    .limit(1);

  if (!workspace) {
    throw new Error("Workspace not found for test user");
  }

  return workspace.id;
};

const getKeyRows = async (active: KeyRouterTestContext): Promise<KeyRow[]> => {
  return active.db
    .select()
    .from(active.schema.apiKeys)
    .orderBy(
      asc(active.schema.apiKeys.createdAt),
      asc(active.schema.apiKeys.id),
    );
};

const expectMetadataShape = (value: object): void => {
  expect(Object.keys(value).sort()).toEqual([...METADATA_KEYS].sort());
  const record = value as Record<string, unknown>;
  expect(record.key).toBeUndefined();
  expect(record.keyHash).toBeUndefined();
  expect(record.workspaceId).toBeUndefined();
};

const hashKey = (key: string): string => {
  return createHash("sha256").update(key).digest("hex");
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const [dbModule, schemaModule, routerModule, authModule, keysModule] =
      await Promise.all([
        import("@/db"),
        import("@/db/schema"),
        import("@/orpc/router"),
        import("@/lib/auth"),
        import("@/lib/api-keys/keys"),
      ]);

    context = {
      database,
      db: dbModule.db,
      schema: schemaModule,
      router: routerModule.default,
      auth: authModule.auth,
      keys: keysModule,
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

describe("key.create", () => {
  it("returns the plaintext once and stores only prefix and SHA-256 hash", async () => {
    const active = requireContext();
    const alice = await signUp(active, "key-create@example.com");
    const client = createClient(active, alice.headers);
    const workspaceId = await getWorkspaceIdForUser(active, alice.id);

    const created = await client.key.create({ name: "  Demo MCP key  " });

    expect(created).toMatchObject({
      name: "Demo MCP key",
      lastUsedAt: null,
      revokedAt: null,
    });
    expect(Object.keys(created).sort()).toEqual(
      [...METADATA_KEYS, "key"].sort(),
    );
    expect(created.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(created.key).toMatch(KEY_PATTERN);
    expect(created.key).toHaveLength(47);
    expect(created.keyPrefix).toBe(created.key.slice(0, 12));
    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.createdAt.getTime()).toBeLessThanOrEqual(Date.now() + 5000);

    const [row] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, created.id))
      .limit(1);
    expect(row).toBeDefined();
    expect(row).toMatchObject({
      id: created.id,
      workspaceId,
      name: "Demo MCP key",
      keyPrefix: created.key.slice(0, 12),
      keyHash: hashKey(created.key),
      lastUsedAt: null,
      revokedAt: null,
    });
    expect(row?.keyHash).toMatch(SHA256_HEX_PATTERN);
    expect(row?.keyHash).toHaveLength(64);

    for (const value of Object.values(row ?? {})) {
      if (typeof value === "string") {
        expect(value).not.toContain(created.key);
      }
    }

    const listed = await client.key.list();
    expect(listed).toHaveLength(1);
    expectMetadataShape(listed[0] ?? {});
    expect(Object.values(listed[0] ?? {})).not.toContain(created.key);
    expect(listed[0]).toMatchObject({
      id: created.id,
      keyPrefix: created.keyPrefix,
    });
  });

  it("validates names and requires authentication", async () => {
    const active = requireContext();
    const alice = await signUp(active, "key-validation@example.com");
    const client = createClient(active, alice.headers);
    const anonymous = createClient(active, new Headers());
    const rawCreate = asRawProcedure(client.key.create);

    await expectORPCError(
      anonymous.key.create({ name: "Nope" }),
      "UNAUTHORIZED",
    );
    await expectORPCError(client.key.create({ name: "" }), "BAD_REQUEST");
    await expectORPCError(client.key.create({ name: "   " }), "BAD_REQUEST");
    await expectORPCError(
      client.key.create({ name: "x".repeat(81) }),
      "BAD_REQUEST",
    );
    await expectORPCError(rawCreate({}), "BAD_REQUEST");
    await expectORPCError(rawCreate(undefined), "BAD_REQUEST");
    await expectORPCError(rawCreate({ name: null }), "BAD_REQUEST");

    const accepted = await client.key.create({ name: "x".repeat(80) });
    expect(accepted.name).toHaveLength(80);
    expect(await getKeyRows(active)).toHaveLength(1);
  });

  it("caps active keys at 20 per workspace and frees a slot when revoked", async () => {
    const active = requireContext();
    const alice = await signUp(active, "key-limit@example.com");
    const bob = await signUp(active, "key-limit-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const createdIds: string[] = [];
    for (let index = 0; index < MAX_ACTIVE_KEYS; index += 1) {
      const created = await aliceClient.key.create({
        name: `Key ${index + 1}`,
      });
      expect(created.key).toMatch(KEY_PATTERN);
      createdIds.push(created.id);
    }

    const limitError = await expectORPCError(
      aliceClient.key.create({ name: "One too many" }),
      "BAD_REQUEST",
    );
    expect(limitError.message).toContain("20");
    expect(await getKeyRows(active)).toHaveLength(MAX_ACTIVE_KEYS);

    const revoked = await aliceClient.key.revoke({
      id: createdIds[0],
    });
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    const replacement = await aliceClient.key.create({ name: "Replacement" });
    expect(replacement.keyPrefix).toBe(replacement.key.slice(0, 12));
    expect(await getKeyRows(active)).toHaveLength(MAX_ACTIVE_KEYS + 1);

    const bobKey = await bobClient.key.create({ name: "Bob key" });
    expect(bobKey.keyPrefix).toBe(bobKey.key.slice(0, 12));
    expect(await getKeyRows(active)).toHaveLength(MAX_ACTIVE_KEYS + 2);
  });
});

describe("key.list", () => {
  it("lists only the caller's workspace keys ordered by newest first", async () => {
    const active = requireContext();
    const alice = await signUp(active, "key-list@example.com");
    const bob = await signUp(active, "key-list-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);

    const older = await aliceClient.key.create({ name: "Older" });
    const newer = await aliceClient.key.create({ name: "Newer" });
    await active.db
      .update(active.schema.apiKeys)
      .set({ createdAt: new Date("2026-01-01T00:00:00.000Z") })
      .where(eq(active.schema.apiKeys.id, older.id));
    await active.db
      .update(active.schema.apiKeys)
      .set({ createdAt: new Date("2026-01-02T00:00:00.000Z") })
      .where(eq(active.schema.apiKeys.id, newer.id));
    const bobKey = await bobClient.key.create({ name: "Bob only" });

    const aliceList = await aliceClient.key.list();
    expect(aliceList).toHaveLength(2);
    expect(aliceList.map((key) => key.id)).toEqual([newer.id, older.id]);
    for (const item of aliceList) {
      expectMetadataShape(item);
    }

    const bobList = await bobClient.key.list();
    expect(bobList).toHaveLength(1);
    expect(bobList[0]).toMatchObject({
      id: bobKey.id,
      name: "Bob only",
      keyPrefix: bobKey.keyPrefix,
    });

    const revoked = await aliceClient.key.revoke({ id: older.id });
    const afterRevoke = await aliceClient.key.list();
    expect(afterRevoke).toHaveLength(2);
    expect(afterRevoke.find((item) => item.id === older.id)?.revokedAt).toEqual(
      revoked.revokedAt,
    );
    expect(
      afterRevoke.find((item) => item.id === newer.id)?.revokedAt,
    ).toBeNull();
  });

  it("rejects anonymous callers", async () => {
    const active = requireContext();
    const anonymous = createClient(active, new Headers());

    await expectORPCError(anonymous.key.list(), "UNAUTHORIZED");
    await expectORPCError(
      anonymous.key.revoke({ id: crypto.randomUUID() }),
      "UNAUTHORIZED",
    );
  });
});

describe("key.revoke", () => {
  it("revokes idempotently and returns NOT_FOUND for missing or cross-workspace keys", async () => {
    const active = requireContext();
    const alice = await signUp(active, "key-revoke@example.com");
    const bob = await signUp(active, "key-revoke-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const rawRevoke = asRawProcedure(aliceClient.key.revoke);

    const created = await aliceClient.key.create({ name: "To revoke" });

    await expectORPCError(
      bobClient.key.revoke({ id: created.id }),
      "NOT_FOUND",
    );
    let [row] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, created.id))
      .limit(1);
    expect(row?.revokedAt).toBeNull();

    const revoked = await aliceClient.key.revoke({ id: created.id });
    expect(revoked.id).toBe(created.id);
    expectMetadataShape(revoked);
    expect(revoked.revokedAt).toBeInstanceOf(Date);

    const revokedAgain = await aliceClient.key.revoke({ id: created.id });
    expect(revokedAgain.revokedAt).toEqual(revoked.revokedAt);

    [row] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, created.id))
      .limit(1);
    expect(row?.revokedAt).toEqual(revoked.revokedAt);
    expect(await active.keys.verifyMcpApiKey(created.key)).toBeNull();

    await expectORPCError(
      aliceClient.key.revoke({ id: crypto.randomUUID() }),
      "NOT_FOUND",
    );
    await expectORPCError(rawRevoke({ id: "not-a-uuid" }), "BAD_REQUEST");
    await expectORPCError(rawRevoke({}), "BAD_REQUEST");
  });
});

describe("verifyMcpApiKey", () => {
  it("resolves the workspace for an active key and updates lastUsedAt", async () => {
    const active = requireContext();
    const alice = await signUp(active, "verify-key@example.com");
    const bob = await signUp(active, "verify-key-bob@example.com");
    const aliceClient = createClient(active, alice.headers);
    const bobClient = createClient(active, bob.headers);
    const aliceWorkspaceId = await getWorkspaceIdForUser(active, alice.id);
    const bobWorkspaceId = await getWorkspaceIdForUser(active, bob.id);

    const aliceKey = await aliceClient.key.create({ name: "Alice key" });
    const bobKey = await bobClient.key.create({ name: "Bob key" });
    const oldUsage = new Date("2025-01-01T00:00:00.000Z");
    await active.db
      .update(active.schema.apiKeys)
      .set({ lastUsedAt: oldUsage })
      .where(eq(active.schema.apiKeys.id, aliceKey.id));

    const verifiedWorkspace = await active.keys.verifyMcpApiKey(aliceKey.key);
    expect(verifiedWorkspace).toBe(aliceWorkspaceId);

    const [aliceRow] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, aliceKey.id))
      .limit(1);
    expect(aliceRow?.lastUsedAt).toBeInstanceOf(Date);
    expect(aliceRow?.lastUsedAt?.getTime()).toBeGreaterThan(oldUsage.getTime());
    expect(aliceRow?.lastUsedAt?.getTime()).toBeLessThanOrEqual(
      Date.now() + 5000,
    );
    expect(aliceRow?.revokedAt).toBeNull();

    expect(await active.keys.verifyMcpApiKey(bobKey.key)).toBe(bobWorkspaceId);
  });

  it("returns null for invalid, unknown, malformed, hashed, and revoked keys", async () => {
    const active = requireContext();
    const alice = await signUp(active, "verify-invalid@example.com");
    const client = createClient(active, alice.headers);
    const created = await client.key.create({ name: "Valid key" });
    const otherValidFormat = `mkb_${"a".repeat(43)}`;

    const candidates = [
      "",
      "   ",
      "not-a-key",
      "mkb_",
      "mkb_short",
      `${created.key} `,
      ` ${created.key}`,
      created.key.slice(0, -1),
      `${created.key}a`,
      otherValidFormat,
      hashKey(created.key),
      `Bearer ${created.key}`,
    ];
    for (const candidate of candidates) {
      expect(await active.keys.verifyMcpApiKey(candidate)).toBeNull();
    }

    let [row] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, created.id))
      .limit(1);
    expect(row?.lastUsedAt).toBeNull();
    expect(row?.revokedAt).toBeNull();

    await client.key.revoke({ id: created.id });
    expect(await active.keys.verifyMcpApiKey(created.key)).toBeNull();
    [row] = await active.db
      .select()
      .from(active.schema.apiKeys)
      .where(eq(active.schema.apiKeys.id, created.id))
      .limit(1);
    expect(row?.lastUsedAt).toBeNull();
    expect(row?.revokedAt).toBeInstanceOf(Date);
  });
});
