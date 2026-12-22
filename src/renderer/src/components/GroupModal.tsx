import React, { useMemo, useState } from 'react'
import { Shield, X } from 'lucide-react'
import { resolveGroupInheritedDefaults } from '@shared/inheritance'
import type { GroupItem, SshAuthType, SshConfigPatch } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

interface GroupModalProps {
  initialGroup?: GroupItem | null
  defaultParentId?: string | null
  onClose: () => void
}

const COLORS = ['#3b82f6', '#10b981', '#f59e0b', '#8b5cf6', '#ec4899', '#06b6d4']

export const GroupModal: React.FC<GroupModalProps> = ({
  initialGroup,
  defaultParentId = null,
  onClose
}) => {
  const { workspace, upsertGroup } = useAppStore()
  const [name, setName] = useState(initialGroup?.name || '')
  const [parentId, setParentId] = useState<string>(
    initialGroup ? initialGroup.parentId || '' : defaultParentId || ''
  )
  const [description, setDescription] = useState(initialGroup?.description || '')
  const [color, setColor] = useState(initialGroup?.color || '#3b82f6')

  const [port, setPort] = useState(initialGroup?.sshDefaults?.port?.toString() || '')
  const [username, setUsername] = useState(initialGroup?.sshDefaults?.username || '')
  const [credentialId, setCredentialId] = useState(initialGroup?.sshDefaults?.credentialId || '')
  const [authType, setAuthType] = useState<string>(initialGroup?.sshDefaults?.authType || '')
  const [password, setPassword] = useState(initialGroup?.sshDefaults?.password || '')
  const [privateKey, setPrivateKey] = useState(initialGroup?.sshDefaults?.privateKey || '')
  const [jumpHostId, setJumpHostId] = useState(initialGroup?.sshDefaults?.jumpHostId || '')
  const [startupCommand, setStartupCommand] = useState(
    initialGroup?.sshDefaults?.startupCommand || ''
  )
  const [saving, setSaving] = useState(false)

  const inherited = useMemo(
    () =>
      resolveGroupInheritedDefaults(
        parentId || null,
        workspace.groups,
        workspace.credentials
      ),
    [parentId, workspace.groups, workspace.credentials]
  )

  const availableParents = workspace.groups.filter((g) => g.id !== initialGroup?.id)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      const sshDefaults: SshConfigPatch = {}
      if (port.trim()) sshDefaults.port = Number(port)
      if (username.trim()) sshDefaults.username = username.trim()
      if (credentialId) sshDefaults.credentialId = credentialId
      if (authType) sshDefaults.authType = authType as SshAuthType
      if (password) sshDefaults.password = password
      if (privateKey.trim()) sshDefaults.privateKey = privateKey
      if (jumpHostId) sshDefaults.jumpHostId = jumpHostId
      if (startupCommand.trim()) sshDefaults.startupCommand = startupCommand.trim()

      await upsertGroup({
        id: initialGroup?.id,
        name: name.trim(),
        parentId: parentId || null,
        description: description.trim(),
        color,
        sshDefaults
      })
      onClose()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Shield className="w-4 h-4 text-accent-400" />
            <span>{initialGroup ? '编辑组与共享 SSH 配置' : '新建分组（可配置共享 SSH 模板）'}</span>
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
              <label className="block text-slate-300 mb-1">组名称 *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：生产环境 / 华东集群"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">父级组（自动继承其 SSH 配置）</label>
              <select
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              >
                <option value="">无（顶层组）</option>
                {availableParents.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="flex-1">
              <label className="block text-slate-300 mb-1">说明</label>
              <input
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="可选备注"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">颜色</label>
              <div className="flex items-center gap-1.5 py-1">
                {COLORS.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`w-5 h-5 rounded-full ${
                      color === c ? 'ring-2 ring-white ring-offset-2 ring-offset-surface-900' : ''
                    }`}
                    style={{ backgroundColor: c }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-surface-950/70 border border-surface-800 space-y-3">
            <div className="flex items-center justify-between">
              <div className="font-semibold text-blue-300">组级共享 SSH 模板</div>
              <div className="text-[11px] text-slate-400">
                留空字段将自动继承父组；子组与连接均可直接复用
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>用户名</span>
                  {!username && inherited.provenance.username.source !== 'default' && (
                    <span className="text-[10px] text-blue-400">
                      继承: {inherited.provenance.username.sourceName}
                    </span>
                  )}
                </label>
                <input
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder={`默认: ${inherited.username}`}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>

              <div>
                <label className="flex items-center justify-between text-slate-300 mb-1">
                  <span>SSH 端口</span>
                  {!port && inherited.provenance.port.source !== 'default' && (
                    <span className="text-[10px] text-blue-400">
                      继承: {inherited.port}
                    </span>
                  )}
                </label>
                <input
                  type="number"
                  value={port}
                  onChange={(e) => setPort(e.target.value)}
                  placeholder={`默认: ${inherited.port}`}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>

              <div>
                <label className="block text-slate-300 mb-1">认证方式</label>
                <select
                  value={authType}
                  onChange={(e) => setAuthType(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">继承 ({inherited.authType})</option>
                  <option value="password">密码认证</option>
                  <option value="privateKey">私钥认证</option>
                  <option value="agent">SSH Agent</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-300 mb-1">引用凭据库（推荐）</label>
                <select
                  value={credentialId}
                  onChange={(e) => setCredentialId(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">
                    {inherited.credentialId ? '继承父组凭据' : '不绑定凭据（使用下方直接填写）'}
                  </option>
                  {workspace.credentials.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.username || '未设用户'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">组跳板机 (ProxyJump / 数据库隧道)</label>
                <select
                  value={jumpHostId}
                  onChange={(e) => setJumpHostId(e.target.value)}
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                >
                  <option value="">
                    {inherited.jumpHostId ? '继承父组跳板机' : '直连（无跳板机）'}
                  </option>
                  {workspace.hosts.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name} ({h.host})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-300 mb-1">组共享密码（AES-256 加密存储）</label>
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="留空则继承父组或使用凭据库"
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
              <div>
                <label className="block text-slate-300 mb-1">登录后自动执行命令</label>
                <input
                  value={startupCommand}
                  onChange={(e) => setStartupCommand(e.target.value)}
                  placeholder="例如：cd /opt/app"
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            </div>

            {authType === 'privateKey' && (
              <div>
                <label className="block text-slate-300 mb-1">组共享私钥 (PEM/OpenSSH)</label>
                <textarea
                  rows={3}
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                  className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-accent-500"
                />
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-300"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={saving || !name.trim()}
            className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-xs font-medium text-white disabled:opacity-50"
          >
            {saving ? '保存中...' : '保存分组'}
          </button>
        </div>
      </form>
    </div>
  )
}
