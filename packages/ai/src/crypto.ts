import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from 'node:crypto'

function derive(masterKey: string) {
  if (masterKey.trim().length < 32) throw new Error('Invalid master key length')
  return Buffer.from(hkdfSync('sha256', masterKey, 'glim-settings-salt', 'ai-api-key-v1', 32))
}

export function encryptApiKey(plaintext: string, masterKey: string, aad?: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', derive(masterKey), iv)
  if (aad !== undefined) cipher.setAAD(Buffer.from(aad, 'utf8'))
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()])
  return ['v1', iv, cipher.getAuthTag(), ciphertext].map(part =>
    typeof part === 'string' ? part : part.toString('base64')).join(':')
}

export function decryptApiKey(envelope: string, masterKey: string, aad?: string): string {
  const key = derive(masterKey)
  try {
    const [version, ...parts] = envelope.split(':')
    const [iv, tag, ciphertext] = parts.map(part => Buffer.from(part, 'base64'))
    if (version !== 'v1' || parts.length !== 3 || iv?.length !== 12 || tag?.length !== 16 ||
      !ciphertext?.length || [iv, tag, ciphertext].some((part, i) => part.toString('base64') !== parts[i])) {
      throw new Error()
    }
    const decipher = createDecipheriv('aes-256-gcm', key, iv)
    if (aad !== undefined) decipher.setAAD(Buffer.from(aad, 'utf8'))
    decipher.setAuthTag(tag)
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
  } catch {
    throw new Error('Invalid encrypted setting')
  }
}
