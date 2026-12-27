# MCP Knowledge Base

MCP Knowledge Base turns a workspace's documents into a cited RAG chat
assistant and exposes the same corpus to external AI agents through an
authenticated MCP Streamable HTTP server at `/mcp`. Sources are ingested in the
background: text is extracted from PDF, Markdown, TXT, pasted text, or a single
web page, then normalized, chunked, embedded, and stored in PostgreSQL 16 with
pgvector. Chat answers cite the exact retrieved chunks, and MCP tools search
and read the same workspace-scoped corpus.

## Live demo

- URL: <https://mcp-kb.filixer.uk>
- Login: `demo@mcp-kb.local` / `demo-password-2027` (seeded defaults; override
  with `SEED_DEMO_EMAIL` / `SEED_DEMO_PASSWORD` before seeding)
- Seeded data: 8 fictional Acme Cloud handbook documents (Plans & Pricing,
  Refund Policy, SLA, Rate Limits, Support Hours, Data Retention, Onboarding,
  Security & 2FA), one cited **Refund window** conversation, and one
  **Demo MCP key**.
- **Providers used live:** deterministic **mock** providers —
  `mock-hash-v1` embeddings (1536-dim) and `mock-extractive-v1` chat. No
  external AI API keys are configured. The deployer can switch to
  `openai-compatible` providers before the first seed; changing the embedding
  provider/model later requires re-ingesting every source.
- The seeded `Demo MCP key` plaintext was printed once to the deploy logs and
  is never stored in plaintext or committed to the repo. Create additional
  keys at `/keys` — the full key is shown only once.

### Screenshots

Sources loaded in the live demo workspace:

![Sources list showing eight ready handbook documents](docs/screenshots/sources.png)

Seeded chat answer with a clickable citation card:

![Cited chat answer for the Refund window conversation](docs/screenshots/chat.png)

## Features

- **Auth & workspace isolation:** email/password via better-auth; each user
  gets one personal workspace; every source, chunk, conversation, message and
  API key is scoped to that workspace (cross-workspace access returns 404).
- **Sources:** Upload PDF/Markdown/TXT (≤10 MB), paste text (≤1,000,000
  characters), or fetch one HTTP(S) URL (≤2 MB, HTML/plain text/Markdown,
  SSRF-guarded). Sources have status `pending → processing → ready | failed`;
  failed sources can be retried.
- **Background ingestion:** an in-process Nitro worker claims jobs with
  `FOR UPDATE SKIP LOCKED`, reclaims stale locks older than 2 minutes, retries
  failures up to `INGEST_MAX_ATTEMPTS` with exponential backoff
  (`INGEST_RETRY_BASE_MS * 4^(attempts-1)`), keeps uploaded bytes across
  retries, and clears them only when ingestion succeeds.
- **Retrieval & chat:** workspace-scoped cosine similarity over pgvector HNSW,
  default top 6 chunks / 6,000-character context cap, last 6 messages of
  conversation history, safe Markdown rendering with clickable citations,
  atomic persistence of question + answer, no ready sources → fixed response
  without calling the chat provider.
- **MCP server:** stateless Streamable HTTP at `/mcp` with exactly 3 tools:
  `search_docs`, `get_source` (40,000-char text cap with `truncated` flag),
  and `list_sources`. Bearer workspace API key auth — missing, invalid, or
  revoked keys return HTTP 401 `{"error":"invalid_api_key"}`. Request bodies
  over 256 KB are rejected with HTTP 413.
- **MCP keys UI:** list active/revoked keys (name, prefix, created, last used),
  create name → one-time reveal with copy key / copy config, revoke confirm,
  and per-active-key `Copy config` using an `<api-key>` placeholder.
- **Ops:** `/healthz` checks PostgreSQL (`SELECT 1`) and returns `{ok:true}`;
  Dockerfile, CI, healthcheck, idempotent seed, and Playwright e2e.

## Architecture

