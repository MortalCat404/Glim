# Security policy

## Report privately

Open the repository's **Security** tab and choose **Report a vulnerability**.
If private reports are unavailable, contact a maintainer through a private
channel listed on their profile. If no channel is listed, request a private
contact in a public issue without mentioning the affected feature or exploit.
Keep vulnerability details, reproductions and patches private until a coordinated
disclosure date is agreed.

Include the affected revision, deployment mode, required privileges, expected
and observed behavior, impact and minimal reproduction using synthetic data.
Redact headers, cookies, tokens, webhook URLs, personal data and media.
If credentials were exposed, revoke them immediately. Maintainers will confirm
the impact privately, coordinate a fix and publish remediation guidance.

## Security boundaries

These boundaries are actively enforced across Glim's Web SPA, REST API, Media
Gateway, Worker, Cross-Site Sandbox, Optional AI Engine, and Remote MCP server
(see [Security model](docs/security-model.md) for architecture details). Please
report any violation or bypass privately:

- **0-SMTP invitations and resets.** An administrator shares a one-time link
  privately. Generate 256 random bits, store only the SHA-256 digest, and check
  expiry, revocation and single use in one atomic operation. Default lifetimes
  are 72 hours for invites and 30 minutes for resets. Revoke existing sessions
  after a password reset. Never log a link or its token.
- **OAuth 2.1 and Remote MCP.** Require PKCE S256 and validate issuer, audience,
  account status, the active grant, resource permissions and tool scope on every
  request. Separate `glim:read`, `glim:cite` and `glim:inbox:write`. After
  revocation commits, deny the next request, including refreshes. Do not cache
  positive authorization decisions or forward bearer tokens to other services.
- **Confidential assets.** Exclude confidential data and its derivatives from
  cloud AI and Remote MCP. Check current policy when queuing a job, when claiming
  it, immediately before transmission and before saving results. Abort and discard
  results when access changes. Authorize media before any cache, range or 304
  response. Use `private, no-store` for confidential content.
- **Upload integrity.** Bind cloud copies to the ETag of the inspected stream.
  Reject failed preconditions and verify the copied digest when no ETag is available.
- **AI connectivity tests.** Only the admin `SELF_HOSTED` probe can use private
  destinations listed in `AI_SELF_HOSTED_ALLOWED_HOSTS`. Reject IPv4-mapped IPv6 addresses,
  metadata and redirects. Validate every DNS answer and pin the connection. Cloud probes
  always require public HTTPS.
- **UI motion sandbox.** Use a separate registrable site in production, host-only
  session cookies on the main site, an iframe with only `allow-scripts`, and a
  restrictive CSP with explicit frame ancestors. Block network connections,
  workers, nested frames, form submission and external media. Keep credentials
  and private media out of the sandbox. Disable live execution on single-site
  deployments. Changing the port does not isolate cookies. The cacheable
  runner contains no tenant data. Only reviewed, redistributable demo stills
  belong in `/seed-posters/`. Serve protected thumbnails through `/media/`.

The Compose credentials and HTTP origins are for loopback development only.
Keep `deploy/.env` private and replace the sample credentials before sharing
an instance. Configure TLS and verify site separation before enabling previews.
