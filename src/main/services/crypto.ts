import { safeStorage } from 'electron'

const ENC_PREFIX = 'enc:v1:'

/**
 * 使用操作系统安全存储（macOS Keychain / Windows DPAPI）加密敏感字段
 */
export function encryptSecret(plain?: string): string | undefined {
  if (!plain) return plain
  if (plain.startsWith(ENC_PREFIX)) return plain
  try {
    if (safeStorage && safeStorage.isEncryptionAvailable()) {
      const buf = safeStorage.encryptString(plain)
      return `${ENC_PREFIX}${buf.toString('base64')}`
    }
  } catch {
    // fallback below
  }
  return `b64:v1:${Buffer.from(plain, 'utf8').toString('base64')}`
}

export function decryptSecret(stored?: string): string | undefined {
  if (!stored) return stored
  if (stored.startsWith(ENC_PREFIX)) {
    try {
      const b64 = stored.slice(ENC_PREFIX.length)
      if (safeStorage && safeStorage.isEncryptionAvailable()) {
        return safeStorage.decryptString(Buffer.from(b64, 'base64'))
      }
    } catch {
      return ''
    }
  }
  if (stored.startsWith('b64:v1:')) {
    return Buffer.from(stored.slice('b64:v1:'.length), 'base64').toString('utf8')
  }
  return stored
}
