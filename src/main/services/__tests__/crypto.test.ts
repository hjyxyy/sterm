import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}))

import { VaultCrypto } from '../crypto'

describe('VaultCrypto (AES-256-GCM keyfile & passphrase)', () => {
  const dirs: string[] = []

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!
      rmSync(d, { recursive: true, force: true })
    }
  })

  it('encrypts and decrypts secrets using a local id_rsa.pub keyfile', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sterm-vault-'))
    dirs.push(dir)
    const keyFile = join(dir, 'id_rsa.pub')
    writeFileSync(keyFile, 'ssh-rsa AAAAB3NzaC1yc2EAAAADAQABAAABAQTestKey user@host\n', 'utf8')

    const vault = new VaultCrypto(join(dir, 'sterm-vault.json'))
    vault.configureKeyFile(keyFile)

    const enc1 = vault.encryptSecret('my-db-password')
    const enc2 = vault.encryptSecret('my-db-password')
    expect(enc1?.startsWith('aes:v2:')).toBe(true)
    expect(enc1).not.toBe(enc2) // random IV per encryption

    // Reload from disk with same keyfile
    const reloaded = new VaultCrypto(join(dir, 'sterm-vault.json'))
    expect(reloaded.isUnlocked()).toBe(true)
    expect(reloaded.decryptSecret(enc1).value).toBe('my-db-password')
  })

  it('supports independent passphrase mode with lock/unlock verification', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sterm-vault-'))
    dirs.push(dir)
    const metaPath = join(dir, 'sterm-vault.json')

    const vault = new VaultCrypto(metaPath)
    vault.configurePassphrase('SuperSecret#2026')
    const cipher = vault.encryptSecret('sk-deepseek-12345')

    // Simulate app restart
    const restarted = new VaultCrypto(metaPath)
    expect(restarted.isUnlocked()).toBe(false)
    expect(restarted.unlockWithPassphrase('wrong-pass')).toBe(false)
    expect(restarted.isUnlocked()).toBe(false)

    expect(restarted.unlockWithPassphrase('SuperSecret#2026')).toBe(true)
    expect(restarted.isUnlocked()).toBe(true)
    expect(restarted.decryptSecret(cipher).value).toBe('sk-deepseek-12345')
  })
})
