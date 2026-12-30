# Deploy Glim

[简体中文](deployment.zh-CN.md) · [User guide](user-guide.md) · [Backup and recovery](backup-restore.md) · [Security model](security-model.md) · [MCP](mcp-guide.md)

Start in the repository root with Node.js 24 and pnpm 11.22.0. For a first deployment, budget 4 vCPUs and 16 GB RAM, plus space for media, database, WAL and Nginx cache. PostgreSQL 17 stores the job queue. You can start without a separate identity service or model server.

## 1. Develop without Docker

Run as a non-root user. Install PostgreSQL 17 with `pg_trgm` available, FFmpeg and ffprobe. Start PostgreSQL and allow your local role to connect and run migrations. These commands assume the OS username matches the role. Skip database creation if already done.

```sh
pnpm install --frozen-lockfile
createdb -h 127.0.0.1 glim
export DATABASE_URL=postgresql://127.0.0.1:5432/glim
export APP_ORIGIN=http://glim.localhost:5173
export NODE_OPTIONS=--conditions=@glim/source
pnpm run dev:local
```

The runner expects a running database. It migrates, builds a missing sandbox runner, then starts the API on 3000, the worker, Vite on 5173 and a separate preview server on 5174. It keeps development credentials and media in the ignored `.glim-local` directory. The source condition lets TypeScript scripts resolve workspace packages on a clean checkout.

In a second terminal, use the same settings. Replace the email with your own.

```sh
DATABASE_URL=postgresql://127.0.0.1:5432/glim APP_ORIGIN=http://glim.localhost:5173 \
  NODE_OPTIONS=--conditions=@glim/source pnpm --filter @glim/api bootstrap:admin --email admin@example.org
```

