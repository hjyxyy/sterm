import React, { useMemo, useState } from 'react'
import { Code2, Database, Plus, Table2, Trash2, X } from 'lucide-react'
import type { DbColumnInfo, DbEngine, DbTableDraftColumn } from '@shared/types'

function quoteIdent(engine: DbEngine, ident: string): string {
  if (engine === 'mysql') return `\`${ident.replace(/`/g, '``')}\``
  if (engine === 'mssql') return `[${ident.replace(/\]/g, ']]')}]`
  return `"${ident.replace(/"/g, '""')}"`
}

export function buildCreateDbSql(
  engine: DbEngine,
  dbName: string,
  charset: string,
  collation: string
): string {
  const safe = quoteIdent(engine, dbName.trim() || 'new_db')
  if (engine === 'mysql') {
    return `CREATE DATABASE ${safe} CHARACTER SET ${charset} COLLATE ${collation};`
  }
  if (engine === 'postgres') {
    return `CREATE SCHEMA ${safe};`
  }
  return `CREATE DATABASE ${safe};`
}

export function buildCreateTableSql(
  engine: DbEngine,
  database: string,
  tableName: string,
  columns: DbTableDraftColumn[]
): string {
  const qDb = database ? `${quoteIdent(engine, database)}.` : ''
  const qTbl = quoteIdent(engine, tableName.trim() || 'new_table')
  const target = engine === 'sqlite' ? qTbl : `${qDb}${qTbl}`

  const pkCols = columns.filter((c) => c.isPrimaryKey && c.name.trim()).map((c) => c.name.trim())
  const lines: string[] = []

  for (const col of columns) {
    if (!col.name.trim()) continue
    const qCol = quoteIdent(engine, col.name.trim())
    let def = `  ${qCol} ${col.type.trim() || 'VARCHAR(255)'}`
    if (!col.nullable) def += ' NOT NULL'
    if (col.autoIncrement) {
      if (engine === 'mysql') def += ' AUTO_INCREMENT'
      else if (engine === 'sqlite') def += ' PRIMARY KEY AUTOINCREMENT'
      else if (engine === 'mssql') def += ' IDENTITY(1,1)'
    }
    if (col.defaultValue && col.defaultValue.trim() !== '') {
      def += ` DEFAULT ${col.defaultValue.trim()}`
    }
    if (engine === 'mysql' && col.comment?.trim()) {
      def += ` COMMENT '${col.comment.trim().replace(/'/g, "''")}'`
    }
    lines.push(def)
  }

  if (pkCols.length > 0 && !(engine === 'sqlite' && columns.some((c) => c.autoIncrement))) {
    lines.push(`  PRIMARY KEY (${pkCols.map((c) => quoteIdent(engine, c)).join(', ')})`)
  }

  const suffix = engine === 'mysql' ? ' ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;' : ';'
  return `CREATE TABLE ${target} (\n${lines.join(',\n')}\n)${suffix}`
}

const COMMON_TYPES = [
  'BIGINT',
  'INT',
  'TINYINT(1)',
  'VARCHAR(64)',
  'VARCHAR(255)',
  'TEXT',
  'DECIMAL(10,2)',
  'DATETIME',
  'TIMESTAMP',
  'JSON'
]

