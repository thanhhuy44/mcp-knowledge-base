import { createFileRoute } from "@tanstack/react-router";

import { getHealthResponse } from "@/lib/health";

export const Route = createFileRoute("/healthz")({
  server: {
    handlers: {
      GET: (): Promise<Response> => getHealthResponse(),
    },
  },
});
