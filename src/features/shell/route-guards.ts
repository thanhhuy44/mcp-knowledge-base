import { redirect } from "@tanstack/react-router";

import { getSession } from "@/lib/auth/functions";

type SessionResult = Awaited<ReturnType<typeof getSession>>;

export type ShellUser = Pick<
  NonNullable<SessionResult>["user"],
  "id" | "name" | "email"
>;

export const loadShellContext = async (): Promise<{ user: ShellUser }> => {
  const session = await getSession();

  if (!session) {
    throw redirect({ to: "/login" });
  }

  return {
    user: {
      id: session.user.id,
      name: session.user.name,
      email: session.user.email,
    },
  };
};

export const redirectSignedInUser = async (): Promise<void> => {
  const session = await getSession();

  if (session) {
    throw redirect({ to: "/sources" });
  }
};
