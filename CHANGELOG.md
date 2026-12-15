# Changelog

All notable changes to Glim are recorded here following
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [Unreleased]

### Added

- Wave 0 repository foundation with Apache-2.0 licensing, bilingual quickstarts,
  contribution guidance and a private security reporting process.
- Node.js 24, pnpm, Turborepo, TypeScript and Vitest workspace configuration.
- Dependency license checks, regression tests and CI with Git history scanning.
- Local PostgreSQL 17 and dual-origin Nginx with health checks, sandbox CSP
  and a read-only local storage mount.
- Wave 1 foundation across four technical tracks:
  - 0-SMTP invite/password-reset auth, Better Auth (`emailAndPassword` + `@better-auth/mcp`),
    RFC 9728/8707/8252 + PKCE `S256`, `bootstrap:admin` CLI, instant grant & user revocation,
    and additive PG17 migration `0001_wave1_auth` (30 tables total).
  - Unified 3-driver `@glim/storage` (`local` / `s3` / `aliyun-oss`), atomic temp-zone upload
    state machine with `pg-boss` v12 transactional enqueue, Nginx `X-Accel-Redirect` media
    gateway (`private, no-cache` + `ETag` vs `private, no-store`), and non-root isolated
    FFmpeg/`sharp`/SSRF `@glim/worker`.
  - Self-contained zero-CDN cross-site UI motion sandbox (`apps/sandbox/dist/runner.html`)
    with `Sucrase` whitelist, one-shot `MessageChannel` handshake, strict CSP, and graceful
    single-domain fallback.
  - Studio Gallery dark/light design system, `@base-ui/react` primitives, 3-state collapsible
    sidebar shell, Paraglide JS v2 bilingual (`zh-CN` / `en`) i18n, 0-SMTP auth routes, and
    event-driven 0Hz idle `PlaybackCoordinator`.
- Repository-wide `AGENTS.md` engineering handbook for AI coding agents.
- Wave 2 full business loop across four tracks (Gate G2 passed):
  - Capture workbench (`⌘V`/drop/URL/filmstrip `I`/`O` trim), visibility-scoped `sha256` +
    native PG17 `bit(64)` `phash` deduplication & contribution merging, Inbox `J`/`K` batch
    triage with shot-snapped annotations, dashed `AI` -> solid `CONFIRMED` conversion, and
    one-click transcode retry.
  - Discover page, unified virtualized Library (`@tanstack/react-virtual`, ThumbHash 0-CLS,
    on-demand filmstrip scrubbing, `V` pure gallery mode), Inline Smart Tag Bar with side-by-side
    confusable comparisons, bilingual zero-terminology search (Node 24 `Intl.Segmenter` + PG17
    `tsvector`/`pg_trgm` + permission-first SQL), `⌘K` palette, and authenticated SSE invalidations.
  - Single-truth plain-text `.md` asset spec, 5-target Reference Prompt Compiler with automatic
    `EXTERNAL_INSPIRATION` guardrails and rhythm/style conflict warnings, Asset Detail Drawer,
    `C` Quick Copy with clipboard fallback & idempotent citations, Reference Basket (`B`) with
    permission-filtered `?pick=` share links, Favorites (`S`) & Collections, and two-step
    Archive -> `410 ASSET_ARCHIVED` 5-field Tombstones.
  - All 10 Remote MCP MVP tools over OAuth 2.1, official `@glim/skill` (`SKILL.md` + references),
    UI Motion 3-Start Studio (lazy-loaded CodeMirror 6 + live cross-site Sandbox / Recording +
    Curves / 3-part Idea Note), `/agents` self-service & `/admin` console, and optional `@glim/ai`
    engine (Vercel AI SDK v7, AES-256-GCM key storage, 4-checkpoint confidential anti-TOCTOU redline,
    clean `DISABLED` zero-AI mode).
- Zero-Docker local development launcher (`pnpm run dev:local`, `scripts/dev-local.mjs`) with Vite
  dev proxy and local PG/FFmpeg workflow.
