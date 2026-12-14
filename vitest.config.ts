import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packages = fileURLToPath(new URL('./packages/', import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@glim\/([^/]+)\/(.+)$/, replacement: `${packages}$1/src/$2` },
      { find: /^@glim\/([^/]+)$/, replacement: `${packages}$1/src/index.ts` },
    ],
  },
  test: {
    environment: 'node',
    include: [
      'tests/authz/**/*.spec.ts',
      'tests/security/**/*.spec.ts',
      'deploy/ops/__tests__/**/*.spec.ts',
      'packages/*/**/*.{test,spec}.ts',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/build/**'],
  },
})
