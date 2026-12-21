import React, { useState } from 'react'
import { CheckCircle2, Database, Shield, X, XCircle } from 'lucide-react'
import {
  DB_DEFAULT_PORTS,
  DB_ENGINE_LABELS,
  type DbConnectionItem,
  type DbEngine
} from '@shared/types'
import { useAppStore } from '../store/useAppStore'

interface DatabaseModalProps {
  initialDb?: DbConnectionItem | null
  defaultGroupId?: string | null
  onClose: () => void
}

const ENGINES: DbEngine[] = ['mysql', 'postgres', 'redis', 'sqlite', 'oracle', 'mssql', 'dm']

export const DatabaseModal: React.FC<DatabaseModalProps> = ({
  initialDb,
  defaultGroupId = null,
  onClose
}) => {
  const { workspace, upsertDatabase } = useAppStore()

  const [name, setName] = useState(initialDb?.name || '')
  const [engine, setEngine] = useState<DbEngine>(initialDb?.engine || 'mysql')
  const [groupId, setGroupId] = useState(
    initialDb ? initialDb.groupId || '' : defaultGroupId || ''
  )
  const [host, setHost] = useState(initialDb?.host || '127.0.0.1')
  const [port, setPort] = useState(String(initialDb?.port ?? DB_DEFAULT_PORTS[engine]))
  const [database, setDatabase] = useState(initialDb?.database || '')
  const [serviceName, setServiceName] = useState(initialDb?.serviceName || '')
  const [filePath, setFilePath] = useState(initialDb?.filePath || '')
  const [redisDb, setRedisDb] = useState(String(initialDb?.redisDb ?? 0))
  const [username, setUsername] = useState(initialDb?.username || '')
  const [password, setPassword] = useState(initialDb?.password || '')
  const [useGroupSshTunnel, setUseGroupSshTunnel] = useState(
    initialDb?.useGroupSshTunnel ?? Boolean(defaultGroupId)
  )
  const [tunnelHostId, setTunnelHostId] = useState(initialDb?.tunnelHostId || '')

  const [saving, setSaving] = useState(false)
  const [testing, setTesting] = useState(false)
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null)

  const handleEngineChange = (next: DbEngine) => {
    setEngine(next)
    setPort(String(DB_DEFAULT_PORTS[next]))
  }

  const doSave = async () => {
    return upsertDatabase({
      id: initialDb?.id,
      name: name.trim(),
      engine,
      groupId: groupId || null,
      host: host.trim() || '127.0.0.1',
      port: Number(port) || DB_DEFAULT_PORTS[engine],
      database: database.trim(),
      serviceName: serviceName.trim(),
      filePath: filePath.trim(),
      redisDb: Number(redisDb) || 0,
      username: username.trim(),
      password,
      useGroupSshTunnel: engine === 'sqlite' ? false : useGroupSshTunnel,
      tunnelHostId: tunnelHostId || undefined
    })
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSaving(true)
    try {
      await doSave()
      onClose()
    } finally {
      setSaving(false)
    }
  }

  const handleTest = async () => {
    if (!name.trim()) return
    setTesting(true)
    setTestResult(null)
    try {
      const saved = await doSave()
      const res = await window.sterm.db.test(saved.id)
      setTestResult({ ok: res.ok, message: `${res.message} (${res.latencyMs} ms)` })
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : String(err)
      })
    } finally {
      setTesting(false)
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
            <Database className="w-4 h-4 text-amber-400" />
            <span>{initialDb ? '编辑数据库连接' : '新建数据库连接'}</span>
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
              <label className="block text-slate-300 mb-1">连接名称 *</label>
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="例如：生产核心库 MySQL"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">数据库类型</label>
              <select
                value={engine}
                onChange={(e) => handleEngineChange(e.target.value as DbEngine)}
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
              >
                {ENGINES.map((eng) => (
                  <option key={eng} value={eng}>
                    {DB_ENGINE_LABELS[eng]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">所属分组</label>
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

          {engine === 'sqlite' ? (
            <div>
              <label className="block text-slate-300 mb-1">SQLite 文件绝对路径 *</label>
              <input
                required
                value={filePath}
                onChange={(e) => setFilePath(e.target.value)}
                placeholder="/path/to/local.db"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3">
                <div className="col-span-2">
                  <label className="block text-slate-300 mb-1">数据库主机地址</label>
                  <input
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    placeholder="127.0.0.1 或内网 IP"
                    className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">端口</label>
                  <input
                    type="number"
                    value={port}
                    onChange={(e) => setPort(e.target.value)}
                    className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                </div>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-300 mb-1">用户名</label>
                  <input
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder={engine === 'redis' ? '可选' : 'root / postgres / sa'}
                    className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">密码</label>
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                  />
                </div>
                {engine === 'redis' ? (
                  <div>
                    <label className="block text-slate-300 mb-1">Redis DB 索引</label>
                    <input
                      type="number"
                      value={redisDb}
                      onChange={(e) => setRedisDb(e.target.value)}
                      className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                    />
                  </div>
                ) : engine === 'oracle' ? (
                  <div>
                    <label className="block text-slate-300 mb-1">Service Name / SID</label>
                    <input
                      value={serviceName}
                      onChange={(e) => setServiceName(e.target.value)}
                      placeholder="ORCL"
                      className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block text-slate-300 mb-1">默认库名</label>
                    <input
                      value={database}
                      onChange={(e) => setDatabase(e.target.value)}
                      placeholder="可选"
                      className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                    />
                  </div>
                )}
              </div>

              {/* 组 SSH 隧道复用 */}
              <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/25 space-y-2.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useGroupSshTunnel}
                    onChange={(e) => setUseGroupSshTunnel(e.target.checked)}
                    className="rounded border-surface-600"
                  />
                  <Shield className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="font-semibold text-emerald-300">
                    复用所属组 SSH 隧道访问内网数据库
                  </span>
                </label>
                {useGroupSshTunnel && (
                  <div className="space-y-1.5 pl-5">
                    <div className="text-[11px] text-slate-400">
                      默认自动复用所属组继承链上的跳板机（JumpHost）或同组 SSH 主机；也可手动指定入口主机：
                    </div>
                    <select
                      value={tunnelHostId}
                      onChange={(e) => setTunnelHostId(e.target.value)}
                      className="w-full bg-surface-900 border border-surface-700 rounded-md px-2.5 py-1.5 text-slate-100 focus:outline-none focus:border-accent-500"
                    >
                      <option value="">自动继承所属组跳板机 / 同组主机</option>
                      {workspace.hosts.map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name} ({h.host})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </>
          )}

          {engine === 'dm' && (
            <div className="p-2.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-200">
              达梦 (DM8) 驱动采用动态加载机制：如本机尚未安装官方 `dmdb` 包，连接时会提示安装命令；其余 MySQL / PostgreSQL / Redis / SQLite / Oracle / SQL Server 均已开箱内置。
            </div>
          )}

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
            disabled={testing || !name.trim()}
            onClick={() => void handleTest()}
            className="px-3 py-1.5 rounded-md bg-surface-800 hover:bg-surface-700 text-xs text-slate-200 disabled:opacity-50"
          >
            {testing ? '测试中...' : '保存并测试连接'}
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
              disabled={saving || !name.trim()}
              className="px-4 py-1.5 rounded-md bg-accent-600 hover:bg-accent-500 text-xs font-medium text-white disabled:opacity-50"
            >
              {saving ? '保存中...' : '保存连接'}
            </button>
          </div>
        </div>
      </form>
    </div>
  )
}
