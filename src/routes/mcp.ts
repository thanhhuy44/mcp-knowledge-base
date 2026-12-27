import { createFileRoute } from "@tanstack/react-router";

import { handleMcpRequest } from "@/lib/mcp/http";

const handle = ({ request }: { request: Request }): Promise<Response> => {
  return handleMcpRequest(request);
};

export const Route = createFileRoute("/mcp")({
  server: {
    handlers: {
      GET: handle,
      POST: handle,
      DELETE: handle,
      PUT: handle,
      PATCH: handle,
    },
  },
});
