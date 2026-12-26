import { ORPCError } from "@orpc/server";
import { and, asc, count, desc, eq, ilike, type SQL } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { chunks, ingestionJobs, sources } from "@/db/schema";
import { env } from "@/env";
import { validateUrlSyntax } from "@/lib/http/guard";
import { classifyUpload } from "@/lib/ingest/extract";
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
const MAX_PASTE_TEXT_CHARS = 1_000_000;
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;
const MAX_URL_LENGTH = 2048;
const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;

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
  text: z.string().min(1),
});

const createUploadInputSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  fileName: z.string().trim().min(1).max(255),
  mimeType: z.string().trim().max(200).optional().default(""),
  fileBase64: z.string(),
});

const createUrlInputSchema = z.object({
  url: z.string().trim().min(1),
  title: z.string().trim().min(1).max(200).optional(),
});

const deleteInputSchema = z.object({ id: z.uuid() });
const retryInputSchema = z.object({ id: z.uuid() });

const escapeLikePattern = (value: string): string => {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll("%", "\\%")
    .replaceAll("_", "\\_");
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

const decodeUploadBase64 = (encoded: string): Buffer => {
  const normalized = encoded.trim();
  if (normalized.length === 0) {
    return Buffer.alloc(0);
  }

  if (normalized.length % 4 !== 0 || !BASE64_PATTERN.test(normalized)) {
    throw new ORPCError("UNPROCESSABLE_CONTENT", {
      message: "Invalid base64 file data",
    });
  }

  const padding = normalized.endsWith("==")
    ? 2
    : normalized.endsWith("=")
      ? 1
      : 0;
  const decodedLength = (normalized.length / 4) * 3 - padding;
  if (decodedLength > MAX_UPLOAD_BYTES) {
    throw new ORPCError("PAYLOAD_TOO_LARGE", {
      message: `Upload must be ${MAX_UPLOAD_BYTES} bytes or fewer`,
    });
  }

  const bytes = Buffer.from(normalized, "base64");
  if (bytes.byteLength > MAX_UPLOAD_BYTES) {
    throw new ORPCError("PAYLOAD_TOO_LARGE", {
      message: `Upload must be ${MAX_UPLOAD_BYTES} bytes or fewer`,
    });
  }
  return bytes;
};

const assertSupportedUpload = (fileName: string, mimeType: string): void => {
  try {
    classifyUpload(fileName, mimeType);
  } catch (error) {
    throw new ORPCError("UNPROCESSABLE_CONTENT", {
      message: getErrorMessage(error),
    });
  }
};

const insertQueuedJob = async (
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  workspaceId: string,
  sourceId: string,
  options?: { resetJobId?: string; now?: Date },
): Promise<void> => {
  if (options?.resetJobId) {
    const now = options.now ?? new Date();
    await tx
      .update(ingestionJobs)
      .set({
        status: "queued",
        attempts: 0,
        runAt: now,
        lockedAt: null,
        lastError: null,
        updatedAt: now,
      })
      .where(eq(ingestionJobs.id, options.resetJobId));
    return;
  }

  await tx.insert(ingestionJobs).values({
    workspaceId,
    sourceId,
    status: "queued",
    maxAttempts: env.INGEST_MAX_ATTEMPTS,
  });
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
    if (input.text.length > MAX_PASTE_TEXT_CHARS) {
      throw new ORPCError("PAYLOAD_TOO_LARGE", {
        message: `Pasted text must be ${MAX_PASTE_TEXT_CHARS} characters or fewer`,
      });
    }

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

      await insertQueuedJob(tx, workspace.id, source.id);
      return source;
    });
  });

export const createUploadSource = protectedProcedure
  .input(createUploadInputSchema)
  .handler(async ({ input, context }) => {
    assertSupportedUpload(input.fileName, input.mimeType);
    const bytes = decodeUploadBase64(input.fileBase64);
    const workspace = await getOrCreateWorkspace(context.user.id);
    const title = input.title ?? input.fileName.slice(0, 200);

    return db.transaction(async (tx) => {
      const [source] = await tx
        .insert(sources)
        .values({
          workspaceId: workspace.id,
          title,
          kind: "upload",
          fileName: input.fileName,
          mimeType: input.mimeType.length > 0 ? input.mimeType : null,
          byteSize: bytes.byteLength,
          fileBytes: bytes,
        })
        .returning(metadataColumns);

      if (!source) {
        throw new Error("Failed to create source");
      }

      await insertQueuedJob(tx, workspace.id, source.id);
      return source;
    });
  });

export const createUrlSource = protectedProcedure
  .input(createUrlInputSchema)
  .handler(async ({ input, context }) => {
    if (input.url.length > MAX_URL_LENGTH) {
      throw new ORPCError("UNPROCESSABLE_CONTENT", {
        message: `URL must be ${MAX_URL_LENGTH} characters or fewer`,
      });
    }

    let parsedUrl: URL;
    try {
      parsedUrl = validateUrlSyntax(input.url);
    } catch (error) {
      throw new ORPCError("UNPROCESSABLE_CONTENT", {
        message: getErrorMessage(error),
      });
    }

    const workspace = await getOrCreateWorkspace(context.user.id);

    return db.transaction(async (tx) => {
      const [source] = await tx
        .insert(sources)
        .values({
          workspaceId: workspace.id,
          title: input.title ?? "",
          kind: "url",
          sourceUrl: parsedUrl.href,
        })
        .returning(metadataColumns);

      if (!source) {
        throw new Error("Failed to create source");
      }

      await insertQueuedJob(tx, workspace.id, source.id);
      return source;
    });
  });

export const retrySource = protectedProcedure
  .input(retryInputSchema)
  .handler(async ({ input, context }) => {
    const workspace = await getOrCreateWorkspace(context.user.id);

    return db.transaction(async (tx) => {
      const [source] = await tx
        .select({ id: sources.id, status: sources.status })
        .from(sources)
        .where(
          and(eq(sources.id, input.id), eq(sources.workspaceId, workspace.id)),
        )
        .limit(1)
        .for("update");

      if (!source) {
        throw new ORPCError("NOT_FOUND", { message: "Source not found" });
      }
      if (source.status !== "failed") {
        throw new ORPCError("BAD_REQUEST", {
          message: "Only failed sources can be retried",
        });
      }

      const now = new Date();
      const [updatedSource] = await tx
        .update(sources)
        .set({
          status: "pending",
          error: null,
          updatedAt: now,
        })
        .where(eq(sources.id, source.id))
        .returning(metadataColumns);

      if (!updatedSource) {
        throw new Error("Failed to retry source");
      }

      const [failedJob] = await tx
        .select({ id: ingestionJobs.id })
        .from(ingestionJobs)
        .where(
          and(
            eq(ingestionJobs.sourceId, source.id),
            eq(ingestionJobs.status, "failed"),
          ),
        )
        .orderBy(desc(ingestionJobs.createdAt), desc(ingestionJobs.id))
        .limit(1)
        .for("update");

      await insertQueuedJob(tx, workspace.id, source.id, {
        resetJobId: failedJob?.id,
        now,
      });

      return updatedSource;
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
  createUpload: createUploadSource,
  createUrl: createUrlSource,
  retry: retrySource,
  delete: deleteSource,
};
