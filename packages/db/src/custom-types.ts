import { customType } from 'drizzle-orm/pg-core'

// Keep the full 64 bits for PostgreSQL's native XOR and bit_count.
export const bit64 = customType<{ data: string; driverData: string }>({
  dataType: () => 'bit(64)',
})

export const tsvector = customType<{ data: string; driverData: string }>({
  dataType: () => 'tsvector',
})
