import React, { useState } from 'react'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  FileKey2,
  FolderOpen,
  KeyRound,
  Link2,
  Lock,
  Pencil,
  Plus,
  Sparkles,
  Trash2,
  X,
  XCircle
} from 'lucide-react'
import { AI_VENDOR_PRESETS, detectVendorPreset } from '@shared/aiPresets'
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

export const AiSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { workspace, saveAiProviders } = useAppStore()
  const [providers, setProviders] = useState<AiProviderConfig[]>(workspace.aiProviders)
  const [editing, setEditing] = useState<{ open: boolean; target?: AiProviderConfig | null }>({
    open: false
  })
  const [testingId, setTestingId] = useState<string | null>(null)
  const [rowTestStatus, setRowTestStatus] = useState<
    Record<string, { ok: boolean; message: string }>
  >({})

  // 子弹窗表单状态
  const [vendorId, setVendorId] = useState<string>(AI_VENDOR_PRESETS[0].id)
  const [baseUrl, setBaseUrl] = useState<string>(AI_VENDOR_PRESETS[0].baseUrl)
  const [apiKey, setApiKey] = useState<string>('')
  const [showKey, setShowKey] = useState<boolean>(false)
  const [model, setModel] = useState<string>(AI_VENDOR_PRESETS[0].models[0] || '')
  const [displayName, setDisplayName] = useState<string>('')
  const [remoteModels, setRemoteModels] = useState<string[]>([])
  const [formTesting, setFormTesting] = useState<boolean>(false)
  const [formTestResult, setFormTestResult] = useState<{ ok: boolean; message: string } | null>(
    null
  )
  const [saving, setSaving] = useState<boolean>(false)

  const currentVendor =
    AI_VENDOR_PRESETS.find((v) => v.id === vendorId) || AI_VENDOR_PRESETS[0]

  const modelChoices = Array.from(
    new Set([...remoteModels, ...currentVendor.models, ...(model ? [model] : [])])
  )

  const openAddForm = () => {
    const first = AI_VENDOR_PRESETS[0]
    setVendorId(first.id)
    setBaseUrl(first.baseUrl)
    setApiKey('')
    setShowKey(false)
    setModel(first.models[0] || '')
    setDisplayName('')
    setRemoteModels([])
    setFormTestResult(null)
    setEditing({ open: true, target: null })
  }

  const openEditForm = (item: AiProviderConfig) => {
    const vendor = detectVendorPreset(item.baseUrl)
    setVendorId(vendor.id)
    setBaseUrl(item.baseUrl)
    setApiKey(item.apiKey || '')
    setShowKey(false)
    setModel(item.model)
    setDisplayName(item.name)
    setRemoteModels([])
    setFormTestResult(null)
    setEditing({ open: true, target: item })
  }

  const handleVendorChange = (nextVendorId: string) => {
    setVendorId(nextVendorId)
    const v = AI_VENDOR_PRESETS.find((item) => item.id === nextVendorId)
    if (v) {
      if (!v.isCustom) {
        setBaseUrl(v.baseUrl)
        setModel(v.models[0] || '')
      } else {
        setBaseUrl('')
        setModel('')
      }
      setRemoteModels([])
      setFormTestResult(null)
    }
  }

  const handleFormTest = async () => {
    setFormTesting(true)
    setFormTestResult(null)
    try {
      const res = await window.sterm.ai.test({ baseUrl, apiKey, model })
      setFormTestResult({ ok: res.ok, message: `${res.message} (${res.latencyMs} ms)` })
      if (res.models && res.models.length > 0) {
        setRemoteModels(res.models)
        if (!model.trim()) setModel(res.models[0])
      }
    } catch (err) {
      setFormTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      })
    } finally {
      setFormTesting(false)
    }
  }

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!baseUrl.trim() || !model.trim()) return
    setSaving(true)
    try {
      const finalName = displayName.trim() || model.trim()
      let nextList: AiProviderConfig[]
      if (editing.target) {
        nextList = providers.map((p) =>
          p.id === editing.target!.id
            ? {
                ...p,
                name: finalName,
                baseUrl: baseUrl.trim(),
                apiKey: apiKey.trim(),
                model: model.trim(),
                enabled: true
              }
            : p
        )
      } else {
        const created: AiProviderConfig = {
          id: `ai-${Date.now()}`,
          name: finalName,
          baseUrl: baseUrl.trim(),
          apiKey: apiKey.trim(),
          model: model.trim(),
          temperature: 0.2,
          isDefault: providers.length === 0,
          enabled: true
        }
        nextList = [...providers, created]
      }
      setProviders(nextList)
      await saveAiProviders(nextList)
      setEditing({ open: false })
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteRow = async (item: AiProviderConfig) => {
    if (!confirm(`确定删除模型「${item.name}」吗？`)) return
    const nextList = providers.filter((p) => p.id !== item.id)
    if (nextList.length > 0 && !nextList.some((p) => p.isDefault)) {
      nextList[0] = { ...nextList[0], isDefault: true }
    }
    setProviders(nextList)
    await saveAiProviders(nextList)
  }

  const handleSetDefault = async (id: string) => {
    const nextList = providers.map((p) => ({ ...p, isDefault: p.id === id }))
    setProviders(nextList)
    await saveAiProviders(nextList)
  }

  const handleTestRow = async (item: AiProviderConfig) => {
    setTestingId(item.id)
    try {
      const res = await window.sterm.ai.test({
        baseUrl: item.baseUrl,
        apiKey: item.apiKey,
        model: item.model
      })
      setRowTestStatus((prev) => ({
        ...prev,
        [item.id]: { ok: res.ok, message: `${res.message} (${res.latencyMs} ms)` }
      }))
    } catch (err) {
      setRowTestStatus((prev) => ({
        ...prev,
        [item.id]: { ok: false, message: err instanceof Error ? err.message : String(err) }
      }))
    } finally {
      setTestingId(null)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      {!editing.open ? (
        /* 模型列表页（参考 WorkBuddy 自定义模型列表） */
        <div className="w-full max-w-xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
          <div className="px-5 py-4 border-b border-surface-800 flex items-center justify-between gap-3">
            <div>
              <div className="text-sm font-semibold text-slate-100">自定义模型</div>
              <div className="text-[11px] text-slate-400 mt-0.5">
                模型添加后会自动加密写入本地配置文件，仅已添加的模型会在 AI 助手中展示。
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={openAddForm}
                className="px-3 py-1.5 rounded-lg bg-surface-800 hover:bg-surface-700 border border-surface-600 text-xs font-medium text-slate-100 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>添加模型</span>
              </button>
              <button
                onClick={onClose}
                className="p-1.5 rounded-lg hover:bg-surface-800 text-slate-400 hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div className="p-4 overflow-y-auto divide-y divide-surface-800/80 text-xs">
            {providers.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <Sparkles className="w-6 h-6 text-slate-600 mx-auto" />
                <div className="text-slate-400">暂无自定义模型</div>
                <div className="text-[11px] text-slate-500">
                  点击右上角「添加模型」选择 DeepSeek / Gemini / 通义千问 / OpenAI 或本地 Ollama
                </div>
              </div>
            ) : (
              providers.map((p) => {
                const vendor = detectVendorPreset(p.baseUrl)
                const testRes = rowTestStatus[p.id]
                return (
                  <div key={p.id} className="py-2.5 first:pt-0 last:pb-0 space-y-1.5">
                    <div className="flex items-center justify-between gap-3">
                      <div
                        onClick={() => void handleSetDefault(p.id)}
                        className="flex items-center gap-2 min-w-0 cursor-pointer group"
                        title="点击设为默认模型"
                      >
                        <Sparkles
                          className={`w-4 h-4 shrink-0 ${
                            p.isDefault ? 'text-accent-400' : 'text-slate-500 group-hover:text-slate-300'
                          }`}
                        />
                        <span className="font-medium text-slate-100 truncate">{p.name}</span>
                        <span className="text-[11px] text-slate-500 shrink-0">
                          {vendor.isCustom ? '自定义' : vendor.label}
                        </span>
                        {p.isDefault && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[10px] shrink-0">
                            默认
                          </span>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          onClick={() => openEditForm(p)}
                          className="p-1.5 rounded-md hover:bg-surface-800 text-slate-400 hover:text-slate-100"
                          title="编辑模型"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          disabled={testingId === p.id}
                          onClick={() => void handleTestRow(p)}
                          className="p-1.5 rounded-md hover:bg-surface-800 text-slate-400 hover:text-blue-400 disabled:opacity-50"
                          title="测试连接"
                        >
                          <Link2
                            className={`w-3.5 h-3.5 ${testingId === p.id ? 'animate-spin text-blue-400' : ''}`}
                          />
                        </button>
                        <button
                          onClick={() => void handleDeleteRow(p)}
                          className="p-1.5 rounded-md hover:bg-red-500/15 text-slate-400 hover:text-red-400"
                          title="删除模型"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    {testRes && (
                      <div
                        className={`ml-6 px-2 py-1 rounded text-[11px] flex items-center gap-1.5 ${
                          testRes.ok
                            ? 'bg-emerald-500/10 text-emerald-300'
                            : 'bg-red-500/10 text-red-300'
                        }`}
                      >
                        {testRes.ok ? (
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
                        ) : (
                          <XCircle className="w-3 h-3 shrink-0" />
                        )}
                        <span className="truncate">{testRes.message}</span>
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
        </div>
      ) : (
        /* 添加 / 编辑模型弹窗 */
        <form
          onSubmit={(e) => void handleSaveForm(e)}
          className="w-full max-w-lg bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden text-xs"
        >
          <div className="px-5 py-3.5 border-b border-surface-800 flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-100">
              {editing.target ? '编辑模型' : '添加模型'}
            </span>
            <button
              type="button"
              onClick={() => setEditing({ open: false })}
              className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-slate-200"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="p-5 space-y-4">
            <div>
              <label className="block text-slate-300 mb-1.5">
                供应商（仅支持 OpenAI 兼容协议 API）
              </label>
              <select
                value={vendorId}
                onChange={(e) => handleVendorChange(e.target.value)}
                className="w-full bg-surface-950 border border-surface-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-accent-500"
              >
                {AI_VENDOR_PRESETS.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </div>

            {currentVendor.isCustom && (
              <div>
                <label className="block text-slate-300 mb-1.5">API Base URL *</label>
                <input
                  required
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://your-endpoint/v1"
                  className="w-full bg-surface-950 border border-surface-700 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            )}

            <div>
              <label className="block text-slate-300 mb-1.5">API Key</label>
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <input
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={
                      currentVendor.requiresApiKey
                        ? '输入你的 API Key'
                        : '本地/免鉴权接口可留空'
                    }
                    className="w-full bg-surface-950 border border-surface-700 rounded-lg pl-3 pr-9 py-2 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                  <button
                    type="button"
                    onClick={() => setShowKey((v) => !v)}
                    className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-200"
                    title={showKey ? '隐藏' : '显示'}
                  >
                    {showKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  </button>
                </div>
                <button
                  type="button"
                  disabled={formTesting || !baseUrl.trim()}
                  onClick={() => void handleFormTest()}
                  className="px-3 py-2 rounded-lg bg-surface-800 hover:bg-surface-700 border border-surface-600 text-slate-100 shrink-0 disabled:opacity-50"
                >
                  {formTesting ? '测试中...' : '测试连接'}
                </button>
              </div>
            </div>

            <div>
              <label className="block text-slate-300 mb-1.5">模型名称 *</label>
              <input
                required
                list="sterm-ai-model-choices"
                value={model}
                onChange={(e) => setModel(e.target.value)}
                placeholder="选择或输入模型 ID（如 deepseek-chat / gemini-2.5-flash）"
                className="w-full bg-surface-950 border border-surface-700 rounded-lg px-3 py-2 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
              />
              <datalist id="sterm-ai-model-choices">
                {modelChoices.map((m) => (
                  <option key={m} value={m} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-slate-300 mb-1.5">显示名称（可选）</label>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={model || '留空则默认使用模型名称'}
                className="w-full bg-surface-950 border border-surface-700 rounded-lg px-3 py-2 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>

            {formTestResult && (
              <div
                className={`p-2.5 rounded-lg flex items-center gap-2 text-xs ${
                  formTestResult.ok
                    ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                    : 'bg-red-500/15 border border-red-500/30 text-red-300'
                }`}
              >
                {formTestResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                ) : (
                  <XCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{formTestResult.message}</span>
              </div>
            )}
          </div>

          <div className="px-5 py-3.5 border-t border-surface-800 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing({ open: false })}
              className="px-4 py-1.5 rounded-lg bg-surface-800 hover:bg-surface-700 text-slate-300"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !baseUrl.trim() || !model.trim()}
              className="px-4 py-1.5 rounded-lg bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
            >
              {saving ? '保存中...' : '保存'}
            </button>
          </div>
        </form>
      )}
    </div>
  )
}

export const VaultSettingsModal: React.FC<{ onClose: () => void }> = ({ onClose }) => {
  const { vaultStatus, loadWorkspace } = useAppStore()
  const [mode, setMode] = useState<VaultMode>(vaultStatus?.mode || 'keyfile')
  const [keyFilePath, setKeyFilePath] = useState(
    vaultStatus?.keyFilePath || vaultStatus?.defaultKeyFilePath || ''
  )
  const [privateKeyPath, setPrivateKeyPath] = useState(vaultStatus?.privateKeyPath || '')
  const [keyPassphrase, setKeyPassphrase] = useState('')
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  const handlePickPubFile = async () => {
    const picked = await window.sterm.vault.pickKeyFile()
    if (picked) {
      setKeyFilePath(picked)
      if (picked.endsWith('.pub')) {
        setPrivateKeyPath(picked.slice(0, -4))
      }
    }
  }

  const handlePickPrivFile = async () => {
    const picked = await window.sterm.vault.pickKeyFile()
    if (picked) setPrivateKeyPath(picked)
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setNotice(null)
    setSaving(true)
    try {
      if (mode === 'keyfile') {
        if (!keyFilePath.trim()) {
          throw new Error('请填写或选择 RSA 公钥文件路径（如 ~/.ssh/id_rsa.pub）')
        }
        await window.sterm.vault.useKeyFile(
          keyFilePath.trim(),
          privateKeyPath.trim() || undefined,
          keyPassphrase || undefined
        )
        setKeyPassphrase('')
        setNotice('已启用 RSA 公私钥信封加密（公钥加密 / 配对私钥解密），所有凭据已重新加密落盘。')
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
            <span>本地加密设置（RSA 公私钥配对 / 独立主密码）</span>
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
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0">加密算法：</span>
              <span className="text-emerald-300 font-medium truncate">
                {vaultStatus?.algorithm || 'RSA-OAEP + AES-256-GCM'}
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
                <span>RSA 公私钥配对</span>
              </div>
              <div className="text-[10px] text-slate-400">id_rsa.pub 加密 · id_rsa 解密</div>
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
            <div className="space-y-2.5">
              <div>
                <label className="block text-slate-300 mb-1">RSA 公钥路径（用于加密）</label>
                <div className="flex items-center gap-1.5">
                  <input
                    value={keyFilePath}
                    onChange={(e) => {
                      const val = e.target.value
                      setKeyFilePath(val)
                      if (val.endsWith('.pub')) setPrivateKeyPath(val.slice(0, -4))
                    }}
                    placeholder="~/.ssh/id_rsa.pub"
                    className="flex-1 bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickPubFile()}
                    className="px-2.5 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1 shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>浏览</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">
                  配对 RSA 私钥路径（用于解密，默认同名去掉 .pub）
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    value={privateKeyPath}
                    onChange={(e) => setPrivateKeyPath(e.target.value)}
                    placeholder="~/.ssh/id_rsa"
                    className="flex-1 bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                  <button
                    type="button"
                    onClick={() => void handlePickPrivFile()}
                    className="px-2.5 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1 shrink-0"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>浏览</span>
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">
                  私钥保护口令（若私钥未设口令请留空）
                </label>
                <input
                  type="password"
                  value={keyPassphrase}
                  onChange={(e) => setKeyPassphrase(e.target.value)}
                  placeholder="可选"
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>

              {vaultStatus?.defaultKeyFilePath && keyFilePath !== vaultStatus.defaultKeyFilePath && (
                <button
                  type="button"
                  onClick={() => {
                    setKeyFilePath(vaultStatus.defaultKeyFilePath)
                    setPrivateKeyPath(
                      vaultStatus.defaultKeyFilePath.endsWith('.pub')
                        ? vaultStatus.defaultKeyFilePath.slice(0, -4)
                        : ''
                    )
                  }}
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
