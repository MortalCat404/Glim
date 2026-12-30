import { lookup } from 'node:dns/promises'
import { request as httpRequest, type IncomingMessage } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIP } from 'node:net'
import { domainToASCII } from 'node:url'

// Node also matches IPv4 against IPv4-mapped IPv6 subnets in a mixed BlockList.
const blockedV4 = new BlockList()
const blockedV6 = new BlockList()
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '168.63.129.16/32', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/3',
  '::/128', '::1/128', '::/96', '::ffff:0:0/96', '::ffff:0:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48',
  '100::/64', '2001::/23', '2001:db8::/32', '2002::/16', 'fc00::/7',
  'fe80::/10', 'fec0::/10', 'ff00::/8',
]) {
  const [ip, prefix] = cidr.split('/')
  if (ip!.includes(':')) blockedV6.addSubnet(ip!, Number(prefix), 'ipv6')
  else blockedV4.addSubnet(ip!, Number(prefix), 'ipv4')
}

export function isPrivateOrReservedIp(address: string): boolean {
  const family = isIP(address)
  if (family === 4) return blockedV4.check(address, 'ipv4')
  if (family === 6) return address.includes('%') || blockedV6.check(address, 'ipv6')
  return true
}

// Pure host checks for submitted bookmarks. DNS is only consulted at egress.
export function isPublicHttpUrl(url: URL, raw: string): boolean {
  const authority = /^https?:\/\/([^/?#\\]+)/i.exec(raw.trim())?.[1]
  if (!authority || authority.includes('@') || !['http:', 'https:'].includes(url.protocol) ||
      url.username || url.password) return false
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  const family = isIP(host)
  if (family) {
    // WHATWG turns integer, hex, octal and shortened IPv4 into dotted decimal.
    if (family === 4 && authority.split(':')[0] !== host) return false
    return !isPrivateOrReservedIp(host)
  }
  return host.includes('.') && host.split('.').every(Boolean) &&
    !/(^|\.)(localhost|internal|local|home\.arpa)$/i.test(host)
}

export class ExternalUrlBlockedError extends Error {
  constructor() { super('SSRF_BLOCKED') }
}

type Address = { address: string; family: number }
type Resolve = (host: string) => Promise<Address[]>
const resolveAll: Resolve = host => lookup(host, { all: true })

// Only loopback, RFC 1918 and IPv6 ULA may supplement public addresses on a
// configured probe. This excludes IPv4 link-local metadata, including mapped forms.
const localProbeV4 = new BlockList()
const localProbeV6 = new BlockList()
localProbeV4.addSubnet('127.0.0.0', 8)
localProbeV4.addSubnet('10.0.0.0', 8)
localProbeV4.addSubnet('172.16.0.0', 12)
localProbeV4.addSubnet('192.168.0.0', 16)
localProbeV6.addAddress('::1', 'ipv6')
localProbeV6.addSubnet('fc00::', 7, 'ipv6')
const metadata = new BlockList()
metadata.addAddress('fd00:ec2::254', 'ipv6')

function isLocalProbeAddress({ address, family }: Address) {
  if (family === 4) return localProbeV4.check(address, 'ipv4')
  return family === 6 && !address.includes('%') &&
    localProbeV6.check(address, 'ipv6') && !metadata.check(address, 'ipv6')
}

export function validateExternalUrl(input: string | URL, resolve: Resolve = resolveAll) {
  return validateTarget(input.toString(), resolve)
}

async function validateTarget(raw: string, resolve: Resolve, selfHostedOrigin?: string) {
  const url = URL.parse(raw)
  if (!url) throw new ExternalUrlBlockedError()
  const selfHosted = url.origin === selfHostedOrigin && /^https?:$/.test(url.protocol) && !url.username && !url.password
  if (!selfHosted && !isPublicHttpUrl(url, raw)) throw new ExternalUrlBlockedError()
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  const family = isIP(host)
  const addresses = family ? [{ address: host, family }] : await resolve(domainToASCII(host))
  if (!addresses.length || addresses.some(a => a.family !== isIP(a.address) ||
    (isPrivateOrReservedIp(a.address) && !(selfHosted && isLocalProbeAddress(a))))) {
    throw new ExternalUrlBlockedError()
  }
  return { url, pinned: addresses[0]! }
}

// node:http never follows redirects. Retain the URL host for TLS/SNI and Host,
// but pin the socket to an already checked address, including after redirects.
function requestOnce(url: URL, pinned: Address, signal: AbortSignal, bearer?: string) {
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise<IncomingMessage>((resolve, reject) => {
    request(url, {
      method: 'GET', signal, agent: false, family: pinned.family,
      ...(bearer && { headers: { Authorization: 'Bearer ' + bearer } }),
      lookup: (_host, _options, callback) => callback(null, pinned.address, pinned.family),
    }, resolve).on('error', reject).end()
  })
}

type Download = { maxBytes?: number; timeoutMs?: number }
type Probe = { statusOnly: true; bearer?: string; timeoutMs: number; selfHostedOrigin?: string }
type Send = (url: URL, pinned: Address, signal: AbortSignal) => Promise<IncomingMessage>

export function fetchExternalUrl(input: string, options: Probe): Promise<number>
export function fetchExternalUrl(input: string, options?: Download, resolve?: Resolve, request?: Send): Promise<Buffer>
export async function fetchExternalUrl(input: string, options: Download | Probe = {},
  resolve: Resolve = resolveAll, request: Send = requestOnce): Promise<Buffer | number> {
  const probe = 'statusOnly' in options && options.statusOnly ? options : null
  const maxBytes = ('maxBytes' in options ? options.maxBytes : undefined) ?? 20 * 1024 * 1024
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 1) throw new RangeError('Invalid byte limit')
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15_000)
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(new DOMException('Fetch timeout', 'TimeoutError')), { once: true }))
  let next = input
  for (let hops = 0; hops <= 3; hops++) {
    const { url, pinned } = await Promise.race([validateTarget(next, resolve, probe?.selfHostedOrigin), aborted])
    signal.throwIfAborted()
    const pending = probe ? requestOnce(url, pinned, signal, probe.bearer) : request(url, pinned, signal)
    const response: IncomingMessage = await Promise.race([pending, aborted])
    try {
      const status = response.statusCode ?? 0
      // Never follow a redirect or read an upstream body on a credentialed probe.
      if (probe) return status
      if ([301, 302, 303, 307, 308].includes(status) && response.headers.location) {
        next = new URL(response.headers.location, url).href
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