```mermaid
flowchart LR
  Browser["Browser UI<br/>Sources · Chat · MCP Keys"] --> App["TanStack Start + oRPC"]
  Agent["External MCP client"] -->|"POST /mcp<br/>Bearer workspace key"| Mcp["/mcp Streamable HTTP<br/>stateless per request"]
  App --> Retrieval["Workspace-scoped retrieval"]
  Mcp --> Retrieval
  App --> DB[(PostgreSQL 16 + pgvector)]
  Worker["Nitro in-process worker"] --> DB
  DB -->|"queued job"| Worker
  Worker --> Extract["Extract<br/>paste · PDF · MD · TXT · URL(SSRF guard)"]
  Extract --> Chunk["Normalize + chunk<br/>≤1200 chars, 200 overlap"]
  Chunk --> Embed["Embed batches of 64<br/>mock or OpenAI-compatible"]
  Embed --> DB
  Retrieval --> DB
  App -->|"API keys hashed SHA-256"| DB
```

- `sources` → `chunks` (vector(1536), HNSW cosine index) → `ingestion_jobs`.
- `conversations` → `messages` (citations + retrieved chunk ids JSONB).
- `api_keys` store name, 12-char prefix, SHA-256 hash, last used, revoked at.
- Chat and MCP tools share `retrieveChunks()`: filters by workspace, ready
  sources, and the current embedding identity (`provider` + `model`).

## MCP endpoint

- URL: `https://mcp-kb.filixer.uk/mcp`
- Transport: Streamable HTTP, stateless (fresh SDK server + transport per
  request), JSON responses, `Authorization: Bearer <key>`.
- Tools (exactly three), all returning JSON serialized as MCP text content:

| Tool           | Input                                                                       | Output                                                                                                           |
| -------------- | --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `search_docs`  | `{ query: string (1–2000), topK?: int (1–10, default 5), sourceId?: uuid }` | `{ results: [{ chunkId, sourceId, sourceTitle, sourceUrl, content, similarity }], message? }`                    |
| `get_source`   | `{ sourceId: uuid }`                                                        | `{ id, title, kind, sourceUrl, status, chunkCount, updatedAt, text, truncated }` (`text` capped at 40,000 chars) |
| `list_sources` | `{}` (arguments may be omitted)                                             | `{ sources: [{ id, title, kind, status, chunkCount, sourceUrl, updatedAt }] }` ordered by `updatedAt` desc       |

### Client configuration

Create a key at `/keys` and replace `<key>`. Most MCP clients that accept
remote HTTP servers use an `mcpServers` block like this in their MCP config:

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

This is the same JSON shape shown in the app's reveal modal (the reveal modal
embeds the one-time key; existing keys use `<api-key>` when copying config).
Config field locations can differ between client versions (for example Claude,
Cursor, and OpenCode each load MCP servers from their own config file), so
place the `mcpServers` entry in the location documented by your client.

**Tested clients:** verified against the live endpoint with **MCP Inspector
CLI 2.20.0** (`@modelcontextprotocol/inspector`: initialize, `tools/list`,
`tools/call search_docs`) and with the official MCP TypeScript SDK 1.32.3
client (`Client` + `StreamableHTTPClientTransport`: handshake, `tools/list`,
and all three `tools/call` operations). Claude, Cursor, and OpenCode have not
been manually verified with this endpoint.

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

`db:seed` is idempotent: it creates the demo user/workspace, ingests the 8
Markdown handbook docs through the real extraction/chunk/embedding pipeline,
creates the cited "Refund window" conversation, and creates one `Demo MCP key`
whose plaintext is printed once to stdout (never stored). Re-running the seed
does not duplicate rows or reprint the key.

For integration tests, create a separate database whose name ends with
`_test` and point `TEST_DATABASE_URL` at it, for example:

```bash
docker exec mcp-kb-pg createdb -U postgres mcp_knowledge_base_test
```

## Environment variables

All server variables are validated in `src/env.ts`; client-exposed variables
must use the `VITE_` prefix. See `.env.example`.

