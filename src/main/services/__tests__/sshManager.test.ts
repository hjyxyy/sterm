import { generateKeyPairSync } from 'crypto'
import { createServer as createTcpServer, connect as connectTcp, type Server as TcpServer } from 'net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Server as SshServer } from 'ssh2'
import { SshManager } from '../sshManager'
import type { WorkspaceData } from '@shared/types'

function createMockSshServer(expectedUser: string, expectedPassword: string) {
  const { privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
    publicKeyEncoding: { type: 'spki', format: 'pem' }
  })

  const server = new SshServer({ hostKeys: [privateKey] }, (client) => {
    client.on('authentication', (ctx) => {
      if (
        ctx.method === 'password' &&
        ctx.username === expectedUser &&
        ctx.password === expectedPassword
      ) {
        ctx.accept()
      } else {
        ctx.reject()
      }
    })

    client.on('ready', () => {
      client.on('session', (accept) => {
        const session = accept()
        session.on('pty', (acceptPty) => acceptPty())
        session.on('shell', (acceptShell) => {
          const stream = acceptShell()
          stream.write('Welcome to mock-sterm-ssh\n')
          stream.on('data', (chunk: Buffer) => {
            const text = chunk.toString('utf8')
            if (text.includes('whoami')) {
              stream.write(`${expectedUser}\n`)
            } else {
              stream.write(`ECHO:${text}`)
            }
          })
        })
      })

      client.on('tcpip', (accept, reject, info) => {
        const target = connectTcp(info.destPort, info.destIP, () => {
          const channel = accept()
          channel.pipe(target).pipe(channel)
        })
        target.on('error', () => reject())
      })
    })
  })

  return new Promise<{ server: SshServer; port: number }>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address()
      const port = typeof addr === 'object' && addr ? addr.port : 0
      resolve({ server, port })
    })
  })
}

describe('SshManager End-to-End Self-Test', () => {
  let bastionServer: SshServer
  let targetServer: SshServer
  let echoTcpServer: TcpServer
  let bastionPort = 0
  let targetPort = 0
  let echoPort = 0
  let workspace: WorkspaceData

  beforeAll(async () => {
    const b = await createMockSshServer('ops', 'group-secret')
    bastionServer = b.server
    bastionPort = b.port

    const t = await createMockSshServer('ops', 'group-secret')
    targetServer = t.server
    targetPort = t.port

    echoTcpServer = createTcpServer((sock) => {
      sock.on('data', (d) => sock.write(`TUNNEL_OK:${d.toString('utf8')}`))
    })
    echoPort = await new Promise<number>((resolve) => {
      echoTcpServer.listen(0, '127.0.0.1', () => {
        const addr = echoTcpServer.address()
        resolve(typeof addr === 'object' && addr ? addr.port : 0)
      })
    })

    workspace = {
      credentials: [
        {
          id: 'cred-1',
          name: '生产组共享凭据',
          username: 'ops',
          authType: 'password',
          password: 'group-secret',
          createdAt: 1,
          updatedAt: 1
        }
      ],
      groups: [
        {
          id: 'grp-prod',
          name: '生产环境',
          parentId: null,
          sshDefaults: {
            port: bastionPort,
            credentialId: 'cred-1'
          },
          createdAt: 1,
          updatedAt: 1
        },
        {
          id: 'grp-inner',
          name: '内网业务组',
          parentId: 'grp-prod',
          sshDefaults: {
            port: targetPort,
            jumpHostId: 'host-bastion'
          },
          createdAt: 1,
          updatedAt: 1
        }
      ],
      hosts: [
        {
          id: 'host-bastion',
          groupId: 'grp-prod',
          name: 'Bastion',
          host: '127.0.0.1',
          tags: [],
          sshOverrides: {},
          createdAt: 1,
          updatedAt: 1
        },
        {
          id: 'host-app',
          groupId: 'grp-inner',
          name: 'App01',
          host: '127.0.0.1',
          tags: [],
          sshOverrides: {},
          createdAt: 1,
          updatedAt: 1
        }
      ],
      databases: [],
      aiProviders: []
    }
  })

  afterAll(async () => {
    bastionServer?.close()
    targetServer?.close()
    echoTcpServer?.close()
  })

  it('connects directly via inherited group credentials and tests connectivity', async () => {
    const manager = new SshManager()
    const res = await manager.testConnection('host-bastion', workspace)
    expect(res.ok).toBe(true)
    expect(res.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('opens interactive PTY shell through ProxyJump inherited from child group', async () => {
    const manager = new SshManager()
    let output = ''

    const { sessionId, resolved } = await manager.openShell(
      'host-app',
      workspace,
      { cols: 80, rows: 24 },
      {
        onData: (chunk) => {
          output += chunk
        },
        onClose: () => {},
        onError: () => {}
      }
    )

    expect(resolved.username).toBe('ops')
    expect(resolved.port).toBe(targetPort)
    expect(resolved.jumpHostId).toBe('host-bastion')

    manager.write(sessionId, 'whoami\n')
    await new Promise((r) => setTimeout(r, 150))

    expect(output).toContain('Welcome to mock-sterm-ssh')
    expect(output).toContain('ops')

    manager.closeSession(sessionId)
  })

  it('creates local TCP tunnel through group SSH host for internal DB access', async () => {
    const manager = new SshManager()
    const tunnel = await manager.createLocalTunnel(
      '127.0.0.1',
      echoPort,
      { hostId: 'host-bastion' },
      workspace
    )

    const reply = await new Promise<string>((resolve, reject) => {
      const sock = connectTcp(tunnel.localPort, tunnel.localHost, () => {
        sock.write('PING_DB')
      })
      sock.on('data', (d) => {
        sock.end()
        resolve(d.toString('utf8'))
      })
      sock.on('error', reject)
    })

    expect(reply).toBe('TUNNEL_OK:PING_DB')
    await tunnel.close()
  })
})
