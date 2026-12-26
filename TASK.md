# mcp-knowledge-base — TASK.md

> **For agentic workers:** Read `AGENTS.md` (source of truth) and this file in order. One task = one deliverable + one Gate. Write the failing test first, implement, pass, run the Gate, then tick the task and record real evidence. Do not build Non-goals.

**Goal:** Ship a public, deployed knowledge base that ingests docs into pgvector, answers chat questions with real citations, and exposes the same corpus over an authenticated MCP Streamable HTTP server.

**Architecture:** Postgres-backed `jobs` table + in-process worker ingests `sources` into 1536-dim `chunks`; chat and MCP tools share the same workspace-scoped cosine retrieval; mock providers default for offline demo/tests, optional OpenAI-compatible providers via env.

**Tech Stack:** TanStack Start/Router/Query, React 19, TypeScript strict, oRPC, Drizzle ORM + PostgreSQL 16 + pgvector, better-auth, shadcn/ui (Base UI), Tailwind CSS v4, `@modelcontextprotocol/sdk`, `react-markdown` + `remark-gfm`, Vitest + Testing Library + Playwright, Bun.

**Spec:** `AGENTS.md` (archived copy: `docs/superpowers/specs/2026-12-24-mcp-knowledge-base-design.md`).

**Global Constraints:** `bun`/`bunx` only · `pgvector/pgvector:pg16` required · no Redis, no LangChain/AI SDK/vector DB client · vector dimension fixed 1536 · upload ≤10 MB, URL response ≤2 MB, chunk ≤1200 chars with 200-char overlap, MCP `get_source` ≤40,000 chars, request body ≤256 KB · arrow functions only, explicit types, no `any` · context-mocked feature tests · no fabricated metrics · no `.env*` commits · `/healthz` returns `{ ok: true }`.

**Review Focus (highest-risk inputs, each pinned to a task):**

- Upload bytes lost or parsed inline → TASK-1.5: `createUpload` stores `fileBytes`, no inline parse; TASK-1.4: retry works without re-upload and clears `fileBytes` only on `ready`.
- SSRF via URL source, redirects, IPv6-mapped addresses → TASK-1.2: unit tests reject localhost/private/link-local/CGNAT/`::ffff:127.0.0.1` and redirect to private IP with mocked DNS/fetch.
- Cross-workspace vector leakage with identical text → TASK-1.3/1.5/3.2: retrieval SQL and MCP tools filter `workspaceId`, assert workspace B never sees workspace A chunks.
- Fabricated or dangling citations → TASK-1.3/2.2: invalid `[n]` markers stripped, only retrieved chunks cited, no-sources path calls no provider.
- Embedding identity mismatch after provider switch → TASK-1.3/4.3: retrieval filters by provider+model and README documents re-ingest requirement.

## Execution order — Priority (P0 UI sớm → P1 → P2 hoàn thiện)

> **Rule cho AI chạy auto:** làm theo **priority P0 → P1 → P2**, không theo số task tăng dần và không gắn mốc ngày. Ở **P0**, mỗi task chỉ cần happy-path + test chạy được + UI thao tác được; PDF/URL/SSRF guard đầy đủ, provider OpenAI-compatible, retry/backoff, e2e và README đầy đủ dồn sang **P2**. Không đánh dấu `[x]` cho yêu cầu thuộc P2.

### P0 — Demo slice (priority cao nhất: UI chat có citation + sources)

1. `0.1` foundation (healthz + CI tối thiểu + pgvector image + xoá todo)
2. `0.2` workspace schema + extension `vector` + signup provisioning
3. `0.3` app shell + nav (Sources, Chat, MCP Keys placeholder)
4. `1.1` schema sources/chunks/ingestion_jobs + vector/HNSW index
5. `1.2` **chỉ `chunkText` + `extractUpload` cho `.md`/`.txt`** (PDF parser, HTML/URL extractor, SSRF guard → P2)
6. `1.3` **chỉ mock embeddings + mock chat + `retrieveChunks` workspace-scoped + `parseCitations`** (OpenAI-compatible providers → P2)
7. `1.4` worker happy path (claim `FOR UPDATE SKIP LOCKED`, paste → chunk → embed → `ready`, `fileBytes=null`; retry/backoff/stale → P2)
8. `1.5` **chỉ `source.createPaste/list/get/delete`** (upload bytes/url/retry/errors đầy đủ → P2)
9. `1.6` Sources UI (Add Paste tab, list, detail chunks; Upload/URL tabs, polling, retry → P2)
10. `2.1` conversations + messages schema
11. `2.2` `message.send` happy path (retrieve → mock chat → citations → persist; rollback/no-sources/history đầy đủ → P2)
12. `2.3` Chat UI (thread + citation cards + markdown; sidebar delete/error states → P2)
13. `4.1` seed rút gọn: demo user + 4 handbook Markdown docs (Refund Policy, Plans, SLA, Rate Limits) đã `ready` + 1 conversation có citation
14. `4.3` **chỉ Dockerfile + README tối thiểu (pitch + demo login, ghi rõ live chạy mock provider) + deploy Coolify với `pgvector/pgvector:pg16`**

**P0 Gate:** `bun run lint && bun run test && bun run build` xanh · login demo · thấy 4 sources `ready` · hỏi về refund ra câu trả lời có citation trỏ đúng source · live URL chạy được.

### P1 — MCP server + keys (điểm khác biệt "AI agent support")

`3.1` → `3.2` → `3.3` (API keys, `/mcp` Streamable HTTP 3 tools, keys UI + config snippet) → bổ sung demo MCP key vào `4.1`.

**P1 Gate:** auth 401 tối thiểu, `initialize/listTools/callTool` với `search_docs` trả đúng corpus demo, gọi được bằng 1 MCP client thật (ghi tên client vào README).

### P2 — Hoàn thiện theo spec đầy đủ

Bổ sung deferred: `1.2` PDF/HTML/URL + SSRF guard, `1.3` OpenAI-compatible providers + identity filter, `1.4` retry/backoff/stale reclaim, `1.5` upload bytes/url/retry/limits/isolation, `1.6` tabs/polling/retry, `2.2` rollback/no-sources/history, `2.3` full UI states, seed đủ 8 docs (`4.1`), `4.2` Playwright 3 flow, `4.3` README đầy đủ + measured numbers + full gate.

---

## Summary

| Phase | Theme                                             | Tasks   | Status |
| ----- | ------------------------------------------------- | ------- | ------ |
| 0     | Foundation, pgvector, workspace, shell            | 0.1–0.3 | 3/3    |
| 1     | Sources, extraction, worker, providers, retrieval | 1.1–1.6 | 1/6    |
| 2     | Cited chat                                        | 2.1–2.3 | 1/3    |
| 3     | API keys and MCP server                           | 3.1–3.3 | 0/3    |
| 4     | Seed, e2e, deploy, README                         | 4.1–4.3 | 0/3    |

Legend: `[ ]` todo, `[~]` in progress, `[x]` done (Gate passed + evidence recorded).

---

## Phase 0 — Foundation

### [x] TASK-0.1 — Project foundation, tooling, pgvector readiness, health check

