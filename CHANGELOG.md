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
