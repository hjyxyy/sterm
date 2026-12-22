import { execFileSync } from 'child_process'
import { mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  safeStorage: {
    isEncryptionAvailable: () => false
  }
}))

import { VaultCrypto } from '../crypto'

function createTempRsaKeyPair(dir: string, name = 'id_rsa'): { pub: string; priv: string } {
  const priv = join(dir, name)
  execFileSync('ssh-keygen', ['-t', 'rsa', '-b', '2048', '-N', '', '-f', priv, '-q'])
  return { pub: `${priv}.pub`, priv }
}

describe('VaultCrypto (RSA-OAEP KeyPair & Independent Passphrase)', () => {
  const dirs: string[] = []

  afterEach(() => {
    while (dirs.length > 0) {
      const d = dirs.pop()!
      rmSync(d, { recursive: true, force: true })
    }
  })

  it('encrypts with RSA public key (id_rsa.pub) and decrypts with paired private key (id_rsa)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sterm-rsa-'))
    dirs.push(dir)
    const { pub, priv } = createTempRsaKeyPair(dir, 'id_rsa')

    const vault = new VaultCrypto(join(dir, 'sterm-vault.json'))
    vault.configureKeyFile(pub, priv)

    const longSecret = '-----BEGIN OPENSSH PRIVATE KEY-----\n' + 'A'.repeat(2000)
    const enc1 = vault.encryptSecret(longSecret)
    const enc2 = vault.encryptSecret(longSecret)

    expect(enc1?.startsWith('rsa:v3:')).toBe(true)
    expect(enc1).not.toBe(enc2)

    const reloaded = new VaultCrypto(join(dir, 'sterm-vault.json'))
    expect(reloaded.isUnlocked()).toBe(true)
    expect(reloaded.decryptSecret(enc1).value).toBe(longSecret)
  })

  it('rejects mismatched RSA public and private keys', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sterm-rsa-mismatch-'))
    dirs.push(dir)
    const pair1 = createTempRsaKeyPair(dir, 'key1')
    const pair2 = createTempRsaKeyPair(dir, 'key2')

    const vault = new VaultCrypto(join(dir, 'sterm-vault.json'))
    expect(() => vault.configureKeyFile(pair1.pub, pair2.priv)).toThrow(/不配对/)
  })

  it('supports independent passphrase mode with lock/unlock verification', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sterm-pass-'))
    dirs.push(dir)
    const metaPath = join(dir, 'sterm-vault.json')

    const vault = new VaultCrypto(metaPath)
    vault.configurePassphrase('SuperSecret#2026')
    const cipher = vault.encryptSecret('sk-deepseek-12345')

    const restarted = new VaultCrypto(metaPath)
    expect(restarted.isUnlocked()).toBe(false)
    expect(restarted.unlockWithPassphrase('wrong-pass')).toBe(false)
    expect(restarted.unlockWithPassphrase('SuperSecret#2026')).toBe(true)
    expect(restarted.decryptSecret(cipher).value).toBe('sk-deepseek-12345')
  })
})