export const CreateDatabaseModal: React.FC<{
  connectionId: string
  engine: DbEngine
  onClose: () => void
  onCreated: (newDbName: string) => void
}> = ({ connectionId, engine, onClose, onCreated }) => {
  const [name, setName] = useState('')
  const [charset, setCharset] = useState('utf8mb4')
  const [collation, setCollation] = useState('utf8mb4_general_ci')
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const sql = useMemo(
    () => buildCreateDbSql(engine, name, charset, collation),
    [engine, name, charset, collation]
  )

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!name.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await window.sterm.db.execute(connectionId, sql)
      onCreated(name.trim())
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleCreate(e)}
        className="w-full max-w-md bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Database className="w-4 h-4 text-amber-400" />
            <span>{engine === 'postgres' ? '新建 Schema' : '新建数据库'}</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-surface-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 space-y-3">
          <div>
            <label className="block text-slate-300 mb-1">名称 *</label>
            <input
              required
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="例如：app_demo"
              className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
            />
          </div>

          {engine === 'mysql' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-300 mb-1">字符集</label>
                <select
                  value={charset}
                  onChange={(e) => setCharset(e.target.value)}
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2 py-1.5 text-slate-100"
                >
                  <option value="utf8mb4">utf8mb4</option>
                  <option value="utf8mb3">utf8mb3</option>
                  <option value="latin1">latin1</option>
                </select>
              </div>
              <div>
                <label className="block text-slate-300 mb-1">排序规则</label>
                <select
                  value={collation}
                  onChange={(e) => setCollation(e.target.value)}
                  className="w-full bg-surface-950 border border-surface-700 rounded-md px-2 py-1.5 text-slate-100"
                >
                  <option value="utf8mb4_general_ci">utf8mb4_general_ci</option>
                  <option value="utf8mb4_unicode_ci">utf8mb4_unicode_ci</option>
                  <option value="utf8mb4_0900_ai_ci">utf8mb4_0900_ai_ci</option>
                </select>
              </div>
            </div>
          )}

          <div>
            <label className="block text-slate-400 mb-1">SQL 预览</label>
            <pre className="p-2.5 rounded-md bg-surface-950 border border-surface-800 font-mono text-[11px] text-emerald-300 whitespace-pre-wrap">
              {sql}
            </pre>
          </div>

          {error && (
            <div className="p-2 rounded bg-red-500/15 border border-red-500/30 text-red-300 font-mono">
              {error}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded bg-surface-800 text-slate-300">
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !name.trim()}
            className="px-4 py-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
          >
            {submitting ? '创建中...' : '确定创建'}
          </button>
        </div>
      </form>
    </div>
  )
}