- Wave 3 release readiness, clean OSS seed catalog, performance SLOs, red-team security & production ops (Gate G3 passed):
  - Clean OSS bilingual seed pack (`packages/db/seed/public`): 7 domains, 72 controlled bilingual
    techniques (`T-1`..`T-72`), 28 bidirectional confusable pairs, 18 bidirectional related pairs,
    24 live runnable MIT/Apache React+Canvas `UI_MOTION/CODE` demos (with MIT attribution in `NOTICE`),
    and 21 procedural FFmpeg WebP/MP4 media demos (`pnpm run db:seed [--with-media]`).
  - Security red-team & instant revocation chaos suite (`tests/security`, 137 live PG17 tests) and
    remediation of all 2 P0 + 13 P1 independent security Code Review findings: endpoint-bound AI key
    AAD, outward `publicSource()` URL sanitization across all DTOs, last-active-admin disable protection
    and transactional admin re-verification, centralized fail-closed CSRF, uniform zero-oracle `NOT_FOUND`,
    server-side confidential `.md` export blocking, full unauthorized SSE event suppression, safe
    `PERSONAL_DRAFT` upload defaults, `FOR SHARE` pre-egress AI lock, mandatory cloud HTTPS for AI/S3/OSS,
    Node 24 family-separated IPv4/IPv6 SSRF blocklists, dedicated `MASTER_ENCRYPTION_KEY`, parent Nginx
    `frame-src` CSP (Chromium-verified), and mandatory production `POSTGRES_PASSWORD`.
  - 50k high-entropy PG17 search (`BitmapOr` + `LIKE` + gated `ts_rank_cd`), Playwright CDP gallery/sandbox,
    and 4-container Docker concurrency benchmarks (`scripts/bench-{50k,cdp,concurrency}.mjs`).
  - Production multi-storage Compose overlays (`docker-compose.{dev,s3,aliyun-oss}.yml`), production Nginx
    config, hardened PITR backup/restore scripts (`deploy/ops/pg-{backup,restore}.sh`), sanitized SSRF-pinned
    webhook alerts (`deploy/ops/webhook-alert.mjs`), and bilingual operator/security/MCP guides (`docs/*`).
- Expanded MIT Motion Prompt seed catalog to the full `#01–#48` collection (`7` domains, `86` bilingual
  techniques, `120` bidirectional relations, `58` runnable `UI_MOTION/CODE` demos + `21` procedural FFmpeg
  media demos, with verbatim MIT notice in `NOTICE`).
- Studio Gallery UI polish and live in-list motion previews: bounded `ViewportSandboxPool(24)` with
  `IntersectionObserver` priority scheduling and Detail Drawer mutex suspension, Detail Drawer stage/basket/toast
  fixes, 4 Motion Studio starter templates, and bidirectional taxonomy relation deduplication.
- Interactive bilingual OAuth 2.1 consent page (`/oauth/consent`) with loopback redirect anti-open-redirect
  checks, scope subset selection, authenticated client metadata lookup (`GET /api/v1/oauth/clients/:clientId`),
  and post-login OAuth continuation for Remote MCP clients.
- Remote MCP interoperability polish: MCP standard `ToolAnnotations` (`readOnlyHint`, `destructiveHint`,
  `idempotentHint`, `openWorldHint`) across all 10 tools, 60s-throttled `agent_grants.last_used_at` tracking
  on successful tool invocations, `pnpm --filter @glim/api register:mcp-client` provisioning CLI, and
  Codex CLI setup instructions on `/agents` and `docs/mcp-guide.md`.
