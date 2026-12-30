# AGENTS.md — Engineering Handbook for AI Agents Working on Glim

> **Scope**: Applies to the entire `Glim` repository. Keep this file accurate, concise, and 100% open-source safe (no secrets, no internal company names/domains, no machine-local absolute paths).

## 1. Repository Identity & Architecture

**Glim (拾灵)** is an Apache-2.0 self-hosted team visual memory & controlled visual taxonomy platform.

- **Runtime**: Node.js 24 LTS (`>=24.0.0`), TypeScript 5.9 (strict), `pnpm@11.22.0`, Turborepo v2.
- **Package scope**: `@glim/*`. All workspace packages are ESM (`"type": "module"`) with `.js` relative import extensions (`moduleResolution: "NodeNext"`).
- **4-Container Topology** (`deploy/docker-compose.yml`, 4 vCPU / 16 GB RAM target, **zero Redis**, **zero separate IAM**, **zero GPU required**):
  1. `nginx` (`nginx:1.27-alpine`) — Main origin (`APP_ORIGIN`, serving built `apps/web/dist` SPA + API/MCP proxy), optional isolated sandbox origin (`SANDBOX_ORIGIN` serving `apps/sandbox/dist/runner.html`), and authenticated media gateway (`X-Accel-Redirect`, `proxy_cache_lock`, header stripping).
  2. `api` (`deploy/Dockerfile.api`, non-root UID `10001`) — Hono 5 modular monolith: REST API (ingest, annotations, taxonomy, bilingual search, SSE, prompts, collections, citations, admin/AI settings), Better Auth (`emailAndPassword` + `@better-auth/mcp`), Remote MCP (`/mcp`, `@modelcontextprotocol/server` v2 with all 10 MVP tools), atomic upload routes, and media gateway auth. **Sole runtime enforcement point for authorization and audit.**
  3. `worker` (`deploy/Dockerfile.worker`, non-root UID `10001`, `read_only: true`, `cap_drop: [ALL]`, isolated `/tmp`) — `pg-boss` v12 consumer (`media-basic`, `media-enhance`, `ai-tag`) running `execa` -> `ffmpeg`/`ffprobe` (`-protocol_whitelist file`, locked demuxer), `sharp` v0.35, ThumbHash, 64-bit pHash, `scdet` adaptive shot detection, short-GOP clip previews, OWASP SSRF-pinned URL fetching, and optional VLM 9-frame grid tagging gated by the 4-checkpoint confidential redline.
  4. `postgres` (`postgres:17-alpine`) — 30 tables, 26 enums, full-text + `pg_trgm` search, native `bit(64)` pHash, `pg-boss` v12 job queue, and Better Auth tables.

## 2. Workspace Package Graph & Key Exports

```text
packages/contracts (@glim/contracts)   ← Frozen Zod v4.6.7 DTOs, enums, errors, policy/MCP/prompt/audit contracts
        │
        ├──► packages/db      (@glim/db)      ← Drizzle PG17 schema (30 tables, 26 enums), migrations + .down.sql rollback
        ├──► packages/storage (@glim/storage) ← StorageDriver (local | s3 | aliyun-oss), key builders, shared pg-boss media/AI queues
        ├──► packages/skill   (@glim/skill)   ← Official Glim Agent Skill (SKILL.md + references/mcp-tools.md)
        │
        ▼
packages/core      (@glim/core)        ← Single source of truth: policy (+ PG17 SQL filters), audit, ingest, taxonomy, search, prompts, collections
        │
        ├──► packages/ai   (@glim/ai)      ← Optional Vercel AI SDK v7 engine, AES-256-GCM key storage, 4-checkpoint confidential redline
        ├──► apps/api      (@glim/api)     ← Hono REST + Better Auth + 10-tool Remote MCP + Admin/AI + Upload/Media + bootstrap:admin CLI
        ├──► apps/worker   (@glim/worker)  ← pg-boss v12 consumer + FFmpeg/sharp two-stage pipeline + SSRF fetcher + optional AI tagger
        ├──► apps/sandbox  (@glim/sandbox) ← Self-contained single-file dist/runner.html (zero CDN, Sucrase whitelist, MessageChannel)
        └──► apps/web      (@glim/web)     ← React 19 + Vite 7.3.6 + Tailwind v4 + Base UI + Paraglide v2 + CodeMirror 6 (lazy) + 0Hz PlaybackCoordinator
```

