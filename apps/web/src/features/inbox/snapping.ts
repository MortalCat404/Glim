export function snapToShot(ms: number, shotsMs: readonly number[], threshold = 300): number {
  let nearest = ms
  let best = Infinity
  for (const shot of shotsMs) {
    if (!Number.isSafeInteger(shot) || shot < 0) continue
    const distance = Math.abs(shot - ms)
    if (distance <= threshold && (distance < best || (distance === best && shot < nearest))) {
      best = distance
      nearest = shot
    }
  }
  return nearest
}

export function snapRange(startMs: number, endMs: number, shotsMs: readonly number[], threshold = 300) {
  const start = snapToShot(startMs, shotsMs, threshold)
  const end = snapToShot(endMs, shotsMs, threshold)
  // Keep short intentional segments when both handles would collapse onto the same cut.
  return start < end ? { startMs: start, endMs: end } : { startMs, endMs }
}
