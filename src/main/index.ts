import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { join } from 'path'
import { electronApp, is, optimizer } from '@electron-toolkit/utils'
import { resolveHostSshConfig } from '@shared/inheritance'
import type {
  AiChatRequest,
  AiProviderConfig,
  CredentialItem,
  DbConnectionItem,
  GroupItem,
  SshHostItem
} from '@shared/types'
import { WorkspaceStore } from './services/store'
import { SshManager } from './services/sshManager'
import { DbManager } from './services/dbManager'
import { AiService } from './services/aiService'

let mainWindow: BrowserWindow | null = null
const store = new WorkspaceStore()
const sshManager = new SshManager()
const dbManager = new DbManager(sshManager)
const aiService = new AiService()

function createWindow(): void {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1080,
    minHeight: 680,
    show: false,
    title: 'sterm',
    backgroundColor: '#0b0e14',
    titleBarStyle: process.platform === 'darwin' ? 'hiddenInset' : 'default',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })

  mainWindow.on('ready-to-show', () => {
    mainWindow?.show()
  })

  mainWindow.webContents.setWindowOpenHandler((details) => {
    shell.openExternal(details.url)
    return { action: 'deny' }
  })

  if (is.dev && process.env['ELECTRON_RENDERER_URL']) {
    mainWindow.loadURL(process.env['ELECTRON_RENDERER_URL'])
  } else {
    mainWindow.loadFile(join(__dirname, '../renderer/index.html'))
  }
}

function registerIpcHandlers(): void {
  // Workspace CRUD
  ipcMain.handle('workspace:get', () => store.getData())

  ipcMain.handle('workspace:upsertGroup', (_e, input: Partial<GroupItem> & { name: string }) => {
    return store.upsertGroup(input)
  })
  ipcMain.handle('workspace:deleteGroup', (_e, groupId: string) => {
    store.deleteGroup(groupId)
    return store.getData()
  })

  ipcMain.handle(
    'workspace:upsertCredential',
    (_e, input: Partial<CredentialItem> & { name: string }) => {
      return store.upsertCredential(input)
    }
  )
  ipcMain.handle('workspace:deleteCredential', (_e, id: string) => {
    store.deleteCredential(id)
    return store.getData()
  })

  ipcMain.handle(
    'workspace:upsertHost',
    (_e, input: Partial<SshHostItem> & { name: string; host: string }) => {
      return store.upsertHost(input)
    }
  )
  ipcMain.handle('workspace:deleteHost', (_e, id: string) => {
    store.deleteHost(id)
    return store.getData()
  })

  ipcMain.handle(
    'workspace:upsertDatabase',
    (_e, input: Partial<DbConnectionItem> & { name: string; engine: DbConnectionItem['engine'] }) => {
      return store.upsertDatabase(input)
    }
  )
  ipcMain.handle('workspace:deleteDatabase', (_e, id: string) => {
    store.deleteDatabase(id)
    return store.getData()
  })

  ipcMain.handle('workspace:saveAiProviders', (_e, providers: AiProviderConfig[]) => {
    return store.saveAiProviders(providers)
  })

  ipcMain.handle('workspace:resolveHost', (_e, hostId: string) => {
    const data = store.getData()
    const host = data.hosts.find((h) => h.id === hostId)
    if (!host) throw new Error('Host not found')
    return resolveHostSshConfig(host, data.groups, data.credentials)
  })

  // SSH Terminal
  ipcMain.handle(
    'ssh:open',
    async (event, hostId: string, size: { cols: number; rows: number }) => {
      const sender = event.sender
      const data = store.getData()
      const result = await sshManager.openShell(hostId, data, size, {
        onData: (chunk) => {
          if (!sender.isDestroyed()) {
            sender.send('ssh:data', { sessionId: result.sessionId, data: chunk })
          }
        },
        onClose: (reason) => {
          if (!sender.isDestroyed()) {
            sender.send('ssh:close', { sessionId: result.sessionId, reason })
          }
        },
        onError: (message) => {
          if (!sender.isDestroyed()) {
            sender.send('ssh:error', { sessionId: result.sessionId, message })
          }
        }
      })
      return result
    }
  )

  ipcMain.on('ssh:write', (_e, payload: { sessionId: string; data: string }) => {
    sshManager.write(payload.sessionId, payload.data)
  })

  ipcMain.on('ssh:resize', (_e, payload: { sessionId: string; cols: number; rows: number }) => {
    sshManager.resize(payload.sessionId, payload.cols, payload.rows)
  })

  ipcMain.handle('ssh:close', (_e, sessionId: string) => {
    sshManager.closeSession(sessionId)
  })

  ipcMain.handle('ssh:test', (_e, hostId: string) => {
    return sshManager.testConnection(hostId, store.getData())
  })

  // Database
  ipcMain.handle('db:connect', (_e, connectionId: string) => {
    return dbManager.connect(connectionId, store.getData())
  })

  ipcMain.handle('db:disconnect', (_e, connectionId: string) => {
    return dbManager.disconnect(connectionId)
  })

  ipcMain.handle('db:test', (_e, connectionId: string) => {
    return dbManager.testConnection(connectionId, store.getData())
  })

  ipcMain.handle('db:schema', (_e, connectionId: string) => {
    return dbManager.getSchema(connectionId, store.getData())
  })

  ipcMain.handle(
    'db:tableColumns',
    (_e, connectionId: string, database: string, table: string) => {
      return dbManager.getTableColumns(connectionId, database, table, store.getData())
    }
  )

  ipcMain.handle('db:tableDdl', (_e, connectionId: string, database: string, table: string) => {
    return dbManager.getTableDdl(connectionId, database, table, store.getData())
  })

  ipcMain.handle('db:execute', (_e, connectionId: string, sql: string) => {
    return dbManager.execute(connectionId, sql, store.getData())
  })

  // AI Assistant
  ipcMain.handle('ai:chat', async (event, requestId: string, request: AiChatRequest) => {
    const sender = event.sender
    const data = store.getData()
    const provider =
      data.aiProviders.find((p) => p.id === request.providerId) ||
      data.aiProviders.find((p) => p.isDefault) ||
      data.aiProviders[0]

    if (!provider) {
      throw new Error('请先在 AI 设置中配置至少一个大模型 Provider')
    }

    void aiService.streamChat(requestId, provider, request, {
      onChunk: (delta) => {
        if (!sender.isDestroyed()) {
          sender.send('ai:chunk', { requestId, delta })
        }
      },
      onDone: () => {
        if (!sender.isDestroyed()) {
          sender.send('ai:done', { requestId })
        }
      },
      onError: (message) => {
        if (!sender.isDestroyed()) {
          sender.send('ai:error', { requestId, message })
        }
      }
    })

    return { ok: true, providerName: provider.name, model: provider.model }
  })

  ipcMain.handle('ai:abort', (_e, requestId: string) => {
    aiService.abort(requestId)
  })
}

app.whenReady().then(() => {
  electronApp.setAppUserModelId('com.sterm.app')

  app.on('browser-window-created', (_, window) => {
    optimizer.watchWindowShortcuts(window)
  })

  registerIpcHandlers()
  createWindow()

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('before-quit', async () => {
  sshManager.disposeAll()
  await dbManager.disposeAll()
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit()
  }
})
