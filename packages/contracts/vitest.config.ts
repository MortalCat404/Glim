import { defineConfig } from 'vitest/config'

// The workspace-level globs are relative to the repository root.
export default defineConfig({
  test: { include: ['src/**/*.{test,spec}.ts'] },
})
