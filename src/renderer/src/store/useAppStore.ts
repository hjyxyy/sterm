import { create } from 'zustand'
import type {
  AiProviderConfig,
  CredentialItem,
  DbConnectionItem,
  DbSchemaTree,
  GroupItem,
  SshHostItem,
  VaultStatus,
  WorkspaceData
} from '@shared/types'

export type OpenTab =
  | {
      id: string
      kind: 'terminal'
      hostId: string
      title: string
      sessionId?: string
      status: 'connecting' | 'connected' | 'closed' | 'error'
      errorMessage?: string
      recentOutput: string
    }
  | {
      id: string
      kind: 'database'
      connectionId: string
      title: string
      engine: DbConnectionItem['engine']
      sql: string
      schema?: DbSchemaTree
    }

interface AppState {
  workspace: WorkspaceData
  vaultStatus: VaultStatus | null
  loading: boolean
  tabs: OpenTab[]
  activeTabId: string | null
  aiDrawerOpen: boolean
  activeProviderId: string | null

  refreshVaultStatus: () => Promise<VaultStatus>
  loadWorkspace: () => Promise<void>
  upsertGroup: (input: Partial<GroupItem> & { name: string }) => Promise<GroupItem>
  deleteGroup: (groupId: string) => Promise<void>
  upsertCredential: (input: Partial<CredentialItem> & { name: string }) => Promise<CredentialItem>
  deleteCredential: (id: string) => Promise<void>
  upsertHost: (input: Partial<SshHostItem> & { name: string; host: string }) => Promise<SshHostItem>
  deleteHost: (id: string) => Promise<void>
  upsertDatabase: (
    input: Partial<DbConnectionItem> & { name: string; engine: DbConnectionItem['engine'] }
  ) => Promise<DbConnectionItem>
  deleteDatabase: (id: string) => Promise<void>
  saveAiProviders: (providers: AiProviderConfig[]) => Promise<void>

  openTerminalTab: (host: SshHostItem) => void
  openDatabaseTab: (db: DbConnectionItem) => void
  closeTab: (tabId: string) => void
  setActiveTab: (tabId: string | null) => void
  updateTab: (tabId: string, updater: (tab: OpenTab) => OpenTab) => void
  toggleAiDrawer: (open?: boolean) => void
  setActiveProviderId: (id: string | null) => void
}

const emptyWorkspace: WorkspaceData = {
  groups: [],
  credentials: [],
  hosts: [],
  databases: [],
  aiProviders: []
}

export const useAppStore = create<AppState>((set, get) => ({
  workspace: emptyWorkspace,
  vaultStatus: null,
  loading: true,
  tabs: [],
  activeTabId: null,
  aiDrawerOpen: false,
  activeProviderId: null,

  refreshVaultStatus: async () => {
    const status = await window.sterm.vault.status()
    set({ vaultStatus: status })
    return status
  },

  loadWorkspace: async () => {
    set({ loading: true })
    const status = await window.sterm.vault.status()
    set({ vaultStatus: status })
    if (!status.unlocked) {
      set({ loading: false })
      return
    }
    const data = await window.sterm.workspace.get()
    const defaultProvider =
      data.aiProviders.find((p) => p.isDefault) || data.aiProviders[0] || null
    set({
      workspace: data,
      loading: false,
      activeProviderId: get().activeProviderId || defaultProvider?.id || null
    })
  },

  upsertGroup: async (input) => {
    const saved = await window.sterm.workspace.upsertGroup(input)
    await get().loadWorkspace()
    return saved
  },

  deleteGroup: async (groupId) => {
    const data = await window.sterm.workspace.deleteGroup(groupId)
    set({ workspace: data })
  },

  upsertCredential: async (input) => {
    const saved = await window.sterm.workspace.upsertCredential(input)
    await get().loadWorkspace()
    return saved
  },

  deleteCredential: async (id) => {
    const data = await window.sterm.workspace.deleteCredential(id)
    set({ workspace: data })
  },

  upsertHost: async (input) => {
    const saved = await window.sterm.workspace.upsertHost(input)
    await get().loadWorkspace()
    return saved
  },

  deleteHost: async (id) => {
    const data = await window.sterm.workspace.deleteHost(id)
    set({ workspace: data })
  },

  upsertDatabase: async (input) => {
    const saved = await window.sterm.workspace.upsertDatabase(input)
    await get().loadWorkspace()
    return saved
  },

  deleteDatabase: async (id) => {
    const data = await window.sterm.workspace.deleteDatabase(id)
    set({ workspace: data })
  },

  saveAiProviders: async (providers) => {
    await window.sterm.workspace.saveAiProviders(providers)
    await get().loadWorkspace()
  },

  openTerminalTab: (host) => {
    const id = `term-${host.id}-${Date.now()}`
    const tab: OpenTab = {
      id,
      kind: 'terminal',
      hostId: host.id,
      title: host.name,
      status: 'connecting',
      recentOutput: ''
    }
    set((s) => ({
      tabs: [...s.tabs, tab],
      activeTabId: id
    }))
  },

  openDatabaseTab: (db) => {
    const existing = get().tabs.find(
      (t) => t.kind === 'database' && t.connectionId === db.id
    )
    if (existing) {
      set({ activeTabId: existing.id })
      return
    }
    const id = `db-${db.id}`
    const defaultSql =
      db.engine === 'redis'
        ? 'KEYS *'
        : db.engine === 'oracle'
          ? 'SELECT table_name FROM user_tables FETCH FIRST 20 ROWS ONLY'
          : db.engine === 'mssql'
            ? 'SELECT TOP 20 * FROM INFORMATION_SCHEMA.TABLES;'
            : 'SELECT 1 AS ok;'
    const tab: OpenTab = {
      id,
      kind: 'database',
      connectionId: db.id,
      title: db.name,
      engine: db.engine,
      sql: defaultSql
    }
    set((s) => ({
      tabs: [...s.tabs, tab],
      activeTabId: id
    }))
  },

  closeTab: (tabId) => {
    const target = get().tabs.find((t) => t.id === tabId)
    if (target?.kind === 'terminal' && target.sessionId) {
      void window.sterm.ssh.close(target.sessionId)
    }
    if (target?.kind === 'database') {
      void window.sterm.db.disconnect(target.connectionId)
    }
    set((s) => {
      const nextTabs = s.tabs.filter((t) => t.id !== tabId)
      const nextActive =
        s.activeTabId === tabId
          ? nextTabs[nextTabs.length - 1]?.id ?? null
          : s.activeTabId
      return { tabs: nextTabs, activeTabId: nextActive }
    })
  },

  setActiveTab: (tabId) => set({ activeTabId: tabId }),

  updateTab: (tabId, updater) =>
    set((s) => ({
      tabs: s.tabs.map((t) => (t.id === tabId ? updater(t) : t))
    })),

  toggleAiDrawer: (open) =>
    set((s) => ({ aiDrawerOpen: open !== undefined ? open : !s.aiDrawerOpen })),

  setActiveProviderId: (id) => set({ activeProviderId: id })
}))
