import { ORPCError } from "@orpc/server";
import { and, count, desc, eq, isNull } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { apiKeys, workspaces } from "@/db/schema";
import { generateApiKey } from "@/lib/api-keys/keys";
import { getOrCreateWorkspace } from "@/lib/workspaces";
import { protectedProcedure } from "@/orpc/procedure";

export const MAX_ACTIVE_API_KEYS = 20;

const metadataColumns = {
  id: apiKeys.id,
  name: apiKeys.name,
  keyPrefix: apiKeys.keyPrefix,
  createdAt: apiKeys.createdAt,
  lastUsedAt: apiKeys.lastUsedAt,
  revokedAt: apiKeys.revokedAt,
};

const createKeyInputSchema = z.object({
  name: z.string().trim().min(1).max(80),
});

const revokeKeyInputSchema = z.object({ id: z.uuid() });

export const listKeys = protectedProcedure.handler(async ({ context }) => {
  const workspace = await getOrCreateWorkspace(context.user.id);

  return db
    .select(metadataColumns)
    .from(apiKeys)
    .where(eq(apiKeys.workspaceId, workspace.id))
    .orderBy(desc(apiKeys.createdAt), desc(apiKeys.id));
});

export const createKey = protectedProcedure
  .input(createKeyInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);

    return db.transaction(async (tx) => {
      await tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(eq(workspaces.id, workspace.id))
        .for("update");

      const [activeCount] = await tx
        .select({ value: count() })
        .from(apiKeys)
        .where(
          and(eq(apiKeys.workspaceId, workspace.id), isNull(apiKeys.revokedAt)),
        );

      if (Number(activeCount?.value ?? 0) >= MAX_ACTIVE_API_KEYS) {
        throw new ORPCError("BAD_REQUEST", {
          message: `Maximum of ${MAX_ACTIVE_API_KEYS} active API keys reached for this workspace`,
        });
      }

      const generated = generateApiKey();
      const [created] = await tx
        .insert(apiKeys)
        .values({
          workspaceId: workspace.id,
          name: input.name,
          keyPrefix: generated.keyPrefix,
          keyHash: generated.keyHash,
        })
        .returning(metadataColumns);

      if (!created) {
        throw new Error("Failed to create API key");
      }

      return { ...created, key: generated.key };
    });
  });

export const revokeKey = protectedProcedure
  .input(revokeKeyInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);

    return db.transaction(async (tx) => {
      const [revoked] = await tx
        .update(apiKeys)
        .set({ revokedAt: new Date() })
        .where(
          and(
            eq(apiKeys.id, input.id),
            eq(apiKeys.workspaceId, workspace.id),
            isNull(apiKeys.revokedAt),
          ),
        )
        .returning(metadataColumns);

      if (revoked) {
        return revoked;
      }

      const [existing] = await tx
        .select(metadataColumns)
        .from(apiKeys)
        .where(
          and(eq(apiKeys.id, input.id), eq(apiKeys.workspaceId, workspace.id)),
        )
        .limit(1);

      if (!existing) {
        throw new ORPCError("NOT_FOUND", { message: "API key not found" });
      }

      return existing;
    });
  });

export const keyRouter = {
  list: listKeys,
  create: createKey,
  revoke: revokeKey,
};
