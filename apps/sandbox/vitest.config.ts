import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  root: fileURLToPath(new URL('../', import.meta.url)),
  cacheDir: fileURLToPath(new URL('./node_modules/.vite', import.meta.url)),
  esbuild: { jsx: 'automatic' },
  test: {
    environment: 'node',
    include: ['sandbox/src/**/*.spec.ts', 'web/src/components/sandbox/**/*.spec.ts'],
  },
})
