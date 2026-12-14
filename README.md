# Glim (拾灵)

[简体中文](README.zh-CN.md) · [Contributing](CONTRIBUTING.md) · [Security](SECURITY.md)

Glim is a self-hosted visual memory for teams. The goal is to help a teammate find
a reference, understand the technique behind it, and turn the parts they want to
reuse into a prompt with traceable sources.

**Wave 0** provides the workspace, license checks, PostgreSQL and two Nginx health
endpoints. The application, authentication, media processing and interactive
sandbox are planned. The local stack currently returns 404 at `/`.

## 30-second local quickstart

Run from the repository root with Docker Compose v2 or later. The first image
download may take longer. Local storage needs no cloud account or AI key.

```sh
cp -n deploy/.env.example deploy/.env
STORAGE_DRIVER=local docker compose -f deploy/docker-compose.yml up -d --wait
curl -fsS -H 'Host: glim.localhost' http://127.0.0.1:8080/healthz
curl -fsS -H 'Host: glim-sandbox.localhost' http://127.0.0.1:8080/healthz
```

Both requests should print `ok`. The Host headers work even without local DNS.
Run `docker compose -f deploy/docker-compose.yml down` to stop the stack and keep
the named volumes.

Edit `deploy/.env` for your instance. Set `APP_NAME` (default `Glim`), `APP_ORIGIN`,
`SANDBOX_ORIGIN` and optional `WEBHOOK_*` settings there. Keep the origin URLs in
sync with `HTTP_PORT`, and update `DATABASE_URL` if you change the database settings.
Only the origins and database settings are used by the current services.
The published ports bind to loopback. The sample credentials are for local use only.

## Product design

- **No AI required.** A controlled Chinese and English visual taxonomy maps everyday
  terms to techniques. The prompt compiler combines selected references, timing
  and usage constraints without a model.
- **Optional AI.** The engine defaults to `AI_ENGINE_MODE=DISABLED`. Confidential
  assets must never go to a cloud model, even when a job was queued before the
  asset became confidential.
- **Private access.** Administrators share single-use invitations and password
  resets without SMTP. Remote MCP clients use OAuth 2.1 with separate read,
  citation and inbox scopes. Revocation takes effect on the next request.
- **UI motion.** Live previews require an isolated sandbox site. Leave
  `SANDBOX_ORIGIN` empty for single-domain hosting. The planned fallback shows
  recordings, easing curves and source code without executing it.

## Four-container architecture

| Service | Responsibility | Availability |
| --- | --- | --- |
| Nginx | Main and sandbox origins, later the media gateway | Wave 0 |
| PostgreSQL 17 | Durable data, search and job queue, with no Redis | Wave 0 |
| `glim-api` | Web API, authorization, prompt compilation and Remote MCP | Planned |
| `glim-worker` | Media processing and optional background analysis | Planned |

Nginx mounts `glim_local_storage` read-only. The volume is private and has no
public file route. PostgreSQL persists data in `glim_pg_data`.

## Monorepo

| Path | Contents |
| --- | --- |
| `apps/*` | Planned web, sandbox, API and worker applications |
| `packages/*` | Planned shared `@glim/*` contracts, database and domain code |
| `deploy/*` | Compose, Nginx and example environment settings |
| `tests/*` | Planned authorization and integration suites |
| `scripts/*` | Dependency license checks and their regression tests |

Glim uses the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for third-party
attributions and worker image licensing. Report vulnerabilities [privately](SECURITY.md).