Open the one-time link in a private browser session within **30 minutes**, set a password of at least ten characters and visit [Discover](http://glim.localhost:5173/discover). No SMTP or default password is involved. Keep the link out of logs, support requests and shared terminals. Use Admin for subsequent invitations and resets. Stop the runner with Ctrl+C.

## 2. Run all four containers locally

Use a fresh shell, Docker Compose v2 and OpenSSL on a disposable development host. Stop any server occupying port 5432 or adjust `POSTGRES_PORT` and the host-side `DATABASE_URL` together. The [development override](../deploy/docker-compose.dev.yml) assigns the public password `local` to PostgreSQL, API and worker. Never use it with a shared instance or production volumes.

Compose [expands variables in each file before merging](https://docs.docker.com/reference/compose-file/interpolation/). Export the disposable password in this shell first so the required check in the base file passes. To start only PostgreSQL and Nginx, use `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml up -d` after the export.

```sh
pnpm install --frozen-lockfile
cp -n deploy/.env.example deploy/.env
export POSTGRES_PASSWORD=local
pnpm --filter @glim/sandbox build
VITE_SANDBOX_ORIGIN=http://glim-sandbox.localhost:8080 pnpm --filter @glim/web build
export AUTH_SECRET="$(openssl rand -hex 32)" API_UPSTREAM=api:3000 STORAGE_DRIVER=local
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full up -d --build --wait
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

The full profile starts PostgreSQL, Nginx, the API (including migrations) and the worker. Without it only PostgreSQL and Nginx start. The SPA and runner are host builds mounted read-only. Rebuild them after changing their source or preview origin. Open [the app](http://glim.localhost:8080) and check [API health](http://glim.localhost:8080/api/auth/ok). If local DNS needs help, map both `glim.localhost` and `glim-sandbox.localhost` to loopback.

Keep `AUTH_SECRET` stable across restarts to preserve sessions. `docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.dev.yml --profile full down` keeps `glim_pg_data` and `glim_local_storage`. Back up both. Close the development shell before deploying elsewhere.

### Built-in seed catalog

After migration and administrator setup, export `DATABASE_URL` for the database you intend to populate. For Compose use the host-side address. Run the seed script from the repository root to load 232 bilingual techniques (organized into 6 active pack-aligned visual domains across 11 schema domains, with empty legacy domains hidden in the UI), 262 relations, 264 interactive Motion Prompt demos (MIT) and the UI Components example collection.

The web build includes static covers for both the previous and optimized versions of the built-in demos. To update the Canvas code stored in an existing database, review and back up any local changes first. Rerunning the seed script can overwrite edits to the code and metadata of these demos.

```sh
pnpm run db:seed
```

Check Discover and the technique relations after import. Use a test database first.

## Production checklist

### PostgreSQL and container limits

The [base Compose file](../deploy/docker-compose.yml) targets PostgreSQL 17 on a 16 GB NVMe host. Leave the following variables empty to use the defaults. The development file replaces the full PostgreSQL command, so check for exported production overrides before starting a small VM.

| Variable | Production | Development |
| --- | --- | --- |
| `PG_SHM_SIZE` | 1g | 128m |
| `PG_SHARED_BUFFERS` | 3GB | 128MB |
| `PG_WORK_MEM` | 8MB | 4MB |
| `PG_MAINTENANCE_WORK_MEM` | 512MB | 64MB |
| `PG_RANDOM_PAGE_COST` | 1.1 | 4 |
| `PG_LOG_MIN_DURATION_MS` | 500 | -1 (disabled) |

`PG_SHM_SIZE` sets the PostgreSQL container’s `/dev/shm` limit for dynamic shared memory used by parallel queries. It is independent of `PG_SHARED_BUFFERS`.

Budget work memory per sort or hash operation across concurrent sessions. Slow statement logs omit bind values. Keep SQL logs private. The API applies migration `0005_asset_search_indexes` on startup. Allow time for two partial indexes to build before sending traffic to a large library.

All four services restart unless manually stopped and define Docker healthchecks: PostgreSQL runs `pg_isready`, Nginx serves `/healthz`, the API serves a database-backed `GET /healthz` probe on loopback port `3000` (gracefully closing active SSE streams on `SIGTERM`), and the worker writes a fresh DB-verified heartbeat to `/tmp/glim-worker.health` while running periodic background cleanup for abandoned `tmp-uploads/*` objects, old `domain_events` (>24h), and long-expired sessions/tokens/invites/resets (preserving `audit_logs`, `agent_grants`, and completed assets). CPU, memory and PID limits are 3 / 8 GiB / 256 for PostgreSQL, 1 / 512 MiB / 128 for Nginx, 2 / 2 GiB / 128 for the API and 2 / 4 GiB / 128 for the worker. The API runs with a read-only root, no Linux capabilities and no privilege escalation. Its private `/tmp` holds up to 256 MiB. Both the API and worker emit sanitized single-line JSON logs (with `requestId` on unhandled 500 errors and tokens/credentials/invite URLs redacted). Keep the local storage volume writable for UID 10001 when using local media.

### Origins, credentials and storage

Export `GLIM_SITE_DIR` with an absolute path to a private directory outside the checkout. Keep real settings and certificate files outside version control and the image build context. Protect `$GLIM_SITE_DIR/.env` with mode 0600 or supply values through your secrets manager. Avoid shell tracing and printing expanded Compose configurations. Clear overrides from earlier development shells.

- Set `POSTGRES_DB`, `POSTGRES_USER` and a unique, URL-safe `POSTGRES_PASSWORD` **before first initialization**. Compose rejects a missing or empty password for every storage driver. There is no default. The API and worker interpolate it directly into their connection URI. Supply a matching host-side `DATABASE_URL` for operator tools. Rotate any previously initialized development password in PostgreSQL itself and update all clients.
- Provide an independent, persistent `AUTH_SECRET` of at least 32 random characters. Generate secrets separately, for example with `openssl rand -hex 32` in a protected provisioning step. Set `API_UPSTREAM=api:3000`, `APP_ORIGIN=https://glim.example.com` and `SANDBOX_ORIGIN=https://glim-sandbox.example.net`, replacing both examples. Use canonical origins without trailing slashes.
- Keep PostgreSQL, the API and the worker off the public network. The storage overlays use [Compose list replacement](https://docs.docker.com/reference/compose-file/merge/) and require Compose **2.24.4+**. They remove the local media mount from Nginx and supply storage keys only to the API and worker. Leave unused provider credentials unset.
- Keep the bucket private. Scope access to temporary uploads and Glim media prefixes for the necessary reads, writes, server-side copies and cleanup. Allow browser CORS `PUT` from the exact app origin with the signed content type and required provider headers. A public endpoint means reachable over HTTPS. Anonymous object reads stay disabled. Back up assets before switching drivers. Changing drivers does not copy existing objects.

| Overlay | Values in the deployment environment |
| --- | --- |
| [S3](../deploy/docker-compose.s3.yml) | `S3_ENDPOINT` (browser HTTPS origin), `S3_REGION`, `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`. Optional `S3_INTERNAL_ENDPOINT` defaults to the public origin. `S3_FORCE_PATH_STYLE` defaults to `false`. |
| [Cloudflare R2](https://developers.cloudflare.com/r2/api/s3/api/) | Use the S3 overlay with the account S3 API endpoint, `S3_REGION=auto` and bucket-scoped keys. Select path style if required by the endpoint. |
| [Aliyun OSS](../deploy/docker-compose.aliyun-oss.yml) | `OSS_REGION`, `OSS_BUCKET`, `OSS_ACCESS_KEY_ID`, `OSS_ACCESS_KEY_SECRET`, `OSS_ENDPOINT` for signed browser uploads and `OSS_INTERNAL_ENDPOINT` for the [same-region VPC route](https://www.alibabacloud.com/help/en/oss/user-guide/regions-and-endpoints). Use HTTPS for both. |

The API signs server reads against the internal endpoint. Verify that Nginx, API and worker can resolve and reach it and trust its certificate. With same-region OSS routing, these reads avoid public network egress. Browser traffic and other provider charges still depend on the deployment.

Cloud storage must enforce source ETag conditions on server-side copies. Test that overwriting the temporary object makes a copy with the old ETag fail with HTTP 412. When the inspection GET has no ETag, Glim verifies the copied object's SHA-256 with a second read.

For a loopback storage smoke test, use the local origins, supply the required settings through the process environment, and run **one** of the following. These commands retain the development Nginx configuration.

```sh
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.s3.yml --profile full up -d
docker compose -f deploy/docker-compose.yml -f deploy/docker-compose.aliyun-oss.yml --profile full up -d
```

### HTTPS and optional motion previews

Copy [nginx.prod.conf](../deploy/nginx/nginx.prod.conf) into your private deployment as `$GLIM_SITE_DIR/site-nginx.conf`. Replace both placeholder hosts. Keep the `${PARENT_FRAME_SRC}` placeholder and sandbox markers intact. The mounted `start.sh` renders the parent and runner policies from the configured origins. Supply trusted chains and private keys under `$GLIM_SITE_DIR/tls/{app,sandbox}/{fullchain.pem,privkey.pem}`. Use a third, site-specific Compose file called `$GLIM_SITE_DIR/site.yml`. Paths resolve from the first Compose file. The configuration mount replaces the existing target.

```yaml
services:
  nginx:
    ports: ["443:443"]
    volumes:
      - "${GLIM_SITE_DIR:?Set the site directory}/site-nginx.conf:/etc/nginx/nginx.conf:ro"
      - "${GLIM_SITE_DIR:?Set the site directory}/tls:/etc/nginx/tls:ro"
```

A sandbox needs a **different registrable domain**. A sibling subdomain or different port does not qualify. For a single site, change the export below and explicitly set both `SANDBOX_ORIGIN` and `VITE_SANDBOX_ORIGIN` to empty and omit the sandbox certificates. The startup script removes the marked server. The web build shows a non-executing fallback. Otherwise set the build-time origin to the same value as the runtime one.

Verify that the app HTML response has `frame-src` limited to the sandbox origin, or `'none'` when disabled. On the sandbox host only `/runner.html` and `/healthz` should succeed. Check that `/` and `/assets/test.js` return 404 without a redirect.

Both Nginx configurations enable gzip for HTML, CSS, JavaScript, JSON and SVG responses of at least 1 KiB. The production sandbox's `/runner.html` and the app's `/seed-posters/` files use `public, max-age=3600, must-revalidate`. Allow up to an hour for browsers to pick up replacements. Preserve the API's cache headers on authenticated routes, including `/media/`.

The production template enables HTTP/2 on both TLS sites. Only fingerprinted files under `/assets/` receive a one-year immutable cache policy. Per-IP limits average 5 requests/s for auth, 10 for uploads, 20 for MCP and 60 across `/api/`. Bursts beyond the configured allowance return HTTP 429. Media is excluded. Check shared egress addresses before adjusting limits; when running behind a trusted CDN or load balancer, uncomment and scope `set_real_ip_from` / `real_ip_header` in `site-nginx.conf` so rate limits use client IPs instead of the shared proxy IP. Access logging is off and critical errors go to stderr.

Run the install step from the quickstart first. Select the S3 file below or change `STORAGE_OVERLAY` to `deploy/docker-compose.aliyun-oss.yml`. Replace the sample host and email. Run the last command only on a fresh instance, in a private terminal.

```sh
export VITE_SANDBOX_ORIGIN=https://glim-sandbox.example.net
pnpm --filter @glim/sandbox build
pnpm --filter @glim/web build
export STORAGE_OVERLAY=deploy/docker-compose.s3.yml
docker compose --env-file "$GLIM_SITE_DIR/.env" -f deploy/docker-compose.yml \
  -f "$STORAGE_OVERLAY" -f "$GLIM_SITE_DIR/site.yml" --profile full up -d --build --wait
docker compose --env-file "$GLIM_SITE_DIR/.env" -f deploy/docker-compose.yml \
  -f "$STORAGE_OVERLAY" -f "$GLIM_SITE_DIR/site.yml" --profile full exec api \
  node apps/api/dist/cli/bootstrap-admin.js --email admin@example.org
```

For local disk in production keep `STORAGE_DRIVER=local`, omit the storage overlay in both commands and retain Nginx's read-only media volume. Bind the health port only on loopback. Renew certificates before expiry. Check TLS 1.2/1.3, HSTS coverage of subdomains, the API health route, a private upload and preview, and rejection of direct `/_internal/` requests. Test logout followed by a conditional media read. Disable request URL logging on any outer proxy too. Complete a [restore drill](backup-restore.md) before cutover.

### Optional AI

For a private `SELF_HOSTED` connection test, set `AI_SELF_HOSTED_ALLOWED_HOSTS` on the API and recreate that service. Use comma-separated exact hosts or `host:port` entries, for example `ollama.internal:11434,127.0.0.1:11434`. A bare host or IPv6 address such as `::1` permits every port. Prefer an explicit port such as `[::1]:11434`. Loopback points to the API container itself. An empty list blocks private probes. This setting affects only `POST /api/v1/admin/ai/test`. Cloud probes always require public HTTPS. Worker inference retains its own network controls.

The database setting defaults to `DISABLED`. For tagging, provide the same persistent `MASTER_ENCRYPTION_KEY` (at least 32 characters) to API and worker before saving credentials. Back it up separately. Admin writes model settings to PostgreSQL. Editing sample `AI_ENGINE_*` environment values alone does not enable tagging.

Choose `CLOUD_API` for a public HTTPS model endpoint or `SELF_HOSTED` for an operator-controlled endpoint reachable by the worker. Configure an OpenAI-compatible vision model with structured output, base URL and optional key. Never put credentials in URLs. Keys use HKDF-SHA256 and AES-256-GCM at rest. Test with a non-confidential image first. Review suggestions before confirming them. See the [four eligibility checks](security-model.md#optional-ai).

### Worker image redistribution

Glim source is Apache-2.0. The worker invokes Debian FFmpeg and ffprobe as separate processes. The actual [FFmpeg build](https://ffmpeg.org/legal.html) may include GPL components. Inspect `ffmpeg -buildconf` and retain the exact component versions, applicable notices, licenses, corresponding source, patches and build instructions for redistributed images. Never distribute a nonfree build. Apache-2.0 sharp loads LGPL-3.0-or-later libvips dynamically. Preserve replacement rights and required source availability. See [NOTICE](../NOTICE) before publishing an image.
