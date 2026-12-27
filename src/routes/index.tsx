import { createFileRoute } from "@tanstack/react-router";

import { LandingPage } from "@/features/landing";

type LandingHeadMeta = Array<
  { title: string } | { name: string; content: string }
>;

export const Route = createFileRoute("/")({
  head: (): { meta: LandingHeadMeta } => ({
    meta: [
      { title: "MCP Knowledge Base — Ask your docs. See the source." },
      {
        name: "description",
        content:
          "A knowledge base for asking questions about your documents and checking the passages behind the answers.",
      },
    ],
  }),
  component: LandingPage,
});
