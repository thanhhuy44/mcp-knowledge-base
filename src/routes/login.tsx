import { createFileRoute } from "@tanstack/react-router";

import { LoginPage } from "@/features/auth/login";

type LoginHeadMeta = Array<{ title: string }>;

export const Route = createFileRoute("/login")({
  head: (): { meta: LoginHeadMeta } => ({
    meta: [{ title: "Sign In — MCP Knowledge Base" }],
  }),
  component: LoginPage,
});
