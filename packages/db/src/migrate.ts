import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { createDb } from './client.js'

const db = createDb()
try {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../drizzle/', import.meta.url)) })
  console.log('Glim database migrations applied.')
} finally {
  await db.$client.end()
}
