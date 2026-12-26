# MCP Knowledge Base

MCP Knowledge Base turns a workspace's documents into a cited RAG chat
assistant. Documents are ingested in the background (chunked and embedded with
pgvector) and answers cite retrieved passages from the user's own sources.
Workspace API keys and an authenticated MCP Streamable HTTP endpoint at `/mcp`
expose the same corpus to external agents.

## Live demo

- URL: <https://mcp-kb.filixer.uk>
- Login: `demo@mcp-kb.local` / `demo-password-2027` (seeded defaults; override
  with `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` before seeding)
- Seeded data: 8 handbook documents and one cited "Refund window" conversation.
- **Providers:** the live demo runs deterministic **mock** providers
  (`mock-hash-v1` embeddings, `mock-extractive-v1` chat) unless the deployer
  configures OpenAI-compatible providers **before the first seed**. No external
  API keys are required in mock mode.
- Changing the embedding provider or model requires re-ingesting every source;
  existing chunks only match their own embedding identity.

## MCP endpoint

- Streamable HTTP endpoint: `https://mcp-kb.filixer.uk/mcp` (stateless,
  per-request SDK transport, JSON responses).
- Authenticate with `Authorization: Bearer <workspace API key>`. Missing,
  invalid, or revoked keys return HTTP 401 `{"error":"invalid_api_key"}`
  before MCP handling. Request bodies over 256 KB are rejected with HTTP 413.
- Tools (exactly 3): `search_docs({ query, topK?, sourceId? })`,
  `get_source({ sourceId })` (text capped at 40,000 characters with a
  `truncated` flag), and `list_sources({})`. All tools are scoped to the key's
  workspace and return JSON text content.
- Create keys via the `/keys` page (or `key.create` oRPC) — the full key is
  shown only once. The seed also creates one active `Demo MCP key` whose
  plaintext is printed once to the seed/deploy logs (never stored). Replace
  `<key>` in this client config:

```json
{
  "mcpServers": {
    "mcp-kb": {
      "type": "http",
      "url": "https://mcp-kb.filixer.uk/mcp",
      "headers": {
        "Authorization": "Bearer <key>"
      }
    }
  }
}
```

- **Client verification:** verified against the live endpoint with the
  **MCP Inspector CLI 2.20.0** (`@modelcontextprotocol/inspector`: initialize,
  `tools/list`, `tools/call search_docs`) and with the official MCP TypeScript
  SDK 1.32.3 client (`Client` + `StreamableHTTPClientTransport`: handshake,
  `tools/list`, and all three `tools/call` operations). No other client apps
  have been tested yet.

## Local development

Requires Bun 1.4.5 and PostgreSQL 16 with pgvector.

```bash
docker run --name mcp-kb-pg \
  -e POSTGRES_USER=postgres \
  -e POSTGRES_PASSWORD=postgres \
  -e POSTGRES_DB=mcp_knowledge_base \
  -p 5432:5432 -d pgvector/pgvector:pg16

cp .env.example .env.local   # set DATABASE_URL and BETTER_AUTH_SECRET
bun install --frozen-lockfile
bun run db:migrate
bun run db:seed
bun dev
```

`db:seed` is idempotent and ingests the 8 seeded handbook documents plus a
cited "Refund window" chat and one Demo MCP key. If you change embedding
provider/model, re-ingest sources so embeddings match the new identity.

## Checks

```bash
bun run lint
bun run typecheck
bun run test
bun run build
```

## Deployment

- Deploy the container from this repo's `Dockerfile` (e.g. Coolify) with a
  public repository.
- The Postgres resource **must** use `pgvector/pgvector:pg16` (or have pgvector
  installed); migrations create the `vector` extension.
- Set the environment variables from `.env.example` in the platform; do not
  bake secrets into the image.
- Container startup runs `db:migrate`, the idempotent seed, then the built
  server on `0.0.0.0:3000`.
- Run a single replica: the ingestion worker runs in-process.
- Re-running startup is safe (migrations and seed are idempotent), and by
  default the deployment uses mock providers.
