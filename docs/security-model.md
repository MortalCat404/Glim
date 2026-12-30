# Glim security model · 安全模型

[中文速查](#中文速查) · [Media](#upload-and-media-boundaries) · [Sandbox](#motion-sandbox) · [AI](#optional-ai)

[Deployment](deployment.md) · [MCP access](mcp-guide.md) · [Recovery](backup-restore.md) · [Private reporting](../SECURITY.md)

The API resolves the actor at the start of each request. The shared [policy service](../packages/core/src/policy/policy-service.ts) decides access. The UI can hide a button, but only the server can authorize the action. Keep the API on a private network behind the trusted proxy.

## Role × Space × License

These three dimensions answer different questions. A curator opening a colleague’s private draft and a member opening their own draft receive different answers even if the files have the same license.

| Dimension | Effect |
| --- | --- |
| Role | `MEMBER` can work on their own assets. `CURATOR` and `ADMIN` can curate shared assets and taxonomy. Only an active web `ADMIN` manages instance settings and users. |
| Space | `TEAM_PUBLIC` is team-visible. `PERSONAL_DRAFT` is owner-only, including for administrators. Reserved `PROJECT_SPACE` requires membership while restricted. An elapsed embargo makes the space effectively team-visible. |
| License | `INTERNAL_ORIGINAL` and `COMMERCIAL` retain their recorded terms. `EXTERNAL_INSPIRATION` adds prompt reuse warnings. `CONFIDENTIAL` blocks prompt export, MCP access and AI processing. Authorized web viewers may still see the asset. |

Archived records lose normal read and edit capabilities. Where allowed, a tombstone preserves the reference code and archive context. Grants narrow the available tools. A read scope cannot publish a draft or record a citation. Permission-first [SQL filters](../packages/core/src/policy/sql-filters.ts) restrict search, counts and pagination before results leave PostgreSQL.

## Authentication and revocation

- Production Compose requires an explicit, nonempty `POSTGRES_PASSWORD` for PostgreSQL and the API and worker connection URLs. Generate a unique URL-safe secret before initialization. The [development override](../deploy/docker-compose.dev.yml) uses a public password for disposable local databases only. Rotate any previously shared password in PostgreSQL and update all clients. The local migration banner displays only host, port and database path.
- Public signup and anonymous OAuth registration are disabled. The operator bootstraps the first administrator with a 30-minute link. Administrators deliver standard invitations (72 hours by default) and resets (30 minutes) privately, without SMTP.
- Each link contains a 256-bit random value. Only the SHA-256 digest is stored. A single conditional `UPDATE … RETURNING` consumes an unused, unrevoked, unexpired row. A concurrent redemption cannot reuse it. A password reset clears the user's web sessions in the same transaction.
- Better Auth uses host-only HTTP-only cookies and secure cookies on HTTPS. Mutations check origin. Positive session and permission decisions are never cached. Web, MCP and media requests read current user status and applicable grant state from the primary. An open event stream rechecks its actor as it polls.
- Opaque OAuth credentials are stored as hashes and bound to the issuer and grant. Refresh tokens rotate with no reuse window. Replay revokes the grant. Reauthorization creates a fresh grant. Disabling a user removes web sessions and revokes all grants and OAuth access and refresh tokens atomically. Re-enabling does not restore them.
- A committed revocation denies the **next request**, including a conditional media request. It cannot retract bytes already delivered or undo work a client already copied. After a point-in-time restore, reconcile security changes before admitting traffic.

The API uses `auditService` in the business transaction. MCP calls record outcomes, including denials. Keep access tokens, cookies, keys, invitation and reset links, signed object URLs and request bodies out of diagnostics at every proxy and monitoring layer.

## Upload and media boundaries

The API authorizes a temporary `tmp-uploads/` key. Completion rechecks actor and session ownership. One GET supplies the signature prefix, exact byte count, SHA-256 and ETag. The declared size is an upper bound. The nonzero byte count must match the GET length and any recorded local PUT length. Scriptable uploads such as HTML and SVG are rejected. The server requires the inspected source ETag on a cloud copy. A failed precondition rejects the upload before any asset is created. If no ETag is available, the API rehashes the versioned original. Local temporary keys are create-once. The asset, change event and pg-boss job commit together.

Browsers request `/media/:assetId/:variant/:version`. The API checks identity and policy for GET, HEAD, ranges and validators **before** returning a 304 or an internal `X-Accel-Redirect`. A cache hit cannot bypass the API.

| Representation | Browser policy | Nginx handling |
| --- | --- | --- |
| Active, non-confidential, effectively team-visible derivative | `private, no-cache` and strong SHA-256 ETag | Revalidate on every use. Cloud cache keys bind the versioned path and approved digest. Cache locks coalesce fills. Ranges bypass the shared object cache. |
| Original, personal draft, confidential asset or restricted project | `private, no-store` | No proxy cache. Local wildcard conditional requests can stream directly from the API to avoid an erroneous static 304. |

Only internal locations read media. Nginx drops client cookies and Authorization for signed object requests and hides upstream cookies, redirects, validators and caching headers. The [production reference](../deploy/nginx/nginx.prod.conf) verifies upstream TLS and disables request logging. Keep CDN caching off for authenticated routes. Only the browser upload endpoint needs cross-origin PUT access.

## Worker and network isolation

The Compose worker runs as UID 10001 with a read-only root filesystem, dropped capabilities, no privilege escalation, a bounded private temporary filesystem and CPU, memory and process limits. It invokes ffprobe and FFmpeg directly on local files with a fixed demuxer, file-only protocol allowlist, media limits, two threads and hard timeouts. Workers recheck active status and current version before publishing results. A failed job retains the original, source and reason saved for retry.

The [external fetcher](../apps/worker/src/ssrf.ts) checks all DNS answers, rejects private, loopback, link-local and mapped addresses, pins the selected IP for the socket and revalidates each redirect. The standalone webhook tool also pins DNS, requires HTTPS in production and rejects redirects. It filters [alert details](backup-restore.md#alerts) and redacts credentials and signed URL parameters before formatting and signing. Restrict outbound traffic at the network layer as well. Never allow untrusted users to configure storage or model endpoints.

## Motion sandbox

Use a separate registrable domain, with no app cookies, API proxy or media access. Invalid or missing configuration falls back to a non-executing preview. The host creates a fresh opaque-origin iframe for changed code with `sandbox="allow-scripts"` and `referrerpolicy="no-referrer"`.

Nginx sets [`frame-src`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/frame-src) on the parent HTML to constrain frame loads and subsequent frame navigation to `SANDBOX_ORIGIN`. An empty or malformed origin yields `frame-src 'none'`. The sandbox host serves only `/runner.html` and `/healthz`. Other paths return 404 without a redirect or SPA fallback.

The single-file runner bundles approved libraries locally. Its CSP pins the inline module by SHA-256. A one-shot MessageChannel handshake uses a 256-bit nonce, the expected source window and confirmation through the private port. Only the main origin may embed it. The runner CSP denies network connections, workers, nested frames, objects, forms and base URL changes. Inline execution and evaluation are confined to the isolated runner. Do not add same-origin, navigation or popup privileges. Treat all snippets as untrusted and keep sensitive data out of previews.

The public runner contains no user code. Idle gallery cards have no iframe. The app serves public stills from `/seed-posters/` only for reviewed built-in demos. Matching the asset code and SHA-256 source digest selects a cover. Every request for code or a stored thumbnail still requires authorization. The client clears its in-memory content cache on logout, authorization failure or a change of identity.

## Optional AI

Tagging starts disabled. An administrator can configure a cloud provider or a trusted self-hosted service. The server encrypts stored provider keys with AES-256-GCM using an HKDF-SHA256-derived key. Read responses expose key presence only. A private model endpoint still requires operator controls over access and retention.

The admin connection test probes `/models` with a five-second deadline including DNS. It discards the response body and refuses redirects and URL credentials. `CLOUD_API` always requires public HTTPS. For `SELF_HOSTED`, the API's comma-separated `AI_SELF_HOSTED_ALLOWED_HOSTS` permits exact hosts (all ports) or exact `host:port` pairs to resolve to loopback, RFC 1918 or IPv6 unique-local addresses. The default empty list allows public HTTP(S) only. The API checks every DNS answer, blocks IPv4-mapped IPv6 addresses and cloud metadata even for listed hosts and pins the socket to a checked address. This exception applies only to the connection test. Restrict worker egress independently.

1. **Enqueue** checks the engine and current asset eligibility inside the producing transaction.
2. **Claim** checks status, version, license, embargo and mode before preparing an image or up to nine frames.
3. **Before egress** the worker checks eligibility and settings again. Cloud delivery checks at the DNS-pinned socket and refuses redirects. Self-hosted endpoints are operator-selected and require network isolation.
4. **Before commit** a transaction locks the asset with `FOR UPDATE`, checks the space and settings, and drops ineligible results. Suggestions remain subject to human review.

A change to confidential, archived or restricted state stops subsequent processing at the next check. Bytes already sent cannot be recalled. Classify sensitive material before enabling tagging. See the [worker](../apps/worker/src/ai.ts) and [tagger](../packages/ai/src/tagger.ts).

## 中文速查

- **数据库凭据。** 生产 Compose 强制要求非空的 `POSTGRES_PASSWORD`，首次初始化前生成独立的高强度密码。开发覆盖文件中的公开密码仅供一次性本地实例使用。已初始化的实例须在数据库中轮换密码并同步更新客户端。
- **角色、空间、许可分别判定。** 管理员可以管理成员和设置，但无权查看他人的个人草稿。外部灵感会附加使用提醒。保密素材不允许通过 MCP 读取、导出提示词或交给模型处理。
- **邀请与撤权。** 首位管理员链接有效期 30 分钟，普通邀请默认 72 小时，密码重置默认 30 分钟。服务端只保存随机令牌的摘要，原子更新保证只能使用一次。重置密码撤销已有网页会话。禁用账号会同时撤销网页会话、Agent 授权和 OAuth 令牌。每次请求都要查主库，撤权提交后下一次请求即被拒绝。
- **上传与缓存。** 临时上传结束后，服务端复核归属、文件大小与真实类型。实际字节数须大于零且不超过申报上限，并与存储返回的长度和本地 PUT 记录（如有）一致。验证通过后再生成带摘要和版本的原件。读取媒体先鉴权，再处理范围请求、ETag 或缓存。普通团队衍生文件需要重新验证，原件、个人草稿、保密和仍受限的项目素材禁止缓存。
- **隔离执行。** Worker 以非特权账号处理本地文件，外部下载逐次检查 DNS 并固定连接地址。动效代码只能在独立站点的受限 iframe 中运行，使用一次性 MessageChannel 握手。Nginx 主站通过 `frame-src` 限制 iframe 加载与后续跳转。沙箱站点仅提供 `/runner.html` 与 `/healthz`。站点条件不满足时仅提供静态预览。
- **预览缓存。** 公开的沙箱文件不含用户代码，`/seed-posters/` 仅存放内置公开示例的静帧。素材编号和源码摘要用于匹配封面。每次请求动效代码或受保护的缩略图都要鉴权，退出登录、鉴权失败或切换账号时清空客户端内容缓存。
- **AI 默认关闭。** 入队、领取任务、发送前和提交前都要复核资格。云端请求在固定地址的连接发出前再次检查，提交前锁定素材。状态发生变化后丢弃不合格结果。已经发出的内容无法收回，请先完成保密分级。
- **内网连接测试。** `AI_SELF_HOSTED_ALLOWED_HOSTS` 默认留空。仅管理员的自托管连接测试可按名单访问内网，建议限定端口。逐一检查 DNS 返回地址后固定连接目标，始终拦截 IPv4 映射的 IPv6 地址、云元数据地址和重定向。云端测试仍要求公网 HTTPS。
