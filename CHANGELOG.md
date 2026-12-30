# Changelog

All notable changes to Glim are recorded here following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- **Core platform & visual taxonomy**
  - Apache-2.0 self-hosted monorepo built on Node.js 24 LTS, TypeScript, Hono, React 19,
    Tailwind CSS v4, Base UI, Paraglide JS v2 (`zh-CN` / `en`), and PostgreSQL 17 with `pg-boss` v12.
  - Controlled bilingual visual taxonomy across 6 active pack-aligned themes (`motion` Motion Graphics,
    `web_interaction` Web & LP Effects, `camera_movement` Camera & Editing, `lighting` Photo & Lighting,
    `art_style` Art Styles & Shaders, `diagram` Diagrams & Charts; 11 schema domains retained for
    compatibility with empty domains auto-hidden in the UI), 232 active bilingual techniques, 226
    bidirectional confusable/related pairs, 266 runnable sandboxed demos (264 MIT, 2 Apache-2.0),
    11 curated collections (`PUBLIC_COLLECTIONS`), and 21 optional procedural FFmpeg media demos
    (`pnpm run db:seed [-- --with-media]`).
  - Curated Taxonomy Proposals queue (`/admin`) for `CURATOR` and `ADMIN` approval or rejection,
    side-by-side confusable technique comparisons, and zero-terminology bilingual search (`⌘K`) powered
    by `Intl.Segmenter`, PostgreSQL `tsvector` + `pg_trgm`, and permission-first SQL filters.
- **Capture, triage, reuse & contributions**
  - Capture workbench (`⌘V`, drag-and-drop, URL bookmarks, filmstrip `I`/`O` trim) with visibility-scoped
    SHA-256 and native `bit(64)` pHash deduplication, contribution merging, and Inbox batch triage
    (`J`/`K`, `I`/`O`, `⌘↵`, completeness progress bar, dashed AI -> solid confirmed annotations, and
    one-click transcode retry).
  - UI Motion 3-Start Studio with lazy-loaded CodeMirror 6, live cross-site sandbox preview,
    recording + easing curve capture, and 3-part motion idea storyboards.
  - Library infinite scroll with bidirectional card recycling, static 480×360 WebP covers for built-in
    demos, 150 ms single-active hover playback, 0Hz idle `PlaybackCoordinator`, detail-modal playback
    mutex, Pure Gallery View (`V`), URL-synced filters, and live SSE updates.
  - Asset Detail Drawer, dedicated `/assets/$assetId` deep links with `410 ASSET_ARCHIVED` tombstones,
    single-truth plain-text `.md` asset specs, 5-target Reference Prompt Compiler with automatic
    `EXTERNAL_INSPIRATION` guardrails and conflict warnings, hover shortcuts (`C`/`S`/`B`), Reference
    Basket (`?pick=` permission-filtered share links), Favorites & Shared Collections, and
    **My Contributions & Citations** (`/me`).
- **Access control, Remote MCP & optional AI**
  - 0-SMTP invitations (72h default, 30m first-admin bootstrap via `bootstrap:admin`) and password
    resets (30m default, revoking all sessions) using 256-bit single-use SHA-256 tokens.
  - Role × Space × License policy engine with zero positive authorization caching and instant
    next-request denial upon user disablement or grant revocation.
  - Interactive bilingual OAuth 2.1 consent screen (`/oauth/consent`) with PKCE `S256`, loopback
    anti-open-redirect checks, `register:mcp-client` CLI, all 10 Remote MCP tools (`glim:read`,
    `glim:cite`, `glim:inbox:write`) with MCP `ToolAnnotations`, and the official `@glim/skill`.
  - Optional VLM tagging engine (`@glim/ai`, `DISABLED` by default) with HKDF-SHA256 + AES-256-GCM
    endpoint-bound credential storage, DNS-pinned `POST /api/v1/admin/ai/test` probe (with opt-in
    `AI_SELF_HOSTED_ALLOWED_HOSTS` for private self-hosted endpoints), and a 4-checkpoint confidential
    redline (`enqueue` -> `claim` -> `pre-egress FOR SHARE` -> `pre-commit FOR UPDATE`).
- **Storage, isolated worker, cross-site sandbox & production ops**
  - Unified 3-driver `@glim/storage` (`local`, `s3`, `aliyun-oss`) with atomic temp-zone uploads,
    server-side magic-byte verification, ETag-conditioned cloud copies, and authenticated Nginx
    `X-Accel-Redirect` media delivery (`private, no-cache` + strong `ETag` vs `private, no-store`).
  - Non-root, read-only isolated media worker (`ffmpeg`/`ffprobe` with `-protocol_whitelist file`,
    `sharp`, ThumbHash, 64-bit pHash, `scdet` adaptive shot boundaries, short-GOP previews, and
    DNS-pinned SSRF fetcher).
  - Self-contained zero-CDN cross-site UI motion sandbox (`apps/sandbox/dist/runner.html`) with
    `Sucrase` whitelist, 150 bundled Lucide icons, on-demand Tailwind, one-shot `MessageChannel`
    handshake, strict runner CSP, parent Nginx `frame-src` containment, and graceful single-site fallback.
  - Production 4-container Docker Compose topology (`postgres:17-alpine`, `nginx:1.27-alpine`,
    non-root `api`, non-root `worker`), S3/R2 & Aliyun OSS overlays, HTTP/2 + per-IP rate limits,
    PostgreSQL PITR backup/restore scripts (`deploy/ops/pg-{backup,restore}.sh`), sanitized SSRF-pinned
    webhook alerts (`deploy/ops/webhook-alert.mjs`), and zero-Docker local dev runner (`pnpm run dev:local`).
- **Observability, lifecycle maintenance & open-source governance**
  - Sanitized structured JSON logging across API and worker (`stderr`/`stdout`) that redacts tokens,
    credentials, private keys, invite/reset links, and signed query strings, plus logging for unhandled
    500 errors with `requestId`.
  - Database-backed API readiness endpoint (`GET /healthz`), graceful SSE stream teardown on `SIGTERM`/`SIGINT`,
    and worker heartbeat healthcheck (`/tmp/glim-worker.health`) wired into `deploy/docker-compose.yml`.
  - Periodic background maintenance GC in `@glim/worker` cleaning abandoned `tmp-uploads/*` objects,
    pruning old `domain_events` (>24h), and purging long-expired sessions, tokens, invites, and resets
    (preserving `audit_logs`, `agent_grants`, and completed assets).
  - Top-level bilingual React `ErrorBoundary` in `@glim/web` and WebP-compressed login illustrations.
  - Bilingual user/operator/security/MCP guides (`docs/*`), `CODE_OF_CONDUCT.md`, Dependabot config,
    GitHub issue/PR templates, automated license/doc/poster/drift/Docker/Chromium CI gates, and full
    authorization, security red-team, ops, and benchmark suites.
