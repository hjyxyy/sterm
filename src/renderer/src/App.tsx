import React, { useEffect, useState } from 'react'
import {
  Database,
  FileKey2,
  FolderPlus,
  KeyRound,
  Lock,
  Plus,
  Shield,
  Sparkles,
  Terminal,
  X
} from 'lucide-react'
import type { DbConnectionItem, GroupItem, SshHostItem } from '@shared/types'
import { useAppStore } from './store/useAppStore'
import { AssetSidebar } from './components/AssetSidebar'
import { TerminalPane } from './components/TerminalPane'
import { DatabasePane } from './components/DatabasePane'
import { AiDrawer } from './components/AiDrawer'
import { GroupModal } from './components/GroupModal'
import { HostModal } from './components/HostModal'
import { DatabaseModal } from './components/DatabaseModal'
import { AiSettingsModal, CredentialsModal, VaultSettingsModal } from './components/SettingsModals'

export default function App() {
  const {
    loadWorkspace,
    vaultStatus,
    loading,
    tabs,
    activeTabId,
    setActiveTab,
    closeTab,
    aiDrawerOpen,
    toggleAiDrawer
  } = useAppStore()

  const [groupModal, setGroupModal] = useState<{
    open: boolean
    group?: GroupItem | null
    parentId?: string | null
  }>({ open: false })

  const [hostModal, setHostModal] = useState<{
    open: boolean
    host?: SshHostItem | null
    groupId?: string | null
  }>({ open: false })

  const [dbModal, setDbModal] = useState<{
    open: boolean
    db?: DbConnectionItem | null
    groupId?: string | null
  }>({ open: false })

  const [credModalOpen, setCredModalOpen] = useState(false)
  const [aiSettingsOpen, setAiSettingsOpen] = useState(false)
  const [vaultModalOpen, setVaultModalOpen] = useState(false)
  const [unlockPass, setUnlockPass] = useState('')
  const [unlockError, setUnlockError] = useState<string | null>(null)
  const [unlocking, setUnlocking] = useState(false)

  useEffect(() => {
    void loadWorkspace()
  }, [loadWorkspace])

  const handleUnlockPassphrase = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!unlockPass) return
    setUnlocking(true)
    setUnlockError(null)
    try {
      await window.sterm.vault.unlock(unlockPass)
      setUnlockPass('')
      await loadWorkspace()
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : String(err))
    } finally {
      setUnlocking(false)
    }
  }

  const handlePickUnlockKeyFile = async () => {
    const picked = await window.sterm.vault.pickKeyFile()
    if (!picked) return
    setUnlockError(null)
    try {
      await window.sterm.vault.useKeyFile(picked)
      await loadWorkspace()
    } catch (err) {
      setUnlockError(err instanceof Error ? err.message : String(err))
    }
  }

  const isMac = window.sterm?.platform === 'darwin'

  if (!loading && vaultStatus && !vaultStatus.unlocked) {
    return (
      <div className="h-screen w-screen bg-surface-950 text-slate-100 flex items-center justify-center p-6">
        <div className="w-full max-w-md bg-surface-900 border border-surface-700 rounded-xl shadow-2xl p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-accent-600/20 border border-accent-500/30 flex items-center justify-center">
              <Lock className="w-5 h-5 text-accent-400" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-100">解锁 sterm 加密库</h1>
              <p className="text-xs text-slate-400">
                {vaultStatus.mode === 'passphrase'
                  ? '请输入你设置的独立主密码以解密连接与凭据'
                  : vaultStatus.needsKeyPassphrase
                    ? `请输入 RSA 私钥 (${vaultStatus.privateKeyPath}) 的保护口令`
                    : `未找到配对 RSA 公私钥：${vaultStatus.keyFilePath}`}
              </p>
            </div>
          </div>

          {vaultStatus.mode === 'passphrase' || vaultStatus.needsKeyPassphrase ? (
            <form onSubmit={(e) => void handleUnlockPassphrase(e)} className="space-y-3">
              <input
                type="password"
                autoFocus
                value={unlockPass}
                onChange={(e) => setUnlockPass(e.target.value)}
                placeholder={
                  vaultStatus.needsKeyPassphrase ? '输入 RSA 私钥口令...' : '输入独立主密码...'
                }
                className="w-full bg-surface-950 border border-surface-700 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:border-accent-500"
              />
              {unlockError && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-1.5">
                  {unlockError}
                </div>
              )}
              <button
                type="submit"
                disabled={unlocking || !unlockPass}
                className="w-full py-2 rounded-lg bg-accent-600 hover:bg-accent-500 text-sm font-medium text-white disabled:opacity-50"
              >
                {unlocking ? '解锁中...' : '解锁进入 sterm'}
              </button>
            </form>
          ) : (
            <div className="space-y-3 text-xs">
              <p className="text-slate-400 leading-relaxed">
                默认使用本地 RSA 公私钥对（<code className="text-slate-200">~/.ssh/id_rsa.pub</code> 加密、<code className="text-slate-200">~/.ssh/id_rsa</code> 解密）。当前路径下缺少公钥或私钥文件，你可以选择其他 RSA 密钥或改用独立主密码。
              </p>
              {unlockError && (
                <div className="text-xs text-red-400 bg-red-500/10 border border-red-500/30 rounded px-2.5 py-1.5">
                  {unlockError}
                </div>
              )}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => void handlePickUnlockKeyFile()}
                  className="flex-1 py-2 rounded-lg bg-accent-600 hover:bg-accent-500 text-white font-medium flex items-center justify-center gap-1.5"
                >
                  <FileKey2 className="w-4 h-4" />
                  <span>选择密钥文件</span>
                </button>
                <button
                  onClick={() => setVaultModalOpen(true)}
                  className="px-3 py-2 rounded-lg bg-surface-800 hover:bg-surface-700 text-slate-200"
                >
                  改用主密码
                </button>
              </div>
            </div>
          )}
        </div>
        {vaultModalOpen && <VaultSettingsModal onClose={() => setVaultModalOpen(false)} />}
      </div>
    )
  }

  return (
    <div className="h-screen w-screen flex flex-col bg-surface-950 text-slate-100 select-none">
      {/* 顶栏 & 多标签页 */}
      <header
        className={`h-11 bg-surface-900 border-b border-surface-800 flex items-center justify-between pr-3 shrink-0 titlebar-drag ${
          isMac ? 'pl-20' : 'pl-3'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <div className="flex items-center gap-1.5 mr-2 shrink-0">
            <div className="w-5 h-5 rounded-md bg-gradient-to-br from-blue-500 to-emerald-400 flex items-center justify-center text-[11px] font-bold text-slate-950">
              S
            </div>
            <span className="font-bold text-sm tracking-tight text-slate-100">sterm</span>
          </div>

          <div className="flex items-center gap-1 overflow-x-auto titlebar-no-drag">
            {tabs.map((tab) => {
              const isActive = tab.id === activeTabId
              return (
                <div
                  key={tab.id}
                  onClick={() => setActiveTab(tab.id)}
                  className={`group flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs cursor-pointer max-w-[190px] transition-colors ${
                    isActive
                      ? 'bg-surface-800 text-white border border-surface-700'
                      : 'text-slate-400 hover:bg-surface-800/60 hover:text-slate-200'
                  }`}
                >
                  {tab.kind === 'terminal' ? (
                    <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                  ) : (
                    <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                  )}
                  <span className="truncate">{tab.title}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      closeTab(tab.id)
                    }}
                    className="p-0.5 rounded hover:bg-surface-700 text-slate-400 hover:text-white shrink-0"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              )
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0 titlebar-no-drag">
          <button
            onClick={() => setVaultModalOpen(true)}
            className="px-2 py-1 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-200 flex items-center gap-1"
            title={
              vaultStatus?.mode === 'passphrase'
                ? '当前使用独立主密码加密（点击切换或修改）'
                : `当前使用密钥文件加密：${vaultStatus?.keyFilePath || '~/.ssh/id_rsa.pub'}`
            }
          >
            <Lock className="w-3.5 h-3.5 text-emerald-400" />
            <span>{vaultStatus?.mode === 'passphrase' ? '主密码' : '密钥文件'}</span>
          </button>
          <button
            onClick={() => setCredModalOpen(true)}
            className="px-2 py-1 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-200 flex items-center gap-1"
            title="统一凭据库"
          >
            <KeyRound className="w-3.5 h-3.5 text-blue-400" />
            <span>凭据库</span>
          </button>
          <button
            onClick={() => toggleAiDrawer()}
            className={`px-2 py-1 rounded-md text-xs flex items-center gap-1 transition-colors ${
              aiDrawerOpen
                ? 'bg-accent-600 text-white'
                : 'bg-surface-800 hover:bg-surface-700 text-slate-200'
            }`}
            title="开关 AI 助手面板"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>AI 助手</span>
          </button>
        </div>
      </header>

      {/* 主体三栏工作区 */}
      <div className="flex-1 flex min-h-0">
        <AssetSidebar
          onCreateGroup={(parentId) => setGroupModal({ open: true, group: null, parentId })}
          onEditGroup={(group) => setGroupModal({ open: true, group })}
          onCreateHost={(groupId) => setHostModal({ open: true, host: null, groupId })}
          onEditHost={(host) => setHostModal({ open: true, host })}
          onCreateDatabase={(groupId) => setDbModal({ open: true, db: null, groupId })}
          onEditDatabase={(db) => setDbModal({ open: true, db })}
        />

        <main className="flex-1 min-w-0 relative bg-surface-950">
          {tabs.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center">
              <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-blue-500/20 to-emerald-500/20 border border-blue-500/30 flex items-center justify-center mb-4">
                <Shield className="w-6 h-6 text-accent-400" />
              </div>
              <h1 className="text-xl font-bold text-slate-100 mb-2">欢迎使用 sterm</h1>
              <p className="text-xs text-slate-400 max-w-md leading-relaxed mb-6">
                以「组级 SSH 继承」为核心的跨平台终端与数据库工作台。在分组上配置一次 SSH
                端口、用户名、凭据和跳板机，子组、SSH 主机与内网数据库连接均可自动复用。
              </p>
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setGroupModal({ open: true, group: null, parentId: null })}
                  className="px-3.5 py-2 rounded-lg bg-surface-800 hover:bg-surface-700 border border-surface-700 text-xs text-slate-100 flex items-center gap-1.5"
                >
                  <FolderPlus className="w-4 h-4 text-blue-400" />
                  <span>新建分组模板</span>
                </button>
                <button
                  onClick={() => setHostModal({ open: true, host: null, groupId: null })}
                  className="px-3.5 py-2 rounded-lg bg-accent-600 hover:bg-accent-500 text-xs font-medium text-white flex items-center gap-1.5"
                >
                  <Plus className="w-4 h-4" />
                  <span>新建 SSH 主机</span>
                </button>
                <button
                  onClick={() => setDbModal({ open: true, db: null, groupId: null })}
                  className="px-3.5 py-2 rounded-lg bg-surface-800 hover:bg-surface-700 border border-surface-700 text-xs text-slate-100 flex items-center gap-1.5"
                >
                  <Database className="w-4 h-4 text-amber-400" />
                  <span>新建数据库连接</span>
                </button>
              </div>
            </div>
          ) : (
            tabs.map((tab) => {
              const isActive = tab.id === activeTabId
              return (
                <div
                  key={tab.id}
                  className={`absolute inset-0 ${isActive ? 'block' : 'hidden'}`}
                >
                  {tab.kind === 'terminal' ? (
                    <TerminalPane tab={tab} active={isActive} />
                  ) : (
                    <DatabasePane tab={tab} />
                  )}
                </div>
              )
            })
          )}
        </main>

        {aiDrawerOpen && <AiDrawer onOpenAiSettings={() => setAiSettingsOpen(true)} />}
      </div>

      {/* 弹窗集合 */}
      {groupModal.open && (
        <GroupModal
          initialGroup={groupModal.group}
          defaultParentId={groupModal.parentId}
          onClose={() => setGroupModal({ open: false })}
        />
      )}

      {hostModal.open && (
        <HostModal
          initialHost={hostModal.host}
          defaultGroupId={hostModal.groupId}
          onClose={() => setHostModal({ open: false })}
        />
      )}

      {dbModal.open && (
        <DatabaseModal
          initialDb={dbModal.db}
          defaultGroupId={dbModal.groupId}
          onClose={() => setDbModal({ open: false })}
        />
      )}

      {credModalOpen && <CredentialsModal onClose={() => setCredModalOpen(false)} />}
      {aiSettingsOpen && <AiSettingsModal onClose={() => setAiSettingsOpen(false)} />}
      {vaultModalOpen && <VaultSettingsModal onClose={() => setVaultModalOpen(false)} />}
    </div>
  )
}