### Important Integration Entrypoints
- **API composition (`apps/api/src/app.ts` & `apps/api/src/routes/index.ts`)**: `createApp({ db, config, registerRoutes })` registers DB-backed readiness `GET /healthz`, auth + 10-tool `/mcp` + authenticated `GET /api/v1/oauth/clients/:clientId` metadata lookup + sanitized JSON error logging (`apps/api/src/logger.ts`) + CSRF `Origin` checks + `Cache-Control: no-store`. `apps/api/src/server.ts` passes `shutdownSignal` so active SSE streams abort cleanly on `SIGTERM`/`SIGINT`. `apiRoutes(services)` wires uploads, media, ingest, annotations, taxonomy, bilingual search, SSE events, prompts, collections, citations, and admin/settings routes.
- **Worker lifecycle (`apps/worker/src/{main,maintenance,logger}.ts`)**: Emits sanitized JSON logs, writes a DB-verified heartbeat to `/tmp/glim-worker.health` for Compose healthchecks, and runs periodic background maintenance GC (abandoned `tmp-uploads/*` cleanup, >24h `domain_events` pruning, and expired session/token/invite/reset cleanup without touching `audit_logs` or `agent_grants`).
- **Actor resolution**: Always use `resolveWebActor(c, deps)` (`apps/api/src/auth/middleware.ts`) or `resolveMcpActor(req, db, config)` (`apps/api/src/mcp/auth.ts`). Never trust cached session/grant claims.
- **Transactional job enqueue (`@glim/storage`)**: Always enqueue `pg-boss` v12 jobs (`media-basic`, `media-enhance`, `ai-tag`) inside the same PostgreSQL transaction using `enqueueMediaJob` / `enqueueAiTagJob` with `fromDrizzle(tx, sql)`.
- **Remote MCP (`apps/api/src/mcp/tools/index.ts`)**: All 10 frozen MVP tools invoke `@glim/core` services directly in-process (zero HTTP token forwarding), validate against `MCP_TOOL_SCHEMAS`, enforce `MCP_TOOL_SCOPES`, and audit `MCP_TOOL_CALL` on both success and denial.
- **Optional AI Engine (`@glim/ai` & `apps/worker/src/ai.ts`)**: Defaults to `DISABLED` (clean zero-AI mode, zero API key required). API keys are encrypted at rest with HKDF-SHA256 + AES-256-GCM bound via AAD to the canonical provider endpoint using a dedicated `MASTER_ENCRYPTION_KEY` (zero fallback to `AUTH_SECRET`, automatically cleared on endpoint changes, NEVER returned in read DTOs or logs). `CLOUD_API`, S3, and Aliyun OSS require HTTPS. Every AI job enforces the **4-checkpoint confidential redline** (`enqueue` -> `claim` -> `pre-egress FOR SHARE lock + DNS-pinned HTTPS socket` -> `pre-commit FOR UPDATE`), aborting and discarding mid-flight if an asset becomes `CONFIDENTIAL`, `ARCHIVED`, or embargoed.
- **Gallery cards** in Web search and Discover carry `motionCode: null` and a nullable SHA-256 `motionCodeHash`. Fetch code on demand from `GET /api/v1/assets/:id`. Preserve full results for asset detail, Inbox, contributions and MCP. Clear in-memory content on logout, revocation or identity change.
- **Library infinite scroll** retains compact pages in the active query and recycles cards in both directions. Keep the standard caption at 58 px and overscan at two rows (under 1,000 gallery elements at 3840×2160). Prefetch within four rows or below 1.5 viewport heights. Stop on continuation errors until manual retry. Only continuation requests use `GET /api/v1/search?includeTotal=0` to skip the count and return `totalCount: null`. The first page supplies the exact total.
- **Library updates** may defer a refetch only for a received `ASSET_CHANGED` with a known ID absent from every active Library page while on `/library` below 360 px. Mark the query stale, refresh other discovery data and offer refresh at the top. Never defer archives, loaded IDs, missing IDs or access changes.
- **Playback & sandbox coordination** uses `playbackCoordinator` and `MotionSandbox` in hover mode. Keep the static cover until `rendered`. Only `singleActiveSandbox` may start a gallery frame after 150 ms. Tear it down on leave. Detail modals MUST pair `enterDetailMutex(id)` with `exitDetailMutex(id)` and keep gallery frame count at zero while open.
- **i18n (`apps/web`)**: Core shell strings live in BOTH `apps/web/messages/zh-CN.json` and `apps/web/messages/en.json` (key parity enforced by tests; Paraglide compiles to `apps/web/src/i18n/paraglide/`); Wave 2 feature modules also use typed local bilingual `copy.ts` helpers keyed off `useLocale().locale`.