- **Depends:** none · **Spec:** AGENTS.md §5, §14
- **Files:** Modify `package.json` (name `mcp-knowledge-base`, add `typecheck`: `tsc --noEmit`, `db:seed`: `bun src/db/seed.ts`, `test:e2e`: `playwright test`), `src/env.ts`, `.env.example`, `src/routes/index.tsx` (short pitch page). Create `.github/workflows/ci.yml` (service `pgvector/pgvector:pg16`), `src/routes/healthz.ts`, `src/lib/health/__test__/health.test.ts`, `playwright.config.ts` (add `@playwright/test` dev dep). Delete `src/features/todo/`, `src/routes/_authenicated/todos/index.tsx`, `src/orpc/router/todo.ts`, `src/orpc/router/__test__/todo.test.ts`, `src/db/schema/todo.ts`; clean todo exports; delete `drizzle/*` and regenerate clean baseline migration.
- **Deliverable:** env schema for `EMBEDDING_*`, `CHAT_*`, `INGEST_*`, `URL_FETCH_TIMEOUT_MS`, `ALLOW_PRIVATE_URLS`, `SEED_DEMO_*`; `/healthz` → 200 `{ ok: true }` after `SELECT 1`; CI uses pgvector Postgres image; no demo todo.
- **Steps:** [x] failing health test → [x] FAIL → [x] implement + cleanup + CI → [x] `bun run lint && bun run typecheck && bun run test && bun run build` PASS → [x] commit `chore: foundation, pgvector CI and healthz`
- **Gate:** 4 commands exit 0; `/healthz` ok against `pgvector/pgvector:pg16`.
- **Evidence (2026-12-25, `feat/p0-foundation`):**
  - Baseline `bun install --frozen-lockfile`: exit 0; `bun run test`: 8 files / 26 tests passed.
  - Worker TDD: health test first failed with missing helper import, then 2/2 passed; env tests first failed 21/21, then 21/21 passed; landing tests first failed 2/2, then 2/2 passed. Native-button coverage retained with a generic Select interaction.
  - Mentor independent Gate: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run test` exit 0, 7 files / 40 tests passed; `bun run build` exit 0 (Vite client + SSR + Nitro node-server output).
  - Frozen install rechecked after adding only Playwright: `Checked 694 installs across 812 packages (no changes)`. `git diff --check`: exit 0.
  - Dedicated local container `mcp-kb-p0-pg`, image `pgvector/pgvector:pg16`; SQL confirmed PostgreSQL 16.16 and available vector extension 1.0.0. No existing database/container was modified; extension installation remains TASK-0.2.
  - Production build started with explicit local env file and port: `HOST=127.0.0.1 PORT=4301 bun run --env-file=.env.local start`. Actual HTTP `GET /healthz` → `200 {"ok":true}` against that database. A separate server configured with an unavailable database returned `500 {"ok":false}`, with no error details in the response.
  - Chromium screenshots inspected at 1440×900 and 390×844: minimal pitch and sign-in link visible, no clipped content. Saved locally under `/tmp/opencode/mcp-kb-foundation-{desktop,mobile}.png`; not committed as product screenshots.
  - Independent DeepSeek review: SPEC solid, QUALITY solid; no required changes. Accepted deviation: remove the childless `_authenicated/route.tsx`, which conflicted with `/` in the installed route generator after todo removal. TASK-0.3 must recreate the authenticated layout with real children. Post-build generated route tree retains TanStack Start's registration footer.
  - Supplemental `bun run check` is **not green**: pre-existing formatting in `AGENTS.md`, `opencode.jsonc`, `TASK.md`, generated `src/routeTree.gen.ts`, plus regenerated Drizzle metadata/local ignored SDD brief. Baseline formatting failures confirmed from `git show HEAD:<path>`; unrelated instruction/config files were not reformatted. This command is not TASK-0.1's four-command Gate.
  - API references verified against installed package types and official docs, accessed 2026-12-25: [T3 Env](https://env.t3.gg/docs/core), [TanStack server routes](https://tanstack.com/start/latest/docs/framework/react/guide/server-routes), [Playwright configuration](https://playwright.dev/docs/test-configuration), [pgvector Docker](https://github.com/pgvector/pgvector#docker). Minimal hero structure reference: [Cronitor](https://cronitor.io/); existing project tokens retained.

### [x] TASK-0.2 — Workspace schema, pgvector extension, signup provisioning

- **Depends:** 0.1 · **Spec:** AGENTS.md §6
- **Files:** Create `src/db/schema/workspace.ts`, `src/lib/workspaces.ts`, `src/db/schema/__test__/workspace.test.ts`; modify `src/db/schema/index.ts`, `relations.ts`, `src/lib/auth/index.ts`; create migration `drizzle/0001_*.sql` containing `CREATE EXTENSION IF NOT EXISTS vector;` (verify permissions) and `workspaces`.
- **Deliverable:** `workspaces(id, ownerUserId unique FK, name, createdAt)`; `getOrCreateWorkspace(userId)` called via better-auth signup hook (verify current hooks API) so every user has exactly one personal workspace; cross-workspace helpers resolve `workspaceId` from session.
- **Steps:** [x] failing integration test (signup creates workspace, helper idempotent, extension exists) → [x] FAIL → [x] implement + migration → [x] PASS → [x] commit `feat(db): workspace isolation and pgvector extension`
- **Gate:** `SELECT extname FROM pg_extension WHERE extname='vector'` returns a row; signup hook tested.
- **Evidence (2026-12-25, `feat/p0-foundation`):**
  - Workspace schema: application `crypto.randomUUID()` id, unique owner FK with cascade, `Personal` default, `timestamptz`; inferred workspace/session types and DB-only race-safe helper. Better Auth's real user-create after hook awaits provisioning.
  - Worker TDD: guard/helper import failures observed first; behavioral signup RED after schema/service implementation was `expected [] to have a length of 1` (1 failed / 6 passed), then real signup integration GREEN 7/7 after hook wiring. Eight concurrent get-or-create calls resolve one workspace; two users resolve distinct workspaces; null session performs no write.
  - Review found failure-path test-harness cleanup gaps. Added regression tests first (5 failures), then fixed env restoration, best-effort pool/lock cleanup preserving original setup errors, exception-safe test teardown, and exact requested/connected test-DB name matching. Harness-unit mocks are isolated; signup/schema tests still use real Postgres.
  - Mentor post-fix verification: `bun run lint` exit 0; `bun run typecheck` exit 0; full `bun run test` against a newly created dedicated `mcp_kb_gate_test` DB exit 0, **10 files / 59 tests passed**; `bun run build` exit 0; `git diff --check` exit 0.
  - Inspected `0001_aromatic_raider.sql`: `CREATE EXTENSION IF NOT EXISTS vector;` first, then workspace DDL/FK only; `0000` SQL unchanged. Guarded `bun run db:migrate` applied successfully to the project-created development DB only.
  - Actual SQL returned `vector | 1.0.0`; workspace introspection confirmed uuid ids, timezone-aware timestamp, owner UNIQUE and cascade FK. Fresh gate DB migration hash matches the final SQL file bytes. The earlier local development application predates a newline-only SQL formatting change; schema is identical, no published/baseline migration was rewritten.
  - Independent review and scoped re-review: SPEC solid, QUALITY solid; both cleanup findings addressed, no required changes left.
  - Existing `dotenv` now loads local test env quietly without overriding CI variables. Destructive resets require an explicit PostgreSQL `TEST_DATABASE_URL`, `_test` suffix, and matching actual database; no fallback or silently skipped integration suite.
  - API sources accessed 2026-12-25: [Better Auth database hooks](https://github.com/better-auth/better-auth/blob/v1.7.15/docs/content/docs/concepts/database.mdx) (closest documented 1.7.15; installed 1.7.16 types/source and actual signup cross-checked), [Drizzle conflict handling](https://orm.drizzle.team/docs/insert#on-conflict-do-nothing), [Postgres timestamp types](https://orm.drizzle.team/docs/column-types/pg#timestamp), [Drizzle migrations](https://orm.drizzle.team/docs/migrations).

### [x] TASK-0.3 — App shell and authenticated navigation

- **Depends:** 0.2 · **Spec:** AGENTS.md §10
- **Files:** Modify `src/routes/_authenicated/route.tsx` (nav shell: Sources, Chat, MCP Keys, user/logout), `src/routes/index.tsx` (landing pitch + sign in link). Create `src/features/shell/__test__/nav.test.tsx`.
- **Deliverable:** responsive shell with active nav links, empty content outlet; no workspace switcher/team UI.
- **Steps:** [x] failing nav test → [x] FAIL → [x] implement → [x] `bun run lint && bun run test && bun run typecheck` PASS → [x] commit `feat(ui): app shell and navigation`
- **Gate:** nav renders links correctly for signed-in user; context-mocked test passes.
- **Evidence (2026-12-25, `feat/p0-foundation`):**
  - Worker observed nav RED (missing component) and six shell test files RED before implementation. Added mirrored context-mocked nav/frame/placeholder/index tests, context logout tests and guard tests; shell suite GREEN 6 files / 31 tests.
  - Mentor post-review independent Gate: `bun run lint` exit 0; `bun run test` exit 0, **16 files / 90 tests passed** (includes real-Postgres workspace suite); `bun run typecheck` exit 0. Additional `bun run build` exit 0; `git diff --check` exit 0.
  - Restored `_authenicated` layout with real `/sources`, `/chat`, `/keys` placeholder children before generation, avoiding the childless-layout conflict. They contain only truthful purpose/not-available-yet copy, no feature CRUD or fake metrics. Public `/` keeps its anonymous pitch and redirects signed-in users to `/sources`, so existing auth forms work unchanged.
  - Shell context owns URL-derived active navigation, the local mobile disclosure and logout pending/error state. Actual auth-client signOut checks rejected and resolved-error responses; cache clears only on success, followed by replace navigation to `/login`. BeforeLoad returns only the displayed user fields after server session verification.
  - Production Chromium smoke via temporary `/tmp/opencode/mcp-kb-shell-smoke.mjs`: anonymous direct requests to all three protected routes redirect with no fixture identity in public HTML; actual registration → Sources; all three nav links/active states; mobile menu, Tab/Enter navigation and auto-close; logout → login; SPA history Back and direct protected re-entry → login; actual login and authenticated `/` → Sources; zero page errors. No cookies or generated passwords saved. Only fictional local smoke accounts created.
  - Desktop 1440×900 and phone 390×844 screenshots inspected (menu open/closed); horizontal overflow assertions passed. Screenshots stay under `/tmp/opencode/mcp-kb-shell-*.png`, not product/README screenshots. Native browser BFCache restoration is **not** covered by Playwright; only SPA history Back was verified.
  - Independent review: SPEC solid, QUALITY solid. Corrected mandatory handler declaration order and received clean scoped re-review. Post-build generated route tree retains Start's `Register` footer; no hand edits.
  - Mentor `bunx @21st-dev/cli check ... --json`: 11 changed UI files, 0 errors/warnings/suggestions; post-style context recheck 0 findings. Worker initially used npx from a skill example, contrary to Bun-only policy; recorded the process correction and independently reran via bunx. No package/lock/dependency changes.
  - Structural reference: [Dashboard Sidebar — Arun J Dass](https://21st.dev/@arunjdass/components/dashboard-sidebar); only sidebar/content/account-footer relationship adapted. Existing tokens/font retained; no workspace switcher, theme changes or new assets.
  - Docs verified 2026-12-25 through local Intent guides, installed package types and official sources: [TanStack authenticated routes](https://tanstack.com/router/latest/docs/framework/react/guide/authenticated-routes), [redirect](https://tanstack.com/router/latest/docs/framework/react/api/router/redirectFunction), [Better Auth sign out](https://better-auth.com/docs/authentication/email-password#sign-out), [Playwright authentication](https://playwright.dev/docs/auth).

---

## Phase 1 — Sources, extraction, workers, providers

### [x] TASK-1.1 — Sources, chunks, ingestion_jobs schema + vector index

- **Depends:** 0.2 · **Spec:** AGENTS.md §6
- **Files:** Create `src/db/schema/source.ts`, `chunk.ts`, `ingestion-job.ts`; modify `src/db/schema/index.ts`, `relations.ts`; generate migration.
- **Deliverable:** `sources` (incl. `fileBytes bytea` null, `rawText`, `status`, `chunkCount`, `embeddingProvider/Model`, `error`), `chunks` (`embedding vector(1536)` NOT NULL, ordinal unique per source), `ingestion_jobs` (attempts, maxAttempts, runAt, lockedAt, lastError, partial unique index one active job/source); HNSW index `USING hnsw (embedding vector_cosine_ops)`; indexes per §6.
- **Steps:** [x] failing schema/index test → [x] FAIL → [x] implement + migration → [x] `bun run db:generate && bun run db:migrate && bun run test` PASS → [x] commit `feat(db): sources, chunks, vector index and ingestion jobs`
- **Gate:** migration applies on `pgvector/pgvector:pg16`; vector column and HNSW index exist.
- **Evidence (2026-12-25, `feat/p0-foundation`):**
  - TDD RED on real Postgres against the guarded test harness: 3 new schema files failed (17 failed / 7 existing workspace tests passed) for missing `sources`, `chunks`, `ingestion_jobs`, enums/indexes. After implementation, schema tests GREEN **4 files / 24 tests**.
  - Independent Gate on fresh dedicated `mcp_kb_11_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run test` exit 0, **19 files / 107 tests passed**; `bun run build` exit 0; `git diff --check` exit 0. No dependency changes.
  - `drizzle/0002_dizzy_captain_marvel.sql` generated forward-only and applies cleanly through 0000→0002 on Postgres 16.16 + pgvector 1.0.0. Prior migrations unchanged. Fresh DB stored 0002 SHA-256 matches final SQL bytes.
  - Actual catalog introspection on both fresh test and dedicated development `mcp_kb`: `embedding vector(1536) NOT NULL`; `chunks_embedding_hnsw_idx ... USING hnsw (embedding vector_cosine_ops)`; `ingestion_jobs_active_source_unique ... (source_id) WHERE (status = ANY (ARRAY['queued'::job_status, 'running'::job_status]))`; `(workspace_id, created_at DESC NULLS LAST)` and other composite/unique indexes/FKs/enums verified.
  - Real-Postgres behavior tests cover defaults/enums/invalid kinds and statuses, application UUIDs, bytea `Buffer` round trip, FK cascade from sources/workspaces, chunk dimension/null/ordinal uniqueness, and one active job per source while done/failed are permitted. `created_at DESC NULLS LAST` is equivalent for the NOT NULL column.
  - Guarded dev migration command ran after target check (`127.0.0.1:55435/mcp_kb` only); dedicated DB schema confirmed. No existing/unrelated DB migrated.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional helper deduplication/fixture case deferred; no blocker. Existing repo-wide Prettier debt outside touched files remains documented at TASK-0.1.
  - Docs/APIs verified 2026-12-25: installed `drizzle-orm 0.45.4` built-in `vector` and `customType` (`bytea` Buffer) types; [Drizzle indexes/constraints](https://orm.drizzle.team/docs/indexes-constraints), [custom types](https://orm.drizzle.team/docs/custom-types), [pgvector HNSW docs](https://github.com/pgvector/pgvector#hnsw) (vector HNSW max 2000 dims).

### [~] TASK-1.2 — Pure ingestion helpers: chunker, SSRF guard, extractors (P0 slice done; P2 deferred)

- **Depends:** 1.1 · **Spec:** AGENTS.md §5, §7
- **Files:** Create `src/lib/ingest/chunk.ts`, `src/lib/http/guard.ts`, `src/lib/ingest/extract.ts`, `seed/fixtures/*.pdf|*.html|*.md` (small test fixtures), `src/lib/ingest/__test__/*.test.ts`, `src/lib/http/__test__/guard.test.ts`.
- **Deliverable:** `chunkText(normalized: string): Chunk[]` (≤1200 chars, 200-char overlap, forward progress, <20 non-whitespace chars → error); `assertPublicUrl` / `fetchPublicUrl` (http/https only, no credentials, DNS A/AAAA block private/loopback/link-local/CGNAT/reserved incl. IPv4-mapped IPv6, max 5 redirects re-checked, 10s timeout, 2MB cap, `ALLOW_PRIVATE_URLS` dev bypass); `extractUpload(bytes, filename, mime)` for PDF selectable text (empty → `PDF has no extractable text`), MD, TXT; `extractHtmlToText` (strip script/style/noscript, title extraction). Allowed deps only: verified PDF parser + minimal HTML extractor.
- **Steps (P0 slice complete; P2 pending):** [x] failing unit tests (chunker + MD/TXT; SSRF/PDF/HTML deferred) → [x] FAIL → [x] implement P0 helpers → [x] PASS → [x] commit P0 slice `feat(ingest): chunker and markdown/text upload extraction`
- **P2 remaining (not done):** PDF parser (`PDF has no extractable text`), HTML/title extraction + URL fetching validation, SSRF guard (`src/lib/http/guard.ts`) and fixtures/tests; full Gate and original full commit `feat(ingest): chunker, SSRF guard and extractors` remain pending.
- **Gate:** every blocked IP class asserted; no real network in tests (mock DNS/fetch). _(P2, deferred)_
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED before implementation: missing chunk/extract modules, 2 failed files/no tests; final scoped GREEN **30 tests** (chunk 20, extract 10), all pure, no mocks/network/DB.
  - Mentor independent Gate: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run test` exit 0, **21 files / 137 tests passed**; `bun run build` exit 0; `git diff --check` exit 0. No dependency/config/schema/migration changes.
  - `normalizeText`: NFKC, CRLF/CR → LF, 3+ newlines → one blank line, no trim, idempotent. `chunkText`: rejects <20 non-whitespace Unicode code points with exact `Source has no extractable text`; blocks trimmed, accumulated ≤1200, subsequent chunks prepend up to 200 chars of prior chunk within budget; prefers newline/sentence cuts then hard slices; Unicode surrogate boundaries protected; ordinals 0-based, `charCount === content.length`, deterministic, forward progress (5000-char case = 5 chunks).
  - `extractUpload`: only case-insensitive `.md`/`.txt`, base MIME allowlist `""`, `text/plain`, `text/markdown`, `text/x-markdown` after stripping `;` params; strict UTF-8 via `TextDecoder`; errors `Unsupported upload file type` / `Uploaded file is not valid UTF-8 text`; returns raw decoded text (normalization separate).
  - Optional hardening found in review was applied test-first (RED 4 failed / 26 passed → GREEN 30/30): parameterized MIME types accepted, code-point threshold counting, surrogate-safe cuts/overlap. Independent review and scoped re-review: SPEC solid, QUALITY solid, no required findings.
  - **Deferred to P2:** PDF extraction, HTML/URL extraction, SSRF guard/tests/fixtures. TASK-1.2 is not marked complete (`[~]`); no P2 requirement claimed done.
  - Uses standard runtime `TextDecoder` only; verified by strict-UTF-8 tests, no new libraries, fixtures for PDF/HTML, or SSRF code added.

### [~] TASK-1.3 — Providers, retrieval, citation parser (P0 mock slice done; P2 OpenAI-compatible deferred)

- **Depends:** 1.1 · **Spec:** AGENTS.md §8
- **Files:** Create `src/lib/ai/types.ts`, `mock-embeddings.ts`, `openai-embeddings.ts`, `mock-chat.ts`, `openai-chat.ts`, `retrieval.ts`, `citations.ts`, `src/lib/ai/__test__/*.test.ts`.
- **Deliverable:** `EmbeddingProvider`/`ChatProvider` interfaces + factory returning configured identity; deterministic mock embeddings (1536-dim unit bag-of-words tokens+bigrams, FNV-1a); mock chat extractive answer `"Based on the sources: [1] ... [2] ..."` with valid markers; OpenAI-compatible clients with batch 64 embeddings, 1536 validation, retries on 429/5xx, chat 30s timeout; `retrieveChunks` SQL helper (workspace + ready + embedding identity + optional sourceId + topK + cosine `<=>` + similarity); `parseCitations` strips invalid markers and maps `[n]` to retrieved chunks with 240-char snippets.
- **Steps (P0 slice complete; P2 pending):** [x] failing tests (mock vectors/similarity, mock chat markers, retrieval workspace/identity isolation, citation sanitization) → [x] FAIL → [x] implement mock providers/factory/retrieval/citations → [x] PASS → [x] commit P0 slice `feat(ai): mock providers, scoped retrieval and citations`
- **P2 remaining (not done):** OpenAI-compatible embeddings/chat HTTP clients (batch 64, 1536 validation, mocked fetch success/errors/missing usage, 30s timeout, retries on 429/5xx), their mocked-HTTP tests, and original full task commit `feat(ai): providers, retrieval and citations`. TASK-1.3 remains `[~]`.
- **Gate:** retrieval SQL excludes other workspaces and mismatched embedding identity (integration test with real pgvector).
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: 4 new test files failed on missing modules before implementation (citations, mock-chat, mock-embeddings, retrieval). Final scoped GREEN: 5 files / 43 tests (mock-embeddings, mock-chat, citations, retrieval integration, providers) after optional hardening; all pure tests or guarded real Postgres, no network/mocked DB.
  - Mentor independent Gate: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0. `bun run test` exit 0 initially on fresh guarded `mcp_kb_13_test` (**25 files / 171 tests**) and after optional hardening on another fresh guarded `mcp_kb_13b_test` (**26 files / 180 tests passed**). No deps/config/schema/migrations changes.
  - Mock embeddings: 1536 finite unit vectors, deterministic FNV-1a32 over UTF-8 token/bigram hashes (`/[\p{L}\p{N}]+/gu`, NFKC lowercase), frequency accumulation, zero-token index0=1; shared-word similarity > unrelated. Mock chat: first 3 single-line `[n] title — snippet` contexts from last user message, sequential markers, ignores history/system answer, exact no-context fallback, ceil(chars/4) token estimates, no network.
  - Retrieval real-Postgres tests: both `chunks.workspaceId` and `sources.workspaceId` filters (including an inconsistent-FK stray chunk), `status='ready'`, provider/model identity mismatch/null exclusion, optional `sourceId` cross-workspace cannot bypass, cosine ordering/numeric similarity, default topK6/bounds1..10 exact RangeError, empty `[]`, injected provider errors propagate, invalid vector rejected. Uses documented Drizzle `0.45.4` `cosineDistance` (`<=>`) against pgvector HNSW index.
  - `parseCitations`: valid 1..n only, invalid `[0]`/beyond removed, citations first-occurrence dedupe/order, ≤240-char snippets, nullable sourceUrl, repeated literal-space collapse/trim preserving newlines.
  - Provider factory: P0 mock configured identity returns mock singletons; factory reads `EMBEDDING_PROVIDER`/`CHAT_PROVIDER` directly from server `process.env` (unset/empty default mock), openai-compatible throws explicit not-implemented Error pending P2, invalid values throw validation Error. Contract tests use `vi.stubEnv` with full restore. No fake network or hidden fallback.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional hardening test-first applied and re-reviewed: contradictory filter fixture, provider factory env contract tests, single-line context regex hardening, bigram delimiter comment.
  - **Deferred to P2:** OpenAI-compatible embedding/chat clients (`openai-embeddings.ts`, `openai-chat.ts`), batch/HTTP retry/timeout/missing usage parsing and mocked-fetch tests. TASK-1.3 not marked complete (`[~]`); no P2 requirement claimed.
  - APIs verified 2026-12-25: installed `drizzle-orm 0.45.4` main export `cosineDistance` (`<=>`) and official Context7 docs `https://orm.drizzle.team/docs/guides/vector-similarity-search`, `https://orm.drizzle.team/docs/pg/extensions`; standard `TextEncoder`/`AbortSignal` APIs only, no new dependencies.

### [~] TASK-1.4 — Ingestion pipeline and Postgres job worker (P0 paste/worker slice done; P2 retries/upload/URL deferred)

- **Depends:** 1.3 · **Spec:** AGENTS.md §7
- **Files:** Create `src/lib/ingest/pipeline.ts`, `worker.ts`, `src/lib/worker/plugin.ts` (wire Nitro/TanStack Start startup per current docs; export `startIngestionWorker`/`runIngestionOnce`), `src/lib/ingest/__test__/pipeline.test.ts`, `worker.test.ts`.
- **Deliverable:** claim with `FOR UPDATE SKIP LOCKED`, stale reclaim (>2min), pipeline extract → chunk → embed in batches → transactional replace chunks + `status='ready'` + `fileBytes=null` + `chunkCount` + job `done`; failure retry up to `INGEST_MAX_ATTEMPTS` with `INGEST_RETRY_BASE_MS * 4^(attempts-1)`, `fileBytes` kept on failure; `ingestSourceSync(sourceId)` shared helper for seed; startup hook single instance in prod, disabled in tests unless called.
- **Steps (P0 slice complete; P2 pending):** [x] failing integration tests (paste happy path, concurrency, batch64, failure bytes retained, plugin startup) → [x] FAIL → [x] implement paste pipeline/worker/plugin + Vite registration → [x] PASS → [x] commit P0 slice `feat(ingest): ingestion pipeline, worker and Nitro startup`
- **P2 remaining (not done):** upload/URL/PDF extraction, retry/backoff up to maxAttempts (`INGEST_RETRY_BASE_MS * 4^(attempts-1)`), stale reclaim >2min, insert-if-none retry path, full upload/URL happy-path tests and original full commit `feat(ingest): pipeline and durable worker`. TASK-1.4 remains `[~]`; P0 failure is terminal source/job failed with bytes kept.
- **Gate:** job claim concurrency-safe; retries do not require re-upload; `fileBytes` null after ready.
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: three suites failed on missing pipeline/worker/plugin modules (9 tests skipped, 3 failed). Final scoped GREEN: **4 files / 13 tests**; full suite **30 files / 193 tests**.
  - Mentor independent Gate on fresh guarded `mcp_kb_14_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run test` exit 0 (**30 files / 193 tests passed**); `bun run build` exit 0; `git diff --check` exit 0. No dependency/schema/migration changes; only `vite.config.ts` registration outside new source/tests.
  - Worker claim runs in a transaction using installed Drizzle `.for("update",{skipLocked:true})`; manual pool-client `FOR UPDATE` lock of oldest queued job proved `runIngestionOnce()` skips it and processes the next job without blocking, then processes oldest after rollback. Concurrent calls processed one job once; empty queue returns false.
  - Paste happy path: source `processing → ready`, normalized rawText, chunks replaced transactionally (old chunks removed on re-ingest), batch-64 embedding with 1536-finite validation (65-chunk recording provider saw batch sizes `[64,1]`), `fileBytes` cleared only on ready, chunk count/embedding identity/readyAt/error updated; job done with attempts1/lockedAt null. Failure path: short text exact `Source has no extractable text`, source/job failed with error truncated≤1000, no partial chunks, `fileBytes` retained; provider failures/vector count/dimension/non-finite validation fail visibly. `ingestSourceSync` works directly without a job and preserves queued jobs.
  - Nitro startup: `definePlugin` registers `startIngestionWorker` on boot when not Vitest/test, with `close` hook stop; Vite `nitro({plugins:[absolute plugin path]})` wired. Built `.output/server/index.mjs` contains worker/worker plugin and close hook code.
  - Mentor production smoke on dedicated newly migrated `mcp_kb_worker_smoke`: inserted one pending paste source + queued job, started built `.output` with `HOST=127.0.0.1 PORT=4301 INGEST_POLL_MS=100 NODE_ENV=production`; `/healthz` 200, Nitro plugin worker processed the job with no manual worker call → source ready, **1 chunk (128 chars)**, normalized rawText, provider/model `mock`/`mock-hash-v1`, error null, job done attempts1/lockedAt null. Smoke script stopped its server child and closed pool; no existing/other DB touched.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional low notes deferred to P2/final review: clamp huge `INGEST_POLL_MS` to timer max, log swallowed loop errors, sparse-vector index validation, test rollback in finally; worker missing-source defensive branch untested due FK cascade.
  - **Deferred to P2:** retries/backoff/maxAttempts, stale reclaim, upload/URL/PDF/SSRF extraction, retry API/UI, seed. TASK-1.4 is not marked complete (`[~]`); no P2 requirement claimed.
  - Docs verified 2026-12-25: Nitro official `https://nitro.build/docs/plugins`, `https://nitro.build/config/features` and installed Nitro `3.0.261103-rc` types (`definePlugin`, `NitroRuntimeHooks.close`, `NitroConfig.plugins`); installed Drizzle `0.45.4` `LockConfig`/`.for("update",{skipLocked:true})`.

### [~] TASK-1.5 — Sources oRPC procedures (P0 paste/list/get/delete done; P2 upload/URL/retry deferred)

- **Depends:** 1.4 · **Spec:** AGENTS.md §6, §10
- **Files:** Create `src/orpc/router/source.ts`, `src/orpc/router/__test__/source.test.ts`; register router.
- **Deliverable:** `source.list({page,limit,status?,kind?,q?})` (`ListResponse<T>`), `get({id})` (metadata, chunks preview, rawText preview 5000 chars), `createPaste`, `createUpload` (size ≤10MB/type `.pdf,.md,.txt`, store `fileBytes` + job, no inline parse), `createUrl` (validation + job), `retry({id})` (failed only; resets job), `delete({id})` (cascade); all workspace-scoped with 404 isolation.
- **Steps (P0 slice complete; P2 pending):** [x] failing integration tests (real auth sessions, create/list/get/delete, isolation, cascade, validation) → [x] FAIL → [x] implement scoped paste procedures + router registration → [x] PASS → [x] commit P0 slice `feat(sources): paste source procedures`
- **P2 remaining (not done):** `createUpload` (10 MB `.pdf/.md/.txt`, store `fileBytes`+job, no inline parse), `createUrl` (validation+job), `retry({id})` failed-only reset, full 413/422 error code flows, source UI/routes. Original full commit `feat(sources): procedures and upload bytes storage` remains pending; TASK-1.5 stays `[~]`.
- **Gate:** upload mutation never parses bytes inline; isolation tested. _(Isolation tested in P0; upload part P2)_
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: all **13** integration tests failed against empty router (`client.source` undefined) after real signups; final scoped GREEN **13/13** real Better-Auth-session + real-Postgres oRPC tests.
  - Operations: `protectedProcedure` real session via cookies from `auth.api.signUpEmail({asResponse:true})`; workspace resolved with `getOrCreateWorkspace(context.user.id)`. `createPaste` trims title 1..200, text 1..1,000,000, stores rawText + UTF-8 byteSize and inserts pending source + queued job in one transaction (forced job-insert-failure rollback verified with temporary PL/pgSQL trigger cleaned in finally). `list` returns metadata-only `ListResponse` newest first with stable id tie-break, page≥1/limit1..100 defaults1/10, status/kind filters, escaped title-only case-insensitive q, workspace-scoped totals/pagination. `get` returns metadata + rawTextPreview ≤5000/null + rawTextTruncated + ordinal-ordered chunk metadata without embeddings/workspaceId/sourceId; 5000/5001/null boundaries tested. `delete` cascades chunks and jobs for ready/queued sources, missing/cross-workspace returns `ORPCError("NOT_FOUND")` not forbidden; metadata never includes fileBytes/rawText/workspaceId. Invalid auth/inputs rejected (`UNAUTHORIZED`/`BAD_REQUEST`), invalid cookies/session protected.
  - Mentor Gate first run on fresh `mcp_kb_15_test` exposed test-infra timeout: 2 existing DB suites timed out in `beforeAll` waiting on existing session advisory lock; **not a source procedure failure**. Worker set `fileParallelism: false` in `vitest.config.ts` with rationale so shared guarded `_test` DB suites run serially without lock wait; advisory lock/guards retained.
  - Final independent Gate on another fresh guarded `mcp_kb_15b_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **31 files / 206 tests passed** in 74.81s serialized; no isolation failures.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional low notes deferred to final review: add explicit `%`/`_`/`\` literal LIKE test, defensive trigger cleanup if process killed, close db client if later dynamic import fails.
  - APIs verified 2026-12-25: installed `@orpc/server 1.16.1` types/runtime (`call`, `createRouterClient`, `ORPCError.code`), Context7 oRPC official docs (`https://orpc.dev/docs`), better-auth `1.7.16` signup response cookies, Zod 4 `z.uuid`. No network in tests, no deps/schema/env changes.
  - **Deferred to P2:** createUpload/createUrl/retry/upload bytes and full 413/422 flows, UI/chat/MCP/seed. TASK-1.5 not marked complete (`[~]`).

### [~] TASK-1.6 — Sources UI (P0 paste/list/detail done; Upload/URL tabs, polling, retry deferred P2)

- **Depends:** 1.5, 0.3 · **Spec:** AGENTS.md §10
- **Files:** Create `src/routes/_authenicated/sources/index.tsx`, `sources/$sourceId.tsx`, `src/features/source/` (context/components/modals/`__test__/`).
- **Deliverable:** table/cards with status + kind badges and URL filters (`page/status/kind/q`, 500ms debounce), Add source modal with Upload/Paste/URL tabs, 2s polling while any source pending/processing, failed error + Retry, detail page (metadata, chunks list, text preview), delete confirm.
- **Steps (P0 slice complete; P2 pending):** [x] failing context-mocked component tests (filter/debounce, add paste modal, table states, detail, delete) → [x] FAIL → [x] implement routes/context/components/modals + generated detail route → [x] `bun run lint && bun run test && bun run typecheck` PASS → [x] commit P0 slice `feat(ui): sources list, paste dialog and detail`
- **P2 remaining (not done):** Upload/URL modal tabs backed by createUpload/createUrl, 2s polling while pending/processing, failed-source Retry button/API, full UI states. TASK-1.6 remains `[~]`; original full commit `feat(ui): sources management` pending P2.
- **Gate:** context-mocked tests cover loading/empty/error/loaded + interactions.
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: 12 feature test files failed on missing modules before implementation. First GREEN run fixed fake-timer/Testing Library bridge and one fixture href; final scoped feature tests **13 files / 66 tests passed** (pure search/format + context-mocked components/modals). All components/modals consume context hooks; no feature component calls queries/mutations directly.
  - Routes are thin: list validates shared Zod `page/status/kind/q` search, loader prefetch via queryClient+orpc queryOptions, shared `toSourceListInput`; detail `$sourceId.tsx` loader prefetches get and passes param. `routeTree.gen.ts` regenerated with `bun run generate-routes`; Start registration footer retained; no manual edits.
  - List UI: Sources header/empty/loading/error/retry. URL filters status/kind selects render friendly labels ("All statuses"/"All kinds", Ready/Paste), immediate update resets page; 500ms debounced title search; table badges/bytes/date/error truncation, title/View links, accessible Delete labels; responsive overflow wrapper hides secondary columns at phone width; pagination bounds/totals. Filter state fix: nullable draft follows URL q; table Reset clears draft+timer; browser Back/Forward updates input. Delete last item on page>1 steps back; out-of-range page guard offers previous/first navigation. Delete also removes detail queries so Back cannot show stale deleted source.
  - Add-source dialog: Paste-only (no fake Upload/URL tabs), RHF+zodResolver title trim1..200/text1..1,000,000, inline validation on blur/submit, pending disables fields/Cancel and blocks Escape/backdrop close, failure keeps fields/modal, success context toast/close/invalidate list. Delete confirm warns chunks/queued job removed permanently, pending disabled; success resets action/selection/invalidate. Detail shows metadata/status/error, 5,000-char preview with truncation/null notes, chunks ordinal/content/charCount without embeddings, unavailable/retry state for 404/error.
  - `bunx shadcn@latest add dialog textarea` added only two vendored primitives; CLI attempt to overwrite button.tsx restored; no package.json/bun.lock changes. 21st check: initial 16 files 1 focus-outline error in dialog fixed; final 16 UI files **0 errors/warnings/suggestions**, filter recheck 0.
  - Independent review (`ses_d510c516dffeJMTJOZ2SZDey9W`) found 2 medium UX/state defects + 1 cache defect; all fixed test-first (RED 3 files/8 tests → GREEN): filter reset/Back-Forward, delete-last-page guard/cache detail removal; optional View aria added. Scoped re-review confirmed all addressed; select-label fix re-reviewed addressed.
  - Final parent Gate on fresh `mcp_kb_16c_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **44 files / 272 tests passed** (133.20s serial; existing `fileParallelism:false` config).
  - Production browser smoke on fresh `mcp_kb_ui_smoke3`: registered via UI → Sources empty; empty dialog validation errors; add Paste "Refund Policy" >20 chars; actual Nitro worker processed to Ready (observed after manual reload; no polling in P0); debounced search showed empty filtered state; table Reset cleared input+URL; detail showed preview and Chunk 0; back; 390×844 no horizontal overflow; delete confirm removed source/chunks/job (DB counts 0); zero page errors. Screenshots inspected at `/tmp/opencode/mcp-kb-sources-{desktop,detail,mobile}.png`. Smoke uses own DB; no unrelated data touched.
  - References/checks: 21st Origin UI Table / AVARA invite modal structural only (no code fetched/copied), existing neutral tokens/Geist retained; ui-ux-pro-max guidance for responsive tables/empty states/inline validation. No new fonts/colors/deps/schema/env.
  - **Deferred to P2:** Upload/URL tabs + procedures, 2s polling, failed-source Retry, full UI states, e2e specs/docs. TASK-1.6 is not marked complete (`[~]`); no P2 requirement claimed.

---

## Phase 2 — Cited chat

### [x] TASK-2.1 — Conversations and messages schema

- **Depends:** 0.2, 1.1 · **Spec:** AGENTS.md §6
- **Files:** Create `src/db/schema/conversation.ts`, `message.ts`; modify `src/db/schema/index.ts`, `relations.ts`; generate migration.
- **Deliverable:** `conversations`, `messages` (role enum, `citations` jsonb, `retrievedChunkIds` jsonb, provider/model, token counts), indexes per §6.
- **Steps:** [x] failing schema test → [x] FAIL → [x] implement + migration → [x] PASS → [x] commit `feat(db): conversations and messages`
- **Gate:** migration applies; cascade delete conversation → messages verified.
- **Evidence (2026-12-25, `feat/p0-foundation`):**
  - TDD RED on real guarded Postgres: 11/11 tests failed (missing `conversations`/`messages`, enum, indexes before schema); final GREEN 11/11 schema tests.
  - Actual schema: conversations UUID app default, workspace FK cascade, non-null title no default, timestamptz createdAt/updatedAt default now, index `(workspace_id, updated_at DESC NULLS LAST)`; messages `message_role` enum user/assistant, app UUID, cascade FKs to conversations and workspaces, content not null, `citations` jsonb default `'[]'::jsonb` typed MessageCitation[], `retrieved_chunk_ids` jsonb default `'[]'::jsonb` string[], nullable provider/model/input_tokens/output_tokens, timestamptz createdAt default now, index `(conversation_id, created_at)`. Relations/barrel export both modules.
  - Forward migration `drizzle/0003_fresh_sumo.sql` generated; prior migrations `0000`–`0002` untouched. `bun run db:generate` re-run reports no drift.
  - Real-Postgres tests verify column catalog/defaults/nullability/types, enum labels/rejection, UUIDs/timestamps, jsonb array defaults/round-trips/nullable metadata, FK rejection/cascade conversation→messages and workspace→both, exact index DDL.
  - Mentor independent Gate on fresh `mcp_kb_21_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **45 files / 283 tests passed**. Migration applied 0000→0003 from scratch.
  - Guarded `bun run db:migrate` applied 0003 only to dedicated project dev DB `mcp_kb`; SQL introspection confirmed both indexes and `'[]'::jsonb` defaults. No other DB touched.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional note: schema-local `MessageCitation` shape is structurally identical to AI `Citation`, kept local to avoid schema→AI cycle; optional leaf type extraction deferred.
  - APIs verified against installed Drizzle ORM 0.45.4 jsonb/enum declarations and generated PostgreSQL SQL; no new deps/config/env changes.

### [~] TASK-2.2 — Chat oRPC procedures and non-streaming answer pipeline (P0 cited happy path done; P2 history/error cases deferred)

- **Depends:** 2.1, 1.3 · **Spec:** AGENTS.md §8
- **Files:** Create `src/orpc/router/chat.ts`, `src/lib/ai/chat-service.ts`, `src/orpc/router/__test__/chat.test.ts`.
- **Deliverable:** `conversation.list/create/delete`, `message.send({conversationId?, content})` → retrieves top 6 chunks (6000-char context cap), builds system prompt + last 6 messages, calls chat provider, parses/strips citations, persists user+assistant atomically, sets conversation title from first question (≤60 chars); no ready chunks → fixed message with empty citations and no provider call; provider/embedding failure → transaction rollback + error; workspace isolation 404.
- **Steps (P0 slice complete; P2 pending):** [x] failing pure+integration tests → [x] FAIL → [x] implement chat-service/router/registration + mock-chat system fallback → [x] PASS → [x] commit P0 slice `feat(chat): conversation CRUD and cited message pipeline`
- **P2 remaining (not done):** last-6 conversation history window passed to provider and exhaustive history tests; explicit `embedding_failed`/provider error mapping + injectable failure rollback tests; OpenAI-compatible chat client. TASK-2.2 remains `[~]`; original full commit `feat(chat): cited answer pipeline and procedures` pending P2.
- **Gate:** no partial messages persisted on failure; citations resolve to real chunks.
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: missing chat-service import, 2 new mock-chat system-fallback tests failed, 10 chat integration tests failed (unregistered routers). Final scoped GREEN **3 files / 30 tests** (8 pure chat-service, 12 mock-chat, 10 real auth+Postgres chat integration).
  - `conversation.list/create/delete` protected/scoped: list only own workspace metadata ordered updatedAt desc/id desc; create optional title default "New chat"; delete cascade messages; missing/cross workspace NOT_FOUND. `message.send` content trimmed 1..4000, optional uuid conversationId; cross/missing conversation checked before retrieval -> NOT_FOUND; real auth/pg tests.
  - `chat-service` exact base system prompt; `[n] source title — snippet` em-dash context lines normalized to one line with sequence; stop before total context >6000; `system = base + "\n\n" + contextBlock`, current user message question only. Mock chat user-context preference preserved; added system-context fallback so context is not duplicated in user message. `parseCitations` against included chunks only; `retrievedChunkIds` = included ids.
  - Happy path: real paste source + worker ready -> retrieval top6 -> mock chat cited answer -> single transaction creates/updates conversation, sets title from first question trim/collapse/≤60 (including existing empty conversation), inserts user message with empty arrays/null provider + assistant with parsed citations/retrieved ids/provider+model/tokens; subsequent message preserves title, touches updatedAt, returns `{conversation,userMessage,assistantMessage}`. Provider/embedding work occurs before transaction so failures write nothing (P2 explicit mapping/tests deferred).
  - Safety no-ready-sources path: retrieval [] skips chat provider, persists user + fixed exact `"I couldn't find any ready sources for this question yet. Add a source or wait for ingestion to finish."`, citations/retrievedChunkIds [], provider/model/tokens null.
  - Mentor independent Gate on fresh `mcp_kb_22_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **47 files / 303 tests passed** (148.42s serial). No deps/schema/migration/env/UI/seed changes.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional low notes deferred: assistant createdAt fixed +1ms wall-clock helper for concurrent sends; buildContextBlock computed twice; conversation existence/first check outside transaction for concurrent sends (P2).
  - **Deferred to P2:** last-6 history window/tests, explicit provider/embedding error mapping and failure injection rollback tests, OpenAI chat client, concurrent-send hardening, UI/seed/MCP. TASK-2.2 not marked complete (`[~]`); no P2 requirement claimed.

### [~] TASK-2.3 — Chat UI with citation cards (P0 thread/markdown/citations/composer done; P2 sidebar delete/deeper errors deferred)

- **Depends:** 2.2, 0.3 · **Spec:** AGENTS.md §10
- **Files:** Create `src/routes/_authenicated/chat/index.tsx`, `chat/$conversationId.tsx`, `src/features/chat/` (context/components/`__test__/`); add `react-markdown` + `remark-gfm` (no raw HTML plugins).
- **Deliverable:** conversation sidebar + New chat + delete, thread with safe Markdown rendering and citation chips/cards linking to `/sources/$sourceId`, textarea (Enter submits, Shift+Enter newline, disabled while sending), error toast keeping question in input, navigation on first send.
- **Steps (P0 slice complete; P2 pending):** [x] failing component/backend-read tests → [x] FAIL → [x] add conversation.get + chat UI/context/routes + safe Markdown deps → [x] PASS → [x] commit P0 slice `feat(ui): cited chat thread and composer`
- **P2 remaining (not done):** conversation delete UI/confirm modal (backend delete already exists), deeper/degraded sidebar/thread error states, any polling; original full commit `feat(ui): cited chat` pending P2. TASK-2.3 remains `[~]`.
- **Gate:** no `dangerouslySetInnerHTML`; raw HTML in Markdown is not rendered.
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 slice only):**
  - Worker TDD RED: backend `conversation.get` tests 5 failed/9 passed before method; 8 chat feature test files failed missing modules. Final scoped GREEN backend **14/14**, chat feature **40/40**.
  - Necessary P0 interface gap resolved: added protected workspace-scoped `conversation.get({id})` returning conversation metadata + messages ordered createdAt asc/id asc, missing/cross workspace NOT_FOUND, real auth+Postgres tests (own/empty/cross/missing/auth/validation); added router registration test updates no schema migration.
  - Chat routes thin: `/chat` loader prefetch conversation.list; `/chat/$conversationId` loader prefetch list+get; route tree regenerated via `bun run generate-routes` and build restored Start footer (no manual edits). `ChatPage` wraps keyed `ChatContextProvider`; `ChatPageContent` renders responsive sidebar + main.
  - Context owns conversation list/detail queries and `message.send` mutation; first send from `/chat` seeds detail cache with returned conversation+user+assistant messages, invalidates list, navigates replace to `/chat/$conversationId`; existing conversation appends returned pair and invalidates list; errors toast + inline composer alert retaining question and Retry. Components consume only `useChatContext`; no direct query/mutation calls.
  - Sidebar shows New chat link, conversations loading/error retry/empty/link list with active `aria-current`. Thread handles welcome/loading/error retry/New chat/empty/loaded, user plain text, assistant safe Markdown (`react-markdown 10.1.0` + `remark-gfm 4.0.1`, `remarkPlugins={[remarkGfm]}`, `skipHtml`, no `rehype-raw`/`dangerouslySetInnerHTML`), citation cards (`[n]` marker, source title, snippet, link `/sources/$sourceId`, hidden when none). Composer labelled textarea max4000, Enter submits (IME guarded), Shift+Enter newline, blank/pending disabled, Sending... state, draft cleared only success, inline error + Retry.
  - Dependency change only `react-markdown@10.1.0` + `remark-gfm@4.0.1` in package.json (lock additions only, zero removals). Context7 react-markdown docs verified 2026-12-25.
  - Mentor independent Gate on fresh `mcp_kb_23_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **55 files / 347 tests passed** (173.25s serial). Parent `bunx @21st-dev/cli check` 9 changed UI files: 0 findings.
  - Production browser smoke on fresh `mcp_kb_chat_ui_smoke`: registered + added source via UI + real worker ready; `/chat` welcome; Enter send navigated to `/chat/<id>` and displayed mock answer with `[1]` citation card (Refund Policy title/snippet); citation link opened `/sources/<id>`; Back + reload persisted cited thread; New chat works; Shift+Enter inserted newline without submitting; sidebar history active `aria-current`; 390×844 mobile no horizontal overflow; DB conversations=1/messages=2/cited assistant=1; zero page errors. Screenshots inspected `/tmp/opencode/mcp-kb-chat-{desktop,new,mobile}.png`.
  - Independent review: SPEC solid, QUALITY solid, no required findings. Optional low notes deferred: cancel detail refetch before setQueryData to avoid stale overwrite during concurrent refetch; preserve cached data on background refetch error; citation fallback numbering duplicate guard if stored markers/citations mismatch.
  - **Deferred to P2:** conversation delete UI/confirm, deeper degraded error states, other P2 requirements; TASK-2.3 not marked complete (`[~]`).

---

## Phase 3 — API keys and MCP server

### [x] TASK-3.1 — API keys schema, crypto, CRUD procedures

- **Depends:** 0.2 · **Spec:** AGENTS.md §6, §10
- **Files:** Create `src/db/schema/api-key.ts`, `src/lib/api-keys/keys.ts`, `src/orpc/router/key.ts`, `src/lib/api-keys/__test__/keys.test.ts`, `src/orpc/router/__test__/key.test.ts`; migrate.
- **Deliverable:** `api_keys` (`mkb_` + 32 random bytes base64url, prefix 12, SHA-256 hash, `lastUsedAt`, `revokedAt`), `key.list/create/revoke` (≤20 active, plaintext returned once), `verifyMcpApiKey(key): workspaceId|null` updating `lastUsedAt`; workspace isolation.
- **Steps:** [x] failing unit + integration tests (hash/prefix, once-only plaintext, max 20, revoke, lastUsedAt) → [x] FAIL → [x] implement → [x] PASS → [x] commit `feat(keys): scoped MCP API keys`
- **Gate:** revoked/invalid key returns 401-ready null; only hash+prefix stored.
- **Evidence (2026-12-26, `feat/p0-foundation`):**
  - TDD RED: both new suites failed (missing `../keys`, missing `@/lib/api-keys/keys`); GREEN **2 files / 12 tests** (`src/lib/api-keys/__test__/keys.test.ts` 4 unit, `src/orpc/router/__test__/key.test.ts` 8 real Auth+Postgres integration).
  - Schema/migration `0004_fair_scrambler.sql`: `api_keys` id uuid app default, workspace_id FK cascade, name, key_prefix, key_hash unique, created_at/last_used_at/revoked_at timestamptz; index `(workspace_id, created_at DESC NULLS LAST)`. Applied to dev `mcp_kb`; `\d api_keys` verified.
  - Crypto `mkb_` + `randomBytes(32).toString("base64url")` = 47 chars; prefix first 12; SHA-256 hex; format regex; timing-safe compare on hash; `verifyMcpApiKey` returns active workspaceId and atomically updates `lastUsedAt` where revoked_at is null, returns null for malformed/unknown/hashed/revoked keys.
  - `key.create` trims 1..80 name, locks workspace row + counts active in transaction, rejects 21st active with `BAD_REQUEST` message containing `20`, returns plaintext once; DB row stores only keyHash/keyPrefix (asserted plaintext absent from row). `key.list` returns metadata only (no key/keyHash) newest-first, own workspace only, includes revoked. `key.revoke` idempotent, sets revokedAt, `NOT_FOUND` cross-workspace/missing; all require auth.
  - Gate on fresh `mcp_kb_31_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **58 files / 363 tests passed** (190.18s serial). Added dependency `@modelcontextprotocol/sdk@1.32.3` (installed for TASK-3.2, verified via npm registry/Context7).

### [x] TASK-3.2 — MCP Streamable HTTP server with 3 tools

- **Depends:** 3.1, 1.3 · **Spec:** AGENTS.md §9
- **Files:** Create `src/routes/mcp.ts` (server route per current TanStack Start docs), `src/lib/mcp/tools.ts`, `src/lib/mcp/auth.ts`, `src/lib/mcp/__test__/tools.test.ts`, `e2e` or integration tests for HTTP transport.
- **Deliverable:** official `@modelcontextprotocol/sdk` Streamable HTTP at `/mcp` (stateless per request or documented session map), bearer key auth (401 `invalid_api_key` before transport), exactly 3 tools with Zod schemas returning JSON text content: `search_docs({query,topK?,sourceId?})`, `get_source({sourceId})` (40,000-char cap + `truncated`), `list_sources({})`; workspace isolation; `lastUsedAt` updates; request body ≤256 KB.
- **Steps:** [x] failing auth + tool tests (initialize/listTools/callTool, 401, isolation, truncation, error results) → [x] FAIL → [x] implement → [x] PASS → [x] commit `feat(mcp): Streamable HTTP tools and key auth`
- **Gate:** real MCP client handshake verified manually and noted in README (name exact client tested).
- **Evidence (2026-12-26, `feat/p0-foundation`):**
  - TDD RED: 3 new suites failed (missing auth/tools/http modules); GREEN **3 files / 16 tests** (`auth.test.ts` 2 pure token parsing, `tools.test.ts` 9 real-Postgres SDK in-memory client, `http.test.ts` 5 real-Postgres HTTP handler + official `StreamableHTTPClientTransport` over custom fetch). Covers 401 missing/invalid/revoked/bad header before transport, lastUsedAt, GET 405 stateless / DELETE 200, 413 >256KB, handshake, tools exactly 3, workspace isolation with identical text, truncation 40,000 boundary (false at 40,000 / true at 40,001), source filter/topK/no-ready message/embedding error, input validation, unknown tool, missing list_sources args.
  - Installed `@modelcontextprotocol/sdk@1.32.3` (npm registry + Context7 docs verified 2026-12-26): `McpServer.registerTool` with Zod raw shapes; `WebStandardStreamableHTTPServerTransport` `sessionIdGenerator: undefined` (stateless, fresh server+transport per request), `enableJsonResponse: true`, `maxRequestBodySize: 262144`. Route `src/routes/mcp.ts` handles GET/POST/DELETE/PUT/PATCH; GET/PUT/PATCH return 405 JSON `{error:"method_not_allowed"}`; auth via Bearer + `verifyMcpApiKey` (hash timing-safe, updates lastUsedAt) returns 401 `{error:"invalid_api_key"}` before transport. Tools: `search_docs` default topK 5 max 10, `get_source` cap 40,000, `list_sources` updatedAt desc; JSON text content only (no structuredContent).
  - Gate on fresh `mcp_kb_32_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **61 files / 379 tests passed** (202.19s serial). Route tree regenerated (`src/routeTree.gen.ts`).
  - Production-build network smoke (`/tmp/opencode/mcp-kb-mcp-smoke.mjs`, real `bun run start` on `:4322` against fresh `mcp_kb_32_smoke`): `/healthz` 200; created key over HTTP `/api/rpc/key/create`; no-auth/bad-auth 401; GET 405; oversize 413; official SDK 1.32.3 `Client` + `StreamableHTTPClientTransport` handshake server `mcp-knowledge-base@1.0.0`, listTools exactly 3, `search_docs` 3 results top Refund Policy similarity 0.197 includes "30 days", `get_source` 1566 chars ready, `list_sources` 4 docs, `key.list` lastUsedAt set without plaintext/hash; revoked key → 401. README updated with MCP config and exact tested client.
  - Live post-deploy verification (2026-12-26, deploy `fa7d693`, `https://mcp-kb.filixer.uk`): official SDK 1.32.3 client with seeded `Demo MCP key` → health 200, no-auth/invalid-auth 401, >256KB 413, handshake server `mcp-knowledge-base@1.0.0`, tools exactly `search_docs/get_source/list_sources`, `search_docs` top Refund Policy similarity 0.197 includes "30 days", `get_source` ready 1566 chars, `list_sources` 4 docs. **MCP Inspector CLI 2.20.0** (`bunx @modelcontextprotocol/inspector@2.20.0 --cli https://mcp-kb.filixer.uk/mcp --transport http --header "Authorization: Bearer <redacted>"`) live verified: initialize reported protocolVersion `2025-11-25` serverInfo `mcp-knowledge-base@1.0.0`; `tools/list` exact 3 tools with required query/sourceId/[]; `tools/call search_docs` returned live refund chunk/source. Exact client names recorded in README.

### [x] TASK-3.3 — API keys UI + MCP config snippet

- **Depends:** 3.1, 0.3 · **Spec:** AGENTS.md §10
- **Files:** Create `src/routes/_authenicated/keys/index.tsx`, `src/features/key/` (context/components/modals/`__test__/`).
- **Deliverable:** keys list (name, prefix, created, lastUsed, revoked), create modal → one-time key reveal modal with copy + MCP client config JSON using window origin and key, revoke confirm, copy-config button with `<api-key>` placeholder for existing keys.
- **Steps:** [x] failing component tests → [x] FAIL → [x] implement → [x] PASS → [x] commit `feat(ui): MCP keys and client config`
- **Gate:** full key shown only once; config snippet uses `/mcp` + `Authorization: Bearer`.
- **Evidence (2026-12-26, `feat/p0-foundation`):**
  - TDD RED: all 8 new feature suites failed on missing modules; GREEN **8 files / 44 tests** (`format.test.ts`, `header.test.tsx`, `table.test.tsx`, `create-key.test.tsx`, `created-key.test.tsx`, `revoke-key.test.tsx`, `context.test.tsx`, `index.test.tsx`).
  - Thin route prefetches `key.list`. Context owns list query, create/revoke mutations + createdKey state: create success stores returned plaintext once, closes create modal, invalidates `key.list`, toasts; revoke success closes modal, invalidates list; `dismissCreatedKey` clears createdKey and resets mutation data. Table states loading/error retry/empty/loaded; shows name, 12-char prefix only (with ellipsis), created, last used (Never), Active/Revoked badge; active rows have Copy config (copies origin + `/mcp` + `Bearer <api-key>` placeholder) and Revoke; revoked rows have no actions. Create modal validates trimmed name 1..80; created-key modal shows full key, one-time warning, origin-based config with key embedded, Copy key / Copy config / Done; close/Escape calls dismiss so plaintext disappears. Revoke confirm warns 401 + cannot be undone, disables/blocks close while pending.
  - Gate on fresh `mcp_kb_33_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **69 files / 423 tests passed** (235.83s serial).
  - Production browser smoke (`/tmp/opencode/mcp-kb-keys-ui-smoke.mjs`, fresh `mcp_kb_33_smoke`, real `bun run start` on `:4323`): demo login → `/keys` empty; create validation "Name is required"; reveal modal shows 47-char `mkb_` key + config JSON with origin `/mcp` + Bearer key; Copy key / Copy config verified via clipboard; Done closes; list shows prefix/Active/Never and full key absent from body; active Copy config clipboard contains `<api-key>` placeholder and not plaintext; reload never shows plaintext; revoke modal Cancel keeps Active; confirm revokes → Revoked badge and no copy/revoke buttons; 390×844 no page overflow; screenshots `/tmp/opencode/mcp-kb-keys-{reveal,desktop,mobile}.png`; zero page errors.

---

## Phase 4 — Seed, e2e, deploy, README

### [~] TASK-4.1 — Seed demo workspace, 8 docs, key, cited conversation (P0 4-doc seed + P1 demo MCP key done; remaining 4 docs deferred P2)

- **Depends:** 3.3, 2.3 · **Spec:** AGENTS.md §11
- **Files:** Create `src/db/seed.ts`, `seed/docs/*.md` (8 fictional Acme Cloud handbook docs: Plans & Pricing, Refund Policy 30 days, SLA, API rate limits 120 req/min, Support hours, Data retention, Onboarding, Security/2FA), `src/db/__test__/seed.test.ts`.
- **Deliverable:** idempotent seed using `ingestSourceSync` for all 8 docs with current provider config; prints generated demo MCP key once; one demo conversation "Refund window" with user + assistant answer containing citations mapped to the refund chunk (no external LLM call in seed).
- **Steps (P0 slice + P1 demo key complete; P2 pending):** [x] failing idempotency/citation/CLI-import tests → [x] FAIL → [x] implement reduced 4-doc seed + CLI guard + tests → [x] `bun run db:seed && bun run db:seed && bun run test` PASS → [x] commit P0 slice `feat(seed): demo handbook corpus and cited conversation` · [x] P1: failing demo-key tests → [x] implement one-time "Demo MCP key" seed + tests → [x] PASS → [x] commit `feat(seed): demo MCP key printed once`
- **P2 remaining (not done):** 4 more handbook docs (Support Hours, Data Retention, Onboarding, Security/2FA), full 8-source Gate, original full commit `feat(seed): handbook corpus and cited demo` pending. TASK-4.1 stays `[~]`; no P2 requirement claimed.
- **Gate:** 8 sources ready with chunks >0 and 1536-dim vectors; seeded citations resolve to refund chunk; second seed no duplicates. _(P0+P1 verified 4 docs + Demo MCP key; 8-source Gate P2)_
- **Evidence (2026-12-25, `feat/p0-foundation`, P0 reduced seed only):**
  - Worker TDD RED: seed test failed importing missing `@/db/seed` (suite fail, 4 skipped); final GREEN **4/4 integration tests** (real guarded Postgres + Better Auth + real ingestSourceSync; fetch spy enforces no external network). Docs word counts: refund-policy 251, plans-pricing 255, sla 238, rate-limits 231 words (all 150–500, distinct facts: 30-day refund, plan pricing, 99.9% SLA, 120 req/min).
  - `seedDatabase()` exported; CLI main guard avoids auto-run on import. Real demo signup via `auth.api.signUpEmail` (env `SEED_DEMO_EMAIL`/`PASSWORD`), emailVerified true, personal workspace via getOrCreateWorkspace. Per-resource idempotence: 4 docs stored as paste sources rawText file/UTF8 byteSize, ingested via real `ingestSourceSync` to ready + mock/`mock-hash-v1`; ready source with chunks skipped; non-ready/partial source re-ingested; conversation "Refund window" deterministic user exact question + assistant `"Based on the sources: [1] ..."` with citation/retrievedChunkIds resolving to real refund chunk (first chunk includes 30 days), provider mock/`mock-extractive-v1`, timestamps +1ms; no network/LLM call. Test proves demo password signInEmail returns 200 and import doesn't auto-run; second seed leaves all counts/IDs unchanged; failed-source recovery tested.
  - Mentor independent Gate on fresh guarded `mcp_kb_41_test`: `bun run lint` exit 0; `bun run typecheck` exit 0; `bun run build` exit 0; `git diff --check` exit 0; `bun run test` exit 0, **56 files / 351 tests passed** (179.23s serial).
  - Actual CLI on dedicated dev DB `mcp_kb` (target checked): ran `bun run db:seed` twice successfully, both printed seeded email/workspace/conversation only (no password). After second run: total users3/workspaces3 (two prior pre-existing users + demo), demo workspace sources=4 all ready each 2 chunks (8 chunks), demo conversation=1, messages=2, assistant citation_count=1, embedding identity mock/mock-hash-v1; no duplicates. Demo workspace id `37f66089-1fd0-4d18-99f7-8d186b7ed8c8`.
  - Independent review: SPEC solid, QUALITY solid, no required changes. Optional low edge notes deferred: if existing conversation has exactly one message skip logic could miss seeded pair; ready source skip trusts chunkCount without chunk-exists check; symlink CLI guard no realpath; stale citation if refund source re-ingested separately.
  - **Deferred to P2:** 4 additional docs, full 8-doc Gate. TASK-4.1 remains `[~]`.
  - **P1 demo MCP key (2026-12-26, `feat/p0-foundation`):** `ensureDemoMcpKey` creates one `Demo MCP key` after docs/conversation using `generateApiKey()`; stores only `key_prefix` + `key_hash` (SHA-256), never plaintext. TDD RED: 4 seed tests failed (`mcpKey` undefined / counts mismatch) → GREEN **5/5 seed tests**; new test asserts key pattern, one api_keys row with matching prefix/hash, plaintext absent from row, second seed returns `mcpKey: null` and leaves same row/id/hash, `verifyMcpApiKey` resolves workspace + sets lastUsedAt, no network fetch. Full Gate on fresh `mcp_kb_41b_test`: lint/typecheck/build exit 0; `bun run test` **69 files / 424 tests passed** (236.91s serial). Dev DB CLI twice (`mcp_kb` target checked, output captured only to redacted check then deleted): run1 printed 2 lines with exactly one `mkb_...` key (`Demo MCP key (shown once, store it now): mkb_<redacted>`); run2 printed 0 keys and `Demo MCP key already exists; its plaintext is not stored and is not shown again.`; DB row `Demo MCP key|mkb_c15D-NFA|64|last_used_null=t|revoked_null=t`.

### [ ] TASK-4.2 — Playwright e2e for the 3 critical flows

- **Depends:** 4.1 · **Spec:** AGENTS.md §12, §13
- **Files:** Create `e2e/ingest-chat.spec.ts`, `e2e/source-lifecycle.spec.ts`, `e2e/keys.spec.ts`; extend `playwright.config.ts`.
- **Deliverable:** (1) login → paste source → becomes ready → chat asks → answer + citation visible; (2) source detail → chunks → delete source (and verify retrieval excludes it); (3) keys → create key shows MCP config snippet once → revoke. Runtime env uses mock providers, migration + seed per run.
- **Steps:** [ ] write e2e specs → [ ] `bun run build && bun run test:e2e` (FAIL until fixed) → [ ] fix → [ ] PASS → [ ] commit `test(e2e): ingestion, cited chat and key management`
- **Gate:** all 3 specs pass against production build.
- **Evidence:** <!-- paste real outputs -->

### [~] TASK-4.3 — Deployment artifacts, README, LICENSE, final gate (P0 deploy + minimal README done; full README/e2e/measured numbers P2)

- **Depends:** 4.2 · **Spec:** AGENTS.md §14, §15
- **Files:** Create `Dockerfile`, `README.md`, `LICENSE` (MIT); complete `.env.example`; set GitHub description/topics when remote exists.
- **Deliverable:** Dockerfile for `.output/server/index.mjs`; Coolify notes requiring `pgvector/pgvector:pg16` Postgres resource, migrations on release, provider env choice before first seed, single-replica worker note; README with pitch, live URL, demo login (and which provider/model live runs), screenshots (chat with citations + sources), architecture diagram, MCP client config for Claude/Cursor/OpenCode, local setup with pgvector Docker image, env table, test commands, **measured numbers only**, design decisions/non-goals, provider-switching and SSRF/prompt-injection notes.
- **Steps (P0 deploy done; full gate/e2e/README P2):** [x] Dockerfile + `.dockerignore` + minimal README + Coolify deploy → [x] live health + demo browser smoke → [x] commit `chore(deploy): Dockerfile and minimal README`, `fix(deploy): install curl for container healthcheck` and README live URL; remaining full README/architecture diagram/screenshots/MCP client config/measured numbers/`test:e2e` pending P1/P2.
- **Gate:** overall gate still pending P1/P2. P0 live slice verified: Coolify app `mcp-kb.filixer.uk` on `pgvector/pgvector:pg16` DB, `/healthz` 200 `{"ok":true}`, demo login shows 4 ready sources and cited “Refund window” conversation. Live provider/model: `mock` / `mock-hash-v1` + `mock-extractive-v1`.
- **Evidence (2026-12-26, live P0 slice):**
  - Coolify: project `MCP Knowledge Base` (`0adcurajfudsldjdnpy4houc`), env production (`sea856mfkwrie3v4nxshn5zo`), database `mcp-kb-db` (`nk1joqlmheihrksg2m6hrv59`, image `pgvector/pgvector:pg16`, healthy), app `mcp-knowledge-base` (`z0ylthyrjc6xwepx7jzftabv`, Dockerfile build pack, domain `https://mcp-kb.filixer.uk`, healthcheck `/healthz` on port 3000, status `running:healthy`). Env set in Coolify (values not recorded): `DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL=https://mcp-kb.filixer.uk`, `PORT=3000`, `EMBEDDING_PROVIDER=mock`, `CHAT_PROVIDER=mock`, `ALLOW_PRIVATE_URLS=false`, `INGEST_*`, `URL_FETCH_TIMEOUT_MS`, `SEED_DEMO_*`.
  - Initial build failed healthcheck because slim image lacked `curl`/`wget`; fixed in `b3f53ea` (`apt-get install curl`). Also repaired DB role password mismatch via `ALTER ROLE mkb` (not recorded). Final deployment `iv1b2pbqgnj5ar6r1w7kfrq6` finished healthy 2026-12-25T22:22:23Z.
  - Live checks 2026-12-26: `GET https://mcp-kb.filixer.uk/healthz` → HTTP 200 `{"ok":true}`; `POST /api/auth/sign-in/email` demo → 200 with `__Secure-better-auth.session_token`; Playwright browser smoke (`/tmp/opencode/mcp-kb-live-smoke.mjs`) logged in via `/login`, saw 4 ready sources (`Refund Policy`, `Plans & Pricing`, `SLA`, `Rate Limits`), opened “Refund window” conversation and verified answer `"Based on the sources: ..."` containing 30-day refund text with citation card linking to Refund Policy; screenshot `/tmp/opencode/mcp-kb-live-sources.png` and `/tmp/opencode/mcp-kb-live-chat.png`; no page errors. Coolify DB queried directly: 4 sources ready, chunk_count 2 each; demo user `demo@mcp-kb.local`; conversation `Refund window`.
  - README live URL set to `https://mcp-kb.filixer.uk`; README explicitly states live runs mock providers (`mock-hash-v1`, `mock-extractive-v1`).
  - P1 live deploy (2026-12-26, commit `fa7d693`, Coolify deployment `o2ofq4wriadwvyuw5y8xbmuh` finished healthy): migrations 0000–0004 applied on prod DB, seed created one `Demo MCP key` printed once in deploy logs (plaintext redacted in evidence), live `/healthz` 200, `/keys` UI verified via Playwright (seeded key Active; create temp key reveal/clipboard/one-time close/reload/placeholder copy config/revoke; temp key row cleaned up; captured `/tmp/opencode/mcp-kb-live-keys-*.png`), live seeded demo login still shows 4 ready sources + cited Refund window conversation, live `/mcp` verified with official SDK client + MCP Inspector CLI 2.20.0 (see TASK-3.2 evidence); prod `api_keys` has one active Demo MCP key with last_used_at set. README updated with seeded demo key note + exact tested client names.
  - **Deferred to P1/P2:** full README (screenshots/architecture/env table/measured numbers/design notes), `test:e2e`, full gate incl. `bun run test:e2e`, LICENSE check, 4 additional seed docs; TASK-4.3 remains `[~]`.
