export type LogLevel = 'info' | 'warn' | 'error'
export type LogFields = Record<string, string | number | boolean | null | undefined>
export interface ApiLogger {
  info(event: string, fields?: LogFields): void
  warn(event: string, fields?: LogFields): void
  error(event: string, fields?: LogFields): void
}

const MAX_FIELD_LEN = 500

export function sanitizeLogText(text: string): string {
  const masked = text
    .replace(/-----BEGIN [^\r\n]*?KEY-----[\s\S]*?(?:-----END [^\r\n]*?KEY-----|$)/gi, '[REDACTED]')
    .replace(/(?:https?|postgres(?:ql)?):\/\/[^\s<>"]+/gi, raw => {
      const parsed = URL.parse(raw)
      if (!parsed || parsed.pathname.includes('://')) return '[REDACTED]'
      const safePath = parsed.pathname
        .replace(/\/(invite|reset-password)\/[^/\s]+/gi, '/$1/[REDACTED]')
      return `${parsed.protocol}//${parsed.host}${safePath}`
    })
    .replace(/\/(invite|reset-password)\/[^/\s?#]+/gi, '/$1/[REDACTED]')
    .replace(/\bBearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:cookie|set-cookie|authorization)\s*:\s*[^\r\n]+/gi, '[REDACTED]')
    .replace(
      /(?:password|secret|token|api[_-]?key|x-amz-signature|sig)\s*=\s*(?:"[^"]*(?:"|$)|'[^']*(?:'|$)|\S+)/gi,
      '[REDACTED]',
    )
    .replace(/[\r\n]+/g, ' ')
    .trim()
  return masked.length > MAX_FIELD_LEN ? `${masked.slice(0, MAX_FIELD_LEN)}…` : masked
}

export function summarizeError(error: unknown): LogFields {
  if (error instanceof Error) {
    const code = (error as { code?: unknown }).code
    return {
      errorName: sanitizeLogText(error.name || 'Error'),
      ...(typeof code === 'string' || typeof code === 'number'
        ? { errorCode: sanitizeLogText(String(code)) }
        : {}),
      errorMessage: sanitizeLogText(error.message || 'Unknown error'),
    }
  }
  return { errorName: 'NonError', errorMessage: sanitizeLogText(String(error)) }
}

function writeLog(
  service: string,
  level: LogLevel,
  event: string,
  fields?: LogFields,
  sink?: (line: string, level: LogLevel) => void,
) {
  const entry: Record<string, string | number | boolean> = {
    ts: new Date().toISOString(),
    level,
    service,
    event: sanitizeLogText(event),
  }
  for (const [key, value] of Object.entries(fields ?? {})) {
    if (value === undefined || value === null) continue
    entry[key] = typeof value === 'string' ? sanitizeLogText(value) : value
  }
  const line = `${JSON.stringify(entry)}\n`
  if (sink) {
    sink(line, level)
  } else if (level === 'info') {
    process.stdout.write(line)
  } else {
    process.stderr.write(line)
  }
}

export function createApiLogger(sink?: (line: string, level: LogLevel) => void): ApiLogger {
  return {
    info: (event, fields) => writeLog('api', 'info', event, fields, sink),
    warn: (event, fields) => writeLog('api', 'warn', event, fields, sink),
    error: (event, fields) => writeLog('api', 'error', event, fields, sink),
  }
}

export const apiLogger = createApiLogger()
