// Standalone Node 24 notifier. Never include URLs or transport errors in diagnostics.
import { createHmac } from 'node:crypto'
import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'

export function signGenericPayload(secret, rawBody) {
  return 'sha256=' + createHmac('sha256', secret).update(rawBody).digest('hex')
}

export function signFeishuTimestamp(secret, timestamp) {
  // Feishu uses the timestamp and secret as the key, with an empty message.
  return createHmac('sha256', `${timestamp}\n${secret}`).digest('base64')
}

const colors = { info: 0x0369a1, warning: 0xd97706, error: 0xdc2626, critical: 0x991b1b }
const detailKeys = new Set([
  'backupDir', 'format', 'exitCode', 'component', 'host', 'database', 'durationMs',
  'tableCount', 'version', 'stage', 'reason', 'attempt',
])

function sanitize(text) {
  return text
    .replace(/-----BEGIN [^\r\n]*?KEY-----[\s\S]*?(?:-----END [^\r\n]*?KEY-----|$)/gi, '[REDACTED]')
    .replace(/(?:https?|postgres(?:ql)?):\/\/[^\s<>"]+/gi, raw => {
      const url = URL.parse(raw)
      if (!url || url.pathname.includes('://')) return '[REDACTED]'
      return url.protocol + '//' + url.host + url.pathname
    })
    .replace(/\bBearer\s+\S+/gi, '[REDACTED]')
    .replace(/(?:password|secret|token|api[_-]?key|x-amz-signature)\s*=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|\S+)/gi, '[REDACTED]')
}

function safeDetails(details) {
  const result = {}
  for (const [key, value] of Object.entries(details ?? {})) {
    if (!detailKeys.has(key)) continue
    if (typeof value === 'string') result[key] = sanitize(value)
    else if (Number.isFinite(value) || typeof value === 'boolean') result[key] = value
  }
  return result
}

export function buildWebhookPayload(provider, alert, { secret, channel, timestamp } = {}) {
  const { severity = 'info' } = alert
  const fields = [alert.event ?? 'glim.alert', alert.title, alert.message ?? alert.summary]
  if (!fields.every(value => typeof value === 'string' && value.trim()) ||
    typeof severity !== 'string' || !Object.hasOwn(colors, severity)) throw new Error('Invalid alert')
  const [event, title, message] = fields.map(sanitize)
  const time = sanitize(String(alert.timestamp ?? new Date().toISOString()))
  if (channel) channel = sanitize(String(channel))
  const heading = `[${severity.toUpperCase()}] ${title}`
  const context = [event, time, channel].filter(Boolean).join(' · ')
  switch (provider) {
    case 'generic':
      return { event, severity, title, message, timestamp: time, details: safeDetails(alert.details) }
    case 'feishu': {
      const seconds = String(timestamp ?? Math.floor(Date.now() / 1000))
      if (!/^\d+$/.test(seconds)) throw new Error('Invalid signing timestamp')
      return {
        ...(secret && { timestamp: seconds, sign: signFeishuTimestamp(secret, seconds) }),
        msg_type: 'interactive',
        card: {
          header: { title: { tag: 'plain_text', content: heading } },
          elements: [
            { tag: 'div', text: { tag: 'plain_text', content: message } },
            { tag: 'note', elements: [{ tag: 'plain_text', content: context }] },
          ],
        },
      }
    }
    case 'slack':
      return {
        text: heading, mrkdwn: false, unfurl_links: false, unfurl_media: false,
        blocks: [
          { type: 'header', text: { type: 'plain_text', text: heading.slice(0, 150) } },
          { type: 'section', text: { type: 'plain_text', text: message.slice(0, 3000) } },
          { type: 'context', elements: [{ type: 'plain_text', text: context.slice(0, 2000) }] },
        ],
      }
    case 'discord':
      return {
        allowed_mentions: { parse: [] },
        embeds: [{
          title: heading.slice(0, 256), description: message.slice(0, 4096),
          color: colors[severity], timestamp: time,
          footer: { text: [event, channel].filter(Boolean).join(' · ').slice(0, 1024) },
        }],
      }
    default: throw new Error('Unknown webhook provider')
  }
}

// Check both families independently. Only globally routed unicast IPv6 can pass,
// excluding tunnel, special-purpose and documentation prefixes.
const blocked = new BlockList()
for (const range of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16',
  '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  '2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20',
]) {
  const [ip, bits] = range.split('/')
  blocked.addSubnet(ip, Number(bits), isIP(ip) === 4 ? 'ipv4' : 'ipv6')
}
const globalV6 = new BlockList()
globalV6.addSubnet('2000::', 3, 'ipv6')

