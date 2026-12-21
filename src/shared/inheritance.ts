import type {
  CredentialItem,
  FieldProvenance,
  GroupItem,
  ResolvedSshConfig,
  SshConfigPatch,
  SshHostItem
} from './types'

const SSH_PATCH_KEYS: Array<keyof SshConfigPatch> = [
  'port',
  'username',
  'authType',
  'password',
  'privateKey',
  'passphrase',
  'credentialId',
  'jumpHostId',
  'keepAliveInterval',
  'readyTimeout',
  'startupCommand',
  'env'
]

function hasDefinedValue(val: unknown): boolean {
  if (val === undefined || val === null) return false
  if (typeof val === 'string' && val.trim() === '') return false
  return true
}

/**
 * 获取从根组到目标组的继承链（防止循环引用）
 */
export function getGroupAncestryChain(
  groupId: string | null,
  groups: GroupItem[]
): GroupItem[] {
  const byId = new Map(groups.map((g) => [g.id, g]))
  const chain: GroupItem[] = []
  const visited = new Set<string>()
  let currentId = groupId

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const grp = byId.get(currentId)
    if (!grp) break
    chain.unshift(grp)
    currentId = grp.parentId
  }

  return chain
}

/**
 * 解析指定 SSH 主机的最终生效配置（自顶向下：系统默认 -> 根组 -> 子组 -> 主机覆写，并展开凭据引用）
 */
export function resolveHostSshConfig(
  host: Pick<SshHostItem, 'host' | 'groupId' | 'sshOverrides'>,
  groups: GroupItem[],
  credentials: CredentialItem[]
): ResolvedSshConfig {
  const chain = getGroupAncestryChain(host.groupId, groups)
  const credById = new Map(credentials.map((c) => [c.id, c]))

  const provenance = {} as Record<keyof SshConfigPatch, FieldProvenance>
  const defaultProv: FieldProvenance = { source: 'default', sourceName: '系统默认' }
  for (const key of SSH_PATCH_KEYS) {
    provenance[key] = { ...defaultProv }
  }

  const effective: SshConfigPatch = {
    port: 22,
    username: 'root',
    authType: 'password',
    keepAliveInterval: 30,
    readyTimeout: 15000,
    env: {}
  }

  // 1. 逐层合并祖先组的 sshDefaults
  for (const group of chain) {
    const patch = group.sshDefaults || {}
    for (const key of SSH_PATCH_KEYS) {
      if (key === 'env') {
        if (patch.env && Object.keys(patch.env).length > 0) {
          effective.env = { ...(effective.env || {}), ...patch.env }
          provenance.env = {
            source: 'group',
            sourceId: group.id,
            sourceName: group.name
          }
        }
        continue
      }
      const value = patch[key]
      if (hasDefinedValue(value)) {
        ;(effective as Record<string, unknown>)[key] = value
        provenance[key] = {
          source: 'group',
          sourceId: group.id,
          sourceName: group.name
        }
      }
    }
  }

  // 2. 合并当前主机的 sshOverrides
  const overrides = host.sshOverrides || {}
  for (const key of SSH_PATCH_KEYS) {
    if (key === 'env') {
      if (overrides.env && Object.keys(overrides.env).length > 0) {
        effective.env = { ...(effective.env || {}), ...overrides.env }
        provenance.env = {
          source: 'override',
          sourceName: '当前连接覆盖'
        }
      }
      continue
    }
    const value = overrides[key]
    if (hasDefinedValue(value)) {
      ;(effective as Record<string, unknown>)[key] = value
      provenance[key] = {
        source: 'override',
        sourceName: '当前连接覆盖'
      }
    }
  }

  // 3. 若配置了 credentialId，则将凭据中的认证字段回填到未被直接覆写的字段上
  if (effective.credentialId) {
    const cred = credById.get(effective.credentialId)
    if (cred) {
      const credProv: FieldProvenance = {
        source: 'credential',
        sourceId: cred.id,
        sourceName: `凭据: ${cred.name}`
      }
      // 如果主机/组没有显式覆盖，或者 credentialId 来自同一层/更近层，采用凭据的值
      if (cred.username && provenance.username.source !== 'override') {
        effective.username = cred.username
        provenance.username = credProv
      }
      if (cred.authType && provenance.authType.source !== 'override') {
        effective.authType = cred.authType
        provenance.authType = credProv
      }
      if (cred.password && provenance.password.source !== 'override') {
        effective.password = cred.password
        provenance.password = credProv
      }
      if (cred.privateKey && provenance.privateKey.source !== 'override') {
        effective.privateKey = cred.privateKey
        provenance.privateKey = credProv
      }
      if (cred.passphrase && provenance.passphrase.source !== 'override') {
        effective.passphrase = cred.passphrase
        provenance.passphrase = credProv
      }
    }
  }

  return {
    host: host.host,
    port: effective.port ?? 22,
    username: effective.username ?? 'root',
    authType: effective.authType ?? 'password',
    password: effective.password,
    privateKey: effective.privateKey,
    passphrase: effective.passphrase,
    credentialId: effective.credentialId,
    jumpHostId: effective.jumpHostId,
    keepAliveInterval: effective.keepAliveInterval ?? 30,
    readyTimeout: effective.readyTimeout ?? 15000,
    startupCommand: effective.startupCommand,
    env: effective.env ?? {},
    provenance,
    inheritanceChain: chain.map((g) => ({ id: g.id, name: g.name }))
  }
}

/**
 * 解析一个组自身从父组继承来的默认 SSH 配置（用于编辑子组时展示“继承自 <父组>”）
 */
export function resolveGroupInheritedDefaults(
  parentId: string | null,
  groups: GroupItem[],
  credentials: CredentialItem[]
): ResolvedSshConfig {
  return resolveHostSshConfig(
    { host: '', groupId: parentId, sshOverrides: {} },
    groups,
    credentials
  )
}
