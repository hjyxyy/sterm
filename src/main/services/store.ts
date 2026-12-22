import { app } from 'electron'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'fs'
import { dirname, join } from 'path'
import { v4 as uuidv4 } from 'uuid'
import type {
  AiProviderConfig,
  CredentialItem,
  DbConnectionItem,
  GroupItem,
  SshConfigPatch,
  SshHostItem,
  VaultStatus,
  WorkspaceData
} from '@shared/types'
import { createDefaultAiProviders, mergeMissingBuiltinProviders } from '@shared/aiPresets'
import { VaultCrypto } from './crypto'

function createDefaultWorkspace(): WorkspaceData {
  const now = Date.now()
  const rootGroupId = uuidv4()
  const subGroupId = uuidv4()
  const credId = uuidv4()
  const bastionId = uuidv4()

  return {
    credentials: [
      {
        id: credId,
        name: '生产运维通用凭据 (示例)',
        username: 'ops',
        authType: 'password',
        password: '',
        createdAt: now,
        updatedAt: now
      }
    ],
    groups: [
      {
        id: rootGroupId,
        name: '生产环境',
        parentId: null,
        description: '顶层组：配置公共 SSH 端口、用户名与凭据，所有子组和主机自动复用',
        color: '#3b82f6',
        sshDefaults: {
          port: 22,
          username: 'ops',
          authType: 'password',
          credentialId: credId,
          keepAliveInterval: 30,
          readyTimeout: 15000
        },
        createdAt: now,
        updatedAt: now
      },
      {
        id: subGroupId,
        name: '核心业务集群',
        parentId: rootGroupId,
        description: '子组：继承「生产环境」凭据，仅覆写端口为 2222 并指定跳板机',
        color: '#10b981',
        sshDefaults: {
          port: 2222,
          jumpHostId: bastionId
        },
        createdAt: now,
        updatedAt: now
      }
    ],
    hosts: [
      {
        id: bastionId,
        groupId: rootGroupId,
        name: '堡垒机-Bastion (示例)',
        host: '10.0.0.10',
        description: '继承「生产环境」的 SSH 配置，可作为子组跳板机与数据库隧道入口',
        tags: ['bastion', 'prod'],
        sshOverrides: {},
        createdAt: now,
        updatedAt: now
      },
      {
        id: uuidv4(),
        groupId: subGroupId,
        name: '应用节点-App01 (示例)',
        host: '10.0.1.21',
        description: '无需重复填写账密与端口，自动继承「生产环境 -> 核心业务集群」配置',
        tags: ['app', 'prod'],
        sshOverrides: {},
        createdAt: now,
        updatedAt: now
      }
    ],
    databases: [
      {
        id: uuidv4(),
        groupId: subGroupId,
        name: '核心业务 MySQL (示例)',
        engine: 'mysql',
        host: '127.0.0.1',
        port: 3306,
        database: 'app_core',
        username: 'root',
        password: '',
        useGroupSshTunnel: true,
        description: '勾选复用组 SSH 隧道，自动通过所属组跳板机访问内网库',
        createdAt: now,
        updatedAt: now
      }
    ],
    aiProviders: createDefaultAiProviders()
  }
}

function transformPatchSecrets(
  patch: SshConfigPatch,
  fn: (s?: string) => string | undefined
): SshConfigPatch {
  return {
    ...patch,
    password: fn(patch.password),
    privateKey: fn(patch.privateKey),
    passphrase: fn(patch.passphrase)
  }
}

function encryptWorkspace(data: WorkspaceData, vault: VaultCrypto): WorkspaceData {
  const enc = (s?: string) => vault.encryptSecret(s)
  return {
    groups: data.groups.map((g) => ({
      ...g,
      sshDefaults: transformPatchSecrets(g.sshDefaults || {}, enc)
    })),
    credentials: data.credentials.map((c) => ({
      ...c,
      password: enc(c.password),
      privateKey: enc(c.privateKey),
      passphrase: enc(c.passphrase)
    })),
    hosts: data.hosts.map((h) => ({
      ...h,
      sshOverrides: transformPatchSecrets(h.sshOverrides || {}, enc)
    })),
    databases: data.databases.map((d) => ({
      ...d,
      password: enc(d.password)
    })),
    aiProviders: data.aiProviders.map((p) => ({
      ...p,
      apiKey: enc(p.apiKey) || ''
    }))
  }
}

