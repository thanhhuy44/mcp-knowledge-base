# MCP Knowledge Base

MCP Knowledge Base turns a workspace's documents into a cited RAG chat
assistant. Documents are ingested in the background (chunked and embedded with
pgvector) and answers cite retrieved passages from the user's own sources.
Workspace API keys and an authenticated MCP Streamable HTTP endpoint for
external agents are part of the roadmap (next phase).

## Live demo

- URL: <https://mcp-kb.filixer.uk>
- Login: `demo@mcp-kb.local` / `demo-password-2027` (seeded defaults; override
  with `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` before seeding)
- Seeded data: 4 handbook documents and one cited "Refund window" conversation.
- **Providers:** the live demo runs deterministic **mock** providers
  (`mock-hash-v1` embeddings, `mock-extractive-v1` chat) unless the deployer
  configures OpenAI-compatible providers **before the first seed**. No external
  API keys are required in mock mode.
- Changing the embedding provider or model requires re-ingesting every source;
  existing chunks only match their own embedding identity.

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

`db:seed` is idempotent and ingests the 4 seeded handbook documents plus a
cited "Refund window" chat. If you change embedding provider/model, re-ingest
sources so embeddings match the new identity.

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
