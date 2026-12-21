import React, { useState } from 'react'
import { KeyRound, Plus, Sparkles, Trash2, X } from 'lucide-react'
import { BUILTIN_AI_PRESETS, type AiProviderPreset } from '@shared/aiPresets'
import type { AiProviderConfig, SshAuthType } from '@shared/types'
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
                placeholder="SSH 密码（将通过系统钥匙串加密）"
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
                  API Key（通过系统钥匙串加密保存，内网免鉴权可留空或填 ollama）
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
