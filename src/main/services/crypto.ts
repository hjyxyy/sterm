import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { safeStorage } from 'electron'
import type { VaultMode, VaultStatus } from '@shared/types'

const AES_PREFIX = 'aes:v2:'
const LEGACY_ENC_PREFIX = 'enc:v1:'
const LEGACY_B64_PREFIX = 'b64:v1:'
const KEYFILE_SALT = 'sterm-vault-keyfile-v2-salt'
const VERIFIER_PLAINTEXT = 'sterm-vault-verifier-ok-v2'

interface VaultMeta {
  mode: VaultMode
  keyFilePath: string
  /** 仅 passphrase 模式使用 */
  salt?: string
  verifier?: string
}

export function getDefaultKeyFilePath(): string {
  return join(homedir(), '.ssh', 'id_rsa.pub')
}

function aesEncryptWithKey(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${AES_PREFIX}${Buffer.concat([iv, tag, encrypted]).toString('base64')}`
}

function aesDecryptWithKey(stored: string, key: Buffer): string {
  const raw = Buffer.from(stored.slice(AES_PREFIX.length), 'base64')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const ciphertext = raw.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

function deriveKeyFromKeyFile(filePath: string): { key: Buffer; fingerprint: string } {
  const content = readFileSync(filePath, 'utf8').trim()
  if (!content) {
    throw new Error(`密钥文件内容为空：${filePath}`)
  }
  const key = scryptSync(content, KEYFILE_SALT, 32)
  const fingerprint = createHash('sha256').update(content).digest('hex').slice(0, 12)
  return { key, fingerprint }
}

function deriveKeyFromPassphrase(passphrase: string, saltHex: string): Buffer {
  return scryptSync(passphrase, Buffer.from(saltHex, 'hex'), 32)
}

export class VaultCrypto {
  private metaPath: string
  private meta: VaultMeta
  private activeKey: Buffer | null = null
  private activeFingerprint?: string

  constructor(metaPath: string) {
    this.metaPath = metaPath
    this.meta = this.loadOrInitMeta()
    if (this.meta.mode === 'keyfile') {
      this.tryUnlockKeyFile()
    }
  }

  private loadOrInitMeta(): VaultMeta {
    if (existsSync(this.metaPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.metaPath, 'utf8')) as Partial<VaultMeta>
        if (parsed.mode === 'passphrase' && parsed.salt && parsed.verifier) {
          return {
            mode: 'passphrase',
            keyFilePath: parsed.keyFilePath || getDefaultKeyFilePath(),
            salt: parsed.salt,
            verifier: parsed.verifier
          }
        }
        return {
          mode: 'keyfile',
          keyFilePath: parsed.keyFilePath || getDefaultKeyFilePath()
        }
      } catch {
        // fallback below
      }
    }
    const initial: VaultMeta = {
      mode: 'keyfile',
      keyFilePath: getDefaultKeyFilePath()
    }
    this.saveMeta(initial)
    return initial
  }

  private saveMeta(meta: VaultMeta): void {
    this.meta = meta
    const dir = dirname(this.metaPath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    writeFileSync(this.metaPath, JSON.stringify(meta, null, 2), 'utf8')
  }

  private tryUnlockKeyFile(): boolean {
    try {
      if (!existsSync(this.meta.keyFilePath)) {
        this.activeKey = null
        this.activeFingerprint = undefined
        return false
      }
      const { key, fingerprint } = deriveKeyFromKeyFile(this.meta.keyFilePath)
      this.activeKey = key
      this.activeFingerprint = fingerprint
      return true
    } catch {
      this.activeKey = null
      this.activeFingerprint = undefined
      return false
    }
  }

  getStatus(workspaceFilePath: string): VaultStatus {
    const keyFileExists = existsSync(this.meta.keyFilePath)
    if (this.meta.mode === 'keyfile' && !this.activeKey && keyFileExists) {
      this.tryUnlockKeyFile()
    }
    return {
      mode: this.meta.mode,
      unlocked: Boolean(this.activeKey),
      keyFilePath: this.meta.keyFilePath,
      keyFileExists,
      keyFingerprint: this.activeFingerprint,
      defaultKeyFilePath: getDefaultKeyFilePath(),
      workspaceFilePath
    }
  }

  isUnlocked(): boolean {
    if (this.meta.mode === 'keyfile' && !this.activeKey) {
      this.tryUnlockKeyFile()
    }
    return Boolean(this.activeKey)
  }

  unlockWithPassphrase(passphrase: string): boolean {
    if (this.meta.mode !== 'passphrase' || !this.meta.salt || !this.meta.verifier) {
      return this.tryUnlockKeyFile()
    }
    try {
      const candidate = deriveKeyFromPassphrase(passphrase, this.meta.salt)
      const check = aesDecryptWithKey(this.meta.verifier, candidate)
      if (check !== VERIFIER_PLAINTEXT) return false
      this.activeKey = candidate
      this.activeFingerprint = createHash('sha256').update(candidate).digest('hex').slice(0, 12)
      return true
    } catch {
      return false
    }
  }

  configureKeyFile(keyFilePath: string): void {
    const trimmed = keyFilePath.trim()
    if (!trimmed || !existsSync(trimmed)) {
      throw new Error(`未找到指定的密钥文件：${trimmed}`)
    }
    const { key, fingerprint } = deriveKeyFromKeyFile(trimmed)
    this.activeKey = key
    this.activeFingerprint = fingerprint
    this.saveMeta({
      mode: 'keyfile',
      keyFilePath: trimmed
    })
  }

  configurePassphrase(passphrase: string): void {
    if (!passphrase || passphrase.length < 4) {
      throw new Error('独立主密码长度至少为 4 位')
    }
    const salt = randomBytes(16).toString('hex')
    const key = deriveKeyFromPassphrase(passphrase, salt)
    const verifier = aesEncryptWithKey(VERIFIER_PLAINTEXT, key)
    this.activeKey = key
    this.activeFingerprint = createHash('sha256').update(key).digest('hex').slice(0, 12)
    this.saveMeta({
      mode: 'passphrase',
      keyFilePath: this.meta.keyFilePath || getDefaultKeyFilePath(),
      salt,
      verifier
    })
  }

  encryptSecret(plain?: string): string | undefined {
    if (!plain) return plain
    if (plain.startsWith(AES_PREFIX)) return plain
    if (!this.activeKey) {
      throw new Error('加密库尚未解锁，请先配置密钥文件或输入独立主密码')
    }
    return aesEncryptWithKey(plain, this.activeKey)
  }

  decryptSecret(stored?: string): { value: string | undefined; migratedFromLegacy: boolean } {
    if (!stored) return { value: stored, migratedFromLegacy: false }

    if (stored.startsWith(AES_PREFIX)) {
      if (!this.activeKey) {
        throw new Error('加密库尚未解锁，无法解密凭据')
      }
      try {
        return { value: aesDecryptWithKey(stored, this.activeKey), migratedFromLegacy: false }
      } catch {
        return { value: '', migratedFromLegacy: false }
      }
    }

    // 一次性只读兼容迁移旧版 Keychain / DPAPI (enc:v1:)
    if (stored.startsWith(LEGACY_ENC_PREFIX)) {
      try {
        const b64 = stored.slice(LEGACY_ENC_PREFIX.length)
        if (safeStorage && safeStorage.isEncryptionAvailable()) {
          const plain = safeStorage.decryptString(Buffer.from(b64, 'base64'))
          return { value: plain, migratedFromLegacy: true }
        }
      } catch {
        return { value: '', migratedFromLegacy: false }
      }
    }

    if (stored.startsWith(LEGACY_B64_PREFIX)) {
      const plain = Buffer.from(stored.slice(LEGACY_B64_PREFIX.length), 'base64').toString('utf8')
      return { value: plain, migratedFromLegacy: true }
    }

    return { value: stored, migratedFromLegacy: false }
  }
}
