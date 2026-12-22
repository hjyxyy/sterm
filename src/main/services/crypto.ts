import {
  constants as cryptoConstants,
  createCipheriv,
  createDecipheriv,
  createHash,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  scryptSync
} from 'crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'fs'
import { homedir } from 'os'
import { dirname, join } from 'path'
import { safeStorage } from 'electron'
import { utils as sshUtils } from 'ssh2'
import type { VaultMode, VaultStatus } from '@shared/types'

const RSA_V3_PREFIX = 'rsa:v3:'
const AES_V2_PREFIX = 'aes:v2:'
const LEGACY_ENC_PREFIX = 'enc:v1:'
const LEGACY_B64_PREFIX = 'b64:v1:'
const KEYFILE_SALT = 'sterm-vault-keyfile-v2-salt'
const VERIFIER_PLAINTEXT = 'sterm-vault-verifier-ok-v2'

interface VaultMeta {
  mode: VaultMode
  /** RSA 公钥路径（默认 ~/.ssh/id_rsa.pub） */
  keyFilePath: string
  /** 配对 RSA 私钥路径（默认自动去掉 .pub，即 ~/.ssh/id_rsa） */
  privateKeyPath?: string
  /** 仅 passphrase 模式使用 */
  salt?: string
  verifier?: string
}

export function getDefaultKeyFilePath(): string {
  return join(homedir(), '.ssh', 'id_rsa.pub')
}

export function inferPrivateKeyPath(pubPath: string): string {
  return pubPath.endsWith('.pub') ? pubPath.slice(0, -4) : `${pubPath}.key`
}

function aesEncryptWithKey(plain: string, key: Buffer): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const encrypted = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return `${AES_V2_PREFIX}${Buffer.concat([iv, tag, encrypted]).toString('base64')}`
}