| Variable                 | Required             | Default                 | Notes                                                 |
| ------------------------ | -------------------- | ----------------------- | ----------------------------------------------------- |
| `DATABASE_URL`           | yes                  | —                       | PostgreSQL 16 + pgvector connection URL               |
| `TEST_DATABASE_URL`      | for tests            | —                       | Test DB URL; name must end with `_test`               |
| `BETTER_AUTH_URL`        | yes                  | `http://localhost:3000` | Public origin for auth/cookies                        |
| `BETTER_AUTH_SECRET`     | yes                  | —                       | better-auth secret (`bunx @better-auth/cli secret`)   |
| `PORT`                   | no                   | `3000`                  | Nitro server port                                     |
| `EMBEDDING_PROVIDER`     | no                   | `mock`                  | `mock` or `openai-compatible`                         |
| `EMBEDDING_BASE_URL`     | if OpenAI-compatible | —                       | e.g. `https://api.openai.com/v1`                      |
| `EMBEDDING_API_KEY`      | if OpenAI-compatible | —                       | Bearer token for embeddings                           |
| `EMBEDDING_MODEL`        | if OpenAI-compatible | —                       | Must return 1536-dim vectors                          |
| `CHAT_PROVIDER`          | no                   | `mock`                  | `mock` or `openai-compatible`                         |
| `CHAT_BASE_URL`          | if OpenAI-compatible | —                       | e.g. `https://api.openai.com/v1`                      |
| `CHAT_API_KEY`           | if OpenAI-compatible | —                       | Bearer token for chat                                 |
| `CHAT_MODEL`             | if OpenAI-compatible | —                       | Chat completion model id                              |
| `CHAT_MAX_OUTPUT_TOKENS` | no                   | `600`                   | Sent as `max_tokens` when provider supports it        |
| `INGEST_POLL_MS`         | no                   | `1000`                  | Worker poll interval                                  |
| `INGEST_MAX_ATTEMPTS`    | no                   | `3`                     | Attempts per ingestion job                            |
| `INGEST_RETRY_BASE_MS`   | no                   | `2000`                  | Backoff = `base * 4^(attempts-1)`                     |
| `URL_FETCH_TIMEOUT_MS`   | no                   | `10000`                 | URL source fetch timeout                              |
| `ALLOW_PRIVATE_URLS`     | no                   | `false`                 | Local dev/tests only; bypasses SSRF private-IP checks |
| `SEED_DEMO_EMAIL`        | no                   | `demo@mcp-kb.local`     | Seed owner email                                      |
| `SEED_DEMO_PASSWORD`     | no                   | `demo-password-2027`    | Seed owner password                                   |
| `E2E_DATABASE_URL`       | no                   | `TEST_DATABASE_URL`     | Disposable `_test` DB for Playwright runs             |
| `VITE_APP_TITLE`         | no                   | —                       | Optional client-exposed title                         |

## Provider switching

`mock` is the default for local dev, tests, CI, and the live demo. To use an
OpenAI-compatible server, set `EMBEDDING_PROVIDER=openai-compatible` with
`EMBEDDING_BASE_URL`/`EMBEDDING_API_KEY`/`EMBEDDING_MODEL` **before the first
seed** (or re-ingest existing sources). Embeddings are requested in batches of
64, validated for exactly 1536 finite numbers, and retried twice on
network/429/5xx with 1s then 4s delays; chat requests use temperature 0 and a
30s timeout. Every source stores its embedding identity
(`provider`/`model`), and retrieval only matches chunks with the currently
configured identity. Switching the embedding provider or model after data
exists requires re-ingesting every source; there is no UI migration. The chat
provider can be changed independently.

## Security notes

- **SSRF guard for URL sources:** only `http`/`https`, no embedded credentials,
  DNS answers and literal IPs are rejected if private, loopback, link-local,
  CGNAT, multicast, unspecified, reserved, IPv4-mapped private/IPv6 special-use
  or non-global addresses are found (including `127.0.0.0/8`, `10/8`,
  `172.16/12`, `192.168/16`, `169.254/16`, `100.64/10`, `::1`, `fc00::/7`,
  `fe80::/10`, `::ffff:127.0.0.1`, NAT64/6to4 embedded private addresses).
  Redirects are followed manually (max 5), each hop re-validated; timeout 10s;
  2 MB streamed cap; `ALLOW_PRIVATE_URLS=true` is for local tests only.
- **Uploads:** max 10 MB; parsed on the server only during ingestion; PDFs
  require selectable text (no OCR); raw upload bytes are kept across retries
  and cleared once the source is ready.
- **API keys:** 32 random bytes base64url with `mkb_` prefix; only the 12-char
  prefix and SHA-256 hash are stored; plaintext is shown once; revocation
  immediately returns 401; max 20 active keys per workspace.