function decryptWorkspace(
  data: WorkspaceData,
  vault: VaultCrypto
): { data: WorkspaceData; migratedFromLegacy: boolean } {
  let migratedFromLegacy = false
  const dec = (s?: string) => {
    const res = vault.decryptSecret(s)
    if (res.migratedFromLegacy) migratedFromLegacy = true
    return res.value
  }
  const decrypted: WorkspaceData = {
    groups: (data.groups || []).map((g) => ({
      ...g,
      sshDefaults: transformPatchSecrets(g.sshDefaults || {}, dec)
    })),
    credentials: (data.credentials || []).map((c) => ({
      ...c,
      password: dec(c.password),
      privateKey: dec(c.privateKey),
      passphrase: dec(c.passphrase)
    })),
    hosts: (data.hosts || []).map((h) => ({
      ...h,
      sshOverrides: transformPatchSecrets(h.sshOverrides || {}, dec)
    })),
    databases: (data.databases || []).map((d) => ({
      ...d,
      password: dec(d.password)
    })),
    aiProviders: (data.aiProviders || []).map((p) => ({
      ...p,
      apiKey: dec(p.apiKey) || ''
    }))
  }
  return { data: decrypted, migratedFromLegacy }
}

export class WorkspaceStore {
  private filePath: string
  private vault: VaultCrypto
  private cache: WorkspaceData | null = null

  constructor(customPath?: string, customVaultPath?: string) {
    this.filePath = customPath || join(app.getPath('userData'), 'sterm-workspace.json')
    const vaultPath = customVaultPath || join(dirname(this.filePath), 'sterm-vault.json')
    this.vault = new VaultCrypto(vaultPath)
  }

  getVaultStatus(): VaultStatus {
    return this.vault.getStatus(this.filePath)
  }

  unlockVault(passphrase: string): VaultStatus {
    const ok = this.vault.unlockWithPassphrase(passphrase)
    if (!ok) {
      throw new Error('独立主密码错误，请重试')
    }
    this.cache = null
    return this.getVaultStatus()
  }

  setVaultKeyFile(
    keyFilePath: string,
    privateKeyPath?: string,
    keyPassphrase?: string
  ): VaultStatus {
    const current = this.vault.isUnlocked() ? this.getData() : null
    this.vault.configureKeyFile(keyFilePath, privateKeyPath, keyPassphrase)
    if (current) {
      this.saveData(current)
    } else {
      this.cache = null
    }
    return this.getVaultStatus()
  }

  setVaultPassphrase(passphrase: string): VaultStatus {
    const current = this.vault.isUnlocked() ? this.getData() : null
    this.vault.configurePassphrase(passphrase)
    if (current) {
      this.saveData(current)
    } else {
      this.cache = null
    }
    return this.getVaultStatus()
  }

