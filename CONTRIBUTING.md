# Contributing to Glim

## Development environment

Use Node.js 24 LTS (`nvm use`) and pnpm 11.22.0 as pinned in `package.json`.
Turborepo runs each workspace's scripts in dependency order. Start locally with
PostgreSQL 17 + FFmpeg (`pnpm run dev:local`) or Docker Compose as described in
the [quickstart](README.md) and [deployment guide](docs/deployment.md).

On a fresh checkout, run `pnpm install --frozen-lockfile`. When intentionally
changing dependencies, run `pnpm install`, review the resulting `pnpm-lock.yaml`,
and include it with the manifest changes.

## Repository layout

| Path | Package | Responsibility |
| --- | --- | --- |
| `packages/contracts` | `@glim/contracts` | Shared Zod DTOs, enums, errors, policy/MCP/prompt contracts |
| `packages/db` | `@glim/db` | Drizzle PG17 schema, migrations, `.down.sql` rollbacks, seed catalog |
| `packages/storage` | `@glim/storage` | Storage drivers (`local`, `s3`, `aliyun-oss`), key builders, `pg-boss` queues |
| `packages/core` | `@glim/core` | Single source of truth for policy, SQL filters, audit, search, prompts, collections |
| `packages/ai` | `@glim/ai` | Optional VLM tagger, AES-256-GCM key storage, 4-checkpoint confidential redline |
| `packages/skill` | `@glim/skill` | Official Glim Agent Skill (`SKILL.md` + `references/mcp-tools.md`) |
| `apps/api` | `@glim/api` | Hono REST API, Better Auth + `@better-auth/mcp`, 10-tool `/mcp`, media auth, CLIs |
| `apps/worker` | `@glim/worker` | Isolated `pg-boss` worker (FFmpeg/`sharp`, SSRF-pinned fetcher, optional AI tagger) |
| `apps/sandbox` | `@glim/sandbox` | Self-contained zero-CDN cross-site UI motion preview runner (`dist/runner.html`) |
| `apps/web` | `@glim/web` | React 19 + Vite + Tailwind v4 + Base UI Studio Gallery SPA (`zh-CN` / `en`) |

## Contract first

1. Define shared inputs, outputs, errors, and enums in `@glim/contracts` before
   changing a consumer. Keep REST, Remote MCP, and the UI on the same definitions.
2. For persisted data, update `@glim/db`, run `pnpm run db:generate` (0 drift),
   add a matching `.down.sql` rollback file, and verify `pnpm run db:rollback-check`
   against PostgreSQL 17 before changing service code.
3. Share authorization (`policyService` + permission-first SQL filters) and audit
   writes across entry points. Add tests for permitted and denied access, including
   revocation of an existing grant or user.
4. Use the `@glim/*` scope. Keep branding, origins, webhooks, and credentials in
   instance configuration. Use synthetic fixtures with documented provenance.

## Verification

Run these commands from the repository root. Point `DATABASE_URL` at a disposable
PostgreSQL 17 database for migration, authorization, and security tests.

```sh
pnpm run check:licenses
node --test scripts/check-licenses.test.mjs
pnpm run check:docs
node --test scripts/check-docs.test.mjs
pnpm run clean && pnpm -r typecheck && pnpm -r build
pnpm run db:generate
pnpm run db:migrate
pnpm run db:rollback-check
pnpm run test
pnpm run test:authz
pnpm run test:security
pnpm run test:ops
node apps/sandbox/scripts/check-browser.mjs
node scripts/generate-seed-posters.mjs --verify
```

CI runs license checks, documentation integrity checks, seed poster digest verification,
Drizzle schema drift checks, clean typecheck/build, Compose dual-origin smoke checks,
migration/rollback verification, workspace/authorization/security/ops test suites,
Playwright Chromium cross-site sandbox tests, API/worker Docker image builds, and a
full Git history Gitleaks scan.

### Refreshing public motion covers

After editing a public demo, run `pnpm --filter @glim/sandbox build` and
`node scripts/generate-seed-posters.mjs` with Playwright Chromium. The generator
captures each demo's reduced-motion frame. Include the updated 480×360 WebPs
in `apps/web/public/seed-posters/` and the source hashes in
`apps/web/src/features/library/seed-posters.json`. Run the verification command
above and rebuild the web app to include the new covers.

For an offline build without Chromium, the optional `--skia` renderer uses
`@napi-rs/canvas@0.1.100` from a separate local `NODE_PATH`. It runs only
reviewed repository fixtures. Never pass user snippets or database content
to this build tool. Deployed apps require neither renderer.

## Documentation sync

Update documentation in the **same PR** as code changes so docs never drift:

- User-facing features, shortcuts, or role workflows → [CHANGELOG.md](CHANGELOG.md) (`[Unreleased]`) + [User guide](docs/user-guide.md) / [中文使用指南](docs/user-guide.zh-CN.md) (and `README*.md` for major additions)
- Environment variables, Compose, Nginx, storage, or AI setup → [`deploy/.env.example`](deploy/.env.example) + [Deployment](docs/deployment.md) / [中文部署指南](docs/deployment.zh-CN.md)
- Auth, OAuth, permissions, SSRF, sandbox, or encryption boundaries → [Security model](docs/security-model.md) + [SECURITY.md](SECURITY.md) + [AGENTS.md](AGENTS.md)
- Remote MCP tools, scopes, or client onboarding → [MCP guide](docs/mcp-guide.md) + [`SKILL.md`](packages/skill/SKILL.md) + [`mcp-tools.md`](packages/skill/references/mcp-tools.md)
- Dependency license exceptions or seed attributions → [NOTICE](NOTICE) + [`scripts/check-licenses.mjs`](scripts/check-licenses.mjs)

## Open-source policy

Contributions are licensed under Apache-2.0. Check direct, transitive, optional,
and development dependencies against the exact allowlist in
[`scripts/check-licenses.mjs`](scripts/check-licenses.mjs). Prefer MIT, Apache-2.0,
ISC, and BSD. For SPDX alternatives, select a permitted branch. Every license
joined by `AND` must pass. Reject unknown, missing, and incompatible terms,
including GPL, AGPL, LGPL, and SSPL dependencies without a reviewed exception.
Document the evidence and rationale in review for any proposed policy change.

Retain upstream attribution and update [NOTICE](NOTICE) for redistributed code
and demonstration assets. Keep private media, customer data, internal URLs,
tokens, and local environment files out of patches, logs, and screenshots.
Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).
Report security issues through [SECURITY.md](SECURITY.md).
