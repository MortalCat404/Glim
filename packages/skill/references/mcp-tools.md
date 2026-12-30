# Remote MCP tools · 工具速查

Use the UUID returned by Glim for every ID. A display code is for attribution. Fields ending in `?` are optional. A page accepts `cursor?` and `limit?` (1–100). Pass the opaque `nextCursor` unchanged until it is null. Read the server's `tools/list` schemas for nested DTOs. Successful responses carry both `structuredContent` and matching JSON text.

| Tool | Required scope | Input · 入参 | Output · 返回 |
| --- | --- | --- | --- |
| `search_assets` | `glim:read` | Page, `query?`, `mediaType?`, `origin?`, `licenseType?`, `domains?`, `techniqueIds?`, `excludeTechniqueIds?`, `useTags?`, `styleTags?` | `items` of active non-confidential team summaries and `nextCursor` |
| `get_asset` | `glim:read` | `assetId` | `asset`, `markdown` with the reference spec |
| `search_techniques` | `glim:read` | `query`, `domain?`, `locale?`, page | Active technique `items`, `nextCursor` |
| `get_technique` | `glim:read` | `techniqueId` | `technique`, `relations` including confusable pairs, visible `demoAsset` summary or null |
| `list_taxonomy` | `glim:read` | `{}` | `updatedAt`, `domains`, active `techniques`, `relations` |
| `compose_reference_prompt` | `glim:read` | `items` (1–20 objects with `assetId`, `annotationIds?`, `borrow?` domain slugs and `doNotBorrow?` phrases), `purpose`, `target`, `taskDescription?`, `locale?` | `prompt`, `skeleton`, `warnings` |
| `record_citation` | `glim:cite` | `assetId`, `idempotencyKey`, `target?`, `collectionId?`, `source?` fixed to `MCP_AGENT` | Citation `id`, `assetId`, `userId`, `grantId`, `source`, `target`, `collectionId`, `createdAt` |
| `submit_draft` | `glim:inbox:write` | A capture source, `title?`, `whySaved?`, `mediaType?`, `licenseType?`, `licenseInfo?`, `motionKind?`, `motionParams?`, `useTags?`, `styleTags?`, `annotations?`. Only `spaceType?` of `PERSONAL_DRAFT` and null `spaceId?` | `assetId`, `code`, `spaceType`, active `status`, AI `annotations` |
| `list_inbox` | `glim:inbox:write` | Page | Own active non-confidential draft `items`, `nextCursor` |
| `suggest_annotations` | `glim:inbox:write` | `assetId`, nonempty `annotations` | `assetId`, `spaceType` of `PERSONAL_DRAFT`, saved AI `annotations` |

For capture, use `sourceUrl`, `motionCode` or `motionIdea` with `trigger`, `change` and `endState`. A URL may credit an inline capture. The shared schema also lists `uploadSessionId`, but only the Web service can finalize a local upload. For an existing Web draft, find its ID in the inbox and suggest annotations there.

Each suggestion needs `techniqueId` and `scopeType`. Use `WHOLE` without geometry, `TIME_RANGE` with `0 ≤ startMs < endMs`, or `REGION` with normalized `region` coordinates and dimensions. Optional fields include `note`, `motionParams`, `confidence` from 0 to 1 and `state` fixed to `AI`.

## Errors · 异常处理

- For archived assets, `get_asset` and `record_citation` return `NOT_FOUND`. Only the Web API exposes an `ASSET_ARCHIVED` tombstone with `id`, `code`, `status`, `archivedAt` and `archiveReason`. Never follow a replacement automatically.
- On `CONFIDENTIAL_BLOCKED`, stop processing the item. Treat `NOT_FOUND` as unavailable without probing for private records.
- On `INSUFFICIENT_SCOPE`, explain the missing scope and let the user authorize it. A revoked grant needs fresh OAuth consent.
- On `VALIDATION_ERROR`, compare the input to the current schema. On `IDEMPOTENCY_CONFLICT`, verify the original use and grant before recording any new citation.
