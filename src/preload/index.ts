import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type {
  AiChatRequest,
  AiProviderConfig,
  CredentialItem,
  DbColumnInfo,
  DbConnectionItem,
  DbQueryResult,
  DbSchemaTree,
  GroupItem,
  ResolvedSshConfig,
  SftpEntry,
  SftpTransferProgress,
  SshHostItem,
  VaultStatus,
  WorkspaceData
} from '@shared/types'

const api = {
  platform: process.platform,

  vault: {
    status: (): Promise<VaultStatus> => ipcRenderer.invoke('vault:status'),
    unlock: (passphrase: string): Promise<VaultStatus> =>
      ipcRenderer.invoke('vault:unlock', passphrase),
    useKeyFile: (
      filePath: string,
      privateKeyPath?: string,
      keyPassphrase?: string
    ): Promise<VaultStatus> =>
      ipcRenderer.invoke('vault:useKeyFile', filePath, privateKeyPath, keyPassphrase),
    usePassphrase: (passphrase: string): Promise<VaultStatus> =>
      ipcRenderer.invoke('vault:usePassphrase', passphrase),
    pickKeyFile: (): Promise<string | null> => ipcRenderer.invoke('vault:pickKeyFile')
  },

  workspace: {
    get: (): Promise<WorkspaceData> => ipcRenderer.invoke('workspace:get'),
    upsertGroup: (input: Partial<GroupItem> & { name: string }): Promise<GroupItem> =>
      ipcRenderer.invoke('workspace:upsertGroup', input),
    deleteGroup: (groupId: string): Promise<WorkspaceData> =>
      ipcRenderer.invoke('workspace:deleteGroup', groupId),
    upsertCredential: (
      input: Partial<CredentialItem> & { name: string }
    ): Promise<CredentialItem> => ipcRenderer.invoke('workspace:upsertCredential', input),
    deleteCredential: (id: string): Promise<WorkspaceData> =>
      ipcRenderer.invoke('workspace:deleteCredential', id),
    upsertHost: (
      input: Partial<SshHostItem> & { name: string; host: string }
    ): Promise<SshHostItem> => ipcRenderer.invoke('workspace:upsertHost', input),
    deleteHost: (id: string): Promise<WorkspaceData> =>
      ipcRenderer.invoke('workspace:deleteHost', id),
    upsertDatabase: (
      input: Partial<DbConnectionItem> & { name: string; engine: DbConnectionItem['engine'] }
    ): Promise<DbConnectionItem> => ipcRenderer.invoke('workspace:upsertDatabase', input),
    deleteDatabase: (id: string): Promise<WorkspaceData> =>
      ipcRenderer.invoke('workspace:deleteDatabase', id),
    saveAiProviders: (providers: AiProviderConfig[]): Promise<AiProviderConfig[]> =>
      ipcRenderer.invoke('workspace:saveAiProviders', providers),
    resolveHost: (hostId: string): Promise<ResolvedSshConfig> =>
      ipcRenderer.invoke('workspace:resolveHost', hostId)
  },

  ssh: {
    open: (
      hostId: string,
      size: { cols: number; rows: number }
    ): Promise<{ sessionId: string; resolved: ResolvedSshConfig }> =>
      ipcRenderer.invoke('ssh:open', hostId, size),
    write: (sessionId: string, data: string): void =>
      ipcRenderer.send('ssh:write', { sessionId, data }),
    resize: (sessionId: string, cols: number, rows: number): void =>
      ipcRenderer.send('ssh:resize', { sessionId, cols, rows }),
    close: (sessionId: string): Promise<void> => ipcRenderer.invoke('ssh:close', sessionId),
    test: (hostId: string): Promise<{ ok: boolean; latencyMs: number; message: string }> =>
      ipcRenderer.invoke('ssh:test', hostId),
    readHistory: (sessionId: string): Promise<string[]> =>
      ipcRenderer.invoke('ssh:readHistory', sessionId),
    onData: (cb: (payload: { sessionId: string; data: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { sessionId: string; data: string }) => cb(payload)
      ipcRenderer.on('ssh:data', listener)
      return () => ipcRenderer.removeListener('ssh:data', listener)
    },
    onClose: (cb: (payload: { sessionId: string; reason?: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { sessionId: string; reason?: string }) => cb(payload)
      ipcRenderer.on('ssh:close', listener)
      return () => ipcRenderer.removeListener('ssh:close', listener)
    },
    onError: (cb: (payload: { sessionId: string; message: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { sessionId: string; message: string }) => cb(payload)
      ipcRenderer.on('ssh:error', listener)
      return () => ipcRenderer.removeListener('ssh:error', listener)
    }
  },

  sftp: {
    list: (
      sessionId: string,
      dirPath?: string
    ): Promise<{ cwd: string; entries: SftpEntry[] }> =>
      ipcRenderer.invoke('sftp:list', sessionId, dirPath),
    uploadDialog: (sessionId: string, remoteDir: string): Promise<{ uploaded: string[] }> =>
      ipcRenderer.invoke('sftp:uploadDialog', sessionId, remoteDir),
    uploadFiles: (
      sessionId: string,
      remoteDir: string,
      localPaths: string[]
    ): Promise<{ uploaded: string[] }> =>
      ipcRenderer.invoke('sftp:uploadFiles', sessionId, remoteDir, localPaths),
    download: (
      sessionId: string,
      remotePath: string,
      fileName: string
    ): Promise<{ savedPath?: string; canceled: boolean }> =>
      ipcRenderer.invoke('sftp:download', sessionId, remotePath, fileName),
    mkdir: (sessionId: string, remotePath: string): Promise<void> =>
      ipcRenderer.invoke('sftp:mkdir', sessionId, remotePath),
    delete: (sessionId: string, remotePath: string, isDir: boolean): Promise<void> =>
      ipcRenderer.invoke('sftp:delete', sessionId, remotePath, isDir),
    rename: (sessionId: string, oldPath: string, newPath: string): Promise<void> =>
      ipcRenderer.invoke('sftp:rename', sessionId, oldPath, newPath),
    getPathForFile: (file: File): string => webUtils.getPathForFile(file),
    onProgress: (cb: (payload: SftpTransferProgress) => void): (() => void) => {
      const listener = (_e: unknown, payload: SftpTransferProgress) => cb(payload)
      ipcRenderer.on('sftp:progress', listener)
      return () => ipcRenderer.removeListener('sftp:progress', listener)
    }
  },

  db: {
    connect: (connectionId: string): Promise<{ ok: boolean; message: string }> =>
      ipcRenderer.invoke('db:connect', connectionId),
    disconnect: (connectionId: string): Promise<void> =>
      ipcRenderer.invoke('db:disconnect', connectionId),
    test: (connectionId: string): Promise<{ ok: boolean; latencyMs: number; message: string }> =>
      ipcRenderer.invoke('db:test', connectionId),
    schema: (connectionId: string): Promise<DbSchemaTree> =>
      ipcRenderer.invoke('db:schema', connectionId),
    tableColumns: (
      connectionId: string,
      database: string,
      table: string
    ): Promise<DbColumnInfo[]> =>
      ipcRenderer.invoke('db:tableColumns', connectionId, database, table),
    tableDdl: (connectionId: string, database: string, table: string): Promise<string> =>
      ipcRenderer.invoke('db:tableDdl', connectionId, database, table),
    execute: (connectionId: string, sql: string): Promise<DbQueryResult> =>
      ipcRenderer.invoke('db:execute', connectionId, sql)
  },

  ai: {
    chat: (
      requestId: string,
      request: AiChatRequest
    ): Promise<{ ok: boolean; providerName: string; model: string }> =>
      ipcRenderer.invoke('ai:chat', requestId, request),
    abort: (requestId: string): Promise<void> => ipcRenderer.invoke('ai:abort', requestId),
    test: (
      provider: Pick<AiProviderConfig, 'baseUrl' | 'apiKey' | 'model'>
    ): Promise<{ ok: boolean; latencyMs: number; message: string; models?: string[] }> =>
      ipcRenderer.invoke('ai:test', provider),
    onChunk: (cb: (payload: { requestId: string; delta: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { requestId: string; delta: string }) => cb(payload)
      ipcRenderer.on('ai:chunk', listener)
      return () => ipcRenderer.removeListener('ai:chunk', listener)
    },
    onDone: (cb: (payload: { requestId: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { requestId: string }) => cb(payload)
      ipcRenderer.on('ai:done', listener)
      return () => ipcRenderer.removeListener('ai:done', listener)
    },
    onError: (cb: (payload: { requestId: string; message: string }) => void): (() => void) => {
      const listener = (_e: unknown, payload: { requestId: string; message: string }) => cb(payload)
      ipcRenderer.on('ai:error', listener)
      return () => ipcRenderer.removeListener('ai:error', listener)
    }
  }
}

contextBridge.exposeInMainWorld('sterm', api)

export type StermApi = typeof api
