import { ORPCError } from "@orpc/server";
import { and, asc, count, desc, eq, ilike, type SQL } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { chunks, ingestionJobs, sources } from "@/db/schema";
import { getOrCreateWorkspace } from "@/lib/workspaces";
import { protectedProcedure } from "@/orpc/procedure";

const metadataColumns = {
  id: sources.id,
  title: sources.title,
  kind: sources.kind,
  status: sources.status,
  error: sources.error,
  chunkCount: sources.chunkCount,
  byteSize: sources.byteSize,
  sourceUrl: sources.sourceUrl,
  fileName: sources.fileName,
  mimeType: sources.mimeType,
  embeddingProvider: sources.embeddingProvider,
  embeddingModel: sources.embeddingModel,
  createdAt: sources.createdAt,
  updatedAt: sources.updatedAt,
  readyAt: sources.readyAt,
};

const RAW_TEXT_PREVIEW_LIMIT = 5000;

const listInputSchema = z.object({
  page: z.number().int().min(1).default(1),
  limit: z.number().int().min(1).max(100).default(10),
  status: z.enum(["pending", "processing", "ready", "failed"]).optional(),
  kind: z.enum(["upload", "paste", "url"]).optional(),
  q: z.string().trim().max(200).optional(),
});

const getInputSchema = z.object({ id: z.uuid() });

const createPasteInputSchema = z.object({
  title: z.string().trim().min(1).max(200),
  text: z.string().min(1).max(1_000_000),
});

const deleteInputSchema = z.object({ id: z.uuid() });

const escapeLikePattern = (value: string): string => {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
};

export const listSources = protectedProcedure
  .input(listInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const page = input.page ?? 1;
    const limit = input.limit ?? 10;
    const filters: SQL[] = [eq(sources.workspaceId, workspace.id)];

    if (input.status) {
      filters.push(eq(sources.status, input.status));
    }

    if (input.kind) {
      filters.push(eq(sources.kind, input.kind));
    }

    const query = input.q?.trim();
    if (query) {
      filters.push(ilike(sources.title, `%${escapeLikePattern(query)}%`));
    }

    const where = and(...filters);
    const [items, totalRows] = await Promise.all([
      db
        .select(metadataColumns)
        .from(sources)
        .where(where)
        .orderBy(desc(sources.createdAt), desc(sources.id))
        .limit(limit)
        .offset((page - 1) * limit),
      db.select({ total: count() }).from(sources).where(where),
    ]);

    return {
      data: items,
      pagination: {
        page,
        limit,
        total: Number(totalRows[0]?.total ?? 0),
      },
    };
  });

export const getSource = protectedProcedure
  .input(getInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const [source] = await db
      .select({
        ...metadataColumns,
        rawText: sources.rawText,
      })
      .from(sources)
      .where(
        and(eq(sources.id, input.id), eq(sources.workspaceId, workspace.id)),
      )
      .limit(1);

    if (!source) {
      throw new ORPCError("NOT_FOUND", { message: "Source not found" });
    }

    const { rawText, ...metadata } = source;
    const chunkRows = await db
      .select({
        id: chunks.id,
        ordinal: chunks.ordinal,
        content: chunks.content,
        charCount: chunks.charCount,
        createdAt: chunks.createdAt,
      })
      .from(chunks)
      .where(
        and(
          eq(chunks.workspaceId, workspace.id),
          eq(chunks.sourceId, source.id),
        ),
      )
      .orderBy(asc(chunks.ordinal));

    return {
      ...metadata,
      rawTextPreview:
        rawText === null ? null : rawText.slice(0, RAW_TEXT_PREVIEW_LIMIT),
      rawTextTruncated:
        rawText !== null && rawText.length > RAW_TEXT_PREVIEW_LIMIT,
      chunks: chunkRows,
    };
  });

export const createPasteSource = protectedProcedure
  .input(createPasteInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const byteSize = new TextEncoder().encode(input.text).byteLength;

    return db.transaction(async (tx) => {
      const [source] = await tx
        .insert(sources)
        .values({
          workspaceId: workspace.id,
          title: input.title,
          kind: "paste",
          rawText: input.text,
          byteSize,
        })
        .returning(metadataColumns);

      if (!source) {
        throw new Error("Failed to create source");
      }

      await tx.insert(ingestionJobs).values({
        workspaceId: workspace.id,
        sourceId: source.id,
        status: "queued",
      });

      return source;
    });
  });

export const deleteSource = protectedProcedure
  .input(deleteInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);
    const [deleted] = await db
      .delete(sources)
      .where(
        and(eq(sources.id, input.id), eq(sources.workspaceId, workspace.id)),
      )
      .returning({ id: sources.id });

    if (!deleted) {
      throw new ORPCError("NOT_FOUND", { message: "Source not found" });
    }

    return { success: true };
  });

export const sourceRouter = {
  list: listSources,
  get: getSource,
  createPaste: createPasteSource,
  delete: deleteSource,
};
