import { relations } from "drizzle-orm";

import { account } from "./account";
import { chunks } from "./chunk";
import { ingestionJobs } from "./ingestion-job";
import { session } from "./session";
import { sources } from "./source";
import { user } from "./user";
import { workspaces } from "./workspace";

export const userRelations = relations(user, ({ many, one }) => ({
  sessions: many(session),
  accounts: many(account),
  workspace: one(workspaces, {
    fields: [user.id],
    references: [workspaces.ownerUserId],
  }),
}));

export const workspaceRelations = relations(workspaces, ({ one, many }) => ({
  owner: one(user, {
    fields: [workspaces.ownerUserId],
    references: [user.id],
  }),
  sources: many(sources),
  chunks: many(chunks),
  ingestionJobs: many(ingestionJobs),
}));

export const sessionRelations = relations(session, ({ one }) => ({
  user: one(user, {
    fields: [session.userId],
    references: [user.id],
  }),
}));

export const accountRelations = relations(account, ({ one }) => ({
  user: one(user, {
    fields: [account.userId],
    references: [user.id],
  }),
}));

export const sourceRelations = relations(sources, ({ one, many }) => ({
  workspace: one(workspaces, {
    fields: [sources.workspaceId],
    references: [workspaces.id],
  }),
  chunks: many(chunks),
  ingestionJobs: many(ingestionJobs),
}));

export const chunkRelations = relations(chunks, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [chunks.workspaceId],
    references: [workspaces.id],
  }),
  source: one(sources, {
    fields: [chunks.sourceId],
    references: [sources.id],
  }),
}));

export const ingestionJobRelations = relations(ingestionJobs, ({ one }) => ({
  workspace: one(workspaces, {
    fields: [ingestionJobs.workspaceId],
    references: [workspaces.id],
  }),
  source: one(sources, {
    fields: [ingestionJobs.sourceId],
    references: [sources.id],
  }),
}));
