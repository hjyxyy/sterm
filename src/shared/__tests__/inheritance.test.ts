import { describe, expect, it } from 'vitest'
import { getGroupAncestryChain, resolveHostSshConfig } from '../inheritance'
import type { CredentialItem, GroupItem, SshHostItem } from '../types'

describe('Group SSH Inheritance Engine', () => {
  const credentials: CredentialItem[] = [
    {
      id: 'cred-prod',
      name: '生产通用凭据',
      username: 'ops',
      authType: 'password',
      password: 'secret-from-cred',
      createdAt: 1,
      updatedAt: 1
    }
  ]

  const groups: GroupItem[] = [
    {
      id: 'grp-root',
      name: '生产环境',
      parentId: null,
      sshDefaults: {
        port: 22,
        credentialId: 'cred-prod',
        keepAliveInterval: 45,
        env: { ENV: 'prod', REGION: 'cn' }
      },
      createdAt: 1,
      updatedAt: 1
    },
    {
      id: 'grp-cluster',
      name: '华东集群',
      parentId: 'grp-root',
      sshDefaults: {
        port: 2222,
        jumpHostId: 'host-bastion',
        env: { REGION: 'cn-east' }
      },
      createdAt: 1,
      updatedAt: 1
    }
  ]

  it('inherits root -> child group -> credential and preserves provenance', () => {
    const host: SshHostItem = {
      id: 'host-app1',
      groupId: 'grp-cluster',
      name: 'App01',
      host: '10.0.1.10',
      tags: [],
      sshOverrides: {},
      createdAt: 1,
      updatedAt: 1
    }

    const resolved = resolveHostSshConfig(host, groups, credentials)

    expect(resolved.port).toBe(2222)
    expect(resolved.provenance.port).toEqual({
      source: 'group',
      sourceId: 'grp-cluster',
      sourceName: '华东集群'
    })

    expect(resolved.username).toBe('ops')
    expect(resolved.password).toBe('secret-from-cred')
    expect(resolved.provenance.username.source).toBe('credential')

    expect(resolved.jumpHostId).toBe('host-bastion')
    expect(resolved.keepAliveInterval).toBe(45)
    expect(resolved.env).toEqual({ ENV: 'prod', REGION: 'cn-east' })
    expect(resolved.inheritanceChain.map((g) => g.name)).toEqual(['生产环境', '华东集群'])
  })

  it('allows host-level overrides without mutating group defaults', () => {
    const host: SshHostItem = {
      id: 'host-app2',
      groupId: 'grp-cluster',
      name: 'App02',
      host: '10.0.1.11',
      tags: [],
      sshOverrides: {
        username: 'admin',
        port: 2200
      },
      createdAt: 1,
      updatedAt: 1
    }

    const resolved = resolveHostSshConfig(host, groups, credentials)

    expect(resolved.username).toBe('admin')
    expect(resolved.provenance.username.source).toBe('override')
    expect(resolved.port).toBe(2200)
    expect(resolved.provenance.port.source).toBe('override')
    // 未覆盖字段依然继承
    expect(resolved.jumpHostId).toBe('host-bastion')
    expect(resolved.password).toBe('secret-from-cred')
  })

  it('safely breaks cyclic parentId references', () => {
    const cyclicGroups: GroupItem[] = [
      { id: 'a', name: 'A', parentId: 'b', sshDefaults: {}, createdAt: 1, updatedAt: 1 },
      { id: 'b', name: 'B', parentId: 'a', sshDefaults: {}, createdAt: 1, updatedAt: 1 }
    ]
    const chain = getGroupAncestryChain('a', cyclicGroups)
    expect(chain.length).toBe(2)
  })
})