function allowed({ address, family }) {
  if (address.includes('%') || isIP(address) !== family) return false
  if (family === 4) return !blocked.check(address, 'ipv4')
  return globalV6.check(address, 'ipv6') && !blocked.check(address, 'ipv6')
}

class AlertError extends Error {}
async function pin(url, allowHttpLocal) {
  const host = url.hostname.replace(/^\[|\]$/g, '')
  const denied = new AlertError('Webhook target blocked by SSRF policy')
  if (!host || url.username || url.password || url.hash) throw denied
  if (allowHttpLocal === true && url.protocol === 'http:' && ['localhost', '127.0.0.1', '::1'].includes(host)) {
    const address = host === 'localhost' ? '127.0.0.1' : host
    return { address, family: isIP(address) }
  }
  if (url.protocol !== 'https:' || /(^|\.)localhost\.?$/i.test(host)) throw denied
  const family = isIP(host)
  const records = family ? [{ address: host, family }] : await lookup(host, { all: true })
  if (!records.length || !records.every(allowed)) throw denied
  return records[0]
}

function post(url, pinned, headers, body, signal, provider) {
  // Keep the original host for SNI, certificate checks and Host. Disable pooling,
  // resolver retries and redirects, including redirects returned by trusted hosts.
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  return new Promise((resolve, reject) => {
    const req = request(url, {
      method: 'POST', headers, agent: false, signal, family: pinned.family,
      autoSelectFamily: false,
      lookup: (_host, _options, done) => done(null, pinned.address, pinned.family),
    }, response => {
      const status = response.statusCode
      if (status < 200 || status >= 300) {
        response.destroy()
        reject(new AlertError(`Webhook rejected (HTTP ${status})`))
        return
      }
      if (provider !== 'feishu') {
        response.destroy()
        resolve({ status })
        return
      }
      // Feishu can reject a signature with HTTP 200. Never echo the response.
      let result = ''
      response.setEncoding('utf8')
      response.on('error', reject)
      response.on('data', chunk => {
        result += chunk
        if (result.length > 16384) response.destroy(new Error('Response too large'))
      })
      response.on('end', () => {
        try {
          const data = JSON.parse(result)
          if ((data.code ?? data.StatusCode) === 0) return resolve({ status })
        } catch { /* invalid provider response */ }
        reject(new AlertError('Feishu rejected webhook'))
      })
    })
    req.on('error', reject)
    req.end(body)
  })
}

export async function sendWebhookAlert({ provider = 'generic', url, secret, alert, channel, allowHttpLocal = false }) {
  const controller = new AbortController()
  let timer
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      reject(new AlertError('Webhook timeout'))
      controller.abort()
    }, 10_000)
  })
  try {
    const target = new URL(url)
    const pinned = await Promise.race([pin(target, allowHttpLocal), deadline])
    const body = JSON.stringify(buildWebhookPayload(provider, alert, { secret, channel }))
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }
    if (provider === 'generic' && secret) headers['X-Glim-Signature-256'] = signGenericPayload(secret, body)
    return await Promise.race([post(target, pinned, headers, body, controller.signal, provider), deadline])
  } catch (error) {
    if (error instanceof AlertError) throw error
    throw new Error('Webhook delivery failed. Check configuration and connectivity.')
  } finally {
    clearTimeout(timer)
  }
}

async function main(args) {
  const options = {}
  const keys = ['provider', 'severity', 'event', 'title', 'message', 'channel']
  while (args.length) {
    const flag = args.shift()
    if (flag === '--help') {
      console.log('Set WEBHOOK_URL and optionally WEBHOOK_SECRET. Use --provider generic|feishu|slack|discord --severity info|warning|error|critical --title TEXT --message TEXT [--event NAME] [--channel LABEL] [--allow-http-local]')
      return
    }
    if (flag === '--allow-http-local') { options.allowHttpLocal = true; continue }
    if (!flag.startsWith('--') || !keys.includes(flag.slice(2)) || !args.length) throw new Error()
    options[flag.slice(2)] = args.shift()
  }
  const { provider = process.env.WEBHOOK_PROVIDER || 'generic', channel = process.env.WEBHOOK_CHANNEL,
    allowHttpLocal, ...alert } = options
  await sendWebhookAlert({
    provider, channel, allowHttpLocal, alert,
    url: process.env.WEBHOOK_URL, secret: process.env.WEBHOOK_SECRET,
  })
  console.log('Webhook delivered')
}

if (import.meta.main) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error instanceof AlertError ? error.message : 'Webhook failed. See --help.')
    process.exitCode = 1
  })
}
