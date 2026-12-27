import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";

import { db } from "@/db";
import { sources } from "@/db/schema";
import {
  retrieveChunks,
  type RetrieveChunksOptions,
  type RetrievedChunk,
} from "@/lib/ai/retrieval";

export const MCP_SERVER_NAME = "mcp-knowledge-base";
export const MCP_SERVER_VERSION = "1.0.0";
export const MCP_SEARCH_DEFAULT_TOP_K = 5;
export const MCP_GET_SOURCE_TEXT_LIMIT = 40_000;

const jsonToolResult = (payload: unknown): CallToolResult => {
  return {
    content: [{ type: "text", text: JSON.stringify(payload) }],
  };
};

const toolErrorResult = (message: string): CallToolResult => {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
};

const getErrorMessage = (error: unknown): string => {
  return error instanceof Error ? error.message : String(error);
};

export type RetrieveChunksFn = (
  options: RetrieveChunksOptions,
) => Promise<RetrievedChunk[]>;

export interface KnowledgeBaseMcpServerOptions {
  workspaceId: string;
  retrieveChunks?: RetrieveChunksFn;
}

export const createKnowledgeBaseMcpServer = (
  options: KnowledgeBaseMcpServerOptions,
): McpServer => {
  const { workspaceId } = options;
  const retrieve = options.retrieveChunks ?? retrieveChunks;
  const server = new McpServer({
    name: MCP_SERVER_NAME,
    version: MCP_SERVER_VERSION,
  });

  server.registerTool(
    "search_docs",
    {
      title: "Search docs",
      description:
        "Search the workspace's ready sources for passages relevant to a query.",
      inputSchema: {
        query: z
          .string()
          .min(1)
          .max(2000)
          .describe("Natural-language search query."),
        topK: z
          .number()
          .int()
          .min(1)
          .max(10)
          .optional()
          .describe("Number of chunks to return (1-10, default 5)."),
        sourceId: z
          .uuid()
          .optional()
          .describe("Optional source id to restrict results to one source."),
      },
    },
    async ({ query, topK, sourceId }): Promise<CallToolResult> => {
      try {
        const chunks = await retrieve({
          workspaceId,
          query,
          topK: topK ?? MCP_SEARCH_DEFAULT_TOP_K,
          sourceId,
        });

        if (chunks.length === 0) {
          return jsonToolResult({
            results: [],
            message:
              "No matching ready sources for this query and embedding model.",
          });
        }

        return jsonToolResult({
          results: chunks.map((chunk) => ({
            chunkId: chunk.chunkId,
            sourceId: chunk.sourceId,
            sourceTitle: chunk.sourceTitle,
            sourceUrl: chunk.sourceUrl,
            content: chunk.content,
            similarity: chunk.similarity,
          })),
        });
      } catch (error) {
        return toolErrorResult(`search_docs failed: ${getErrorMessage(error)}`);
      }
    },
  );

  server.registerTool(
    "get_source",
    {
      title: "Get source",
      description:
        "Fetch one workspace source's metadata and extracted text (capped at 40,000 characters).",
      inputSchema: {
        sourceId: z.uuid().describe("Id of the source to retrieve."),
      },
    },
    async ({ sourceId }): Promise<CallToolResult> => {
      const [source] = await db
        .select({
          id: sources.id,
          title: sources.title,
          kind: sources.kind,
          sourceUrl: sources.sourceUrl,
          status: sources.status,
          chunkCount: sources.chunkCount,
          updatedAt: sources.updatedAt,
          rawText: sources.rawText,
        })
        .from(sources)
        .where(
          and(eq(sources.id, sourceId), eq(sources.workspaceId, workspaceId)),
        )
        .limit(1);

      if (!source) {
        return toolErrorResult("Source not found");
      }

      const rawText = source.rawText ?? "";
      return jsonToolResult({
        id: source.id,
        title: source.title,
        kind: source.kind,
        sourceUrl: source.sourceUrl,
        status: source.status,
        chunkCount: source.chunkCount,
        updatedAt: source.updatedAt.toISOString(),
        text: rawText.slice(0, MCP_GET_SOURCE_TEXT_LIMIT),
        truncated: rawText.length > MCP_GET_SOURCE_TEXT_LIMIT,
      });
    },
  );

  server.registerTool(
    "list_sources",
    {
      title: "List sources",
      description:
        "List the workspace's sources ordered by most recently updated.",
      inputSchema: {},
    },
    async (): Promise<CallToolResult> => {
      const rows = await db
        .select({
          id: sources.id,
          title: sources.title,
          kind: sources.kind,
          status: sources.status,
          chunkCount: sources.chunkCount,
          sourceUrl: sources.sourceUrl,
          updatedAt: sources.updatedAt,
        })
        .from(sources)
        .where(eq(sources.workspaceId, workspaceId))
        .orderBy(desc(sources.updatedAt), desc(sources.id));

      return jsonToolResult({
        sources: rows.map((row) => ({
          id: row.id,
          title: row.title,
          kind: row.kind,
          status: row.status,
          chunkCount: row.chunkCount,
          sourceUrl: row.sourceUrl,
          updatedAt: row.updatedAt.toISOString(),
        })),
      });
    },
  );

  return server;
};