## 3. Non-Negotiable Security & Engineering Redlines

Every agent MUST obey these invariants without exception:

1. **Contract-First (`@glim/contracts` & `@glim/db`)**:
   - Change schemas in `@glim/contracts` and `@glim/db` before changing consumers.
   - Any DB schema change MUST include a matching Drizzle migration (`pnpm run db:generate` -> 0 drift), an explicit `.down.sql` rollback file, and pass `pnpm run db:rollback-check` on real PostgreSQL 17.
2. **Single Authorization & Audit Source (`@glim/core`)**:
   - NEVER re-implement permission logic ad-hoc in routes, MCP handlers, or workers. Always call `policyService` (`@glim/core/policy`) and permission-first SQL filters (`buildReadableAssetsWhere`, `buildMcpCatalogAssetsWhere`, `buildMcpInboxAssetsWhere`).
   - NEVER cache positive authorization decisions (`cookieCache: { enabled: false }`, no `LISTEN/NOTIFY` positive authz cache). Every API, MCP, and media request verifies current `users.status = 'ACTIVE'` and `agent_grants.revoked_at IS NULL` directly against primary PG17. Revocation MUST deny the very next request (0 pass-through).
   - Write all audit records through `auditService` (`@glim/core/audit`) inside the same DB transaction (`tx`) as the business mutation. Never log plaintext tokens, passwords, cookies, Authorization headers, API keys, or `/invite/*` / `/reset-password/*` URLs.
3. **0-SMTP Authentication & Better Auth MCP**:
   - Configure `emailAndPassword({ disableSignUp: true, minPasswordLength: 10 })` (no public self-signup).
   - Register ONLY `@better-auth/mcp` (`mcp()`); **NEVER** register `@better-auth/oauth-provider` simultaneously. Place `disabledPaths` at Better Auth root config (blocking public signup and anonymous DCR).
   - OAuth tokens are opaque, stored ONLY as SHA-256 hashes, bound to `agent_grants.id` + `issuer`, with `refreshTokenReuseInterval: 0` (replay revokes the grant) and fresh `grant_id` on every re-authorization.
   - Invite tokens (72h default, 30m bootstrap) and password reset tokens (30m default) are 256-bit CSPRNG, stored ONLY as hex SHA-256 (`token_hash`), consumed via atomic single-statement SQL `UPDATE ... WHERE used_at IS NULL AND revoked_at IS NULL AND expires_at > NOW() RETURNING *`.
   - Password resets atomically revoke all existing Web sessions for that user. Disabling a user atomically revokes all Web sessions, all `agent_grants`, and all OAuth access/refresh tokens in one transaction (re-enabling NEVER revives old grants).
   - First-admin cold start uses `pnpm --filter @glim/api bootstrap:admin --email <email> [--name <name>]` printing a single-use 30-minute link; NEVER hardcode default admin passwords.
