import { parseArgs } from 'node:util'
import { createDb, type GlimDb } from '@glim/db'
import { appOriginSchema } from '../config.js'
import { registerMcpClient, registeredClientSchema } from '../mcp/clients.js'

export interface RegisterMcpClientOptions {
  appOrigin: string
  clientId: string
  name: string
  redirectUris: string[]
}

export function parseRegisterMcpClientArgs(argv: string[], env: NodeJS.ProcessEnv = process.env): RegisterMcpClientOptions {
  const { values } = parseArgs({
    args: argv,
    options: {
      'client-id': { type: 'string' },
      name: { type: 'string' },
      'redirect-uri': { type: 'string', multiple: true },
      'app-origin': { type: 'string' },
    },
  })
  const appOrigin = appOriginSchema.parse(values['app-origin'] ?? env.APP_ORIGIN)
  const client = registeredClientSchema.parse({
    clientId: values['client-id'],
    name: values.name,
    redirectUris: values['redirect-uri'] ?? [],
  })
  return { appOrigin, ...client }
}

export async function registerMcpClientCli(db: GlimDb, options: RegisterMcpClientOptions) {
  await registerMcpClient(db, options.appOrigin, {
    clientId: options.clientId,
    name: options.name,
    redirectUris: options.redirectUris,
  })
  return `Registered MCP client ${options.clientId} (${options.name}) for ${options.appOrigin}/mcp`
}

function isDuplicateClientError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false
  if ('code' in error && (error as { code?: unknown }).code === '23505') return true
  if ('cause' in error) return isDuplicateClientError((error as { cause?: unknown }).cause)
  return false
}

async function main() {
  const options = parseRegisterMcpClientArgs(process.argv.slice(2))
  const db = createDb()
  try {
    process.stdout.write(await registerMcpClientCli(db, options) + '\n')
  } finally {
    await db.$client.end()
  }
}

if (import.meta.main) {
  main().catch(error => {
    const duplicate = isDuplicateClientError(error)
    process.stderr.write(duplicate
      ? 'MCP client ID already exists.\n'
      : 'Registration failed. Check --client-id, --name, --redirect-uri (literal 127.0.0.1 or [::1] with port), APP_ORIGIN, DATABASE_URL and migrations.\n')
    process.exitCode = 1
  })
}
