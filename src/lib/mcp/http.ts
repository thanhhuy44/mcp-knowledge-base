import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";

import { authenticateMcpRequest } from "./auth";
import { createKnowledgeBaseMcpServer } from "./tools";

export const MCP_MAX_BODY_BYTES = 256 * 1024;

const jsonResponse = (
  status: number,
  payload: unknown,
  headers?: HeadersInit,
): Response => {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "content-type": "application/json",
      ...headers,
    },
  });
};

const methodNotAllowedResponse = (): Response => {
  return jsonResponse(
    405,
    { error: "method_not_allowed" },
    { Allow: "POST, DELETE" },
  );
};

export const handleMcpRequest = async (request: Request): Promise<Response> => {
  const workspaceId = await authenticateMcpRequest(request.headers);

  if (workspaceId === null) {
    return jsonResponse(401, { error: "invalid_api_key" });
  }

  if (request.method !== "POST" && request.method !== "DELETE") {
    return methodNotAllowedResponse();
  }

  const server = createKnowledgeBaseMcpServer({ workspaceId });
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
    maxRequestBodySize: MCP_MAX_BODY_BYTES,
  });

  try {
    await server.connect(transport);
    return await transport.handleRequest(request);
  } catch (error) {
    console.error("MCP request handling failed", error);
    return jsonResponse(500, { error: "internal_server_error" });
  } finally {
    await server.close().catch(() => undefined);
  }
};
