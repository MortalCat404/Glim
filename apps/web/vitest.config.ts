import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'
import { translations } from './vite.config.js'

export default defineConfig({
  plugins: [translations()],
  resolve: {
    alias: {
      '@glim/contracts': fileURLToPath(new URL('../../packages/contracts/src/index.ts', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.{spec,test}.{ts,tsx}'],
    restoreMocks: true,
    unstubGlobals: true,
  },
})
