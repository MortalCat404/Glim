import type { JsonValue } from './types.js'

const sensitiveKey = /token|passw|pwd|secret|api[-_]?key|auth(orization)?|cookie|cred|private[-_]?key|encrypt|bearer|session[-_]?id|invite[-_]?(path|url|link)|reset[-_]?(path|url|link)|signature/i
const redacted = '[REDACTED]'
const maxDepth = 10

export function redactSensitiveString(value: string): string {
  // Consume the entire credential before looking for smaller key-like pieces
  // inside it. Otherwise a partially masked URL may still expose its password.
  return value
    .replace(/(https?|postgres(?:ql)?|redis|amqp|mysql):\/\/[^/\s:@]+:[^@\s]+@/gi, '$1://[REDACTED]@')
    .replace(/\b(Bearer|Basic)\s+[^\s,;"'<>]+/gi, '$1 [REDACTED]')
    .replace(/([?&](?:token|access_token|refresh_token|api_key|apikey|key|secret|password|sig|signature|code)=)[^&#\s]+/gi, '$1[REDACTED]')
    .replace(/\/(invite|reset-password)\/[A-Za-z0-9_-]+/gi, '/$1/[REDACTED]')
    .replace(/eyJ[\w-]*\.eyJ[\w-]*\.[\w-]+/g, '[REDACTED_JWT]')
    .replace(/\b(?:(?:sk-|pk-|ghp_|gho_|glpat-|xox[baprs]-)[\w-]+|AKIA[0-9A-Z]{16,}|LTAI[A-Za-z0-9]{12,})/g, '[REDACTED_KEY]')
}

export function redactAuditDetails(details: unknown): Record<string, JsonValue> | undefined {
  if (!details || typeof details !== 'object' || Array.isArray(details)) return undefined
  const ancestors = new WeakSet<object>()

  function walk(value: unknown, depth: number): JsonValue {
    if (depth > maxDepth) return redacted
    if (typeof value === 'string') return redactSensitiveString(value)
    if (value === null || typeof value === 'boolean') return value
    if (typeof value === 'number' && Number.isFinite(value)) return value
    if (typeof value !== 'object' || ancestors.has(value)) return redacted

    ancestors.add(value)
    const result = Array.isArray(value)
      ? value.map(item => walk(item, depth + 1))
      : visitObject(value, depth)
    // Shared subtrees are not cycles. Redact them independently in each branch.
    ancestors.delete(value)
    return result
  }

  function visitObject(value: object, depth: number): Record<string, JsonValue> {
    const result: Record<string, JsonValue> = Object.create(null)
    for (const [key, item] of Object.entries(value)) {
      result[redactSensitiveString(key)] = sensitiveKey.test(key) ? redacted : walk(item, depth + 1)
    }
    return result
  }

  ancestors.add(details)
  return visitObject(details, 0)
}
