import { eq } from "drizzle-orm";

import { db } from "@/db";
import { type user, type Workspace, workspaces } from "@/db/schema";

export type WorkspaceSession = {
  user: Pick<typeof user.$inferSelect, "id">;
};

export const getOrCreateWorkspace = async (
  userId: string,
): Promise<Workspace> => {
  await db
    .insert(workspaces)
    .values({ ownerUserId: userId })
    .onConflictDoNothing({ target: workspaces.ownerUserId });

  const [workspace] = await db
    .select()
    .from(workspaces)
    .where(eq(workspaces.ownerUserId, userId))
    .limit(1);

  if (!workspace) {
    throw new Error("Unable to resolve workspace for user");
  }

  return workspace;
};

export const getWorkspaceForSession = async (
  session: WorkspaceSession | null,
): Promise<Workspace | null> => {
  if (!session) {
    return null;
  }

  return getOrCreateWorkspace(session.user.id);
};
