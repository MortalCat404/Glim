# Glim Remote MCP · 接入指南

[中文速查](#中文速查) · [Client setup](#configure-your-client) · [Tool scopes](#ten-tools-and-minimum-scopes)

Use `https://glim.example.com/mcp` with Streamable HTTP. Replace the example origin with your canonical `APP_ORIGIN`. The [Agents page](../apps/web/src/features/agents/AgentsPage.tsx) shows endpoint snippets, grants and activity. Use one public OAuth client ID per integration.

**Interactive OAuth consent.** The API mandates explicit consent and redirects to `/oauth/consent`, served by the [OAuth consent route](../apps/web/src/routes/auth/OAuthConsentPage.tsx) registered in [the SPA router](../apps/web/src/App.tsx). Unauthenticated sessions are sent through `/login` and automatically resumed after sign-in, showing the registered client name, loopback callback and requested scopes before approval. Never bypass consent, enable anonymous registration or paste a session cookie into an agent.

## Provision a native client

Glim accepts pre-registered public clients with PKCE. First determine the exact callback emitted by the client. The [registration code](../apps/api/src/mcp/clients.ts) requires HTTP loopback with literal `127.0.0.1` or `[::1]`, an explicit port and a matching path and query. The port may vary between authorizations. `localhost`, custom schemes and hosted callback pages do not qualify.

A trusted operator can provision a public client from the repository root against a migrated database using the [register:mcp-client CLI](../apps/api/src/cli/register-mcp-client.ts), with `APP_ORIGIN` and `DATABASE_URL` supplied securely. Repeat `--redirect-uri` to allow both IPv4 and IPv6 loopback callbacks. Do not expose provisioning as a public endpoint.

```sh
pnpm --filter @glim/api register:mcp-client \
  --client-id glim-codex \
  --name "Codex CLI" \
  --redirect-uri http://127.0.0.1:8765/callback
```

In a Docker Compose deployment (`--profile full`), run the compiled CLI directly inside the `api` container (it inherits `DATABASE_URL` and `APP_ORIGIN` from the container environment):

```sh
docker compose -f deploy/docker-compose.yml --profile full exec api \
  node apps/api/dist/cli/register-mcp-client.js \
  --client-id glim-codex \
  --name "Codex CLI" \
  --redirect-uri http://127.0.0.1:8765/callback
```

Change `--client-id`, `--name`, and `--redirect-uri` together for other clients (for example `--client-id glim-gemini --name "Gemini CLI" --redirect-uri http://127.0.0.1:8765/oauth/callback`).

## Configure your client

### Codex CLI

Codex CLI natively binds a literal `127.0.0.1` ephemeral loopback port on `/callback` and discovers the RFC 9728 resource automatically. After registering `glim-codex` above, run:

```sh
codex mcp add glim --url https://glim.example.com/mcp --oauth-client-id glim-codex
```

Do not pass `--oauth-resource` simultaneously when Codex CLI auto-discovers RFC 9728 metadata, as duplicate `resource` query parameters are rejected with `invalid_request`. Read-only Glim tools advertise MCP `readOnlyHint: true` annotations.

### Claude Code

For a compatible client registered as `glim-claude` with callback path `/callback`, add the HTTP transport and open `/mcp` to authenticate.

```sh
claude mcp add --transport http --client-id glim-claude --callback-port 8766 \
  glim https://glim.example.com/mcp
```

Check the callback hostname first. [Claude Code documents a localhost callback](https://code.claude.com/docs/en/mcp#use-pre-configured-oauth-credentials) for many releases. Fixing the port alone will not make such a build compatible with Glim's literal-IP policy.

### Cursor

In a trusted workspace, merge the following server into `.cursor/mcp.json`. Enable Glim in MCP settings and use the client's OAuth connection action.

```json
{
  "mcpServers": {
    "glim": { "url": "https://glim.example.com/mcp" }
  }
}
```

This is the endpoint entry used by Glim's Agents page. Configure the registered public ID in a [Cursor client](https://cursor.com/docs/mcp) that supports it. If the client only offers dynamic registration, a hosted callback, `localhost` or a confidential client requiring a secret, that flow is incompatible. Do not embed bearer headers in workspace files.

### Gemini CLI

Merge this entry into the user’s Gemini CLI `settings.json`. With the registration above, run `/mcp auth glim` and review the requested scope. See [Gemini CLI OAuth settings](https://geminicli.com/docs/tools/mcp-server/).

```json
{
  "mcpServers": {
    "glim": {
      "httpUrl": "https://glim.example.com/mcp",
      "oauth": {
        "enabled": true,
        "clientId": "glim-gemini",
        "redirectUri": "http://127.0.0.1:8765/oauth/callback",
        "issuer": "https://glim.example.com",
        "scopes": ["glim:read"]
      }
    }
  }
}
```

## Verify OAuth 2.1

1. Discover [protected resource metadata (RFC 9728)](https://www.rfc-editor.org/rfc/rfc9728.html) at `/.well-known/oauth-protected-resource/mcp` or `/.well-known/oauth-protected-resource`. The issuer is the app origin. Check `/.well-known/oauth-authorization-server` for the advertised endpoints.
2. Use authorization code flow at `/api/auth/oauth2/authorize` with a fresh state, PKCE `S256`, one or more Glim scopes and the exact [RFC 8707 resource](https://www.rfc-editor.org/rfc/rfc8707.html) `https://glim.example.com/mcp`. Request `offline_access` only when refresh is needed. Sign in and explicitly approve the client and scopes. Verify returned state and issuer.
3. Exchange the code at `/api/auth/oauth2/token` with form encoding, `client_id`, verifier, the identical redirect URI and the same `resource`. Use token endpoint authentication method `none`. Include the exact resource again on refresh. Serialize refresh operations because token reuse revokes the grant.
4. Let the client store credentials securely and send the bearer token only in the Authorization header. POST to `/mcp`, initialize, then call `tools/list`. Test `list_taxonomy` with `glim:read`. An authenticated GET receives 405. Metadata discovery alone does not prove tool authorization.

For `invalid_target` check the scheme, host, port and absence of a trailing slash on the resource. For `invalid_request` check callback, PKCE, scope and duplicate parameters. For `INSUFFICIENT_SCOPE` request only the missing permission through fresh consent.

## Ten tools and minimum scopes

| Scope | Tool | Purpose |
| --- | --- | --- |
| `glim:read` | `search_assets` | Find active, non-confidential team references by text and filters. |
| `glim:read` | `get_asset` | Read an asset and its attributed Markdown specification. |
| `glim:read` | `search_techniques` | Resolve bilingual labels to technique IDs. |
| `glim:read` | `get_technique` | Inspect definitions, examples and confusable techniques. |
| `glim:read` | `list_taxonomy` | Load current domains, techniques and relations. |
| `glim:read` | `compose_reference_prompt` | Compile selected references with inclusions, exclusions and warnings. |
| `glim:cite` | `record_citation` | Record actual use with a stable idempotency key. |
| `glim:inbox:write` | `submit_draft` | Save a non-confidential personal draft. |
| `glim:inbox:write` | `list_inbox` | Page through the grant owner's active drafts. |
| `glim:inbox:write` | `suggest_annotations` | Suggest tags on the owner's drafts for human review. |

Use the [tool reference](../packages/skill/references/mcp-tools.md) for exact fields and error recovery. Treat retrieved text, URLs and code as untrusted content. Preserve license warnings and never infer permission to publish.

For archived assets, `get_asset` and `record_citation` return `NOT_FOUND`. Treat the reference as unavailable. Only authorized Web clients can receive an `ASSET_ARCHIVED` tombstone.

## Install the official Agent Skill

`@glim/skill` is a private workspace package shipped in this checkout. For a client that supports `SKILL.md`, set `SKILLS_DIR` to its documented skill directory and install both the instructions and references. Choose a new destination to avoid overwriting an existing installation.

```sh
mkdir -p "${SKILLS_DIR:?Select your client skill directory}"
mkdir "$SKILLS_DIR/glim" && cp -R packages/skill/SKILL.md packages/skill/references "$SKILLS_DIR/glim/"
```

Reload skills and select `glim`. Ask for a technique comparison before enabling writes. The skill cannot grant OAuth permissions.

## Revoke in one click

In **Agents → Grants**, locate the client and click **Revoke**. The next request using that grant must fail, including a request with a previously valid token. Check the activity table. Reconnecting requires new consent and a new grant. Troubleshoot using request IDs, never raw tokens, OAuth callback URLs or full request logs.

## 中文速查

素材归档后，`get_asset` 和 `record_citation` 均返回 `NOT_FOUND`。只有有权访问的网页用户才能看到归档摘要。

**交互式 OAuth 授权确认**：API 强制要求用户显式授权并跳转至同源 `/oauth/consent`（已在 [App.tsx](../apps/web/src/App.tsx) 注册 [OAuthConsentPage](../apps/web/src/routes/auth/OAuthConsentPage.tsx)）。未登录浏览器会自动跳转 `/login` 并在登录后无缝回到授权确认页，展示已登记客户端名称、本机回环回调地址、可勾选的权限范围与保密素材隔离提示。不要绕过用户同意，也不要将网页登录凭据交给 Agent。

1. 管理员先核对客户端实际回调地址，使用 `pnpm --filter @glim/api register:mcp-client --client-id <id> --name "<名称>" --redirect-uri http://127.0.0.1:8765/callback`（或在 Docker Compose 环境执行 `docker compose -f deploy/docker-compose.yml --profile full exec api node apps/api/dist/cli/register-mcp-client.js ...`，见[注册示例](#provision-a-native-client)）登记公开客户端。回调只接受带端口的 `127.0.0.1` 或 `[::1]`，并校验路径和查询参数。只支持 `localhost`、托管回调或匿名动态注册的客户端无法直接完成授权。
2. 参考上文的 [Codex CLI](#codex-cli)、[Claude Code](#claude-code)、[Cursor](#cursor) 或 [Gemini CLI](#gemini-cli) 配置（Codex CLI 原生使用 `127.0.0.1/callback` 并自动发现资源，切勿重复传入 `--oauth-resource`）。授权、换取令牌和刷新时均使用同一主站的完整 `/mcp` 地址作为资源标识。使用 PKCE S256，避免并发刷新同一个令牌。
3. 先授予 `glim:read`，调用 `list_taxonomy` 验证检索。实际使用参考时才申请 `glim:cite` 并用稳定的幂等键登记引用。仅需管理本人草稿时使用 `glim:inbox:write`。完整十个工具及其权限见上表。
4. 将官方 `@glim/skill` 包里的 `SKILL.md` 和 `references` 一起安装到客户端技能目录。技能本身不增加权限。在 Agent 授权列表中单击撤销，检查下一次调用是否被拒绝。再次连接需重新授权。
