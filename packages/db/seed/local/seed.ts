import { parseArgs } from 'node:util'
import { createDb } from '../../src/client.js'
import { seedLocalTestFixtures } from './index.js'

async function main() {
  const { values } = parseArgs({
    options: {
      'with-media': { type: 'boolean' },
      'storage-root': { type: 'string' },
    },
  })
  const db = createDb()
  try {
    const report = await seedLocalTestFixtures(db, {
      withMedia: values['with-media'] ?? false,
      storageRoot: values['storage-root'] ?? process.env.LOCAL_STORAGE_ROOT ?? '',
    })
    console.log('Glim local test fixtures', report)
  } finally {
    await db.$client.end()
  }
}

main().catch((error: unknown) => {
  const cause = error instanceof Error ? error.cause : undefined
  if (cause && typeof cause === 'object' && 'code' in cause) {
    console.error('Local test fixtures transaction failed', cause.code, 'constraint' in cause ? cause.constraint : '')
  } else {
    console.error(error instanceof Error ? error.message.split('\n')[0] : 'Local test fixtures seed failed')
  }
  process.exitCode = 1
})