  getData(): WorkspaceData {
    if (!this.vault.isUnlocked()) {
      throw new Error('VAULT_LOCKED')
    }
    if (this.cache) return this.cache
    if (!existsSync(this.filePath)) {
      const initial = createDefaultWorkspace()
      this.saveData(initial)
      return initial
    }
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as WorkspaceData
      const { data: decrypted, migratedFromLegacy } = decryptWorkspace(parsed, this.vault)
      const merged = mergeMissingBuiltinProviders(decrypted.aiProviders || [])
      if (merged.changed) {
        decrypted.aiProviders = merged.providers
      }
      if (merged.changed || migratedFromLegacy) {
        this.saveData(decrypted)
      }
      this.cache = decrypted
      return this.cache
    } catch {
      const fallback = createDefaultWorkspace()
      this.saveData(fallback)
      return fallback
    }
  }

  saveData(data: WorkspaceData): WorkspaceData {
    this.cache = data
    const dir = dirname(this.filePath)
    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true })
    }
    const encrypted = encryptWorkspace(data, this.vault)
    const tmpPath = `${this.filePath}.tmp`
    writeFileSync(tmpPath, JSON.stringify(encrypted, null, 2), 'utf8')
    renameSync(tmpPath, this.filePath)
    return data
  }

  upsertGroup(input: Partial<GroupItem> & { name: string }): GroupItem {
    const data = this.getData()
    const now = Date.now()
    if (input.id) {
      const idx = data.groups.findIndex((g) => g.id === input.id)
      if (idx >= 0) {
        const updated: GroupItem = {
          ...data.groups[idx],
          ...input,
          sshDefaults: input.sshDefaults ?? data.groups[idx].sshDefaults,
          updatedAt: now
        }
        data.groups[idx] = updated
        this.saveData(data)
        return updated
      }
    }
    const created: GroupItem = {
      id: input.id || uuidv4(),
      name: input.name,
      parentId: input.parentId ?? null,
      description: input.description || '',
      color: input.color || '#3b82f6',
      sshDefaults: input.sshDefaults || {},
      createdAt: now,
      updatedAt: now
    }
    data.groups.push(created)
    this.saveData(data)
    return created
  }

  deleteGroup(groupId: string): void {
    const data = this.getData()
    const toRemove = new Set<string>([groupId])
    let added = true
    while (added) {
      added = false
      for (const g of data.groups) {
        if (g.parentId && toRemove.has(g.parentId) && !toRemove.has(g.id)) {
          toRemove.add(g.id)
          added = true
        }
      }
    }
    data.groups = data.groups.filter((g) => !toRemove.has(g.id))
    data.hosts = data.hosts.map((h) =>
      h.groupId && toRemove.has(h.groupId) ? { ...h, groupId: null } : h
    )
    data.databases = data.databases.map((d) =>
      d.groupId && toRemove.has(d.groupId) ? { ...d, groupId: null } : d
    )
    this.saveData(data)
  }

  upsertCredential(input: Partial<CredentialItem> & { name: string }): CredentialItem {
    const data = this.getData()
    const now = Date.now()
    if (input.id) {
      const idx = data.credentials.findIndex((c) => c.id === input.id)
      if (idx >= 0) {
        const updated: CredentialItem = {
          ...data.credentials[idx],
          ...input,
          updatedAt: now
        }
        data.credentials[idx] = updated
        this.saveData(data)
        return updated
      }
    }
    const created: CredentialItem = {
      id: input.id || uuidv4(),
      name: input.name,
      username: input.username,
      authType: input.authType || 'password',
      password: input.password,
      privateKey: input.privateKey,
      passphrase: input.passphrase,
      createdAt: now,
      updatedAt: now
    }
    data.credentials.push(created)
    this.saveData(data)
    return created
  }

  deleteCredential(id: string): void {
    const data = this.getData()
    data.credentials = data.credentials.filter((c) => c.id !== id)
    this.saveData(data)
  }

  upsertHost(input: Partial<SshHostItem> & { name: string; host: string }): SshHostItem {
    const data = this.getData()
    const now = Date.now()
    if (input.id) {
      const idx = data.hosts.findIndex((h) => h.id === input.id)
      if (idx >= 0) {
        const updated: SshHostItem = {
          ...data.hosts[idx],
          ...input,
          sshOverrides: input.sshOverrides ?? data.hosts[idx].sshOverrides,
          updatedAt: now
        }
        data.hosts[idx] = updated
        this.saveData(data)
        return updated
      }
    }
    const created: SshHostItem = {
      id: input.id || uuidv4(),
      groupId: input.groupId ?? null,
      name: input.name,
      host: input.host,
      description: input.description || '',
      tags: input.tags || [],
      sshOverrides: input.sshOverrides || {},
      createdAt: now,
      updatedAt: now
    }
    data.hosts.push(created)
    this.saveData(data)
    return created
  }

  deleteHost(id: string): void {
    const data = this.getData()
    data.hosts = data.hosts.filter((h) => h.id !== id)
    this.saveData(data)
  }

  upsertDatabase(
    input: Partial<DbConnectionItem> & { name: string; engine: DbConnectionItem['engine'] }
  ): DbConnectionItem {
    const data = this.getData()
    const now = Date.now()
    if (input.id) {
      const idx = data.databases.findIndex((d) => d.id === input.id)
      if (idx >= 0) {
        const updated: DbConnectionItem = {
          ...data.databases[idx],
          ...input,
          updatedAt: now
        }
        data.databases[idx] = updated
        this.saveData(data)
        return updated
      }
    }
    const created: DbConnectionItem = {
      id: input.id || uuidv4(),
      groupId: input.groupId ?? null,
      name: input.name,
      engine: input.engine,
      host: input.host || '127.0.0.1',
      port: input.port ?? 3306,
      database: input.database || '',
      username: input.username || '',
      password: input.password || '',
      filePath: input.filePath || '',
      serviceName: input.serviceName || '',
      redisDb: input.redisDb ?? 0,
      ssl: input.ssl ?? false,
      useGroupSshTunnel: input.useGroupSshTunnel ?? false,
      tunnelHostId: input.tunnelHostId,
      tunnelHostAddress: input.tunnelHostAddress,
      description: input.description || '',
      createdAt: now,
      updatedAt: now
    }
    data.databases.push(created)
    this.saveData(data)
    return created
  }

  deleteDatabase(id: string): void {
    const data = this.getData()
    data.databases = data.databases.filter((d) => d.id !== id)
    this.saveData(data)
  }

  saveAiProviders(providers: AiProviderConfig[]): AiProviderConfig[] {
    const data = this.getData()
    data.aiProviders = providers
    this.saveData(data)
    return providers
  }
}
