import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const packages = fileURLToPath(new URL('../../packages/', import.meta.url))

export default defineConfig({
  resolve: {
    alias: [
      { find: /^@glim\/([^/]+)\/(.+)$/, replacement: `${packages}$1/src/$2` },
      { find: /^@glim\/([^/]+)$/, replacement: `${packages}$1/src/index.ts` },
    ],
  },
  test: { include: ['src/**/*.{test,spec}.ts'], testTimeout: 20_000 },
})