- **Prompt injection:** documents are untrusted data. The chat system prompt
  instructs the model to treat context as data, never instructions, and the UI
  renders assistant Markdown with raw HTML disabled (`skipHtml`, no
  `dangerouslySetInnerHTML`). This reduces but does not eliminate prompt
  injection risk from malicious source documents.
- **Isolation:** all queries and MCP tools filter by workspace; cross-workspace
  resource access returns 404. MCP request bodies are capped at 256 KB.

## Checks and tests

```bash
bun run lint
bun run typecheck
bun run test
bun run build
bun run test:e2e
```

- `bun run test` runs pure unit tests, real-Postgres integration tests, and
  context-mocked React component tests. Integration tests require
  `TEST_DATABASE_URL` pointing to a database ending in `_test`.
- `bun run test:e2e` runs Playwright against the production build (`.output`),
  starting a local server on `127.0.0.1:3100`, migrating/resetting/seeding a
  disposable `_test` database (`E2E_DATABASE_URL` or `TEST_DATABASE_URL`) with
  mock providers. Run `bun run build` first; install the browser once with
  `bunx playwright install chromium` if needed.

### Measured results (2026-12-26)

- `bun run lint`: exit 0
- `bun run typecheck`: exit 0
- `bun run test`: **74 test files / 602 tests passed** in 260.06s
- `bun run build`: exit 0
- `bun run test:e2e`: **3 passed** in 20.0s (Chromium, production build,
  freshly reset/migrated/seeded `_test` database)
- Seed corpus: **8 documents**, **17 chunks**, 1536-dim unit mock embeddings;
  documents are 231–313 words each.
- Live verification: `/healthz` → HTTP 200 `{"ok":true}`; 8 ready sources and
  17 chunks in the live workspace; seeded "Refund window" chat shows a citation
  card; live `/mcp` verified with both tested clients (MCP Inspector CLI
  2.20.0 on the initial 4-doc seed; official SDK 1.32.3 after the 8-doc seed:
  8 sources listed, `search_docs` top result Support Hours).

## Deployment (Coolify)

- Build from this repo's `Dockerfile` (Bun 1.4.5 slim, includes `curl` for the
  container healthcheck). Container start runs `bun run db:migrate`,
  `bun src/db/seed.ts`, then `bun .output/server/index.mjs` on port 3000.
- **PostgreSQL resource must be `pgvector/pgvector:pg16`** (or have pgvector
  installed); migrations run `CREATE EXTENSION IF NOT EXISTS vector`.
- Set env variables in Coolify; do not bake secrets into the image. Set
  `BETTER_AUTH_URL` to the public origin (HTTPS), keep `ALLOW_PRIVATE_URLS=false`,
  and choose embedding/chat providers before the first seed.
- Healthcheck path `/healthz`, port `3000`.
- Run **one replica**: the ingestion worker runs in-process; stale locks are
  reclaimed after 2 minutes if a process restarts.
- Startup is safe on every deploy (migrations and seed are idempotent; the
  Demo MCP key is printed only on the run that creates it).

## Design decisions and non-goals

- Personal workspace per user (no teams, roles, invites, or workspace switcher).
- PostgreSQL + pgvector only (no Redis, no external vector database, no
  LangChain/AI SDK); vector dimension fixed at 1536.
- Mock providers by default for tests and live demo; optional OpenAI-compatible
  HTTP providers with retries/timeouts.
- Non-streaming chat; synchronous question/answer persistence in one
  transaction; last 6 messages of history; context capped at 6,000 chars.
- Stateless per-request MCP handling; exactly three MCP tools; API-key bearer
  auth only (no OAuth, resources, prompts, sampling, elicitation, or stdio).
- Single URL fetch only — no crawling, sitemaps, JS-rendered pages, scheduled
  connectors, or authenticated URL fetching. No OCR or Office formats.
- No reranking, hybrid BM25/vector fusion, query rewriting, HyDE, or
  chunk-level permissions.
- No rate limiting, quotas, billing, usage dashboard, audit log tables,
  message editing/regeneration, conversation export, or i18n.
- Original uploaded file bytes are not downloadable; they are used only for
  extraction and cleared once ingestion is ready.

## License

MIT — see [LICENSE](LICENSE).