export const CreateTableModal: React.FC<{
  connectionId: string
  engine: DbEngine
  database: string
  onClose: () => void
  onCreated: (tableName: string) => void
}> = ({ connectionId, engine, database, onClose, onCreated }) => {
  const [tableName, setTableName] = useState('')
  const [columns, setColumns] = useState<DbTableDraftColumn[]>([
    {
      name: 'id',
      type: 'BIGINT',
      nullable: false,
      isPrimaryKey: true,
      autoIncrement: true,
      comment: '主键 ID'
    },
    {
      name: 'name',
      type: 'VARCHAR(128)',
      nullable: false,
      isPrimaryKey: false,
      comment: '名称'
    },
    {
      name: 'created_at',
      type: 'DATETIME',
      nullable: true,
      isPrimaryKey: false,
      defaultValue: 'CURRENT_TIMESTAMP',
      comment: '创建时间'
    }
  ])
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const ddl = useMemo(
    () => buildCreateTableSql(engine, database, tableName, columns),
    [engine, database, tableName, columns]
  )

  const updateCol = (idx: number, patch: Partial<DbTableDraftColumn>) => {
    setColumns((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)))
  }

  const addCol = () => {
    setColumns((prev) => [
      ...prev,
      { name: `col_${prev.length + 1}`, type: 'VARCHAR(255)', nullable: true, isPrimaryKey: false }
    ])
  }

  const removeCol = (idx: number) => {
    setColumns((prev) => prev.filter((_, i) => i !== idx))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!tableName.trim()) return
    setSubmitting(true)
    setError(null)
    try {
      await window.sterm.db.execute(connectionId, ddl)
      onCreated(tableName.trim())
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-4xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] text-xs"
      >
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-100">
            <Table2 className="w-4 h-4 text-blue-400" />
            <span>新建数据表（所属库：{database || '默认'}）</span>
          </div>
          <button type="button" onClick={onClose} className="p-1 rounded hover:bg-surface-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          <div className="flex items-center gap-3">
            <div className="flex-1">
              <label className="block text-slate-300 mb-1">表名 *</label>
              <input
                required
                autoFocus
                value={tableName}
                onChange={(e) => setTableName(e.target.value)}
                placeholder="例如：sys_order"
                className="w-full bg-surface-950 border border-surface-700 rounded-md px-2.5 py-1.5 font-mono text-slate-100 focus:outline-none focus:border-accent-500"
              />
            </div>
            <div className="pt-5">
              <button
                type="button"
                onClick={addCol}
                className="px-3 py-1.5 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5 text-emerald-400" />
                <span>添加字段</span>
              </button>
            </div>
          </div>

          <div className="border border-surface-800 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse">
              <thead className="bg-surface-950 text-slate-400">
                <tr>
                  <th className="px-2 py-2">字段名</th>
                  <th className="px-2 py-2">类型</th>
                  <th className="px-2 py-2 text-center">主键</th>
                  <th className="px-2 py-2 text-center">可空</th>
                  <th className="px-2 py-2 text-center">自增</th>
                  <th className="px-2 py-2">默认值</th>
                  <th className="px-2 py-2">注释</th>
                  <th className="px-2 py-2 w-8" />
                </tr>
              </thead>
              <tbody>
                {columns.map((col, idx) => (
                  <tr key={idx} className="border-t border-surface-800">
                    <td className="p-1.5">
                      <input
                        value={col.name}
                        onChange={(e) => updateCol(idx, { name: e.target.value })}
                        className="w-full bg-surface-950 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        list="sterm-db-types"
                        value={col.type}
                        onChange={(e) => updateCol(idx, { type: e.target.value })}
                        className="w-32 bg-surface-950 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={col.isPrimaryKey}
                        onChange={(e) => updateCol(idx, { isPrimaryKey: e.target.checked })}
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={col.nullable}
                        onChange={(e) => updateCol(idx, { nullable: e.target.checked })}
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={Boolean(col.autoIncrement)}
                        onChange={(e) => updateCol(idx, { autoIncrement: e.target.checked })}
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={col.defaultValue || ''}
                        onChange={(e) => updateCol(idx, { defaultValue: e.target.value })}
                        placeholder="NULL"
                        className="w-28 bg-surface-950 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100"
                      />
                    </td>
                    <td className="p-1.5">
                      <input
                        value={col.comment || ''}
                        onChange={(e) => updateCol(idx, { comment: e.target.value })}
                        className="w-full bg-surface-950 border border-surface-700 rounded px-2 py-1 text-slate-100"
                      />
                    </td>
                    <td className="p-1.5 text-center">
                      <button
                        type="button"
                        onClick={() => removeCol(idx)}
                        className="p-1 rounded hover:bg-red-500/20 text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <datalist id="sterm-db-types">
              {COMMON_TYPES.map((t) => (
                <option key={t} value={t} />
              ))}
            </datalist>
          </div>

          <div>
            <div className="flex items-center gap-1.5 text-slate-400 mb-1">
              <Code2 className="w-3.5 h-3.5" />
              <span>DDL 实时预览</span>
            </div>
            <pre className="p-2.5 rounded-md bg-surface-950 border border-surface-800 font-mono text-[11px] text-emerald-300 overflow-x-auto">
              {ddl}
            </pre>
          </div>

          {error && (
            <div className="p-2 rounded bg-red-500/15 border border-red-500/30 text-red-300 font-mono">
              {error}
            </div>
          )}
        </div>

        <div className="px-4 py-3 border-t border-surface-800 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="px-3 py-1.5 rounded bg-surface-800 text-slate-300">
            取消
          </button>
          <button
            type="submit"
            disabled={submitting || !tableName.trim()}
            className="px-4 py-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
          >
            {submitting ? '建表中...' : '执行建表'}
          </button>
        </div>
      </form>
    </div>
  )
}

export const DesignTableModal: React.FC<{
  connectionId: string
  engine: DbEngine
  database: string
  table: string
  columns: DbColumnInfo[]
  ddl: string
  onClose: () => void
  onChanged: () => void
}> = ({ connectionId, engine, database, table, columns, ddl, onClose, onChanged }) => {
  const [newColName, setNewColName] = useState('')
  const [newColType, setNewColType] = useState('VARCHAR(255)')
  const [newColNullable, setNewColNullable] = useState(true)
  const [newColComment, setNewColComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [tab, setTab] = useState<'columns' | 'ddl'>('columns')

  const targetTable =
    engine === 'sqlite'
      ? quoteIdent(engine, table)
      : `${quoteIdent(engine, database)}.${quoteIdent(engine, table)}`

  const handleAddColumn = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newColName.trim()) return
    setBusy(true)
    setError(null)
    try {
      const colIdent = quoteIdent(engine, newColName.trim())
      let sql = `ALTER TABLE ${targetTable} ADD COLUMN ${colIdent} ${newColType.trim()}${
        newColNullable ? '' : ' NOT NULL'
      }`
      if (engine === 'mysql' && newColComment.trim()) {
        sql += ` COMMENT '${newColComment.trim().replace(/'/g, "''")}'`
      }
      await window.sterm.db.execute(connectionId, `${sql};`)
      setNewColName('')
      setNewColComment('')
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  const handleDropColumn = async (colName: string) => {
    if (!confirm(`确定删除列「${colName}」吗？该操作不可撤销。`)) return
    setBusy(true)
    setError(null)
    try {
      const sql = `ALTER TABLE ${targetTable} DROP COLUMN ${quoteIdent(engine, colName)};`
      await window.sterm.db.execute(connectionId, sql)
      onChanged()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-3xl bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh] text-xs">
        <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <span className="text-sm font-semibold text-slate-100">
              设计表：{database}.{table}
            </span>
            <div className="flex rounded bg-surface-950 p-0.5 border border-surface-800">
              <button
                onClick={() => setTab('columns')}
                className={`px-2.5 py-0.5 rounded text-[11px] ${
                  tab === 'columns' ? 'bg-accent-600 text-white' : 'text-slate-400'
                }`}
              >
                字段编辑 ({columns.length})
              </button>
              <button
                onClick={() => setTab('ddl')}
                className={`px-2.5 py-0.5 rounded text-[11px] ${
                  tab === 'ddl' ? 'bg-accent-600 text-white' : 'text-slate-400'
                }`}
              >
                DDL 预览
              </button>
            </div>
          </div>
          <button onClick={onClose} className="p-1 rounded hover:bg-surface-800 text-slate-400">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4">
          {error && (
            <div className="p-2 rounded bg-red-500/15 border border-red-500/30 text-red-300 font-mono">
              {error}
            </div>
          )}

          {tab === 'columns' ? (
            <>
              <div className="border border-surface-800 rounded-lg overflow-hidden">
                <table className="w-full text-left border-collapse font-mono">
                  <thead className="bg-surface-950 text-slate-400">
                    <tr>
                      <th className="px-2.5 py-2">字段名</th>
                      <th className="px-2.5 py-2">类型</th>
                      <th className="px-2.5 py-2">主键</th>
                      <th className="px-2.5 py-2">可空</th>
                      <th className="px-2.5 py-2">默认值</th>
                      <th className="px-2.5 py-2">注释</th>
                      <th className="px-2.5 py-2 w-10" />
                    </tr>
                  </thead>
                  <tbody>
                    {columns.map((c) => (
                      <tr key={c.name} className="border-t border-surface-800">
                        <td className="px-2.5 py-1.5 text-slate-100">{c.name}</td>
                        <td className="px-2.5 py-1.5 text-blue-300">{c.type}</td>
                        <td className="px-2.5 py-1.5 text-amber-400">
                          {c.isPrimaryKey ? 'PK' : ''}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-400">
                          {c.nullable ? 'YES' : 'NO'}
                        </td>
                        <td className="px-2.5 py-1.5 text-slate-400">{c.defaultValue ?? 'NULL'}</td>
                        <td className="px-2.5 py-1.5 text-slate-400 font-sans">{c.comment || ''}</td>
                        <td className="px-2.5 py-1.5 text-right">
                          <button
                            disabled={busy}
                            onClick={() => void handleDropColumn(c.name)}
                            className="p-1 rounded hover:bg-red-500/20 text-red-400"
                            title="删除该列 (ALTER TABLE DROP COLUMN)"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <form
                onSubmit={(e) => void handleAddColumn(e)}
                className="p-3 rounded-lg bg-surface-950 border border-surface-800 space-y-2.5"
              >
                <div className="font-semibold text-slate-200">新增字段（ALTER TABLE ADD COLUMN）</div>
                <div className="grid grid-cols-4 gap-2">
                  <input
                    required
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    placeholder="字段名"
                    className="bg-surface-900 border border-surface-700 rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                  <input
                    value={newColType}
                    onChange={(e) => setNewColType(e.target.value)}
                    placeholder="VARCHAR(255)"
                    className="bg-surface-900 border border-surface-700 rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                  <input
                    value={newColComment}
                    onChange={(e) => setNewColComment(e.target.value)}
                    placeholder="注释（可选）"
                    className="bg-surface-900 border border-surface-700 rounded px-2 py-1.5 text-slate-100"
                  />
                  <div className="flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1 text-slate-300">
                      <input
                        type="checkbox"
                        checked={newColNullable}
                        onChange={(e) => setNewColNullable(e.target.checked)}
                      />
                      可空
                    </label>
                    <button
                      type="submit"
                      disabled={busy || !newColName.trim()}
                      className="px-3 py-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
                    >
                      添加
                    </button>
                  </div>
                </div>
              </form>
            </>
          ) : (
            <pre className="p-3 rounded-lg bg-surface-950 border border-surface-800 font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
              {ddl || '-- 暂无 DDL'}
            </pre>
          )}
        </div>
      </div>
    </div>
  )
}