4. **Storage, Atomic Uploads & Media Gateway**:
   - Treat the declared upload size as a ceiling. Verify the byte count against the GET length and any recorded local PUT length. Inspect the prefix, SHA-256 and ETag in that same GET. Require a source ETag match for cloud copies. A 412 rejects completion. Without an ETag, verify the immutable cloud copy's digest before creating the asset.
   - Uploads go strictly to isolated temp keys (`tmp-uploads/{sessionId}/{randomKey}`). On completion, re-verify actor & session ownership, inspect actual bytes + file magic bytes (`file-type`, strictly rejecting SVG/HTML/scripts/executables), copy server-side to immutable `assets/originals/{assetId}/{version}/{sha256}.{ext}`, then create asset + enqueue `pg-boss` job **in the same PostgreSQL transaction**.
   - All protected media reads go through `GET|HEAD /media/:assetId/:variant/:version` (`Range` + conditional `304` authenticated BEFORE cache hit).
   - Active non-confidential `TEAM_PUBLIC` derivatives: `Cache-Control: private, no-cache` + strong `ETag`, served via Nginx `X-Accel-Redirect` (`local-cache` / `upstream-cache` with `proxy_cache_lock`).
   - Confidential assets, personal drafts, embargoed project spaces, and all `original` files: `Cache-Control: private, no-store` and `proxy_cache off` (and bypass Nginx static `If-None-Match: *` quirk).
   - Strip client `Cookie` and `Authorization` before proxying upstream to storage; hide upstream `Set-Cookie`, `Cache-Control`, `ETag`, `Location`.
5. **Isolated Media Worker (`apps/worker`)**:
   - Use `execa` calling `ffmpeg`/`ffprobe` directly (**NEVER** use archived `fluent-ffmpeg`).
   - Enforce `-protocol_whitelist file`, explicit demuxer (`-f mov`/`matroska`), pixel/duration/frame caps, `-threads 2`, hard process-group `SIGKILL` timeouts, stripped `env`, and non-root execution. Never pass user-supplied URLs to `ffmpeg`/`ffprobe`.
   - Any external URL fetch MUST go through `fetchExternalUrl` (`apps/worker/src/ssrf.ts`), which checks DNS against all private/loopback/link-local/IPv6-mapped ranges, pins the socket to the validated IP (anti-DNS-rebinding), and re-validates every redirect hop.
   - Before writing worker results to DB, re-check `assets.status === 'ACTIVE' && assets.currentVersion === job.version`. Basic failures retain provenance and the original with `processState = 'FAILED'` for retry. Enhancement failures preserve `READY` and mark only the version manifest. Upload creation and basic publication each enqueue `ASSET_CHANGED` in their transaction.
   - Only the admin `SELF_HOSTED` connection test may use `AI_SELF_HOSTED_ALLOWED_HOSTS` to probe private hosts. Check all DNS answers, pin the socket, block IPv4-mapped IPv6 addresses, metadata and redirects, and never extend this exception to downloads or cloud AI.
