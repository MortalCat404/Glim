import { AuthError, normalizeEmail } from './common.js'

export class SlidingWindowLimiter {
  private readonly attempts = new Map<string, number[]>()
  private sweepAt = 0

  constructor(private readonly limit = 10, private readonly windowMs = 60_000,
    private readonly maxKeys = 20_000) {}

  check(ip: string, email = '', now = Date.now()) {
    const cutoff = now - this.windowMs
    if (now >= this.sweepAt) {
      for (const [key, times] of this.attempts) {
        if (times[times.length - 1]! <= cutoff) this.attempts.delete(key)
      }
      this.sweepAt = now + this.windowMs
    }
    const key = JSON.stringify([ip, normalizeEmail(email)])
    const times = (this.attempts.get(key) ?? []).filter(time => time > cutoff)
    if (times.length >= this.limit || (!this.attempts.has(key) && this.attempts.size >= this.maxKeys)) {
      throw new AuthError('RATE_LIMITED', 429)
    }
    times.push(now)
    this.attempts.set(key, times)
  }
}
