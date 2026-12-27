import {
  customType,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

import { workspaces } from "./workspace";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType: () => "bytea",
});

export const sourceKindEnum = pgEnum("source_kind", ["upload", "paste", "url"]);

export const sourceStatusEnum = pgEnum("source_status", [
  "pending",
  "processing",
  "ready",
  "failed",
]);

export const sources = pgTable(
  "sources",
  {
    id: uuid("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    kind: sourceKindEnum("kind").notNull(),
    sourceUrl: text("source_url"),
    fileName: text("file_name"),
    mimeType: text("mime_type"),
    byteSize: integer("byte_size"),
    fileBytes: bytea("file_bytes"),
    rawText: text("raw_text"),
    status: sourceStatusEnum("status").notNull().default("pending"),
    error: text("error"),
    embeddingProvider: text("embedding_provider"),
    embeddingModel: text("embedding_model"),
    chunkCount: integer("chunk_count").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    readyAt: timestamp("ready_at", { withTimezone: true }),
  },
  (table) => [
    index("sources_workspace_created_at_idx").on(
      table.workspaceId,
      table.createdAt.desc(),
    ),
    index("sources_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export type Source = typeof sources.$inferSelect;
export type NewSource = typeof sources.$inferInsert;
