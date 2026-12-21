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
  WorkspaceData
} from '@shared/types'
import { decryptSecret, encryptSecret } from './crypto'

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
    aiProviders: [
      {
        id: uuidv4(),
        name: '本地 Ollama (Qwen2.5)',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: 'ollama',
        model: 'qwen2.5-coder:7b',
        temperature: 0.2,
        isDefault: true
      },
      {
        id: uuidv4(),
        name: 'OpenAI 兼容接口 (DeepSeek / 内网 vLLM)',
        baseUrl: 'https://api.deepseek.com/v1',
        apiKey: '',
        model: 'deepseek-chat',
        temperature: 0.2,
        isDefault: false
      }
    ]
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

function encryptWorkspace(data: WorkspaceData): WorkspaceData {
  return {
    groups: data.groups.map((g) => ({
      ...g,
      sshDefaults: transformPatchSecrets(g.sshDefaults || {}, encryptSecret)
    })),
    credentials: data.credentials.map((c) => ({
      ...c,
      password: encryptSecret(c.password),
      privateKey: encryptSecret(c.privateKey),
      passphrase: encryptSecret(c.passphrase)
    })),
    hosts: data.hosts.map((h) => ({
      ...h,
      sshOverrides: transformPatchSecrets(h.sshOverrides || {}, encryptSecret)
    })),
    databases: data.databases.map((d) => ({
      ...d,
      password: encryptSecret(d.password)
    })),
    aiProviders: data.aiProviders.map((p) => ({
      ...p,
      apiKey: encryptSecret(p.apiKey) || ''
    }))
  }
}

function decryptWorkspace(data: WorkspaceData): WorkspaceData {
  return {
    groups: (data.groups || []).map((g) => ({
      ...g,
      sshDefaults: transformPatchSecrets(g.sshDefaults || {}, decryptSecret)
    })),
    credentials: (data.credentials || []).map((c) => ({
      ...c,
      password: decryptSecret(c.password),
      privateKey: decryptSecret(c.privateKey),
      passphrase: decryptSecret(c.passphrase)
    })),
    hosts: (data.hosts || []).map((h) => ({
      ...h,
      sshOverrides: transformPatchSecrets(h.sshOverrides || {}, decryptSecret)
    })),
    databases: (data.databases || []).map((d) => ({
      ...d,
      password: decryptSecret(d.password)
    })),
    aiProviders: (data.aiProviders || []).map((p) => ({
      ...p,
      apiKey: decryptSecret(p.apiKey) || ''
    }))
  }
}

export class WorkspaceStore {
  private filePath: string
  private cache: WorkspaceData | null = null

  constructor(customPath?: string) {
    this.filePath = customPath || join(app.getPath('userData'), 'sterm-workspace.json')
  }

  getData(): WorkspaceData {
    if (this.cache) return this.cache
    if (!existsSync(this.filePath)) {
      const initial = createDefaultWorkspace()
      this.saveData(initial)
      return initial
    }
    try {
      const raw = readFileSync(this.filePath, 'utf8')
      const parsed = JSON.parse(raw) as WorkspaceData
      this.cache = decryptWorkspace(parsed)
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
    const encrypted = encryptWorkspace(data)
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
