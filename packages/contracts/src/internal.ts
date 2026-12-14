import { z } from 'zod'

// Better Auth user IDs are opaque. Glim-owned entities use UUIDs.
export const userId = z.string().regex(/^\S+$/)
export const id = z.uuid()
export const timestamp = z.iso.datetime({ offset: true })
export const text = z.string().trim().min(1)
export const tags = z.array(text)
export const httpUrl = z.url({ protocol: /^https?$/ })
export const assetCode = z.string().regex(/^A-\d+$/)
export const sha256 = z.string().regex(/^[a-f0-9]{64}$/i)
export const count = z.int().nonnegative()
export const fraction = z.number().min(0).max(1)
export const timestamps = { createdAt: timestamp, updatedAt: timestamp }
