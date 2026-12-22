export type SshAuthType = 'password' | 'privateKey' | 'agent'

export type DbEngine =
  | 'mysql'
  | 'postgres'
  | 'redis'
  | 'sqlite'
  | 'oracle'
  | 'mssql'
  | 'dm'

export interface SshConfigPatch {
  port?: number
  username?: string
  authType?: SshAuthType
  password?: string
  privateKey?: string
  passphrase?: string
  credentialId?: string
  jumpHostId?: string
  keepAliveInterval?: number
  readyTimeout?: number
  startupCommand?: string
  env?: Record<string, string>
}

export interface CredentialItem {
  id: string
  name: string
  username?: string
  authType: SshAuthType
  password?: string
  privateKey?: string
  passphrase?: string
  createdAt: number
  updatedAt: number
}

export interface GroupItem {
  id: string
  name: string
  parentId: string | null
  description?: string
  color?: string
  /** 组级别共享的 SSH 模板配置，子组和该组下所有连接均自动继承 */
  sshDefaults: SshConfigPatch
  createdAt: number
  updatedAt: number
}

export interface SshHostItem {
  id: string
  groupId: string | null
  name: string
  host: string
  description?: string
  tags: string[]
  /** 仅填写需要覆盖父组配置的字段；未填写字段自动继承父组链 */
  sshOverrides: SshConfigPatch
  createdAt: number
  updatedAt: number
}

export interface DbConnectionItem {
  id: string
  groupId: string | null
  name: string
  engine: DbEngine
  host: string
  port: number
  database?: string
  username?: string
  password?: string
  /** SQLite 文件路径 */
  filePath?: string
  /** Oracle Service Name / SID */
  serviceName?: string
  /** Redis DB index */
  redisDb?: number
  /** SSL 开关 */
  ssl?: boolean
  /** 复用所属组（或指定跳板机）的 SSH 隧道 */
  useGroupSshTunnel: boolean
  /** 可选：显式指定某个 SSH 主机作为隧道入口；若为空则尝试从所属组的 jumpHostId 或 SSH 模板解析 */
  tunnelHostId?: string
  /** 若组仅配置了 SSH 凭据而未指定跳板机，也可在此填写隧道入口主机 IP */
  tunnelHostAddress?: string
  description?: string
  createdAt: number
  updatedAt: number
}

export interface AiProviderConfig {
  id: string
  name: string
  baseUrl: string
  apiKey: string
  model: string
  temperature?: number
  isDefault?: boolean
  enabled?: boolean
}

export interface WorkspaceData {
  groups: GroupItem[]
  credentials: CredentialItem[]
  hosts: SshHostItem[]
  databases: DbConnectionItem[]
  aiProviders: AiProviderConfig[]
}

export type FieldSourceKind = 'override' | 'group' | 'credential' | 'default'

export interface FieldProvenance {
  source: FieldSourceKind
  sourceId?: string
  sourceName: string
}

export interface ResolvedSshConfig {
  host: string
  port: number
  username: string
  authType: SshAuthType
  password?: string
  privateKey?: string
  passphrase?: string
  credentialId?: string
  jumpHostId?: string
  keepAliveInterval: number
  readyTimeout: number
  startupCommand?: string
  env: Record<string, string>
  provenance: Record<keyof SshConfigPatch, FieldProvenance>
  inheritanceChain: Array<{ id: string; name: string }>
}

export interface DbQueryResult {
  columns: string[]
  rows: Record<string, unknown>[]
  affectedRows?: number
  executionTimeMs: number
  message?: string
}

export interface DbSchemaTree {
  databases: Array<{
    name: string
    tables: Array<{
      name: string
      type: 'table' | 'view' | 'keyspace'
    }>
  }>
}

export interface DbColumnInfo {
  name: string
  type: string
  nullable: boolean
  isPrimaryKey: boolean
  defaultValue?: string | null
  extra?: string
  comment?: string
}

export interface DbTableDraftColumn {
  name: string
  type: string
  nullable: boolean
  isPrimaryKey: boolean
  autoIncrement?: boolean
  defaultValue?: string
  comment?: string
}

export interface AiChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface AiChatRequest {
  providerId?: string
  messages: AiChatMessage[]
  context?: {
    mode: 'terminal' | 'database' | 'general'
    hostName?: string
    terminalSnippet?: string
    dbEngine?: DbEngine
    dbName?: string
    schemaSummary?: string
  }
}

export interface SftpEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  modifyTime: number
  permissions?: string
}

export interface SftpTransferProgress {
  sessionId: string
  direction: 'upload' | 'download'
  fileName: string
  transferred: number
  total: number
  percent: number
}

export type VaultMode = 'keyfile' | 'passphrase'

export interface VaultStatus {
  mode: VaultMode
  unlocked: boolean
  algorithm: string
  keyFilePath: string
  keyFileExists: boolean
  privateKeyPath: string
  privateKeyExists: boolean
  needsKeyPassphrase?: boolean
  keyFingerprint?: string
  defaultKeyFilePath: string
  workspaceFilePath: string
}

export const DB_DEFAULT_PORTS: Record<DbEngine, number> = {
  mysql: 3306,
  postgres: 5432,
  redis: 6379,
  sqlite: 0,
  oracle: 1521,
  mssql: 1433,
  dm: 5236
}

export const DB_ENGINE_LABELS: Record<DbEngine, string> = {
  mysql: 'MySQL / MariaDB',
  postgres: 'PostgreSQL',
  redis: 'Redis',
  sqlite: 'SQLite',
  oracle: 'Oracle (Thin)',
  mssql: 'SQL Server',
  dm: '达梦 (DM8)'
}
