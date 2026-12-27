import { createFileRoute } from "@tanstack/react-router";

import { Register } from "@/features/auth/register";

type RegisterHeadMeta = Array<{ title: string }>;

export const Route = createFileRoute("/register")({
  head: (): { meta: RegisterHeadMeta } => ({
    meta: [{ title: "Create an account — MCP Knowledge Base" }],
  }),
  component: Register,
});
