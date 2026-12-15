## Summary

<!-- Briefly describe what changed and why. -->

## Verification

<!-- Check all gates you ran locally. -->

- [ ] `pnpm run check:licenses` & `node --test scripts/check-licenses.test.mjs`
- [ ] `pnpm run check:docs` & `node --test scripts/check-docs.test.mjs`
- [ ] `pnpm run clean && pnpm -r typecheck && pnpm -r build`
- [ ] `pnpm run test`
- [ ] `pnpm run test:authz` / `pnpm run test:security` / `pnpm run test:ops` (as applicable)
- [ ] DB schema unchanged, OR migration + `.down.sql` added and `pnpm run db:generate` (0 drift) + `pnpm run db:rollback-check` passed

## Security & Contract Checks

- [ ] Shared DTOs/enums updated in `@glim/contracts` first
- [ ] Authorization uses `@glim/core` (`policyService` / SQL filters) with zero positive authz caching
- [ ] No secrets, tokens, internal URLs, private media, or machine-local paths included

## Documentation Sync

<!-- Check every doc impacted by this change (or confirm none applies). -->

- [ ] `CHANGELOG.md` (`[Unreleased]`) updated for user-facing or operator-facing changes
- [ ] `docs/user-guide.md` / `docs/user-guide.zh-CN.md` (and `README*.md` if major) updated for UI/workflow/shortcut/role changes
- [ ] `deploy/.env.example` + `docs/deployment.md` / `docs/deployment.zh-CN.md` updated for config/Compose/Nginx/storage/AI changes
- [ ] `docs/security-model.md` / `SECURITY.md` / `AGENTS.md` updated for auth, OAuth, policy, SSRF, sandbox, or encryption changes
- [ ] `docs/mcp-guide.md` + `packages/skill/SKILL.md` + `packages/skill/references/mcp-tools.md` updated for MCP tool/scope/client changes
- [ ] `NOTICE` + `scripts/check-licenses.mjs` updated for new license exceptions or third-party attributions
- [ ] N/A — internal refactor with no user, operator, security, or contract impact
