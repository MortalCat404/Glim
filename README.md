# Glim (拾灵)

[简体中文](README.zh-CN.md) · [User guide](docs/user-guide.md) · [Deployment](docs/deployment.md) · [MCP guide](docs/mcp-guide.md) · [Contributing](CONTRIBUTING.md) · [Code of Conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)

Glim is an Apache-2.0 self-hosted visual library and controlled visual taxonomy platform for teams. Save a clip, mark the two seconds that matter, and find it again by technique in English or Chinese. Turn selected references into an attributed prompt or Markdown brief with sources and usage limits intact.

![Glim Studio Gallery with motion covers](docs/assets/library-en-dark.png)

- **Capture & triage** images, video, URLs, and UI motion from code, a recording, or a motion idea. Review duplicates, completeness, live previews, and dashed AI suggestions in a private inbox (`J`/`K`, `I`/`O`, `⌘↵`).
- **Describe & find** techniques with whole-asset, region, and timeline annotations, a curated bilingual vocabulary (6 active pack-aligned visual domains across 11 schema domains, 232 techniques, 262 confusable/related pairs, 264 runnable motion demos and an example UI Components collection), zero-terminology search (`⌘K`), side-by-side confusable comparisons, and live SSE updates.
- **Preview motion** in Library and Discover. Browse stills, then hover over a card for 150 ms to play just that demo. Moving away stops the preview.
- **Reuse & track impact** with a 5-target Reference Prompt Compiler (borrow/avoid guardrails + plain-text `.md` spec), Reference Basket (`?pick=` share links), Collections, **My Contributions (`/me`)** citation tracking, and `410` archived tombstones.
- **Control access** with 0-SMTP invitations and password resets, a Role × Space × License matrix, interactive OAuth 2.1 consent (`/oauth/consent`) for 10 Remote MCP tools (`glim:read`, `glim:cite`, `glim:inbox:write`) plus the official `@glim/skill`, and an optional AI tagger gated by a 4-checkpoint confidential redline. Search and prompt compilation work with zero AI configured.

![Glim Detail Drawer with live motion preview and 5-target Prompt Compiler](docs/assets/detail-en-dark.png)

## Start locally

Use Node.js 24 and pnpm 11.22.0. Choose one path from the repository root. Replace the example admin address and open the one-time link privately within 30 minutes. No SMTP, Redis, GPU, or cloud account is required.

### Without Docker

Start PostgreSQL 17 with local access and install FFmpeg with ffprobe. Skip `createdb` for an existing database.

```sh
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 glim
export DATABASE_URL=postgresql://127.0.0.1:5432/glim
export APP_ORIGIN=http://glim.localhost:5173
export NODE_OPTIONS=--conditions=@glim/source
pnpm run dev:local
```

After migrations finish, use a second terminal with the same database and origin.

```sh
DATABASE_URL=postgresql://127.0.0.1:5432/glim APP_ORIGIN=http://glim.localhost:5173 \
  NODE_OPTIONS=--conditions=@glim/source pnpm --filter @glim/api bootstrap:admin --email admin@example.org
```

Open [Glim on port 5173](http://glim.localhost:5173). To load the built-in bilingual seed catalog (232 techniques across 6 active visual domains, 262 relations, 264 interactive demos and an example UI Components collection), export the migrated `DATABASE_URL` in that terminal and run `pnpm run db:seed`.

### Four containers with local media

Use Docker Compose v2 and a fresh terminal. The example database and generated session secret are for disposable development only.

```sh
pnpm install --frozen-lockfile
cp -n deploy/.env.example deploy/.env
pnpm --filter @glim/sandbox build
VITE_SANDBOX_ORIGIN=http://glim-sandbox.localhost:8080 pnpm --filter @glim/web build
export POSTGRES_PASSWORD="$(openssl rand -hex 24)" AUTH_SECRET="$(openssl rand -hex 32)" API_UPSTREAM=api:3000 STORAGE_DRIVER=local
docker compose -f deploy/docker-compose.yml --profile full up -d --build --wait
docker compose -f deploy/docker-compose.yml --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

Open [Glim on port 8080](http://glim.localhost:8080). See [deployment](docs/deployment.md) for persistent secrets, HTTPS, an isolated preview site, S3, R2, and Aliyun OSS.

## Architecture

```mermaid
flowchart LR
  Web[React SPA] --> N[Nginx]
  MCP[MCP] --> N
  N --> API[Hono API]
  API --> PG[(PostgreSQL 17 + pg-boss)]
  W[Worker] --> PG
  API --> S[(Local / S3 / OSS)]
  W --> S
  N -->|X-Accel-Redirect| S
  W -.-> AI[AI]
```

Nginx serves the web build and optional cross-site sandbox. The API checks permissions before every media read. PostgreSQL holds search data, audit events, and background jobs.

## Documentation

- [User guide](docs/user-guide.md) ([中文使用指南](docs/user-guide.zh-CN.md)) — 5-minute workflow, roles, shortcuts, and prompt reuse
- [Deployment](docs/deployment.md) ([中文部署指南](docs/deployment.zh-CN.md)) — local dev, Docker Compose, HTTPS, cross-site sandbox, S3 / R2 / Aliyun OSS, and optional AI
- [MCP and Agent Skill](docs/mcp-guide.md) — OAuth 2.1 consent, `register:mcp-client`, Codex CLI / Claude Code / Cursor / Gemini CLI setup, and 10 tools
- [Security model](docs/security-model.md) · [Backup, PITR and alerts](docs/backup-restore.md) · [Changelog](CHANGELOG.md)

[Apache-2.0](LICENSE) · [Third-party notices, sandbox GSAP & worker image licensing](NOTICE) — review [NOTICE](NOTICE) before commercial redistribution of prebuilt sandbox or worker images.
