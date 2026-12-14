import { parseArgs } from 'node:util'
import { createDb, type GlimDb } from '@glim/db'
import { z } from 'zod'
import { AuthError } from '../auth/common.js'
import { createInvite } from '../auth/invites.js'
import { appOriginSchema } from '../config.js'

export async function bootstrapAdmin(db: GlimDb, appOrigin: string, email: string, name?: string) {
  const origin = appOriginSchema.parse(appOrigin)
  const invite = await createInvite(db, null, { role: 'ADMIN', email, name })
  return origin + invite.invitePath
}

async function main() {
  const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } })
  const email = z.email().parse(values.email)
  const origin = appOriginSchema.parse(process.env.APP_ORIGIN)
  const db = createDb()
  try {
    process.stdout.write(await bootstrapAdmin(db, origin, email, values.name) + '\n')
  } finally {
    await db.$client.end()
  }
}

if (import.meta.main) {
  main().catch(error => {
    const initialized = error instanceof AuthError && error.code === 'CONFLICT'
    process.stderr.write(initialized ? 'An administrator already exists.\n' :
      'Bootstrap failed. Check --email, APP_ORIGIN, DATABASE_URL and migrations.\n')
    process.exitCode = 1
  })
}