6. **Cross-Site UI Motion Sandbox (`apps/sandbox` & `apps/web/src/components/sandbox`)**:
   - Enabled ONLY when `validateSandboxOrigin(appOrigin, sandboxOrigin)` approves a distinct site. **NEVER** fall back to same-host port swapping or same eTLD+1 subdomains. When unconfigured/unsafe, degrade gracefully via `<SandboxFallback />`.
   - `apps/sandbox` builds a single self-contained `dist/runner.html` with one SHA-256-pinned script and zero CDN URLs. Bundle whitelisted libraries locally, including only the Lucide exports in `apps/sandbox/src/icons.ts`. Keep the evaluator and preview dependencies out of the host bundle.
   - Only reviewed public demos may supply `apps/web/public/seed-posters/`. Match both asset code and source digest against `apps/web/src/features/library/seed-posters.json`. Keep private thumbnails behind the media gateway.
   - Embed strictly with `<iframe sandbox="allow-scripts" referrerpolicy="no-referrer" />` (never `allow-same-origin`, `allow-top-navigation`, `allow-popups`, `allow-forms`), dual-confirmed one-shot `MessageChannel` handshake with 256-bit nonce, fresh iframe realm per snippet change, parent application `Content-Security-Policy: frame-src <SANDBOX_ORIGIN>` outbound navigation containment, strict sandbox host routing (`/runner.html` & `/healthz` only), and strict runner anti-exfiltration CSP (`connect-src 'none'`, `worker-src 'none'`, `frame-src 'none'`, `object-src 'none'`, `form-action 'none'`, `base-uri 'none'`).
7. **Frontend Rendering Performance Iron Laws (`apps/web`)**:
   - Event-driven **0Hz idle `PlaybackCoordinator`**. Keep zero active `requestAnimationFrame` loops at rest. Scrolling cancels pending sandbox hovers and blocks new hover requests for 120 ms after the last scroll. Preserve the 150 ms single-active hover delay, detail modal mutex and `prefers-reduced-motion`.
   - Animate compositor properties (`transform`, `opacity`) only — never animate layout properties.
   - Cap simultaneous `backdrop-filter` layers at `<= 3` (sidebar/rail, sticky topbar, active modal/drawer); cards and license badges use translucent solid backgrounds + 1px borders.
   - Forbidden technologies: MinIO community edition, `fluent-ffmpeg`, Redis/Valkey, Kubernetes, browser `Web Speech API`, `immutable` caching for team media.

## 4. Essential Commands & Conventions

### Dual-`tsconfig` Clean-Checkout Convention
Every workspace package (`packages/*`, `apps/*`) MUST support `pnpm run clean && pnpm -r typecheck && pnpm -r build` on a clean checkout **before** any `dist/` exists:
- `package.json` `exports`: place `"@glim/source": "./src/..."` BEFORE `"types": "./dist/..."` and `"default": "./dist/..."`.
- `tsconfig.typecheck.json`: `"noEmit": true`, `"customConditions": ["@glim/source"]`, includes tests.
- `tsconfig.json`: emits `dist/` from `rootDir: "src"`, excludes `**/*.spec.ts` and `**/*.test.ts`.

### Verification Commands (Node 24 LTS)
```sh
pnpm run check:licenses                      # Apache-2.0 dependency license compliance gate (481 packages)
node --test scripts/check-licenses.test.mjs  # License scanner regression tests
pnpm run check:docs                          # Markdown link, anchor, root-script, MCP parity & OSS doc hygiene gate
node --test scripts/check-docs.test.mjs      # Documentation integrity scanner regression tests
pnpm run clean && pnpm -r typecheck && pnpm -r build
pnpm run db:generate                         # Must report 0 drift when schema is frozen
pnpm run db:migrate                          # Apply PG17 migrations against DATABASE_URL
pnpm run db:rollback-check                   # PG17 UP -> verify 30 tables / bit(64) / CHECKs -> DOWN -> UP
pnpm run db:seed                             # Seed 11 schema domains (6 active pack-aligned themes), 232 bilingual techniques, 262 relations, 264 interactive Motion Prompt demos (MIT) & 1 unpinned UI Components collection
node scripts/generate-seed-posters.mjs       # Regenerate after changing public demos and building @glim/sandbox
node scripts/generate-seed-posters.mjs --verify # Check all 264 WebPs and the source digest manifest
pnpm run test                                # Run all workspace tests (set DATABASE_URL for live PG17 tests)
pnpm run test:authz                          # Run 10,720-cell policy matrix + 420 PG17 SQL parity + audit tests
pnpm run test:security                       # Run 137 Wave 3 security red-team, zero-oracle & instant revocation tests
pnpm run test:ops                            # Run backup/restore/PITR/Webhook/Compose/Nginx ops tests
pnpm run bench:50k                           # Run 50k high-entropy PG17 search & Hamming <= 10 SLO benchmark
node apps/sandbox/scripts/check-browser.mjs  # Real Playwright Chromium cross-site sandbox & parent frame-src CSP test
pnpm --filter @glim/api bootstrap:admin --email admin@example.org --name Admin
pnpm --filter @glim/api register:mcp-client --client-id glim-codex --name "Codex CLI" --redirect-uri http://127.0.0.1:8765/callback
```

