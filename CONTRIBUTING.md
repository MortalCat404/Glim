# Contributing to Glim

## Development environment

Use Node.js 24 LTS (`nvm use`) and pnpm 11.22.0 as pinned in `package.json`.
Turborepo runs each workspace's scripts in dependency order. Use Docker Compose
for local PostgreSQL 17 and Nginx as described in the [quickstart](README.md).

On a fresh checkout, run `pnpm install --frozen-lockfile`. When bootstrapping the
first lockfile or intentionally changing dependencies, run `pnpm install`, review
the resulting `pnpm-lock.yaml` and include it with the manifest changes.

## Contract first

1. Define shared inputs, outputs, errors and enums in `@glim/contracts` before
   changing a consumer. Keep REST, Remote MCP and the UI on the same definitions.
2. For persisted data, update `@glim/db` and run `pnpm run db:generate`. Review
   the migration, constraints and rollback path before changing service code.
3. Share authorization and domain logic across entry points. Add tests for
   permitted and denied access, including changes to an existing grant.
4. Use the `@glim/*` scope. Keep branding, origins, webhooks and credentials in
   instance configuration. Use synthetic fixtures with documented provenance.

## Verification

Run these commands from the repository root. Point `DATABASE_URL` at a disposable
PostgreSQL 17 database for migration and authorization tests.

```sh
node --test scripts/check-licenses.test.mjs
pnpm run check:licenses
pnpm run typecheck
pnpm run build
pnpm run db:migrate
pnpm run db:rollback-check
pnpm run test
pnpm run test:authz
```

CI also runs `pnpm -r typecheck && pnpm -r build` and scans the full Git history
with Gitleaks. Use `pnpm run clean` to clear workspace build outputs.

In Task 0.1 the workspace directories are still empty. Database commands require
`@glim/db`, and the authorization gate requires `tests/authz`. A run with no
workspace tasks provides no evidence of application behavior. Keep the gates
enabled as those packages arrive.

## Open-source policy

Contributions are licensed under Apache-2.0. Check direct, transitive, optional
and development dependencies against the exact allowlist in
[`scripts/check-licenses.mjs`](scripts/check-licenses.mjs). Prefer MIT, Apache-2.0,
ISC and BSD. For SPDX alternatives, select a permitted branch. Every license
joined by `AND` must pass. Reject unknown, missing and incompatible terms,
including GPL, AGPL, LGPL and SSPL dependencies without a permitted alternative.
Document the evidence and rationale in review for any proposed policy change.

Retain upstream attribution and update [NOTICE](NOTICE) for redistributed code
and demonstration assets. Keep private media, customer data, internal URLs,
tokens and local environment files out of patches, logs and screenshots.
Report security issues through [SECURITY.md](SECURITY.md).
