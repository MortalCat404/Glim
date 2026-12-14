// Read the flat, text-only catalogs locally. Builds must not download executable plugins.
export default {
  key: 'plugin.glim.flatJson',
  toBeImportedFiles: ({ settings }) =>
    settings.locales.map(locale => ({ locale, path: './messages/' + locale + '.json' })),
  importFiles({ files, settings }) {
    const ids = new Set()
    const messages = []
    const variants = []
    for (const { locale, content } of files) {
      const catalog = JSON.parse(new TextDecoder().decode(content))
      for (const [id, value] of Object.entries(catalog)) {
        if (typeof value !== 'string' || !value.trim()) throw new Error('Invalid translation: ' + id)
        ids.add(id)
        messages.push({ bundleId: id, locale, selectors: [] })
        variants.push({
          messageBundleId: id, messageLocale: locale, matches: [], pattern: [{ type: 'text', value }],
        })
      }
    }
    if (!ids.size || messages.length !== ids.size * settings.locales.length) {
      throw new Error('All locales must provide the same message keys')
    }
    const bundles = [...ids].map(id => ({ id, declarations: [] }))
    return { bundles, messages, variants }
  },
}
