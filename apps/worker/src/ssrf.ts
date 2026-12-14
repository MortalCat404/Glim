import { lookup } from 'node:dns/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { isIP } from 'node:net'
import { domainToASCII } from 'node:url'
import { isPrivateOrReservedIp } from '@glim/ai'

export { isPrivateOrReservedIp as isBlockedAddress }

type Address = { address: string; family: number }
type Resolve = (host: string) => Promise<Address[]>
const resolveAll: Resolve = host => lookup(host, { all: true })

export async function validateExternalUrl(input: string | URL, resolve: Resolve = resolveAll) {
  const url = new URL(input)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    !host || /(^|\.)(localhost|internal|local|home\.arpa)\.?$/i.test(host)) throw new Error('SSRF_BLOCKED')
  const family = isIP(host)
  const addresses = family ? [{ address: host, family }] : await resolve(domainToASCII(host))
  if (!addresses.length || addresses.some(a => a.family !== isIP(a.address) || isPrivateOrReservedIp(a.address))) {
    throw new Error('SSRF_BLOCKED')
  }
  return { url, pinned: addresses[0]! }
}

// node:http never follows redirects. Retain the URL host for TLS/SNI and Host,
// but pin the socket to an already checked address, including after redirects.
function requestOnce(url: URL, pinned: Address, signal: AbortSignal) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise<IncomingMessage>((resolve, reject) => {
    request(url, {
      signal, agent: false, family: pinned.family,
      lookup: (_host, _options, callback) => callback(null, pinned.address, pinned.family),
    }, resolve).on('error', reject).end()
  })
}

export async function fetchExternalUrl(input: string, { maxBytes = 20 * 1024 * 1024, timeoutMs = 15_000 } = {},
  resolve: Resolve = resolveAll, request = requestOnce): Promise<Buffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('Invalid byte limit')
  const signal = AbortSignal.timeout(timeoutMs)
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(new Error('Fetch timeout')), { once: true }))
  let next = new URL(input)
  for (let hops = 0; hops <= 3; hops++) {
    const { url, pinned } = await Promise.race([validateExternalUrl(next, resolve), aborted])
    signal.throwIfAborted()
    const response = await Promise.race([request(url, pinned, signal), aborted])
    try {
      const status = response.statusCode ?? 0
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        next = new URL(response.headers.location, url)
        continue
      }
      if (status !== 200) throw new Error('Origin rejected request')
      if (Number(response.headers['content-length']) > maxBytes) throw new Error('FILE_TOO_LARGE')
      const chunks: Buffer[] = []
      let total = 0
      for await (const chunk of response) {
        total += chunk.length
        if (total > maxBytes) throw new Error('FILE_TOO_LARGE')
        chunks.push(chunk)
      }
      return Buffer.concat(chunks)
    } finally {
      response.destroy()
    }
  }
  throw new Error('Redirect limit exceeded')
}