function aesDecryptWithKey(stored: string, key: Buffer): string {
  const raw = Buffer.from(stored.slice(AES_V2_PREFIX.length), 'base64')
  const iv = raw.subarray(0, 12)
  const tag = raw.subarray(12, 28)
  const ciphertext = raw.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', key, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

/**
 * RSA-OAEP (SHA-256) + AES-256-GCM 信封加密：
 * - 随机生成 32 字节 DEK，用 RSA 公钥加密 DEK，用 DEK + AES-256-GCM 加密任意长度明文
 * - 仅持有配对 RSA 私钥才能解开 DEK 并还原明文
 */
function rsaEnvelopeEncrypt(plain: string, publicPem: string): string {
  const dek = randomBytes(32)
  const encryptedDek = publicEncrypt(
    {
      key: publicPem,
      padding: cryptoConstants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256'
    },
    dek
  )
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', dek, iv)
  const ciphertext = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()

  const lenBuf = Buffer.alloc(2)
  lenBuf.writeUInt16BE(encryptedDek.length, 0)
  return `${RSA_V3_PREFIX}${Buffer.concat([lenBuf, encryptedDek, iv, tag, ciphertext]).toString('base64')}`
}

function rsaEnvelopeDecrypt(stored: string, privatePem: string): string {
  const raw = Buffer.from(stored.slice(RSA_V3_PREFIX.length), 'base64')
  const dekLen = raw.readUInt16BE(0)
  const encryptedDek = raw.subarray(2, 2 + dekLen)
  const iv = raw.subarray(2 + dekLen, 2 + dekLen + 12)
  const tag = raw.subarray(2 + dekLen + 12, 2 + dekLen + 28)
  const ciphertext = raw.subarray(2 + dekLen + 28)

  const dek = privateDecrypt(
    {
      key: privatePem,
      padding: cryptoConstants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: 'sha256'
    },
    encryptedDek
  )
  const decipher = createDecipheriv('aes-256-gcm', dek, iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8')
}

function parseRsaKeyPair(
  pubPath: string,
  privPath: string,
  keyPassphrase?: string
): {
  publicPem: string
  privatePem: string
  fingerprint: string
  legacyV2Key: Buffer
} {
  const pubRaw = readFileSync(pubPath, 'utf8').trim()
  if (!pubRaw) throw new Error(`公钥文件为空：${pubPath}`)

  const parsedPub = sshUtils.parseKey(pubRaw)
  if (parsedPub instanceof Error) {
    throw new Error(`无法解析 RSA 公钥 (${pubPath}): ${parsedPub.message}`)
  }
  const pubKeyObj = Array.isArray(parsedPub) ? parsedPub[0] : parsedPub
  if (!pubKeyObj || pubKeyObj.type !== 'ssh-rsa') {
    throw new Error(`仅支持 RSA 公私钥加密，当前公钥类型为：${pubKeyObj?.type || '未知'}`)
  }
  const publicPem = pubKeyObj.getPublicPEM()

  const privRaw = readFileSync(privPath)
  const parsedPriv = sshUtils.parseKey(privRaw, keyPassphrase)
  if (parsedPriv instanceof Error) {
    if (/passphrase|encrypted|decrypt/i.test(parsedPriv.message)) {
      throw new Error('KEY_PASSPHRASE_REQUIRED')
    }
    throw new Error(`无法解析 RSA 私钥 (${privPath}): ${parsedPriv.message}`)
  }
  const privKeyObj = Array.isArray(parsedPriv) ? parsedPriv[0] : parsedPriv
  if (!privKeyObj || privKeyObj.type !== 'ssh-rsa') {
    throw new Error(`配对私钥不是有效的 RSA 私钥：${privPath}`)
  }
  const privatePem = privKeyObj.getPrivatePEM()

  // 强制验证公私钥配对是否一致
  const probe = randomBytes(16).toString('hex')
  const testCipher = rsaEnvelopeEncrypt(probe, publicPem)
  try {
    const plain = rsaEnvelopeDecrypt(testCipher, privatePem)
    if (plain !== probe) throw new Error('mismatch')
  } catch {
    throw new Error(`公钥 (${pubPath}) 与私钥 (${privPath}) 不配对，请检查密钥文件`)
  }

  const fingerprint = createHash('sha256').update(pubRaw).digest('hex').slice(0, 12)
  const legacyV2Key = scryptSync(pubRaw, KEYFILE_SALT, 32)
  return { publicPem, privatePem, fingerprint, legacyV2Key }
}

function deriveKeyFromPassphrase(passphrase: string, saltHex: string): Buffer {
  return scryptSync(passphrase, Buffer.from(saltHex, 'hex'), 32)
}

export class VaultCrypto {
  private metaPath: string
  private meta: VaultMeta

  // RSA 密钥对模式状态
  private activePublicPem: string | null = null
  private activePrivatePem: string | null = null
  private legacyV2KeyForMigration: Buffer | null = null
  private needsKeyPassphrase = false

  // 独立主密码模式状态
  private activePassKey: Buffer | null = null
  private activeFingerprint?: string

  constructor(metaPath: string) {
    this.metaPath = metaPath
    this.meta = this.loadOrInitMeta()
    if (this.meta.mode === 'keyfile') {
      this.tryUnlockRsaPair()
    }
  }

  private loadOrInitMeta(): VaultMeta {
    if (existsSync(this.metaPath)) {
      try {
        const parsed = JSON.parse(readFileSync(this.metaPath, 'utf8')) as Partial<VaultMeta>
        const pubPath = parsed.keyFilePath || getDefaultKeyFilePath()
        if (parsed.mode === 'passphrase' && parsed.salt && parsed.verifier) {
          return {
            mode: 'passphrase',
            keyFilePath: pubPath,
            privateKeyPath: parsed.privateKeyPath || inferPrivateKeyPath(pubPath),
            salt: parsed.salt,
            verifier: parsed.verifier
          }
        }
        return {
          mode: 'keyfile',
          keyFilePath: pubPath,
          privateKeyPath: parsed.privateKeyPath || inferPrivateKeyPath(pubPath)
        }
      } catch {
        // fallback
      }
    }
    const pubPath = getDefaultKeyFilePath()
    const initial: VaultMeta = {
      mode: 'keyfile',
      keyFilePath: pubPath,
      privateKeyPath: inferPrivateKeyPath(pubPath)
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

  private getPrivatePath(): string {
    return this.meta.privateKeyPath || inferPrivateKeyPath(this.meta.keyFilePath)
  }

  private tryUnlockRsaPair(keyPassphrase?: string): boolean {
    const pubPath = this.meta.keyFilePath
    const privPath = this.getPrivatePath()
    this.needsKeyPassphrase = false
    if (!existsSync(pubPath) || !existsSync(privPath)) {
      this.activePublicPem = null
      this.activePrivatePem = null
      this.activeFingerprint = undefined
      return false
    }
    try {
      const pair = parseRsaKeyPair(pubPath, privPath, keyPassphrase)
      this.activePublicPem = pair.publicPem
      this.activePrivatePem = pair.privatePem
      this.legacyV2KeyForMigration = pair.legacyV2Key
      this.activePassKey = null
      this.activeFingerprint = pair.fingerprint
      return true
    } catch (err) {
      if (err instanceof Error && err.message === 'KEY_PASSPHRASE_REQUIRED') {
        this.needsKeyPassphrase = true
      }
      this.activePublicPem = null
      this.activePrivatePem = null
      this.activeFingerprint = undefined
      return false
    }
  }

  isUnlocked(): boolean {
    if (this.meta.mode === 'keyfile') {
      if (!this.activePublicPem || !this.activePrivatePem) {
        this.tryUnlockRsaPair()
      }
      return Boolean(this.activePublicPem && this.activePrivatePem)
    }
    return Boolean(this.activePassKey)
  }

  getStatus(workspaceFilePath: string): VaultStatus {
    const privPath = this.getPrivatePath()
    const unlocked = this.isUnlocked()
    return {
      mode: this.meta.mode,
      unlocked,
      algorithm:
        this.meta.mode === 'keyfile'
          ? 'RSA-OAEP (公钥加密 / 私钥解密) + AES-256-GCM'
          : '独立主密码 (scrypt + AES-256-GCM)',
      keyFilePath: this.meta.keyFilePath,
      keyFileExists: existsSync(this.meta.keyFilePath),
      privateKeyPath: privPath,
      privateKeyExists: existsSync(privPath),
      needsKeyPassphrase: this.needsKeyPassphrase,
      keyFingerprint: this.activeFingerprint,
      defaultKeyFilePath: getDefaultKeyFilePath(),
      workspaceFilePath
    }
  }

  unlockWithPassphrase(passphrase: string): boolean {
    if (this.meta.mode === 'keyfile') {
      return this.tryUnlockRsaPair(passphrase)
    }
    if (!this.meta.salt || !this.meta.verifier) return false
    try {
      const candidate = deriveKeyFromPassphrase(passphrase, this.meta.salt)
      const check = aesDecryptWithKey(this.meta.verifier, candidate)
      if (check !== VERIFIER_PLAINTEXT) return false
      this.activePassKey = candidate
      this.activePublicPem = null
      this.activePrivatePem = null
      this.activeFingerprint = createHash('sha256').update(candidate).digest('hex').slice(0, 12)
      return true
    } catch {
      return false
    }
  }

  configureKeyFile(pubPath: string, customPrivatePath?: string, keyPassphrase?: string): void {
    const cleanPub = pubPath.trim()
    const cleanPriv = (customPrivatePath || '').trim() || inferPrivateKeyPath(cleanPub)
    if (!existsSync(cleanPub)) {
      throw new Error(`未找到 RSA 公钥文件：${cleanPub}`)
    }
    if (!existsSync(cleanPriv)) {
      throw new Error(`未找到配对的 RSA 私钥文件：${cleanPriv}`)
    }
    const pair = parseRsaKeyPair(cleanPub, cleanPriv, keyPassphrase)
    this.activePublicPem = pair.publicPem
    this.activePrivatePem = pair.privatePem
    this.legacyV2KeyForMigration = pair.legacyV2Key
    this.activePassKey = null
    this.needsKeyPassphrase = false
    this.activeFingerprint = pair.fingerprint
    this.saveMeta({
      mode: 'keyfile',
      keyFilePath: cleanPub,
      privateKeyPath: cleanPriv
    })
  }

  configurePassphrase(passphrase: string): void {
    if (!passphrase || passphrase.length < 4) {
      throw new Error('独立主密码长度至少为 4 位')
    }
    const salt = randomBytes(16).toString('hex')
    const key = deriveKeyFromPassphrase(passphrase, salt)
    const verifier = aesEncryptWithKey(VERIFIER_PLAINTEXT, key)
    this.activePassKey = key
    this.activePublicPem = null
    this.activePrivatePem = null
    this.needsKeyPassphrase = false
    this.activeFingerprint = createHash('sha256').update(key).digest('hex').slice(0, 12)
    this.saveMeta({
      mode: 'passphrase',
      keyFilePath: this.meta.keyFilePath || getDefaultKeyFilePath(),
      privateKeyPath: this.getPrivatePath(),
      salt,
      verifier
    })
  }

  encryptSecret(plain?: string): string | undefined {
    if (!plain) return plain
    if (this.meta.mode === 'keyfile') {
      if (plain.startsWith(RSA_V3_PREFIX)) return plain
      if (!this.activePublicPem) {
        throw new Error('RSA 密钥对尚未解锁，无法加密')
      }
      return rsaEnvelopeEncrypt(plain, this.activePublicPem)
    }
    if (plain.startsWith(AES_V2_PREFIX)) return plain
    if (!this.activePassKey) {
      throw new Error('独立主密码尚未解锁，无法加密')
    }
    return aesEncryptWithKey(plain, this.activePassKey)
  }

  decryptSecret(stored?: string): { value: string | undefined; migratedFromLegacy: boolean } {
    if (!stored) return { value: stored, migratedFromLegacy: false }

    // 1. RSA-OAEP + AES-256-GCM 信封密文（需要配对私钥解密）
    if (stored.startsWith(RSA_V3_PREFIX)) {
      if (!this.activePrivatePem) {
        throw new Error('RSA 私钥尚未解锁，无法解密凭据')
      }
      try {
        return {
          value: rsaEnvelopeDecrypt(stored, this.activePrivatePem),
          migratedFromLegacy: false
        }
      } catch {
        return { value: '', migratedFromLegacy: false }
      }
    }

    // 2. AES-256-GCM 密文（独立主密码模式，或上一版 keyfile-v2 自动平滑升级为 rsa:v3）
    if (stored.startsWith(AES_V2_PREFIX)) {
      if (this.activePassKey) {
        try {
          return {
            value: aesDecryptWithKey(stored, this.activePassKey),
            migratedFromLegacy: false
          }
        } catch {
          return { value: '', migratedFromLegacy: false }
        }
      }
      if (this.legacyV2KeyForMigration) {
        try {
          return {
            value: aesDecryptWithKey(stored, this.legacyV2KeyForMigration),
            migratedFromLegacy: true
          }
        } catch {
          return { value: '', migratedFromLegacy: false }
        }
      }
      return { value: '', migratedFromLegacy: false }
    }

    // 3. 兼容一次性迁移旧版 Keychain / DPAPI (enc:v1:)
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
