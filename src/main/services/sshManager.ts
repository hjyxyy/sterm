import { createServer, type Server } from 'net'
import { posix as posixPath } from 'path'
import { Client, type ClientChannel, type ConnectConfig, type SFTPWrapper } from 'ssh2'
import { v4 as uuidv4 } from 'uuid'
import { resolveHostSshConfig } from '@shared/inheritance'
import type { ResolvedSshConfig, SftpEntry, WorkspaceData } from '@shared/types'

export interface SshSessionCallbacks {
  onData: (data: string) => void
  onClose: (reason?: string) => void
  onError: (message: string) => void
}

interface ActiveSession {
  id: string
  clients: Client[]
  stream: ClientChannel
  sftp?: SFTPWrapper
}

export interface LocalTunnelHandle {
  localHost: string
  localPort: number
  close: () => Promise<void>
}

function buildConnectConfig(resolved: ResolvedSshConfig): ConnectConfig {
  const cfg: ConnectConfig = {
    host: resolved.host,
    port: resolved.port,
    username: resolved.username,
    readyTimeout: resolved.readyTimeout || 15000,
    keepaliveInterval: (resolved.keepAliveInterval || 30) * 1000
  }

  if (resolved.authType === 'privateKey' && resolved.privateKey) {
    cfg.privateKey = resolved.privateKey
    if (resolved.passphrase) {
      cfg.passphrase = resolved.passphrase
    }
  } else if (resolved.authType === 'agent') {
    cfg.agent = process.env.SSH_AUTH_SOCK
  } else {
    cfg.password = resolved.password || ''
  }

  return cfg
}

function connectSingleClient(config: ConnectConfig): Promise<Client> {
  return new Promise((resolve, reject) => {
    const client = new Client()
    let settled = false

    client.on('ready', () => {
      if (!settled) {
        settled = true
        resolve(client)
      }
    })

    client.on('error', (err) => {
      if (!settled) {
        settled = true
        reject(err)
      }
    })

    client.on('close', () => {
      if (!settled) {
        settled = true
        reject(new Error('SSH 连接在握手完成前已关闭'))
      }
    })

    client.connect(config)
  })
}

export class SshManager {
  private sessions = new Map<string, ActiveSession>()

  /**
   * 递归解析并建立带跳板机（JumpHost / ProxyJump）的 SSH Client 链路
   */
  async connectWithJumpChain(
    hostId: string,
    workspace: WorkspaceData,
    visited = new Set<string>()
  ): Promise<{ client: Client; clients: Client[]; resolved: ResolvedSshConfig }> {
    if (visited.has(hostId)) {
      throw new Error('检测到跳板机循环引用，请检查组或主机的 JumpHost 配置')
    }
    visited.add(hostId)

    const host = workspace.hosts.find((h) => h.id === hostId)
    if (!host) {
      throw new Error(`未找到目标主机: ${hostId}`)
    }

    const resolved = resolveHostSshConfig(host, workspace.groups, workspace.credentials)
    return this.connectResolvedConfig(resolved, workspace, visited)
  }

  async connectResolvedConfig(
    resolved: ResolvedSshConfig,
    workspace: WorkspaceData,
    visited = new Set<string>()
  ): Promise<{ client: Client; clients: Client[]; resolved: ResolvedSshConfig }> {
    if (!resolved.host) {
      throw new Error('SSH 主机地址不能为空')
    }

    const connectCfg = buildConnectConfig(resolved)
    const chainClients: Client[] = []

    if (resolved.jumpHostId) {
      const jump = await this.connectWithJumpChain(resolved.jumpHostId, workspace, visited)
      chainClients.push(...jump.clients)

      const forwardStream = await new Promise<ClientChannel>((resolve, reject) => {
        jump.client.forwardOut(
          '127.0.0.1',
          0,
          resolved.host,
          resolved.port,
          (err, stream) => {
            if (err) return reject(err)
            resolve(stream)
          }
        )
      })

      connectCfg.sock = forwardStream
    }

    try {
      const client = await connectSingleClient(connectCfg)
      chainClients.push(client)
      return { client, clients: chainClients, resolved }
    } catch (err) {
      for (const c of chainClients) {
        try {
          c.end()
        } catch {
          // ignore
        }
      }
      throw err
    }
  }