### Local Infrastructure (Docker Compose)
```sh
# Lightweight dev infra (PG17 + dual-origin Nginx using dev override):
cp -n deploy/.env.example deploy/.env
POSTGRES_PASSWORD=local docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml up -d --wait

# Full 4-container stack (PG17 + Nginx + non-root API + non-root Worker; explicit POSTGRES_PASSWORD required):
POSTGRES_PASSWORD="<strong-secret>" API_UPSTREAM=api:3000 AUTH_SECRET="<32+ char secret>" \
  docker compose -f deploy/docker-compose.yml --profile full up -d --build --wait
```
Default local origins: `http://glim.localhost:8080` and `http://glim-sandbox.localhost:8080`.

### Open-Source & License Policy
- License: **Apache-2.0**. Prefer `MIT`, `Apache-2.0`, `ISC`, `BSD-2-Clause`, `BSD-3-Clause`, `0BSD`, `CC0-1.0`.
- `scripts/check-licenses.mjs` scans `node_modules`, `packages/*`, and `apps/*`, strictly rejecting `GPL*`, `AGPL*`, `SSPL*`, `BUSL*`, and unreviewed `LGPL*`/`MPL*`/custom licenses.
- Approved SPDX exception: `Apache-2.0 WITH LLVM-exception` (`@bytecodealliance/*`, build-time Paraglide tooling).
- Reviewed package-scoped exceptions (in `scripts/check-licenses.mjs` and `NOTICE`):
  - `vite` pinned to `7.3.6` in `pnpm-workspace.yaml`.
  - `lightningcss` / `lightningcss-*` (`MPL-2.0`): build-time Tailwind CSS v4 dependency, not shipped in runtime bundles.
  - `@img/sharp-libvips-*` (`LGPL-3.0-or-later`): dynamically linked native libvips runtime for `sharp` (`Apache-2.0`) in `apps/worker`.
  - `gsap` (GSAP Standard "no charge" license): isolated preview library bundled inside `apps/sandbox/dist/runner.html` only.
- Never commit secrets, `.env` files, proprietary assets, or internal URLs. `gitleaks` scans full Git history in CI.

## 5. Wave Status & File Ownership Matrix

