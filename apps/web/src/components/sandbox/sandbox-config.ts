export type SandboxDisabledReason =
  | 'UNCONFIGURED'
  | 'INSECURE_PROTOCOL'
  | 'SAME_HOST_PORT_SWAP_FORBIDDEN'
  | 'SAME_SITE_FORBIDDEN'

export type SandboxConfig =
  | { enabled: false; reason: SandboxDisabledReason }
  | { enabled: true; origin: string; runnerUrl: string }

function parseOrigin(input: string | null | undefined) {
  const raw = input?.trim()
  if (!raw || !/^https?:\/\/[^/?#@\\\s]+\/?$/i.test(raw)) return null
  try {
    const url = new URL(raw)
    // Normalize case, IDNA, IPv4/IPv6 literals, default ports and DNS root dots.
    url.hostname = url.hostname.replace(/\.$/, '')
    if (!url.hostname || url.hostname.length > 253 || url.hostname.includes('..')) return null
    if (!url.hostname.startsWith('[') && url.hostname.split('.').some(
      label => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label),
    )) return null
    return url
  } catch {
    return null
  }
}

// With no PSL dependency in the web workspace, fail closed on unknown shared
// multi-label suffixes. Never assume e.g. every two-letter ccTLD uses "co".
const publicSuffixes = new Set([
  'co.uk', 'org.uk', 'ac.uk', 'gov.uk', 'com.au', 'net.au', 'org.au', 'co.nz',
  'com.cn', 'net.cn', 'org.cn', 'gov.cn', 'com.hk', 'com.tw', 'co.jp', 'co.kr',
  'com.sg', 'co.in', 'com.br', 'co.za', 'github.io', 'pages.dev',
])

function site(host: string) {
  if (host.startsWith('[') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return host
  const labels = host.split('.')
  const lastTwo = labels.slice(-2).join('.')
  return publicSuffixes.has(lastTwo) ? labels.slice(-3).join('.') : lastTwo
}

function canonicalHost(host: string) {
  // URL serializes IPv4-mapped IPv6 literals using two hexadecimal groups.
  const mapped = /^\[::ffff:([0-9a-f]+):([0-9a-f]+)\]$/.exec(host)
  if (!mapped) return host
  return mapped.slice(1).flatMap(group => {
    const pair = Number.parseInt(group, 16)
    return [pair >> 8, pair & 255]
  }).join('.')
}

export function validateSandboxOrigin(
  appOrigin: string,
  sandboxOrigin: string | null | undefined,
): SandboxConfig {
  const app = parseOrigin(appOrigin)
  const sandbox = parseOrigin(sandboxOrigin)
  if (!app || !sandbox) return { enabled: false, reason: 'UNCONFIGURED' }
  const a = canonicalHost(app.hostname)
  const b = canonicalHost(sandbox.hostname)
  if (a === b) return { enabled: false, reason: 'SAME_HOST_PORT_SWAP_FORBIDDEN' }
  if (app.protocol === 'https:' && sandbox.protocol === 'http:') {
    return { enabled: false, reason: 'INSECURE_PROTOCOL' }
  }
  if (a.endsWith(`.${b}`) || b.endsWith(`.${a}`) || site(a) === site(b)) {
    return { enabled: false, reason: 'SAME_SITE_FORBIDDEN' }
  }
  return { enabled: true, origin: sandbox.origin, runnerUrl: new URL('/runner.html', sandbox).href }
}
