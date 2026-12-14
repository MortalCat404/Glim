import { lookup } from 'node:dns/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { domainToASCII } from 'node:url'

const ipv4 = new BlockList()
const ipv6 = new BlockList()
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '::/96', '::ffff:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '100::/64', '2001::/23',
  '2001:db8::/32', '2002::/16', 'fc00::/7', 'fe80::/10', 'fec0::/10', 'ff00::/8',
]) {
  const [ip, bits] = cidr.split('/')
  if (ip!.includes(':')) ipv6.addSubnet(ip!, Number(bits), 'ipv6')
  else ipv4.addSubnet(ip!, Number(bits))
}

export function isBlockedAddress(ip: string) {
  const family = isIP(ip)
  return !family || ip.includes('%') || (family === 6 ? ipv6.check(ip, 'ipv6') : ipv4.check(ip))
}

type Address = { address: string; family: number }
type Resolve = (host: string) => Promise<Address[]>
const resolveAll: Resolve = host => lookup(host, { all: true })

export async function validateExternalUrl(input: string | URL, resolve: Resolve = resolveAll) {
  const url = new URL(input)
  const host = url.hostname.replace(/^\[|\]$/g, '')
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
    !host || /(^|\.)localhost\.?$/i.test(host)) throw new Error('SSRF_BLOCKED')
  const family = isIP(host)
  const addresses = family ? [{ address: host, family }] : await resolve(domainToASCII(host))
  if (!addresses.length || addresses.some(a => a.family !== isIP(a.address) || isBlockedAddress(a.address))) {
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