- **Wave 0 (Frozen, Commit `5162763`)**: OSS hygiene, monorepo, `@glim/contracts`, `@glim/db` (base 20 tables), `@glim/core` (`PolicyService`, `AuditService`), `tests/authz`. Gate G0 passed.
- **Wave 1 (Frozen, Commit `2306534`)**: Auth/OAuth + PG17 `0001_wave1_auth` (30 tables), 3-driver `@glim/storage` + Nginx media gateway + non-root `@glim/worker`, cross-site `@glim/sandbox`, Studio Gallery shell + 0Hz `PlaybackCoordinator`. Gate G1 passed.
- **Wave 2 (Frozen, Commit `4480a73`)**: Full 4-track business loop (Capture/Inbox/Annotations, Discover/Library/Search/SSE, Prompt Compiler/`.md`/Basket/Collections/Tombstones, MCP 10 Tools + Official Skill + Motion 3-Start + Optional AI + Admin). Gate G2 passed.
- **Wave 3 (Completed, Gate G3 Passed)**:
  - **Track 3A (Clean OSS Bilingual Seed Pack)**: `packages/db/seed/public/*` (7 domains, 86 bilingual techniques, 120 bidirectional confusable/related pairs, 58 runnable MIT/Apache React+Canvas `UI_MOTION/CODE` demos including the full `#01–#48` Motion Prompt catalog with verbatim MIT notice in `NOTICE`, and 21 procedural FFmpeg WebP/MP4 media demos with 192×108 filmstrips).
  - **Post-G3 Interactive OAuth 2.1 Consent & Studio Gallery Polish**: Added bilingual `/oauth/consent` SPA screen (`apps/web/src/routes/auth/OAuthConsentPage.tsx`, `oauth-consent.ts`), post-login OAuth continuation (`AuthPage.tsx`), authenticated client metadata endpoint (`GET /api/v1/oauth/clients/:clientId`), MCP `ToolAnnotations` (`readOnlyHint` / `destructiveHint` / `idempotentHint` / `openWorldHint`) + 60s-throttled `agent_grants.last_used_at` tracking, `register:mcp-client` CLI + Codex CLI quick-connect snippet, Studio Gallery polish, in-list motion previews, Detail Drawer stage/basket/toast fixes, and bidirectional taxonomy relation deduplication.
  - **Track 3B (Security Red-Team & Instant Revocation Suite)**: `tests/security/*` (137 live PG17 zero-leak, zero-oracle, fail-closed CSRF, instant revocation, SSRF, and AI boundary tests).
  - **Track 3C (50k High-Entropy, CDP & 4-vCPU Concurrency Benchmarks)**: `scripts/bench-{50k,cdp,concurrency}.mjs` + indexed `BitmapOr` PG17 search optimization (`packages/core/src/search/search-service.ts`).
  - **Track 3D (Production Ops, Multi-Storage & Bilingual Docs)**: `deploy/{docker-compose.dev.yml,docker-compose.s3.yml,docker-compose.aliyun-oss.yml,nginx/nginx.prod.conf,ops/*}`, `docs/{deployment.md,deployment.zh-CN.md,backup-restore.md,security-model.md,mcp-guide.md}`.
  - **Cross-Model Security CR Remediation (2 P0 + 13 P1 + 6 P2 Resolved)**: endpoint-bound AI credential AAD, outward `publicSource()` sanitization, last-active-admin disable guard + transactional admin locks, centralized fail-closed CSRF, uniform zero-oracle `NOT_FOUND`, backend confidential `.md` block, full SSE suppression of unauthorized events, safe `PERSONAL_DRAFT` upload defaults, `FOR SHARE` pre-egress AI lock, mandatory cloud HTTPS, Node 24 separate IPv4/IPv6 SSRF blocklists, unified `MASTER_ENCRYPTION_KEY`, parent Nginx `frame-src` CSP, mandatory production `POSTGRES_PASSWORD`, tar-member & symlink-canonical backup/restore hardening, and webhook/dev-local log redaction.
