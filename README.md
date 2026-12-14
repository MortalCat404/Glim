# Glim (拾灵)

[简体中文](README.zh-CN.md) · [Deployment](docs/deployment.md) · [Contributing](CONTRIBUTING.md) · [Report a vulnerability](SECURITY.md)

Glim is a self-hosted visual library for teams. Save a clip, mark the two seconds that matter, and find it again by technique in English or Chinese. Turn selected references into a prompt or Markdown brief with their sources and usage limits intact.

- **Capture** images, video, URLs and UI motion from code, a recording or an idea. Review duplicates, previews and suggestions in a private inbox.
- **Describe and find** a technique with whole-asset, region and timeline annotations, a curated bilingual vocabulary, filters and live updates.
- **Reuse** a collection or reference basket. Specify what to borrow or avoid, record citations and see when a reference was archived.
- **Control access** with invitations, roles, spaces, licenses and revocable OAuth grants for ten Remote MCP tools. Optional AI suggests tags. Search and prompt compilation work without a model.

## Start locally

Use Node.js 24 and pnpm 11.22.0. Choose one path from the repository root. Replace the example admin address and open the one-time link privately within 30 minutes. No SMTP, GPU or cloud account is required.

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

Open [Glim on port 5173](http://glim.localhost:5173). To load the Wave 3 bilingual catalog, export the migrated `DATABASE_URL` in that terminal and run `(cd packages/db && pnpm run db:seed)`.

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

Open [Glim on port 8080](http://glim.localhost:8080). See [deployment](docs/deployment.md) for persistent secrets, HTTPS, an isolated preview site, S3, R2 and Aliyun OSS.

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

Nginx serves the web build and optional cross-site sandbox. The API checks permissions before every media read. PostgreSQL holds search data, audit events and background jobs.

[Backup, PITR and alerts](docs/backup-restore.md) · [Security model](docs/security-model.md) · [MCP and Agent Skill](docs/mcp-guide.md) · [中文部署指南](docs/deployment.zh-CN.md)

[Apache-2.0](LICENSE) · [Third-party notices and worker licensing](NOTICE)