  async openShell(
    hostId: string,
    workspace: WorkspaceData,
    size: { cols: number; rows: number },
    callbacks: SshSessionCallbacks
  ): Promise<{ sessionId: string; resolved: ResolvedSshConfig }> {
    const { client, clients, resolved } = await this.connectWithJumpChain(hostId, workspace)
    const sessionId = uuidv4()

    const stream = await new Promise<ClientChannel>((resolve, reject) => {
      client.shell(
        {
          term: 'xterm-256color',
          cols: size.cols || 100,
          rows: size.rows || 30
        },
        (err, sh) => {
          if (err) return reject(err)
          resolve(sh)
        }
      )
    })

    this.sessions.set(sessionId, { id: sessionId, clients, stream })

    stream.on('data', (chunk: Buffer) => {
      callbacks.onData(chunk.toString('utf8'))
    })

    stream.stderr?.on('data', (chunk: Buffer) => {
      callbacks.onData(chunk.toString('utf8'))
    })

    stream.on('close', () => {
      this.closeSession(sessionId)
      callbacks.onClose('SSH 会话已关闭')
    })

    client.on('error', (err) => {
      callbacks.onError(err.message)
    })

    if (resolved.startupCommand) {
      stream.write(`${resolved.startupCommand}\n`)
    }

    return { sessionId, resolved }
  }

