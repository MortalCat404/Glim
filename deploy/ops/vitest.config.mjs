// The repository's default test globs cover packages and authorization only.
export default {
  test: { environment: 'node', include: ['deploy/ops/__tests__/ops.spec.ts'] },
}
