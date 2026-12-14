import { paraglideVitePlugin } from '@inlang/paraglide-js'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defaultClientConditions, defineConfig, loadEnv } from 'vite'

export function translations() {
  return paraglideVitePlugin({
    project: './project.inlang',
    outdir: './src/i18n/paraglide',
    outputStructure: 'locale-modules',
    strategy: ['baseLocale'],
    isDevelopment: 'false',
    emitTsDeclarations: true,
    emitPrettierIgnore: false,
    emitReadme: false,
  })
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['SANDBOX_ORIGIN', 'VITE_SANDBOX_ORIGIN'])
  const apiProxyTarget = process.env.API_PROXY_TARGET || 'http://127.0.0.1:3000'
  return {
    define: {
      'import.meta.env.VITE_SANDBOX_ORIGIN': JSON.stringify(env.VITE_SANDBOX_ORIGIN ?? env.SANDBOX_ORIGIN ?? ''),
    },
    server: {
      allowedHosts: ['glim.localhost', 'localhost', '127.0.0.1'],
      proxy: {
        '/api': { target: apiProxyTarget, changeOrigin: false },
        '/media': { target: apiProxyTarget, changeOrigin: false },
        '/mcp': { target: apiProxyTarget, changeOrigin: false },
        '/.well-known': { target: apiProxyTarget, changeOrigin: false },
      },
    },
    resolve: { conditions: ['@glim/source', ...defaultClientConditions] },
    build: {
      rollupOptions: {
        output: { manualChunks: { react: ['react', 'react-dom/client'] } },
        onwarn(warning, warn) {
          // Zod 4.6.7 mentions PURE in prose in these two comments. Keep
          // diagnostics for real misplaced annotations (including Zod's).
          if (warning.code === 'INVALID_ANNOTATION' && warning.id?.includes('/zod/v4/core/')
            && (warning.message.includes('Anchors a pattern source.')
              || warning.message.includes('Wrapped in a `@__PURE__` IIFE:'))) return
          warn(warning)
        },
      },
    },
    plugins: [
      react(),
      tailwindcss(),
      translations(),
    ],
  }
})
