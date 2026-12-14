import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

// An allow-scripts-only document has an opaque origin. An external module
// would need CORS for Origin: null. Pin the entire local bundle by hash instead.
function inlineRunner(): Plugin {
  return {
    name: 'glim-inline-runner',
    enforce: 'post',
    apply: 'build',
    generateBundle(_, bundle) {
      const html = bundle['runner.html']
      const chunks = Object.values(bundle).filter(item => item.type === 'chunk')
      const entry = chunks[0]
      if (html?.type !== 'asset' || chunks.length !== 1 || !entry?.isEntry
        || entry.imports.length || entry.dynamicImports.length) {
        this.error('The motion runner must contain one self-contained entry.')
      }
      const script = entry.code.replace(/<\/script/gi, '<\\/script').replace(/\r\n?/g, '\n')
      const hash = createHash('sha256').update(script).digest('base64')
      const shell = String(html.source)
        .replace(/<script\b[^>]*\bsrc="[^"]+"[^>]*><\/script>/, '')
        .replace("script-src 'self'", `script-src 'sha256-${hash}'`)
      if (!shell.includes(hash) || /<(?:script|link)\b|@import\s|url\(\s*["']?https?:/i.test(shell)
        || /(?:@import\s+(?:url\()?|url\()\s*["']?https?:\/\//i.test(script)) {
        this.error('Unexpected network resource or missing CSP in runner.html')
      }
      html.source = shell.replace('</body>', () => `<script type="module">${script}</script></body>`)
      delete bundle[entry.fileName]
    },
  }
}

export default defineConfig({
  base: './',
  plugins: [react(), inlineRunner()],
  // The pinned Sucrase parser subpaths have a matching ESM build.
  resolve: { alias: [{ find: /^sucrase\/dist\/parser\//, replacement: 'sucrase/dist/esm/parser/' }] },
  build: {
    outDir: 'dist',
    modulePreload: false,
    rollupOptions: {
      input: fileURLToPath(new URL('./runner.html', import.meta.url)),
      output: { inlineDynamicImports: true },
    },
  },
})
