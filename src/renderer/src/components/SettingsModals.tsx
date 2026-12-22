import React, { useState } from 'react'
import { CheckCircle2, FileKey2, FolderOpen, KeyRound, Lock, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { BUILTIN_AI_PRESETS, type AiProviderPreset } from '@shared/aiPresets'
import type { AiProviderConfig, SshAuthType, VaultMode } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

export const CredentialsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { workspace, upsertCredential, deleteCredential } = useAppStore()
  const [name, setName] = useState('')
  const [username, setUsername] = useState('root')
  const [authType, setAuthType] = useState<SshAuthType>('password')
  const [password, setPassword] = useState('')
  const [privateKey, setPrivateKey] = useState('')

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    await upsertCredential({
      name: name.trim(),
      username: username.trim(),
      authType,
      password: authType === 'password' ? password : undefined,
      privateKey: authType === 'privateKey' ? privateKey : undefined
    })
    setName('')
    setPassword('')
    setPrivateKey('')
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <KeyRound className="w-4 h-4 text-accent-400" />
            <span>统一凭据库（供多个组共享引用）</span>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-surface-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          <div className="space-y-1.5">
            {workspace.credentials.map((c) => (
              <div
                key={c.id}
                className="flex items-center justify-between px-3 py-2 rounded-lg bg-surface-950 border border-surface-800"
              >
                <div>
                  <div className="font-medium text-slate-100">{c.name}</div>
                  <div className="text-[11px] text-slate-400">
                    用户: {c.username || '-'} · 认证: {c.authType}
                  </div>
                </div>
                <button
                  onClick={() => void deleteCredential(c.id)}
                  className="p-1.5 rounded hover:bg-red-500/20 text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>

          <form
            onSubmit={(e) => void handleAdd(e)}
            className="p-3 rounded-lg bg-surface-950/70 border border-surface-800 space-y-3"
          >
            <div className="font-semibold text-slate-200">新增凭据</div>
            <div className="grid grid-cols-3 gap-2">
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="凭据名称"
                className="bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100"
              />
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="SSH 用户名"
                className="bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100"
              />
              <select
                value={authType}
                onChange={(e) => setAuthType(e.target.value as SshAuthType)}
                className="bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100"
              >
                <option value="password">密码</option>
                <option value="privateKey">私钥</option>
                <option value="agent">SSH Agent</option>
              </select>
            </div>
            {authType === 'password' && (
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="SSH 密码（AES-256 加密存储）"
                className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100"
              />
            )}
            {authType === 'privateKey' && (
              <textarea
                rows={3}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="粘贴私钥内容"
                className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
              />
            )}
            <button
              type="submit"
              className="px-3 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-white font-medium inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>添加到凭据库</span>
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

export const VaultSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { vaultStatus, loadWorkspace } = useAppStore()
  const [mode, setMode] = useState<VaultMode>(vaultStatus?.mode || 'keyfile')
  const [keyFilePath, setKeyFilePath] = useState(
    vaultStatus?.keyFilePath || vaultStatus?.defaultKeyFilePath || ''
  )
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const handlePickFile = async () => {
    const picked = await window.sterm.vault.pickKeyFile()
    if (picked) setKeyFilePath(picked)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      if (mode === 'keyfile') {
        if (!keyFilePath.trim()) {
          throw new Error('请填写或选择本地密钥文件路径')
        }
        await window.sterm.vault.useKeyFile(keyFilePath.trim())
        setNotice('已切换为密钥文件加密，所有凭据已自动重新加密落盘。')
      } else {
        if (passphrase.length < 4) {
          throw new Error('独立主密码长度至少为 4 位')
        }
        if (passphrase !== confirmPassphrase) {
          throw new Error('两次输入的主密码不一致')
        }
        await window.sterm.vault.usePassphrase(passphrase)
        setPassphrase('')
        setConfirmPassphrase('')
        setNotice('已切换为独立主密码加密，所有凭据已自动重新加密落盘。')
      }
      await loadWorkspace()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="w-full max-w-lg bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Lock className="w-4 h-4 text-emerald-400" />
            <span>本地加密设置（AES-256-GCM · 独立跨平台）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="p-3 rounded-lg bg-surface-950 border border-surface-800 space-y-1 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span>当前加密模式：</span>
              <span className="text-emerald-300 font-medium">
                {vaultStatus?.mode === 'passphrase' ? '独立主密码' : '本地密钥文件'}
              </span>
            </div>
            {vaultStatus?.keyFingerprint && (
              <div className="flex items-center justify-between">
                <span>密钥指纹 (SHA-256)：</span>
                <span className="font-mono text-slate-200">{vaultStatus.keyFingerprint}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0">数据文件：</span>
              <span className="font-mono text-slate-300 truncate" title={vaultStatus?.workspaceFilePath}>
                {vaultStatus?.workspaceFilePath}
              </span>
            </div>
            <div className="pt-1 text-[10px] text-slate-500">
              不依赖 macOS Keychain / Windows DPAPI；跨电脑迁移时只需保持同一份密钥文件或相同主密码，复制数据文件即可直接解密。
            </div>
          </div>

          {/* 模式切换 */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('keyfile')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                mode === 'keyfile'
                  ? 'bg-accent-600/15 border-accent-500 text-slate-100'
                  : 'bg-surface-950 border-surface-800 text-slate-400 hover:border-surface-700'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                <FileKey2 className="w-3.5 h-3.5 text-blue-400" />
                <span>密钥文件（免输密码）</span>
              </div>
              <div className="text-[10px] text-slate-400">默认使用 ~/.ssh/id_rsa.pub</div>
            </button>

            <button
              type="button"
              onClick={() => setMode('passphrase')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                mode === 'passphrase'
                  ? 'bg-accent-600/15 border-accent-500 text-slate-100'
                  : 'bg-surface-950 border-surface-800 text-slate-400 hover:border-surface-700'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                <span>独立主密码</span>
              </div>
              <div className="text-[10px] text-slate-400">每次启动输入主密码解锁</div>
            </button>
          </div>

          {mode === 'keyfile' ? (
            <div className="space-y-2">
              <label className="block text-slate-300">密钥文件路径</label>
              <div className="flex items-center gap-1.5">
                <input
                  value={keyFilePath}
                  onChange={(e) => setKeyFilePath(e.target.value)}
                  placeholder="~/.ssh/id_rsa.pub"
                  className="flex-1 bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                />
                <button
                  type="button"
                  onClick={() => void handlePickFile()}
                  className="px-2.5 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>浏览</span>
                </button>
              </div>
              {vaultStatus?.defaultKeyFilePath && keyFilePath !== vaultStatus.defaultKeyFilePath && (
                <button
                  type="button"
                  onClick={() => setKeyFilePath(vaultStatus.defaultKeyFilePath)}
                  className="text-[11px] text-accent-400 hover:underline"
                >
                  恢复默认：{vaultStatus.defaultKeyFilePath}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <label className="block text-slate-300 mb-1">设置独立主密码（至少 4 位）</label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="输入独立主密码"
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">确认主密码</label>
                <input
                  type="password"
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="再次输入独立主密码"
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-2 rounded bg-red-500/15 border border-red-500/30 text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-300"
          >
            关闭
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
          >
            {saving ? '重新加密中...' : '应用并重新加密'}
          </button>
        </div>
      </form>
    </div>
  )
}

export const AiSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { workspace, saveAiProviders } = useAppStore()
  const [providers, setProviders] = useState<AiProviderConfig[]>(workspace.aiProviders)
  const [saving, setSaving] = useState(false)

  const addProvider = () => {
    setProviders((prev) => [
      ...prev,
      {
        id: `ai-${Date.now()}`,
        name: '新大模型 Provider',
        baseUrl: 'http://127.0.0.1:11434/v1',
        apiKey: '',
        model: 'qwen2.5-coder:7b',
        temperature: 0.2,
        isDefault: prev.length === 0
      }
    ])
  }

  const addFromPreset = (preset: AiProviderPreset) => {
    setProviders((prev) => [
      ...prev,
      {
        id: `preset-${preset.key}-${Date.now()}`,
        name: preset.name,
        baseUrl: preset.baseUrl,
        apiKey: preset.apiKeyPlaceholder || '',
        model: preset.model,
        temperature: preset.temperature ?? 0.2,
        isDefault: prev.length === 0
      }
    ])
  }

  const updateProvider = (id: string, patch: Partial<AiProviderConfig>) => {
    setProviders((prev) =>
      prev.map((p) => {
        if (patch.isDefault) {
          return p.id === id ? { ...p, ...patch, isDefault: true } : { ...p, isDefault: false }
        }
        return p.id === id ? { ...p, ...patch } : p
      })
    )
  }

  const removeProvider = (id: string) => {
    setProviders((prev) => prev.filter((p) => p.id !== id))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveAiProviders(providers)
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Sparkles className="w-4 h-4 text-accent-400" />
            <span>大模型接入配置（OpenAI 兼容接口）</span>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-surface-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-3 text-xs">
          <div className="p-2.5 rounded-lg bg-surface-950/80 border border-surface-800 space-y-2">
            <div className="text-[11px] font-medium text-slate-300">
              一键添加通用大模型预设（已自动填好官方兼容 Base URL 与模型名）：
            </div>
            <div className="flex flex-wrap gap-1.5">
              {BUILTIN_AI_PRESETS.map((preset) => (
                <button
                  key={preset.key}
                  type="button"
                  onClick={() => addFromPreset(preset)}
                  className="px-2 py-1 rounded-md bg-surface-800 hover:bg-accent-600/30 border border-surface-700 hover:border-accent-500/50 text-[11px] text-slate-200 transition-colors"
                >
                  + {preset.name}
                </button>
              ))}
            </div>
          </div>

          {providers.map((p) => (
            <div
              key={p.id}
              className="p-3 rounded-lg bg-surface-950 border border-surface-800 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <input
                  value={p.name}
                  onChange={(e) => updateProvider(p.id, { name: e.target.value })}
                  className="flex-1 bg-surface-900 border border-surface-700 rounded px-2 py-1 text-slate-100 font-medium"
                />
                <label className="flex items-center gap-1 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="radio"
                    name="default-ai"
                    checked={Boolean(p.isDefault)}
                    onChange={() => updateProvider(p.id, { isDefault: true })}
                  />
                  默认
                </label>
                <button
                  onClick={() => removeProvider(p.id)}
                  className="p-1 rounded hover:bg-red-500/20 text-red-400"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">
                    Base URL (支持 Ollama / vLLM / DeepSeek / OpenAI)
                  </label>
                  <input
                    value={p.baseUrl}
                    onChange={(e) => updateProvider(p.id, { baseUrl: e.target.value })}
                    className="w-full bg-surface-900 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-slate-400 mb-0.5">模型名称 (Model)</label>
                  <input
                    value={p.model}
                    onChange={(e) => updateProvider(p.id, { model: e.target.value })}
                    className="w-full bg-surface-900 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[10px] text-slate-400 mb-0.5">
                  API Key（AES-256 加密保存，内网免鉴权可留空或填 ollama）
                </label>
                <input
                  type="password"
                  value={p.apiKey}
                  onChange={(e) => updateProvider(p.id, { apiKey: e.target.value })}
                  className="w-full bg-surface-900 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                />
              </div>
            </div>
          ))}

          <button
            onClick={addProvider}
            className="w-full py-2 rounded-lg border border-dashed border-surface-700 hover:border-accent-500 text-slate-300 hover:text-white flex items-center justify-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>新增模型 Provider</span>
          </button>
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex items-center justify-end gap-2">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-300"
          >
            取消
          </button>
          <button
            disabled={saving}
            onClick={() => void handleSave()}
            className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-xs font-medium text-white disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存配置'}
          </button>
        </div>
      </div>
    </div>
  )
}

export const VaultSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { vaultStatus, loadWorkspace } = useAppStore()
  const [mode, setMode] = useState<VaultMode>(vaultStatus?.mode || 'keyfile')
  const [keyFilePath, setKeyFilePath] = useState(
    vaultStatus?.keyFilePath || vaultStatus?.defaultKeyFilePath || ''
  )
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const handlePickFile = async () => {
    const picked = await window.sterm.vault.pickKeyFile()
    if (picked) setKeyFilePath(picked)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      if (mode === 'keyfile') {
        if (!keyFilePath.trim()) {
          throw new Error('请填写或选择本地密钥文件路径')
        }
        await window.sterm.vault.useKeyFile(keyFilePath.trim())
        setNotice('已切换为密钥文件加密，所有凭据已自动重新加密落盘。')
      } else {
        if (passphrase.length < 4) {
          throw new Error('独立主密码长度至少为 4 位')
        }
        if (passphrase !== confirmPassphrase) {
          throw new Error('两次输入的主密码不一致')
        }
        await window.sterm.vault.usePassphrase(passphrase)
        setPassphrase('')
        setConfirmPassphrase('')
        setNotice('已切换为独立主密码加密，所有凭据已自动重新加密落盘。')
      }
      await loadWorkspace()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSave(e)}
        className="w-full max-w-lg bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Lock className="w-4 h-4 text-emerald-400" />
            <span>本地加密设置（AES-256-GCM · 独立跨平台）</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-4">
          <div className="p-3 rounded-lg bg-surface-950 border border-surface-800 space-y-1 text-[11px] text-slate-400">
            <div className="flex items-center justify-between">
              <span>当前加密模式：</span>
              <span className="text-emerald-300 font-medium">
                {vaultStatus?.mode === 'passphrase' ? '独立主密码' : '本地密钥文件'}
              </span>
            </div>
            {vaultStatus?.keyFingerprint && (
              <div className="flex items-center justify-between">
                <span>密钥指纹 (SHA-256)：</span>
                <span className="font-mono text-slate-200">{vaultStatus.keyFingerprint}</span>
              </div>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0">数据文件：</span>
              <span className="font-mono text-slate-300 truncate" title={vaultStatus?.workspaceFilePath}>
                {vaultStatus?.workspaceFilePath}
              </span>
            </div>
            <div className="pt-1 text-[10px] text-slate-500">
              不依赖 macOS Keychain / Windows DPAPI；跨电脑迁移时只需保持同一份密钥文件或相同主密码，复制数据文件即可直接解密。
            </div>
          </div>

          {/* 模式切换 */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setMode('keyfile')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                mode === 'keyfile'
                  ? 'bg-accent-600/15 border-accent-500 text-slate-100'
                  : 'bg-surface-950 border-surface-800 text-slate-400 hover:border-surface-700'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                <FileKey2 className="w-3.5 h-3.5 text-blue-400" />
                <span>密钥文件（免输密码）</span>
              </div>
              <div className="text-[10px] text-slate-400">默认使用 ~/.ssh/id_rsa.pub</div>
            </button>

            <button
              type="button"
              onClick={() => setMode('passphrase')}
              className={`p-2.5 rounded-lg border text-left transition-colors ${
                mode === 'passphrase'
                  ? 'bg-accent-600/15 border-accent-500 text-slate-100'
                  : 'bg-surface-950 border-surface-800 text-slate-400 hover:border-surface-700'
              }`}
            >
              <div className="flex items-center gap-1.5 font-semibold mb-0.5">
                <Lock className="w-3.5 h-3.5 text-amber-400" />
                <span>独立主密码</span>
              </div>
              <div className="text-[10px] text-slate-400">每次启动输入主密码解锁</div>
            </button>
          </div>

          {mode === 'keyfile' ? (
            <div className="space-y-2">
              <label className="block text-slate-300">密钥文件路径</label>
              <div className="flex items-center gap-1.5">
                <input
                  value={keyFilePath}
                  onChange={(e) => setKeyFilePath(e.target.value)}
                  placeholder="~/.ssh/id_rsa.pub"
                  className="flex-1 bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                />
                <button
                  type="button"
                  onClick={() => void handlePickFile()}
                  className="px-2.5 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1 shrink-0"
                >
                  <FolderOpen className="w-3.5 h-3.5" />
                  <span>浏览</span>
                </button>
              </div>
              {vaultStatus?.defaultKeyFilePath && keyFilePath !== vaultStatus.defaultKeyFilePath && (
                <button
                  type="button"
                  onClick={() => setKeyFilePath(vaultStatus.defaultKeyFilePath)}
                  className="text-[11px] text-accent-400 hover:underline"
                >
                  恢复默认：{vaultStatus.defaultKeyFilePath}
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5">
              <div>
                <label className="block text-slate-300 mb-1">设置独立主密码（至少 4 位）</label>
                <input
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  placeholder="输入独立主密码"
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">确认主密码</label>
                <input
                  type="password"
                  value={confirmPassphrase}
                  onChange={(e) => setConfirmPassphrase(e.target.value)}
                  placeholder="再次输入独立主密码"
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            </div>
          )}

          {error && (
            <div className="p-2 rounded bg-red-500/15 border border-red-500/30 text-red-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-2 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{notice}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-300"
          >
            关闭
          </button>
          <button
            type="submit"
            disabled={saving}
            className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
          >
            {saving ? '重新加密中...' : '应用并重新加密'}
          </button>
        </div>
      </form>
    </div>
  )
}
