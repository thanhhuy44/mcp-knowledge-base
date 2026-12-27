// @vitest-environment node
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import type * as DbApi from "@/db";
import type * as SchemaApi from "@/db/schema";
import type { user, workspaces as workspacesTable } from "@/db/schema";
import type * as AuthApi from "@/lib/auth";
import type * as WorkspacesApi from "@/lib/workspaces";
import {
  type IntegrationDatabase,
  setupIntegrationDatabase,
} from "@/test/integration-db";

type UserRow = typeof user.$inferSelect;
type WorkspaceRow = typeof workspacesTable.$inferSelect;
type DatabaseClient = typeof DbApi.db;
type SchemaModule = typeof SchemaApi;
type WorkspacesModule = typeof WorkspacesApi;
type AuthInstance = typeof AuthApi.auth;

interface IntegrationTestContext {
  database: IntegrationDatabase;
  db: DatabaseClient;
  schema: SchemaModule;
  workspaces: WorkspacesModule;
  auth: AuthInstance;
}

let context: IntegrationTestContext | undefined;

const requireContext = (): IntegrationTestContext => {
  if (!context) {
    throw new Error("Integration test database is not initialized");
  }
  return context;
};

const insertUser = async (
  db: DatabaseClient,
  schema: SchemaModule,
  email: string,
): Promise<UserRow> => {
  const [insertedUser] = await db
    .insert(schema.user)
    .values({
      id: crypto.randomUUID(),
      name: "Test User",
      email,
    })
    .returning();

  if (!insertedUser) {
    throw new Error("Failed to insert test user");
  }

  return insertedUser;
};

const signUp = async (
  auth: AuthInstance,
  name: string,
  email: string,
): Promise<{ id: string; email: string }> => {
  const response = await auth.api.signUpEmail({
    body: { name, email, password: "password123" },
    asResponse: true,
  });

  expect(response.status).toBe(200);

  const payload = (await response.json()) as {
    user: { id: string; email: string };
  };

  return payload.user;
};

const listWorkspaces = async (
  db: DatabaseClient,
  schema: SchemaModule,
): Promise<WorkspaceRow[]> => {
  return db.select().from(schema.workspaces);
};

beforeAll(async () => {
  const database = await setupIntegrationDatabase();
  try {
    const { db } = await import("@/db");
    const schema = await import("@/db/schema");
    const workspaces = await import("@/lib/workspaces");
    const { auth } = await import("@/lib/auth");
    context = { database, db, schema, workspaces, auth };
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

describe("workspace schema and signup provisioning", () => {
  it("installs the pgvector extension through migrations", async () => {
    const { db } = requireContext();

    const result = await db.$client.query<{ extname: string }>(
      "SELECT extname FROM pg_extension WHERE extname = 'vector'",
    );

    expect(result.rows).toEqual([{ extname: "vector" }]);
  });

  it("defines the workspaces columns with application UUIDs and timestamptz", async () => {
    const { db } = requireContext();

    const result = await db.$client.query<{
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
    }>(
      `SELECT column_name, data_type, is_nullable, column_default
       FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = 'workspaces'
       ORDER BY ordinal_position`,
    );

    expect(result.rows).toEqual([
      {
        column_name: "id",
        data_type: "uuid",
        is_nullable: "NO",
        column_default: null,
      },
      {
        column_name: "owner_user_id",
        data_type: "uuid",
        is_nullable: "NO",
        column_default: null,
      },
      {
        column_name: "name",
        data_type: "text",
        is_nullable: "NO",
        column_default: "'Personal'::text",
      },
      {
        column_name: "created_at",
        data_type: "timestamp with time zone",
        is_nullable: "NO",
        column_default: "now()",
      },
    ]);
  });

  it("enforces owner uniqueness, the user foreign key and cascade delete", async () => {
    const { db, schema } = requireContext();
    const testUser = await insertUser(db, schema, "owner@example.com");

    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ ownerUserId: testUser.id })
      .returning();

    expect(workspace?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu,
    );
    expect(workspace?.name).toBe("Personal");
    expect(workspace?.createdAt).toBeInstanceOf(Date);

    await expect(
      db.insert(schema.workspaces).values({ ownerUserId: testUser.id }),
    ).rejects.toThrow();
    await expect(
      db.insert(schema.workspaces).values({ ownerUserId: crypto.randomUUID() }),
    ).rejects.toThrow();

    await db.delete(schema.user).where(eq(schema.user.id, testUser.id));

    const remaining = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.ownerUserId, testUser.id));
    expect(remaining).toHaveLength(0);
  });

  it("creates a personal workspace for a real email signup", async () => {
    const { db, schema, auth } = requireContext();

    const signedUpUser = await signUp(
      auth,
      "Signup User",
      "signup@example.com",
    );

    const [persistedUser] = await db
      .select()
      .from(schema.user)
      .where(eq(schema.user.email, "signup@example.com"));
    expect(persistedUser?.id).toBe(signedUpUser.id);

    const rows = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.ownerUserId, signedUpUser.id));
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe("Personal");
    expect(rows[0]?.ownerUserId).toBe(signedUpUser.id);
  });

  it("returns the same workspace for repeated and concurrent get-or-create calls", async () => {
    const { db, schema, workspaces } = requireContext();
    const testUser = await insertUser(db, schema, "concurrent@example.com");

    const concurrentWorkspaces = await Promise.all(
      Array.from({ length: 8 }, () =>
        workspaces.getOrCreateWorkspace(testUser.id),
      ),
    );
    const uniqueIds = new Set(
      concurrentWorkspaces.map((workspace) => workspace.id),
    );
    expect(uniqueIds.size).toBe(1);

    const repeated = await workspaces.getOrCreateWorkspace(testUser.id);
    expect(repeated.id).toBe(concurrentWorkspaces[0]?.id);

    const rows = await db
      .select()
      .from(schema.workspaces)
      .where(eq(schema.workspaces.ownerUserId, testUser.id));
    expect(rows).toHaveLength(1);
  });

  it("keeps two signed-up users isolated when resolving workspaces from sessions", async () => {
    const { db, schema, workspaces, auth } = requireContext();
    const alice = await signUp(auth, "Alice", "alice@example.com");
    const bob = await signUp(auth, "Bob", "bob@example.com");

    const aliceWorkspace = await workspaces.getWorkspaceForSession({
      user: { id: alice.id },
    });
    const bobWorkspace = await workspaces.getWorkspaceForSession({
      user: { id: bob.id },
    });

    expect(aliceWorkspace?.ownerUserId).toBe(alice.id);
    expect(bobWorkspace?.ownerUserId).toBe(bob.id);
    expect(aliceWorkspace?.id).not.toBe(bobWorkspace?.id);

    const rows = await listWorkspaces(db, schema);
    expect(rows).toHaveLength(2);
    expect(new Set(rows.map((workspace) => workspace.ownerUserId))).toEqual(
      new Set([alice.id, bob.id]),
    );
  });

  it("returns null for a missing session without writing any rows", async () => {
    const { db, schema, workspaces } = requireContext();
    const before = await listWorkspaces(db, schema);
    expect(before).toHaveLength(0);

    await expect(workspaces.getWorkspaceForSession(null)).resolves.toBeNull();

    const after = await listWorkspaces(db, schema);
    expect(after).toEqual(before);
  });
});