  write(sessionId: string, data: string): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.stream.write(data)
    }
  }

  resize(sessionId: string, cols: number, rows: number): void {
    const session = this.sessions.get(sessionId)
    if (session) {
      session.stream.setWindow(rows, cols, 0, 0)
    }
  }

  closeSession(sessionId: string): void {
    const session = this.sessions.get(sessionId)
    if (!session) return
    this.sessions.delete(sessionId)
    try {
      session.sftp?.end()
    } catch {
      // ignore
    }
    try {
      session.stream.end()
    } catch {
      // ignore
    }
    for (const c of session.clients) {
      try {
        c.end()
      } catch {
        // ignore
      }
    }
  }

  private async getSftp(sessionId: string): Promise<SFTPWrapper> {
    const session = this.sessions.get(sessionId)
    if (!session) {
      throw new Error('SSH 会话未连接或已关闭，请先连接终端')
    }
    if (session.sftp) return session.sftp
    const targetClient = session.clients[session.clients.length - 1]
    const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
      targetClient.sftp((err, wrapper) => {
        if (err) return reject(err)
        resolve(wrapper)
      })
    })
    session.sftp = sftp
    sftp.on('close', () => {
      if (session.sftp === sftp) {
        session.sftp = undefined
      }
    })
    return sftp
  }

  async sftpList(
    sessionId: string,
    dirPath?: string
  ): Promise<{ cwd: string; entries: SftpEntry[] }> {
    const sftp = await this.getSftp(sessionId)
    const cwd =
      dirPath && dirPath.trim()
        ? dirPath.trim()
        : await new Promise<string>((resolve, reject) => {
            sftp.realpath('.', (err, absPath) => {
              if (err) return reject(err)
              resolve(absPath || '/')
            })
          })

    const rawList = await new Promise<
      Array<{
        filename: string
        longname: string
        attrs: { size: number; mtime: number; mode: number }
      }>
    >((resolve, reject) => {
      sftp.readdir(cwd, (err, list) => {
        if (err) return reject(err)
        resolve(list || [])
      })
    })

    const entries: SftpEntry[] = rawList
      .filter((item) => item.filename !== '.' && item.filename !== '..')
      .map((item) => {
        const isDir = (item.attrs.mode & 0o170000) === 0o040000 || item.longname.startsWith('d')
        return {
          name: item.filename,
          path: posixPath.join(cwd, item.filename),
          isDir,
          size: item.attrs.size || 0,
          modifyTime: (item.attrs.mtime || 0) * 1000,
          permissions: item.longname.split(/\s+/)[0] || ''
        }
      })
      .sort((a, b) => {
        if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
        return a.name.localeCompare(b.name)
      })

    return { cwd, entries }
  }

  async sftpUpload(
    sessionId: string,
    localPath: string,
    remotePath: string,
    onProgress?: (transferred: number, total: number) => void
  ): Promise<void> {
    const sftp = await this.getSftp(sessionId)
    await new Promise<void>((resolve, reject) => {
      sftp.fastPut(
        localPath,
        remotePath,
        {
          step: (transferred, _chunk, total) => {
            onProgress?.(transferred, total)
          }
        },
        (err) => {
          if (err) return reject(err)
          resolve()
        }
      )
    })
  }

  async sftpDownload(
    sessionId: string,
    remotePath: string,
    localPath: string,
    onProgress?: (transferred: number, total: number) => void
  ): Promise<void> {
    const sftp = await this.getSftp(sessionId)
    await new Promise<void>((resolve, reject) => {
      sftp.fastGet(
        remotePath,
        localPath,
        {
          step: (transferred, _chunk, total) => {
            onProgress?.(transferred, total)
          }
        },
        (err) => {
          if (err) return reject(err)
          resolve()
        }
      )
    })
  }

  async sftpMkdir(sessionId: string, remotePath: string): Promise<void> {
    const sftp = await this.getSftp(sessionId)
    await new Promise<void>((resolve, reject) => {
      sftp.mkdir(remotePath, (err) => {
        if (err) return reject(err)
        resolve()
      })
    })
  }

  async sftpDelete(sessionId: string, remotePath: string, isDir: boolean): Promise<void> {
    const sftp = await this.getSftp(sessionId)
    await new Promise<void>((resolve, reject) => {
      if (isDir) {
        sftp.rmdir(remotePath, (err) => {
          if (err) return reject(err)
          resolve()
        })
      } else {
        sftp.unlink(remotePath, (err) => {
          if (err) return reject(err)
          resolve()
        })
      }
    })
  }

  async sftpRename(sessionId: string, oldPath: string, newPath: string): Promise<void> {
    const sftp = await this.getSftp(sessionId)
    await new Promise<void>((resolve, reject) => {
      sftp.rename(oldPath, newPath, (err) => {
        if (err) return reject(err)
        resolve()
      })
    })
  }

  /**
   * 静默通过 SFTP 读取远端 ~/.zsh_history 与 ~/.bash_history 最后若干条命令（不向 PTY 输出任何内容）
   */
  async readRemoteShellHistory(sessionId: string, maxLines = 300): Promise<string[]> {
    try {
      const sftp = await this.getSftp(sessionId)
      const home = await new Promise<string>((resolve, reject) => {
        sftp.realpath('.', (err, absPath) => {
          if (err) return reject(err)
          resolve(absPath || '/')
        })
      })

      const readTail = (remotePath: string): Promise<string> =>
        new Promise((resolve) => {
          sftp.stat(remotePath, (statErr, stats) => {
            if (statErr || !stats || stats.size <= 0) return resolve('')
            const maxBytes = 64 * 1024
            const start = Math.max(0, stats.size - maxBytes)
            const stream = sftp.createReadStream(remotePath, { start })
            const chunks: Buffer[] = []
            stream.on('data', (c: Buffer) => chunks.push(c))
            stream.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
            stream.on('error', () => resolve(''))
          })
        })

      const [zshRaw, bashRaw] = await Promise.all([
        readTail(posixPath.join(home, '.zsh_history')),
        readTail(posixPath.join(home, '.bash_history'))
      ])

      const parsed: string[] = []
      const pushLine = (line: string) => {
        let cleaned = line.trim()
        // 解析 zsh extended_history 格式：`: 1700000000:0;command`
        const zshMatch = cleaned.match(/^:\s*\d+:\d+;(.*)$/)
        if (zshMatch) cleaned = zshMatch[1].trim()
        if (!cleaned || cleaned.length < 2 || cleaned.length > 200) return
        if (cleaned.startsWith('#')) return
        parsed.push(cleaned)
      }

      for (const l of bashRaw.split(/\r?\n/)) pushLine(l)
      for (const l of zshRaw.split(/\r?\n/)) pushLine(l)

      // 去重并保留最近顺序
      const seen = new Set<string>()
      const deduped: string[] = []
      for (let i = parsed.length - 1; i >= 0; i--) {
        const c = parsed[i]
        if (!seen.has(c)) {
          seen.add(c)
          deduped.push(c)
          if (deduped.length >= maxLines) break
        }
      }
      return deduped.reverse()
    } catch {
      return []
    }
  }

  async testConnection(hostId: string, workspace: WorkspaceData): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now()
    try {
      const { clients } = await this.connectWithJumpChain(hostId, workspace)
      for (const c of clients) {
        c.end()
      }
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: 'SSH 连通性测试通过'
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }

  /**
   * 为数据库连接建立本地 TCP 端口转发隧道（复用所属组的 SSH / JumpHost 配置）
   */
  async createLocalTunnel(
    targetHost: string,
    targetPort: number,
    sshSource: { hostId?: string; resolved?: ResolvedSshConfig },
    workspace: WorkspaceData
  ): Promise<LocalTunnelHandle> {
    const conn = sshSource.hostId
      ? await this.connectWithJumpChain(sshSource.hostId, workspace)
      : await this.connectResolvedConfig(sshSource.resolved!, workspace)

    const server: Server = createServer((socket) => {
      conn.client.forwardOut(
        '127.0.0.1',
        socket.remotePort || 0,
        targetHost,
        targetPort,
        (err, stream) => {
          if (err) {
            socket.destroy(err)
            return
          }
          socket.pipe(stream).pipe(socket)
          socket.on('error', () => stream.end())
          stream.on('error', () => socket.end())
        }
      )
    })

    const localPort = await new Promise<number>((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        const addr = server.address()
        if (!addr || typeof addr === 'string') {
          reject(new Error('无法分配本地隧道端口'))
          return
        }
        resolve(addr.port)
      })
    })

    return {
      localHost: '127.0.0.1',
      localPort,
      close: async () => {
        await new Promise<void>((resolve) => {
          server.close(() => resolve())
        })
        for (const c of conn.clients) {
          try {
            c.end()
          } catch {
            // ignore
          }
        }
      }
    }
  }

  disposeAll(): void {
    for (const id of Array.from(this.sessions.keys())) {
      this.closeSession(id)
    }
  }
}
