import React, { useEffect, useState } from 'react'
import {
  Database,
  Download,
  Play,
  RefreshCw,
  Shield,
  Table2,
  KeyRound
} from 'lucide-react'
import { DB_ENGINE_LABELS, type DbQueryResult } from '@shared/types'
import { useAppStore, type OpenTab } from '../store/useAppStore'

interface DatabasePaneProps {
  tab: Extract<OpenTab, { kind: 'database' }>
}

export const DatabasePane: React.FC<DatabasePaneProps> = ({ tab }) => {
  const { workspace, updateTab } = useAppStore()
  const conn = workspace.databases.find((d) => d.id === tab.connectionId)

  const [connecting, setConnecting] = useState(false)
  const [connectedMsg, setConnectedMsg] = useState<string>('')
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DbQueryResult | null>(null)

  const loadSchema = async () => {
    if (!conn) return
    setConnecting(true)
    setError(null)
    try {
      const res = await window.sterm.db.connect(conn.id)
      setConnectedMsg(res.message)
      const schema = await window.sterm.db.schema(conn.id)
      updateTab(tab.id, (prev) => (prev.kind === 'database' ? { ...prev, schema } : prev))
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setConnecting(false)
    }
  }

  useEffect(() => {
    void loadSchema()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.id])

  const handleRun = async () => {
    if (!conn || !tab.sql.trim()) return
    setRunning(true)
    setError(null)
    try {
      const res = await window.sterm.db.execute(conn.id, tab.sql)
      setResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRunning(false)
    }
  }

  const handleSelectTable = (dbName: string, tableName: string) => {
    if (!conn) return
    let nextSql = ''
    if (conn.engine === 'redis') {
      nextSql = `GET "${tableName}"`
    } else if (conn.engine === 'oracle') {
      nextSql = `SELECT * FROM "${tableName}" FETCH FIRST 100 ROWS ONLY`
    } else if (conn.engine === 'mssql') {
      nextSql = `SELECT TOP 100 * FROM [${dbName}].[${tableName}];`
    } else if (conn.engine === 'postgres') {
      nextSql = `SELECT * FROM "${dbName}"."${tableName}" LIMIT 100;`
    } else if (conn.engine === 'sqlite') {
      nextSql = `SELECT * FROM "${tableName}" LIMIT 100;`
    } else {
      nextSql = `SELECT * FROM \`${dbName}\`.\`${tableName}\` LIMIT 100;`
    }
    updateTab(tab.id, (prev) => (prev.kind === 'database' ? { ...prev, sql: nextSql } : prev))
  }

  const exportFile = (format: 'csv' | 'json') => {
    if (!result || result.rows.length === 0) return
    let content = ''
    let mime = 'text/plain'
    if (format === 'json') {
      content = JSON.stringify(result.rows, null, 2)
      mime = 'application/json'
    } else {
      const header = result.columns.join(',')
      const lines = result.rows.map((r) =>
        result.columns
          .map((c) => {
            const v = r[c]
            const s = v === null || v === undefined ? '' : String(v)
            return `"${s.replace(/"/g, '""')}"`
          })
          .join(',')
      )
      content = [header, ...lines].join('\n')
      mime = 'text/csv;charset=utf-8'
    }
    const blob = new Blob([content], { type: mime })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${conn?.name || 'query'}.${format}`
    a.click()
    URL.revokeObjectURL(url)
  }

  if (!conn) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 text-sm">
        该数据库连接已不存在。
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-surface-950">
      {/* 顶部工具条 */}
      <div className="h-9 px-3 bg-surface-900/90 border-b border-surface-800 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          <span className="font-medium text-slate-100">{DB_ENGINE_LABELS[conn.engine]}</span>
          <span className="font-mono text-slate-400 truncate">
            {conn.engine === 'sqlite' ? conn.filePath : `${conn.host}:${conn.port}`}
          </span>
          {conn.useGroupSshTunnel && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[11px] shrink-0">
              <Shield className="w-3 h-3" />
              组 SSH 隧道
            </span>
          )}
          {connectedMsg && (
            <span className="text-[11px] text-slate-400 truncate hidden xl:inline">
              · {connectedMsg}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => void loadSchema()}
            disabled={connecting}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 flex items-center gap-1 disabled:opacity-50"
          >
            <RefreshCw className={`w-3 h-3 ${connecting ? 'animate-spin' : ''}`} />
            <span>刷新结构</span>
          </button>
          <button
            onClick={() => void handleRun()}
            disabled={running}
            className="px-2.5 py-1 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium flex items-center gap-1 disabled:opacity-50"
          >
            <Play className="w-3 h-3" />
            <span>{running ? '执行中...' : '运行 (⌘/Ctrl+Enter)'}</span>
          </button>
        </div>
      </div>

      {/* 主体：左侧 Schema + 右侧 SQL/结果 */}
      <div className="flex-1 flex min-h-0">
        <div className="w-56 shrink-0 border-r border-surface-800 bg-surface-900/50 overflow-y-auto p-2 space-y-2">
          <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 px-1">
            {conn.engine === 'redis' ? 'Keys (前 200)' : 'Schema / 表结构'}
          </div>
          {!tab.schema || tab.schema.databases.length === 0 ? (
            <div className="text-xs text-slate-500 px-1 py-2">
              {connecting ? '正在加载结构...' : '暂无数据表或未连接'}
            </div>
          ) : (
            tab.schema.databases.map((db) => (
              <div key={db.name} className="space-y-0.5">
                <div className="text-[11px] font-semibold text-slate-300 px-1 py-0.5 truncate">
                  {db.name} ({db.tables.length})
                </div>
                {db.tables.map((t) => (
                  <button
                    key={`${db.name}.${t.name}`}
                    onClick={() => handleSelectTable(db.name, t.name)}
                    className="w-full text-left flex items-center gap-1.5 px-2 py-1 rounded text-xs text-slate-300 hover:bg-surface-800 hover:text-white truncate"
                    title={`点击生成查询: ${t.name}`}
                  >
                    {t.type === 'keyspace' ? (
                      <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                    ) : (
                      <Table2 className="w-3 h-3 text-blue-400 shrink-0" />
                    )}
                    <span className="truncate font-mono text-[11px]">{t.name}</span>
                  </button>
                ))}
              </div>
            ))
          )}
        </div>

        <div className="flex-1 flex flex-col min-w-0">
          {/* SQL 编辑器 */}
          <div className="h-44 border-b border-surface-800 flex flex-col shrink-0">
            <textarea
              value={tab.sql}
              onChange={(e) =>
                updateTab(tab.id, (prev) =>
                  prev.kind === 'database' ? { ...prev, sql: e.target.value } : prev
                )
              }
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault()
                  void handleRun()
                }
              }}
              placeholder={
                conn.engine === 'redis'
                  ? '输入 Redis 命令，例如: KEYS * 或 GET user:1001'
                  : '输入 SQL 语句，按 Cmd/Ctrl + Enter 执行...'
              }
              className="flex-1 w-full bg-surface-950 p-3 font-mono text-xs text-slate-100 resize-none focus:outline-none"
            />
          </div>

          {/* 错误条 */}
          {error && (
            <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-xs text-red-300 font-mono">
              {error}
            </div>
          )}

          {/* 结果集区 */}
          <div className="flex-1 flex flex-col min-h-0">
            <div className="h-8 px-3 bg-surface-900/60 border-b border-surface-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
              <div>
                {result
                  ? `${result.message || '执行完成'} · 耗时 ${result.executionTimeMs} ms`
                  : '执行查询后在此显示结果集'}
              </div>
              {result && result.rows.length > 0 && (
                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => exportFile('csv')}
                    className="px-2 py-0.5 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    CSV
                  </button>
                  <button
                    onClick={() => exportFile('json')}
                    className="px-2 py-0.5 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1"
                  >
                    <Download className="w-3 h-3" />
                    JSON
                  </button>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-auto">
              {result && result.columns.length > 0 ? (
                <table className="w-full text-left border-collapse font-mono text-xs">
                  <thead className="sticky top-0 bg-surface-900 border-b border-surface-700">
                    <tr>
                      <th className="px-2.5 py-1.5 text-slate-500 font-normal w-10">#</th>
                      {result.columns.map((col) => (
                        <th
                          key={col}
                          className="px-2.5 py-1.5 text-slate-200 font-semibold border-l border-surface-800 whitespace-nowrap"
                        >
                          {col}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {result.rows.map((row, idx) => (
                      <tr
                        key={idx}
                        className="border-b border-surface-800/70 hover:bg-surface-800/40"
                      >
                        <td className="px-2.5 py-1 text-slate-500">{idx + 1}</td>
                        {result.columns.map((col) => {
                          const val = row[col]
                          const display =
                            val === null || val === undefined
                              ? 'NULL'
                              : typeof val === 'object'
                                ? JSON.stringify(val)
                                : String(val)
                          return (
                            <td
                              key={col}
                              className={`px-2.5 py-1 border-l border-surface-800/60 max-w-xs truncate ${
                                val === null || val === undefined
                                  ? 'text-slate-500 italic'
                                  : 'text-slate-200'
                              }`}
                              title={display}
                            >
                              {display}
                            </td>
                          )
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="h-full flex items-center justify-center text-xs text-slate-500">
                  暂无结果行
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