- **Post-Wave 3 QA, UI Polish, `/me` & Docs Governance**:
  - **Pre-Pilot QA Sprint (`5f52570`, `c5b2024`)**: Resolved all 7 P1 + 12 P2 QA acceptance findings (centralized SSRF guard, immediate `READY` external URL bookmarks, `CURATOR`/`ADMIN` Taxonomy Proposals queue, advisory-locked sequential codes, `POST /api/v1/admin/ai/test`, `/assets/$assetId` deep-link + `410` tombstone, hover shortcuts `C`/`S`/`B`, URL-synced Library facets, responsive fixes).
  - **Design System Convergence & UI Polish (`aede150`, `ea4dd39`)**: Unified Base UI primitives (`Select`, `Textarea`, `ConfirmDialog`, `Badge`/`FilterChip`/`ChoiceChip`, `PageShell`/`PageHeader`, `LicenseSelect`), converged dual Toast systems into one Base UI `ToastProvider`, calibrated WCAG >= 4.5:1 dark/light tokens, upgraded Inbox workbench & `AnnotationTimeline`, and added radial ViewTransition theme reveal with `prefers-reduced-motion` fallback.
  - **My Contributions (`f3e48d3`)**: Added `GET /api/v1/me/contributions` (`REPEATABLE READ READ ONLY` snapshot with `buildReadableAssetsWhere` & `publicSource()`) and `/me` personal asset & citation analytics page.
  - **Pack-Aligned 6-Theme Taxonomy & Complete 11-Pack Seed Catalog**: Added `0002_domain_expansion` (`ui_component`, `art_style`, `diagram`) and `0003_web_interaction_domain` (`web_interaction`), each with clean non-`CASCADE` rollback, and consolidated `packages/db/seed/public/*` into 6 balanced active visual themes (Motion Graphics 47, Web & LP Effects 58, Camera & Editing 47, Photo & Lighting 25, Art Styles & Shaders 31, Diagrams & Charts 24; 11 schema domains total with empty legacy domains auto-hidden in Web navigation, Library facets, and proposal dialogs), 232 active bilingual techniques, 262 bidirectional relations, 264 runnable sandboxed Motion Prompt demos, and 1 unpinned UI Components collection (`PUBLIC_COLLECTIONS`). Glim's 23 procedural local-dev test fixtures live separately under `packages/db/seed/local/*` (origin `TEAM`, opt-in via `pnpm --filter @glim/db db:seed:local`).
- **Rule for parallel agents**: Edit ONLY files inside your assigned track boundary. Do not run `git commit` unless explicitly instructed. Always clean up any temporary verification directories before finishing.

## 6. Documentation Maintenance & Code-to-Doc Sync Rules

Documentation MUST be updated in the **same commit/PR** as the code change — never defer doc updates.

- **Single Source of Truth & Bilingual Tiering**:
  - Do not duplicate schemas or permission tables by hand (`@glim/contracts` and `@glim/core/policy` remain authoritative); link to them and document workflows/boundaries.
  - Keep standalone bilingual pairs for user/operator entrypoints (`README.md`/`README.zh-CN.md`, `docs/user-guide.md`/`docs/user-guide.zh-CN.md`, `docs/deployment.md`/`docs/deployment.zh-CN.md`); keep deep technical guides (`docs/security-model.md`, `docs/backup-restore.md`, `docs/mcp-guide.md`) in **English body + `## 中文速查` summary** to prevent translation drift.
- **Mandatory Code → Doc Trigger Matrix**:
  - User-facing features, routes, shortcuts, or role workflows → `CHANGELOG.md` (`[Unreleased]`) + `docs/user-guide.md` & `docs/user-guide.zh-CN.md` (and `README*.md` for major additions).
  - Env vars, Docker Compose, Nginx, storage drivers, or AI setup → `deploy/.env.example` + `docs/deployment.md` & `docs/deployment.zh-CN.md`.
  - Auth, OAuth, permissions, SSRF, sandbox, or encryption boundaries → `docs/security-model.md` + `SECURITY.md` + `AGENTS.md`.
  - Remote MCP tools, scopes, or client onboarding → `docs/mcp-guide.md` + `packages/skill/SKILL.md` + `packages/skill/references/mcp-tools.md` (verified automatically by `pnpm run check:docs`).
  - Dependency license exceptions or third-party seed attributions → `NOTICE` + `scripts/check-licenses.mjs`.
  - Package layout, verification commands, or engineering conventions → `AGENTS.md` + `CONTRIBUTING.md`.
- **Automated Gate & Release Cadence**:
  - Run `pnpm run check:docs && node --test scripts/check-docs.test.mjs` whenever touching Markdown, root scripts, or MCP tool definitions.
  - On each version tag (`v0.1.0`, `v0.2.0`, ...): promote `CHANGELOG.md` `[Unreleased]` to the dated version, verify `docs/assets/*.png` screenshots still reflect the live UI, and ensure no internal milestone jargon (`Wave 0..3`, `Task 0.1`) leaks into public docs.