- Pre-pilot QA fix sprint (all 7 P1 + 12 P2 findings resolved):
  - Backend & Contracts: centralized ingest/worker/AI SSRF host validation rejecting loopback/private URLs
    with `SSRF_BLOCKED`, immediate `READY` external URL bookmark handling, `GET /api/v1/techniques/proposals`
    and `POST /api/v1/techniques/:id/reject` for `CURATOR`/`ADMIN`, advisory-locked short sequential asset
    codes (`A-1080`+), `POST /api/v1/admin/ai/test` DNS-pinned connection probe, MCP-only `/api/v1/agents/activity`
    filtering + actor name/email enrichment on `/api/v1/admin/audit`, localized Chinese compiled-prompt license
    labels, and balanced multi-media Discover featured grid with strict `TEAM_PUBLIC` recent activity.
  - Frontend & Responsive UX: external bookmark preview cards (zero 404 media requests), 12 canonical-slug
    Library facet presets + 34 localized tag labels, editable 4-tier `licenseType` in Capture & Inbox,
    `CURATOR`-accessible `/admin` Taxonomy Proposals approval queue, dedicated `/assets/$assetId` deep-link
    and `410` tombstone route, `?collectionId=` sidebar links + stale-query-free collection deletion,
    capture-phase hover shortcuts (`C`/`S`/`B`), bidirectional Library URL filter sync, Inbox draft queue /
    annotation edit+delete / `styleTags` / live `MotionSandbox`, tabbed 2-column visual confusable comparison,
    safe `?next=` login return-to paths, actionable SVG/upload & AI error mapping + AI Test Connection button,
    bilingual audit labels + actor display, `800px` sidebar & `390×844` mobile layout fixes, live compact
    motion previews in Collections, non-HTTPS `crypto.subtle` upload guard, and deduplicated `dominantColors` keys.
- Design system convergence & UI visual polish (Round 1 + Round 2):
  - Fixed global `[data-disabled]` selector dimming normal `cmdk` search results (`UI-01`) and scoped
    `[data-license]` styling strictly to `.license-badge`/`.lic-corner` (`UI-06`).
  - Calibrated dark/light WCAG >= 4.5:1 muted/placeholder text tokens, dedicated `--field-border`,
    higher-contrast light amber `--accent-fg`, and compositor-only opacity theme transitions.
  - Added unified UI primitives (`Select`, `Textarea`, `Badge`/`FilterChip`/`ChoiceChip`, `PageShell`/`PageHeader`,
    `LicenseSelect`, `useMediaQuery`) and converged the two competing Toast systems into a single Base UI
    `ToastProvider`, with clean dialog panel initial focus.
  - Polished Reference Basket (deduplicated codes, motion icon tiles, numbered conflict attribution, read-only
    preview copy), Detail Drawer (flex-expanded prompt editor, 3+2 exclusion chips), Inbox last-item CTA,
    Admin form alignment, unified Chinese terminology (`引用篮`/`合集`/`Agent`/`收藏理由`), and `390×844`
    mobile layouts (2-row Library controls at `y=181px`, stacked Audit Log cards, spacious mobile Topbar).
- Added **My Contributions & Citations** (`/me`) workspace page and `GET /api/v1/me/contributions` endpoint:
  repeatable-read snapshot of personal published asset stats, 7-day citation delta, stale (>7d) inbox
  reminder, sortable personal gallery (`AssetCard` + Detail Drawer), and privacy-safe Web/MCP citation feed.
- Upgraded Inbox workbench (`InboxPage`, `AnnotationTimeline`, completeness progress bar), Base UI `Select`
  popover & `ConfirmDialog` primitives (replacing native `window.confirm`), and radial `ViewTransition`
  theme reveal with `prefers-reduced-motion` fallback.
- Added bilingual user guides (`docs/user-guide.md`, `docs/user-guide.zh-CN.md`), curated product screenshots
  in `docs/assets/` embedded in `README.md` / `README.zh-CN.md`, GitHub Issue & PR templates (with mandatory
  documentation sync checklist), `AGENTS.md` code-to-doc sync rules, and automated CI documentation integrity
  checks (`pnpm run check:docs`, `scripts/check-docs.test.mjs`) verifying relative links, heading anchors,
  root `pnpm run` scripts, MCP tool/scope parity against `@glim/contracts`, and OSS doc hygiene.
