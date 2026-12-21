import React, { useMemo, useState } from 'react'
import { CheckCircle2, RotateCcw, Server, X, XCircle } from 'lucide-react'
import { resolveHostSshConfig } from '@shared/inheritance'
import type { SshAuthType, SshConfigPatch, SshHostItem } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

interface HostModalProps {
  initialHost?: SshHostItem | null
  defaultGroupId?: string | null
  onClose: () => void
}

export const HostModal: React.FC<HostModalProps> = ({
  initialHost,
  defaultGroupId = null,
  onClose
}) => {
  const { workspace, upsertHost } = useAppStore()
  const [name, setName] = useState(initialHost?.name || '')
  const [host, setHost] = useState(initialHost?.host || '')
  const [groupId, setGroupId] = useState(
    initialHost ? initialHost.groupId || '' : defaultGroupId || ''
  )
  const [description, setDescription] = useState(initialHost?.description || '')

  const [port, setPort] = useState(initialHost?.sshOverrides?.port?.toString() || '')
  const [username, setUsername] = useState(initialHost?.sshOverrides?.username || '')
  const [authType, setAuthType] = useState(initialHost?.sshOverrides?.authType || '')
  const [credentialId, setCredentialId] = useState(initialHost?.sshOverrides?.credentialId || '')
  const [password, setPassword] = useState(initialHost?.sshOverrides?.password || '')
  const [privateKey, setPrivateKey] = useState(initialHost?.sshOverrides?.privateKey || '')
  const [jumpHostId, setJumpHostId] = useState(initialHost?.sshOverrides?.jumpHostId || '')

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const currentOverrides: SshConfigPatch = useMemo(() => {
    const o: SshConfigPatch = {}
    if (port.trim()) o.port = Number(port)
    if (username.trim()) o.username = username.trim()
    if (authType) o.authType = authType as SshAuthType
    if (credentialId) o.credentialId = credentialId
    if (password) o.password = password
    if (privateKey.trim()) o.privateKey = privateKey
    if (jumpHostId) o.jumpHostId = jumpHostId
    return o
  }, [port, username, authType, credentialId, password, privateKey, jumpHostId])

  const previewResolved = useMemo(
    () =>
      resolveHostSshConfig(
        { host: host || '0.0.0.0', groupId: groupId || null, sshOverrides: currentOverrides },
        workspace.groups,
        workspace.credentials
      ),
    [host, groupId, currentOverrides, workspace.groups, workspace.credentials]
  )

  const resetAllOverrides = () => {
    setPort('')
    setUsername('')
    setAuthType('')
    setCredentialId('')
    setPassword('')
    setPrivateKey('')
    setJumpHostId('')
  }

  const handleSave = async (): Promise<SshHostItem> => {
    return upsertHost({
      id: initialHost?.id,
      name: name.trim(),
      host: host.trim(),
      groupId: groupId || null,
      description: description.trim(),
      tags: initialHost?.tags || [],
      sshOverrides: currentOverrides
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim() || !host.trim()) return
    setSaving(true)
    try {
      await handleSave()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    if (!name.trim() || !host.trim()) return
    setTesting(true)
    setTestResult(null)
    try {
      const saved = await handleSave()
      const res = await window.sterm.ssh.test(saved.id)
      setTestResult({
        ok: res.ok,
        message: `${res.message} (${res.latencyMs} ms)`
      })
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      })
    } finally {
      setTesting(false)
    }
  }

  const renderBadge = (key: keyof SshConfigPatch) => {
    const prov = previewResolved.provenance[key]
    if (prov.source === 'override') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[10px]">
          当前覆盖
        </span>
      )
    }
    if (prov.source === 'group' || prov.source === 'credential') {
      return (
        <span className="px-1.5 py-0.5 rounded bg-blue-500/20 text-blue-300 text-[10px]">
          继承自 {prov.sourceName}
        </span>
      )
    }
    return <span className="text-[10px] text-slate-500">系统默认</span>
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Server className="w-4 h-4 text-emerald-400" />
            <span>{initialHost ? '编辑 SSH 主机' : '新建 SSH 主机（自动复用组配置）'}</span>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-800 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 text-xs">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">主机名称 *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：App-Node-01"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">主机地址 / IP *</label>
              <input
                required
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="例如：10.0.1.21"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">所属分组（决定继承的 SSH 配置）</label>
              <select
                value={groupId}
                onChange={(e) => setGroupId(e.target.value)}
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              >
                <option value="">未分组</option>
                {workspace.groups.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">备注</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可选说明"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          {/* 实时生效预览 */}
          <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/25 flex items-center justify-between">
            <div className="space-y-0.5">
              <div className="text-[11px] font-semibold text-blue-300">
                最终生效连接：{previewResolved.username}@{host || '<IP>'}:{previewResolved.port} (
                {previewResolved.authType})
              </div>
              <div className="text-[10px] text-slate-400">
                继承链：
                {previewResolved.inheritanceChain.length > 0
                  ? previewResolved.inheritanceChain.map((g) => g.name).join(' → ')
                  : '无（仅使用系统默认或当前覆盖）'}
              </div>
            </div>
            <button
              type="button"
              onClick={resetAllOverrides}
              className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1 shrink-0"
              title="清空所有覆盖项，完全继承组配置"
            >
              <RotateCcw className="w-3 h-3" />
              <span>恢复全部继承</span>
            </button>
          </div>

          {/* 局部覆写区 */}
          <div className="p-3 rounded-lg bg-surface-950/70 border border-surface-800 space-y-3">
            <div className="text-slate-400 text-[11px]">
              下方字段全部可选——<strong className="text-slate-200">留空即自动复用所属组的 SSH 配置</strong>，填写则仅覆盖当前主机。
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>用户名</span>
                  {renderBadge('username')}
                </label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={previewResolved.username}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>端口</span>
                  {renderBadge('port')}
                </label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder={String(previewResolved.port)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>认证方式</span>
                  {renderBadge('authType')}
                </label>
                <select
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">继承 ({previewResolved.authType})</option>
                  <option value="password">密码</option>
                  <option value="privateKey">私钥</option>
                  <option value="agent">SSH Agent</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>覆盖凭据</span>
                  {renderBadge('credentialId')}
                </label>
                <select
                  value={credentialId}
                  onChange={(e) => setCredentialId(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">继承组凭据</option>
                  {workspace.credentials.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>覆盖跳板机</span>
                  {renderBadge('jumpHostId')}
                </label>
                <select
                  value={jumpHostId}
                  onChange={(e) => setJumpHostId(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">继承组跳板机</option>
                  {workspace.hosts
                    .filter((h) => h.id !== initialHost?.id)
                    .map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.name} ({h.host})
                      </option>
                    ))}
                </select>
              </div>
            </div>

            <div>
              <label className="flex items-center justify-between text-slate-300 mb-1">
                <span>覆盖密码（留空则继承）</span>
                {renderBadge('password')}
              </label>
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={previewResolved.password ? '•••••• (已继承)' : '留空继承'}
                className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>

            {authType === 'privateKey' && (
              <div>
                <label className="block text-slate-300 mb-1">覆盖私钥</label>
                <textarea
                  rows={3}
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            )}
          </div>

          {testResult && (
            <div
              className={`p-2.5 rounded-md flex items-center gap-2 text-xs ${
                testResult.ok
                  ? 'bg-emerald-500/15 border border-emerald-500/30 text-emerald-300'
                  : 'bg-red-500/15 border border-red-500/30 text-red-300'
              }`}
            >
              {testResult.ok ? (
                <CheckCircle2 className="w-4 h-4 shrink-0" />
              ) : (
                <XCircle className="w-4 h-4 shrink-0" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex items-center justify-between">
          <button
            type="button"
            disabled={testing || !name.trim() || !host.trim()}
            onClick={() => void handleTest()}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-200 disabled:opacity-50"
          >
            {testing ? '测试中...' : '保存并测试连通性'}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-300"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim() || !host.trim()}
              className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? '保存中...' : '保存主机'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
