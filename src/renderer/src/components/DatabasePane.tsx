import React, { useEffect, useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Code2,
  Database,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FolderPlus,
  KeyRound,
  Pencil,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Shield,
  Table2,
  TerminalSquare,
  Trash2,
  X
} from 'lucide-react'
import type { SQLNamespace } from '@codemirror/lang-sql'
import {
  DB_ENGINE_LABELS,
  type DbColumnInfo,
  type DbEngine,
  type DbQueryResult
} from '@shared/types'
import { useAppStore, type OpenTab } from '../store/useAppStore'
import { buildDeleteRowSql, buildInsertRowSql, buildUpdateRowSql } from '../utils/sqlCrud'
import { CreateDatabaseModal, CreateTableModal, DesignTableModal } from './DbDesignerModals'
import { SqlEditor } from './SqlEditor'

interface DatabasePaneProps {
  tab: Extract<OpenTab, { kind: 'database' }>
}

type ViewMode = 'data' | 'structure' | 'sql'

interface SqlQuerySheet {
  id: string
  title: string
  sql: string
}

function buildSelectSql(
  engine: DbEngine,
  dbName: string,
  tableName: string,
  pageSize = 100,
  offset = 0
): string {
  if (engine === 'redis') return `__STERM_INSPECT__ ${tableName}`
  if (engine === 'oracle') {
    return `SELECT * FROM "${tableName}" OFFSET ${offset} ROWS FETCH NEXT ${pageSize} ROWS ONLY`
  }
  if (engine === 'mssql') {
    return `SELECT TOP ${pageSize} * FROM [${dbName}].[${tableName}];`
  }
  if (engine === 'postgres') {
    return `SELECT * FROM "${dbName}"."${tableName}" LIMIT ${pageSize} OFFSET ${offset};`
  }
  if (engine === 'sqlite') {
    return `SELECT * FROM "${tableName}" LIMIT ${pageSize} OFFSET ${offset};`
  }
  return `SELECT * FROM \`${dbName}\`.\`${tableName}\` LIMIT ${pageSize} OFFSET ${offset};`
}

function buildDangerTableSql(
  engine: DbEngine,
  action: 'truncate' | 'drop',
  dbName: string,
  tableName: string
): string {
  const target =
    engine === 'sqlite'
      ? `"${tableName}"`
      : engine === 'mysql'
        ? `\`${dbName}\`.\`${tableName}\``
        : engine === 'mssql'
          ? `[${dbName}].[${tableName}]`
          : `"${dbName}"."${tableName}"`
  if (action === 'truncate') {
    return engine === 'sqlite' ? `DELETE FROM ${target};` : `TRUNCATE TABLE ${target};`
  }
  return `DROP TABLE ${target};`
}

export const DatabasePane: React.FC<DatabasePaneProps> = ({ tab }) => {
  const { workspace, updateTab } = useAppStore()
  const conn = workspace.databases.find((d) => d.id === tab.connectionId)

  const [connStatus, setConnStatus] = useState<'connecting' | 'connected' | 'error'>('connecting')
  const [connectedMsg, setConnectedMsg] = useState<string>('')
  const [selectedDb, setSelectedDb] = useState<string>('')
  const [expandedDbs, setExpandedDbs] = useState<Record<string, boolean>>({})
  const [selectedTable, setSelectedTable] = useState<string>('')
  const [searchFilter, setSearchFilter] = useState('')
  const [viewMode, setViewMode] = useState<ViewMode>('sql')

  // 多 SQL 查询页签（Navicat 风格：可开多个查询窗口）
  const [querySheets, setQuerySheets] = useState<SqlQuerySheet[]>([
    { id: 'q-1', title: '查询 1', sql: tab.sql || '' }
  ])
  const [activeSheetId, setActiveSheetId] = useState<string>('q-1')
  const [selectedSqlText, setSelectedSqlText] = useState<string>('')

  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(100)
  const [running, setRunning] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<DbQueryResult | null>(null)

  const [tableColumns, setTableColumns] = useState<DbColumnInfo[]>([])
  const [columnsCache, setColumnsCache] = useState<Record<string, string[]>>({})
  const [tableDdl, setTableDdl] = useState<string>('')

  const [createDbOpen, setCreateDbOpen] = useState(false)
  const [createTableDb, setCreateTableDb] = useState<string | null>(null)
  const [designModalOpen, setDesignModalOpen] = useState(false)

  // 数据行内编辑 & 勾选批量删除状态
  const [pendingEdits, setPendingEdits] = useState<Record<number, Record<string, unknown>>>({})
  const [editingCell, setEditingCell] = useState<{
    rowIdx: number
    col: string
    value: string
  } | null>(null)
  const [savingEdits, setSavingEdits] = useState(false)
  const [selectedRows, setSelectedRows] = useState<Set<number>>(new Set())
  const [insertModalOpen, setInsertModalOpen] = useState(false)
  const [insertDraft, setInsertDraft] = useState<Record<string, { value: string; isNull: boolean }>>(
    {}
  )
  const [redisAddOpen, setRedisAddOpen] = useState(false)
  const [redisDraft, setRedisDraft] = useState({
    type: 'string' as 'string' | 'hash' | 'list' | 'set' | 'zset' | 'stream',
    key: '',
    field: '',
    score: '0',
    value: '',
    ttl: ''
  })

  const [contextMenu, setContextMenu] = useState<{
    x: number
    y: number
    dbName: string
    tableName: string
  } | null>(null)

  const pendingRowCount = Object.keys(pendingEdits).length
  const canEditData = viewMode === 'data' && Boolean(selectedTable) && conn?.engine !== 'redis'
  const databases = tab.schema?.databases || []

  const activeSheet = useMemo(
    () => querySheets.find((q) => q.id === activeSheetId) || querySheets[0],
    [querySheets, activeSheetId]
  )

  // 将外层 tab.sql（例如 AI 助手点击「填入 SQL 编辑器」）同步到当前激活查询页签
  useEffect(() => {
    if (!tab.sql) return
    setQuerySheets((prev) =>
      prev.map((q) => (q.id === activeSheetId ? { ...q, sql: tab.sql } : q))
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.sql])

  const updateActiveSheetSql = (nextSql: string) => {
    setQuerySheets((prev) =>
      prev.map((q) => (q.id === activeSheetId ? { ...q, sql: nextSql } : q))
    )
    updateTab(tab.id, (prev) => (prev.kind === 'database' ? { ...prev, sql: nextSql } : prev))
  }

  // 构建 CodeMirror SQL 自动补全 Schema（库 -> 表 -> 字段）
  const sqlSchema = useMemo<SQLNamespace>(() => {
    const ns: Record<string, Record<string, string[]>> = {}
    for (const db of databases) {
      const tblMap: Record<string, string[]> = {}
      for (const t of db.tables) {
        const key = `${db.name}.${t.name}`
        tblMap[t.name] = columnsCache[key] || []
      }
      ns[db.name] = tblMap
    }
    return ns
  }, [databases, columnsCache])

  const switchDefaultDatabase = async (dbName: string) => {
    setSelectedDb(dbName)
    if (!conn || !dbName) return
    if (conn.engine === 'mysql') {
      const safe = dbName.replace(/`/g, '``')
      void window.sterm.db.execute(conn.id, `USE \`${safe}\`;`).catch(() => {})
    } else if (conn.engine === 'postgres') {
      const safe = dbName.replace(/"/g, '""')
      void window.sterm.db.execute(conn.id, `SET search_path TO "${safe}";`).catch(() => {})
    }
  }

  const toggleExpandDb = (dbName: string) => {
    void switchDefaultDatabase(dbName)
    setExpandedDbs((prev) => ({ ...prev, [dbName]: !prev[dbName] }))
  }

  const loadSchema = async (preferDb?: string, forceReconnect = false) => {
    if (!conn) return
    setConnStatus('connecting')
    setError(null)
    try {
      if (forceReconnect) {
        await window.sterm.db.disconnect(conn.id)
      }
      const res = await window.sterm.db.connect(conn.id)
      setConnectedMsg(res.message)
      setConnStatus('connected')
      const schema = await window.sterm.db.schema(conn.id)
      updateTab(tab.id, (prev) => (prev.kind === 'database' ? { ...prev, schema } : prev))

      if (preferDb && schema.databases.some((d) => d.name === preferDb)) {
        void switchDefaultDatabase(preferDb)
        setExpandedDbs((prev) => ({ ...prev, [preferDb]: true }))
      } else if (!selectedDb && conn.database && schema.databases.some((d) => d.name === conn.database)) {
        void switchDefaultDatabase(conn.database)
        setExpandedDbs((prev) => ({ ...prev, [conn.database!]: true }))
      } else if (schema.databases.length === 1) {
        const only = schema.databases[0].name
        void switchDefaultDatabase(only)
        setExpandedDbs((prev) => ({ ...prev, [only]: true }))
      }
    } catch (err) {
      setConnStatus('error')
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  useEffect(() => {
    void loadSchema()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conn?.id])

  useEffect(() => {
    const closeMenu = () => setContextMenu(null)
    window.addEventListener('click', closeMenu)
    return () => window.removeEventListener('click', closeMenu)
  }, [])

  const runSqlText = async (sqlText: string) => {
    if (!conn || !sqlText.trim()) return
    setRunning(true)
    setError(null)
    try {
      const res = await window.sterm.db.execute(conn.id, sqlText)
      setResult(res)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setRunning(false)
    }
  }

  const openTableData = async (
    dbName: string,
    tableName: string,
    targetPage = 1,
    targetPageSize = pageSize
  ) => {
    if (!conn) return
    setSelectedDb(dbName)
    setSelectedTable(tableName)
    setPage(targetPage)
    setViewMode('data')
    setPendingEdits({})
    setEditingCell(null)
    setSelectedRows(new Set())
    const sql = buildSelectSql(
      conn.engine,
      dbName,
      tableName,
      targetPageSize,
      (targetPage - 1) * targetPageSize
    )
    await Promise.all([
      runSqlText(sql),
      conn.engine !== 'redis'
        ? window.sterm.db
            .tableColumns(conn.id, dbName, tableName)
            .then((cols) => {
              setTableColumns(cols)
              setColumnsCache((prev) => ({
                ...prev,
                [`${dbName}.${tableName}`]: cols.map((c) => c.name)
              }))
            })
            .catch(() => {})
        : Promise.resolve()
    ])
  }

  const loadTableMetadata = async (dbName: string, tableName: string) => {
    if (!conn) return
    setSelectedDb(dbName)
    setSelectedTable(tableName)
    setError(null)
    try {
      const [cols, ddl] = await Promise.all([
        window.sterm.db.tableColumns(conn.id, dbName, tableName),
        window.sterm.db.tableDdl(conn.id, dbName, tableName)
      ])
      setTableColumns(cols)
      setColumnsCache((prev) => ({
        ...prev,
        [`${dbName}.${tableName}`]: cols.map((c) => c.name)
      }))
      setTableDdl(ddl)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleOpenStructure = async (dbName: string, tableName: string, openDesigner = false) => {
    await loadTableMetadata(dbName, tableName)
    if (openDesigner) {
      setDesignModalOpen(true)
    } else {
      setViewMode('structure')
    }
  }

  const handlePreviewDdl = async (dbName: string, tableName: string) => {
    if (!conn) return
    setSelectedDb(dbName)
    setSelectedTable(tableName)
    try {
      const ddl = await window.sterm.db.tableDdl(conn.id, dbName, tableName)
      setTableDdl(ddl)
      updateActiveSheetSql(ddl || '-- 无 DDL 信息')
      setViewMode('sql')
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const openNewQuerySheet = (dbName?: string, initialSql = '') => {
    const targetDb = dbName || selectedDb
    if (targetDb) void switchDefaultDatabase(targetDb)
    const idx = querySheets.length + 1
    const id = `q-${Date.now()}`
    const title = targetDb ? `${targetDb} · 查询 ${idx}` : `查询 ${idx}`
    setQuerySheets((prev) => [...prev, { id, title, sql: initialSql }])
    setActiveSheetId(id)
    setViewMode('sql')
  }

  const closeQuerySheet = (id: string) => {
    if (querySheets.length <= 1) return
    const next = querySheets.filter((q) => q.id !== id)
    setQuerySheets(next)
    if (activeSheetId === id) {
      setActiveSheetId(next[next.length - 1].id)
    }
  }

  const commitCellEdit = (rowIdx: number, col: string, nextVal: unknown) => {
    const origVal = result?.rows[rowIdx]?.[col]
    setPendingEdits((prev) => {
      const next = { ...prev }
      const rowChanges = { ...(next[rowIdx] || {}) }
      if (
        nextVal === origVal ||
        (origVal !== null && origVal !== undefined && String(origVal) === String(nextVal))
      ) {
        delete rowChanges[col]
      } else {
        rowChanges[col] = nextVal
      }
      if (Object.keys(rowChanges).length === 0) {
        delete next[rowIdx]
      } else {
        next[rowIdx] = rowChanges
      }
      return next
    })
    setEditingCell(null)
  }

  const handleSaveEdits = async () => {
    if (!conn || !selectedDb || !selectedTable || !result) return
    const entries = Object.entries(pendingEdits)
    if (entries.length === 0) return
    setSavingEdits(true)
    setError(null)
    try {
      let totalAffected = 0
      let lastSql = ''
      for (const [idxStr, changes] of entries) {
        const origRow = result.rows[Number(idxStr)]
        if (!origRow) continue
        const sql = buildUpdateRowSql(
          conn.engine,
          selectedDb,
          selectedTable,
          origRow,
          changes,
          tableColumns
        )
        lastSql = sql
        const res = await window.sterm.db.execute(conn.id, sql)
        totalAffected += res.affectedRows ?? 1
      }
      if (totalAffected === 0) {
        setError(`未匹配到可更新的行（影响 0 行）。执行语句：${lastSql}`)
        return
      }
      setPendingEdits({})
      setEditingCell(null)
      await openTableData(selectedDb, selectedTable, page)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingEdits(false)
    }
  }

  const toggleRowSelection = (rowIdx: number) => {
    setSelectedRows((prev) => {
      const next = new Set(prev)
      if (next.has(rowIdx)) next.delete(rowIdx)
      else next.add(rowIdx)
      return next
    })
  }

  const toggleAllRowsSelection = () => {
    const total = result?.rows.length || 0
    if (total === 0) return
    setSelectedRows((prev) => {
      if (prev.size === total) return new Set()
      return new Set(Array.from({ length: total }, (_, i) => i))
    })
  }

  const handleBatchDeleteRows = async () => {
    if (!conn || !selectedDb || !selectedTable || !result || selectedRows.size === 0) return
    const indices = Array.from(selectedRows).sort((a, b) => a - b)
    if (!confirm(`确定批量删除选中的 ${indices.length} 行数据吗？此操作不可撤销。`)) {
      return
    }
    setSavingEdits(true)
    setError(null)
    try {
      let totalDeleted = 0
      let lastSql = ''
      for (const rowIdx of indices) {
        const origRow = result.rows[rowIdx]
        if (!origRow) continue
        const sql = buildDeleteRowSql(
          conn.engine,
          selectedDb,
          selectedTable,
          origRow,
          tableColumns
        )
        lastSql = sql
        const res = await window.sterm.db.execute(conn.id, sql)
        totalDeleted += res.affectedRows ?? 1
      }
      if (totalDeleted === 0) {
        setError(`删除未生效（影响 0 行），请检查该表是否包含主键或字段值已变更。执行语句：${lastSql}`)
        return
      }
      setSelectedRows(new Set())
      await openTableData(selectedDb, selectedTable, page)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingEdits(false)
    }
  }

  const openInsertModal = () => {
    const cols =
      tableColumns.length > 0 ? tableColumns.map((c) => c.name) : result?.columns || []
    const draft: Record<string, { value: string; isNull: boolean }> = {}
    for (const c of cols) {
      draft[c] = { value: '', isNull: false }
    }
    setInsertDraft(draft)
    setInsertModalOpen(true)
  }

  const handleInsertRow = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!conn || !selectedDb || !selectedTable) return
    const payload: Record<string, unknown> = {}
    for (const [col, item] of Object.entries(insertDraft)) {
      if (item.isNull) {
        payload[col] = null
      } else if (item.value !== '') {
        payload[col] = item.value
      }
    }
    if (Object.keys(payload).length === 0) {
      setError('请至少填写一个字段值')
      return
    }
    setSavingEdits(true)
    setError(null)
    try {
      const sql = buildInsertRowSql(conn.engine, selectedDb, selectedTable, payload)
      await window.sterm.db.execute(conn.id, sql)
      setInsertModalOpen(false)
      await openTableData(selectedDb, selectedTable, page)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingEdits(false)
    }
  }

  const handleRedisAddKey = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!conn || !redisDraft.key.trim()) return
    setSavingEdits(true)
    setError(null)
    try {
      const q = (s: string) => `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
      const k = q(redisDraft.key.trim())
      const v = q(redisDraft.value)
      let cmd = ''
      switch (redisDraft.type) {
        case 'string':
          cmd = `SET ${k} ${v}`
          break
        case 'hash':
          cmd = `HSET ${k} ${q(redisDraft.field.trim() || 'field')} ${v}`
          break
        case 'list':
          cmd = `RPUSH ${k} ${v}`
          break
        case 'set':
          cmd = `SADD ${k} ${v}`
          break
        case 'zset':
          cmd = `ZADD ${k} ${Number(redisDraft.score) || 0} ${v}`
          break
        case 'stream':
          cmd = `XADD ${k} * ${q(redisDraft.field.trim() || 'message')} ${v}`
          break
      }
      await window.sterm.db.execute(conn.id, cmd)
      const ttlNum = Number(redisDraft.ttl)
      if (redisDraft.ttl.trim() && Number.isFinite(ttlNum) && ttlNum > 0) {
        await window.sterm.db.execute(conn.id, `EXPIRE ${k} ${Math.floor(ttlNum)}`)
      }
      const createdKey = redisDraft.key.trim()
      setRedisAddOpen(false)
      setRedisDraft({ type: 'string', key: '', field: '', score: '0', value: '', ttl: '' })
      await loadSchema(selectedDb)
      await openTableData(selectedDb || `db${conn.redisDb ?? 0}`, createdKey, 1)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setSavingEdits(false)
    }
  }

  const handleRedisDeleteKey = async (keyName: string) => {
    if (!conn || !keyName) return
    if (!confirm(`确定删除 Redis Key「${keyName}」吗？此操作不可恢复。`)) return
    setError(null)
    try {
      const q = `"${keyName.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`
      await window.sterm.db.execute(conn.id, `DEL ${q}`)
      if (selectedTable === keyName) {
        setSelectedTable('')
        setResult(null)
      }
      await loadSchema(selectedDb)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDangerAction = async (
    action: 'truncate' | 'drop',
    dbName: string,
    tableName: string
  ) => {
    if (!conn) return
    const label = action === 'truncate' ? '清空表数据' : '永久删除表'
    if (!confirm(`确认要对「${dbName}.${tableName}」执行【${label}】吗？此操作不可恢复！`)) {
      return
    }
    const sql = buildDangerTableSql(conn.engine, action, dbName, tableName)
    await runSqlText(sql)
    await loadSchema(dbName)
    if (action === 'drop' && selectedTable === tableName) {
      setSelectedTable('')
    }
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
    a.download = `${selectedTable || conn?.name || 'query'}.${format}`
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

  const queryText = searchFilter.trim().toLowerCase()

  const renderResultTable = () => (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="h-8 px-3 bg-surface-900/60 border-b border-surface-800 flex items-center justify-between text-[11px] text-slate-400 shrink-0">
        <div className="flex items-center gap-3">
          <span>
            {result
              ? `${result.message || '执行完成'} · 耗时 ${result.executionTimeMs} ms`
              : '双击左侧表名直接查看数据，或在上方 SQL 查询中运行语句'}
          </span>
          {viewMode === 'data' && selectedTable && selectedDb && (
            <div className="flex items-center gap-1.5">
              <button
                disabled={page <= 1 || running}
                onClick={() => void openTableData(selectedDb, selectedTable, page - 1)}
                className="px-1.5 py-0.5 rounded bg-surface-800 hover:bg-surface-700 disabled:opacity-40 text-slate-200 flex items-center"
              >
                <ChevronLeft className="w-3 h-3" />
              </button>
              <span className="text-slate-300">第 {page} 页</span>
              <button
                disabled={running || (result ? result.rows.length < pageSize : false)}
                onClick={() => void openTableData(selectedDb, selectedTable, page + 1)}
                className="px-1.5 py-0.5 rounded bg-surface-800 hover:bg-surface-700 disabled:opacity-40 text-slate-200 flex items-center"
              >
                <ChevronRight className="w-3 h-3" />
              </button>
              <select
                value={pageSize}
                onChange={(e) => {
                  const nextSize = Number(e.target.value)
                  setPageSize(nextSize)
                  void openTableData(selectedDb, selectedTable, 1, nextSize)
                }}
                className="bg-surface-950 border border-surface-700 rounded px-1 py-0.5 text-[11px] text-slate-200"
              >
                <option value={50}>50 条/页</option>
                <option value={100}>100 条/页</option>
                <option value={200}>200 条/页</option>
              </select>
            </div>
          )}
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
            <thead className="sticky top-0 bg-surface-900 border-b border-surface-700 z-10">
              <tr>
                {canEditData && (
                  <th className="px-2 py-1.5 w-8 text-center">
                    <input
                      type="checkbox"
                      checked={result.rows.length > 0 && selectedRows.size === result.rows.length}
                      onChange={toggleAllRowsSelection}
                      title="全选 / 取消全选"
                      className="cursor-pointer accent-accent-500"
                    />
                  </th>
                )}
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
              {result.rows.map((row, idx) => {
                const rowEdits = pendingEdits[idx] || {}
                const isSelected = selectedRows.has(idx)
                return (
                  <tr
                    key={idx}
                    className={`border-b border-surface-800/70 ${
                      isSelected ? 'bg-red-500/10' : 'hover:bg-surface-800/40'
                    }`}
                  >
                    {canEditData && (
                      <td className="px-2 py-1 text-center">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleRowSelection(idx)}
                          className="cursor-pointer accent-accent-500"
                        />
                      </td>
                    )}
                    <td className="px-2.5 py-1 text-slate-500">
                      {(page - 1) * pageSize + idx + 1}
                    </td>
                    {result.columns.map((col) => {
                      const isEdited = Object.prototype.hasOwnProperty.call(rowEdits, col)
                      const val = isEdited ? rowEdits[col] : row[col]
                      const isEditing =
                        canEditData && editingCell?.rowIdx === idx && editingCell?.col === col
                      const display =
                        val === null || val === undefined
                          ? 'NULL'
                          : typeof val === 'object'
                            ? JSON.stringify(val)
                            : String(val)

                      return (
                        <td
                          key={col}
                          onDoubleClick={() => {
                            if (!canEditData) return
                            setEditingCell({
                              rowIdx: idx,
                              col,
                              value:
                                val === null || val === undefined
                                  ? ''
                                  : typeof val === 'object'
                                    ? JSON.stringify(val)
                                    : String(val)
                            })
                          }}
                          className={`px-2.5 py-1 border-l border-surface-800/60 max-w-xs truncate ${
                            isEdited
                              ? 'bg-amber-500/15 ring-1 ring-inset ring-amber-400/50 text-amber-200'
                              : val === null || val === undefined
                                ? 'text-slate-500 italic'
                                : 'text-slate-200'
                          } ${canEditData ? 'cursor-text' : ''}`}
                          title={canEditData ? `${display}（双击编辑）` : display}
                        >
                          {isEditing ? (
                            <div className="flex items-center gap-1 -mx-1">
                              <input
                                autoFocus
                                value={editingCell.value}
                                onChange={(e) =>
                                  setEditingCell((prev) =>
                                    prev ? { ...prev, value: e.target.value } : null
                                  )
                                }
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault()
                                    commitCellEdit(idx, col, editingCell.value)
                                  } else if (e.key === 'Escape') {
                                    setEditingCell(null)
                                  }
                                }}
                                onBlur={() => commitCellEdit(idx, col, editingCell.value)}
                                className="w-full min-w-[80px] bg-surface-950 border border-accent-500 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onMouseDown={(e) => {
                                  e.preventDefault()
                                  commitCellEdit(idx, col, null)
                                }}
                                className="px-1 py-0.5 rounded bg-surface-800 hover:bg-surface-700 text-[10px] text-slate-300 shrink-0"
                                title="设为 NULL"
                              >
                                NULL
                              </button>
                            </div>
                          ) : (
                            display
                          )}
                        </td>
                      )
                    })}
                  </tr>
                )
              })}
            </tbody>
          </table>
        ) : (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            {running ? '正在查询...' : '暂无结果行'}
          </div>
        )}
      </div>
    </div>
  )

  return (
    <div className="h-full flex flex-col bg-surface-950 relative">
      {/* 顶部工具条 */}
      <div className="h-9 px-3 bg-surface-900/90 border-b border-surface-800 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              connStatus === 'connected'
                ? 'bg-emerald-400'
                : connStatus === 'connecting'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-red-400'
            }`}
            title={
              connStatus === 'connected'
                ? '已连接'
                : connStatus === 'connecting'
                  ? '连接中...'
                  : '连接断开/失败'
            }
          />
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
            <span className="text-[11px] text-slate-500 truncate hidden 2xl:inline">
              · {connectedMsg}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* 视图切换 */}
          <div className="flex rounded-md bg-surface-950 p-0.5 border border-surface-800 mr-1">
            <button
              onClick={() => setViewMode('sql')}
              className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 ${
                viewMode === 'sql' ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <TerminalSquare className="w-3 h-3" />
              SQL 查询
            </button>
            <button
              onClick={() => setViewMode('data')}
              className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 ${
                viewMode === 'data' ? 'bg-accent-600 text-white' : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Eye className="w-3 h-3" />
              数据
            </button>
            <button
              onClick={() => {
                setViewMode('structure')
                if (selectedDb && selectedTable) void loadTableMetadata(selectedDb, selectedTable)
              }}
              className={`px-2 py-0.5 rounded text-[11px] flex items-center gap-1 ${
                viewMode === 'structure'
                  ? 'bg-accent-600 text-white'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Table2 className="w-3 h-3" />
              结构
            </button>
          </div>

          <button
            onClick={() => openNewQuerySheet()}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-emerald-300 flex items-center gap-1"
            title="新建一个 SQL 查询编辑器标签"
          >
            <FileCode2 className="w-3 h-3" />
            <span>新建查询</span>
          </button>

          <button
            onClick={() => void loadSchema(selectedDb, true)}
            disabled={connStatus === 'connecting'}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1 disabled:opacity-50"
            title="断开并重新建立数据库连接"
          >
            <PlugZap className={`w-3 h-3 text-amber-400 ${connStatus === 'connecting' ? 'animate-pulse' : ''}`} />
            <span>重连</span>
          </button>

          <button
            onClick={() => void loadSchema(selectedDb, false)}
            disabled={connStatus === 'connecting'}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 flex items-center gap-1 disabled:opacity-50"
            title="刷新库表列表"
          >
            <RefreshCw className={`w-3 h-3 ${connStatus === 'connecting' ? 'animate-spin' : ''}`} />
            <span>刷新</span>
          </button>
        </div>
      </div>

      {/* 主体：左侧 Navicat 平铺折叠数据库树 + 右侧工作区 */}
      <div className="flex-1 flex min-h-0">
        <div className="w-64 shrink-0 border-r border-surface-800 bg-surface-900/50 flex flex-col min-h-0">
          {/* 顶部新建库 + 搜索 */}
          <div className="p-2 border-b border-surface-800 space-y-2">
            <div className="flex items-center justify-between gap-1.5">
              <span className="text-[11px] font-semibold text-slate-300">
                数据库 ({databases.length})
              </span>
              <div className="flex items-center gap-1">
                {conn.engine === 'redis' && (
                  <button
                    onClick={() => setRedisAddOpen(true)}
                    className="px-2 py-0.5 rounded bg-accent-600/90 hover:bg-accent-500 text-[11px] text-white flex items-center gap-1"
                    title="新增或写入 Redis Key 数据"
                  >
                    <Plus className="w-3 h-3" />
                    <span>新增 Key</span>
                  </button>
                )}
                {conn.engine !== 'redis' && conn.engine !== 'sqlite' && (
                  <button
                    onClick={() => setCreateDbOpen(true)}
                    className="px-2 py-0.5 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
                    title="新建数据库"
                  >
                    <FolderPlus className="w-3 h-3 text-amber-400" />
                    <span>新建库</span>
                  </button>
                )}
                {conn.engine !== 'redis' && selectedDb && (
                  <button
                    onClick={() => setCreateTableDb(selectedDb)}
                    className="px-2 py-0.5 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
                    title={`在 ${selectedDb} 下新建表`}
                  >
                    <FilePlus2 className="w-3 h-3 text-blue-400" />
                    <span>新建表</span>
                  </button>
                )}
              </div>
            </div>

            <div className="relative">
              <Search className="w-3 h-3 text-slate-500 absolute left-2 top-2" />
              <input
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="筛选数据库或已展开的表..."
                className="w-full bg-surface-950 border border-surface-700 rounded-md pl-7 pr-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-accent-500"
              />
            </div>
          </div>

          {/* 平铺数据库列表，点击某个数据库后再展开显示它的表 */}
          <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
            {databases.length === 0 ? (
              <div className="text-[11px] text-slate-500 px-2 py-6 text-center">
                {connStatus === 'connecting' ? '正在连接并加载数据库...' : '暂无可用数据库，可点击上方「重连」'}
              </div>
            ) : (
              databases.map((db) => {
                const isExpanded = Boolean(expandedDbs[db.name])
                const isSelectedDb = db.name === selectedDb
                const matchedTables = queryText
                  ? db.tables.filter((t) => t.name.toLowerCase().includes(queryText))
                  : db.tables
                const dbNameMatches = !queryText || db.name.toLowerCase().includes(queryText)

                if (queryText && !dbNameMatches && matchedTables.length === 0) {
                  return null
                }

                return (
                  <div key={db.name}>
                    <div
                      onClick={() => toggleExpandDb(db.name)}
                      className={`group flex items-center justify-between px-1.5 py-1.5 rounded-md cursor-pointer select-none transition-colors ${
                        isSelectedDb
                          ? 'bg-surface-800 text-white'
                          : 'text-slate-200 hover:bg-surface-800/60'
                      }`}
                      title={`点击展开/折叠 ${db.name} (${db.tables.length} 张表)`}
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        {isExpanded ? (
                          <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        ) : (
                          <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        )}
                        <Database
                          className={`w-3.5 h-3.5 shrink-0 ${
                            isExpanded || isSelectedDb ? 'text-amber-400' : 'text-slate-400'
                          }`}
                        />
                        <span className="text-xs font-medium truncate">{db.name}</span>
                        <span className="text-[10px] text-slate-500 shrink-0">
                          ({db.tables.length})
                        </span>
                      </div>

                      <div
                        className="hidden group-hover:flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {conn.engine !== 'redis' && (
                          <button
                            onClick={() => {
                              void switchDefaultDatabase(db.name)
                              setCreateTableDb(db.name)
                            }}
                            className="p-1 rounded hover:bg-surface-700 text-blue-400"
                            title={`在 ${db.name} 下新建表`}
                          >
                            <FilePlus2 className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          onClick={() => openNewQuerySheet(db.name)}
                          className="p-1 rounded hover:bg-surface-700 text-emerald-400"
                          title={`在 ${db.name} 下新建 SQL 查询`}
                        >
                          <FileCode2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>

                    {/* 仅当选中并展开该数据库时才展示其下的表 */}
                    {isExpanded && (
                      <div className="pl-4 mt-0.5 space-y-0.5">
                        {matchedTables.length === 0 ? (
                          <div className="text-[10px] text-slate-500 px-2 py-1">
                            {db.tables.length === 0 ? '空库（可新建表）' : '无匹配表'}
                          </div>
                        ) : (
                          matchedTables.map((t) => {
                            const active = isSelectedDb && t.name === selectedTable
                            return (
                              <div
                                key={`${db.name}.${t.name}`}
                                onClick={() => {
                                  setSelectedDb(db.name)
                                  setSelectedTable(t.name)
                                }}
                                onDoubleClick={() => void openTableData(db.name, t.name, 1)}
                                onContextMenu={(e) => {
                                  e.preventDefault()
                                  setSelectedDb(db.name)
                                  setSelectedTable(t.name)
                                  setContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    dbName: db.name,
                                    tableName: t.name
                                  })
                                }}
                                className={`flex items-center gap-1.5 px-2 py-1 rounded text-xs cursor-pointer select-none ${
                                  active
                                    ? 'bg-accent-600/20 text-white border border-accent-500/30'
                                    : 'text-slate-300 hover:bg-surface-800 hover:text-white'
                                }`}
                                title="双击直接查看数据 · 右键编辑/预览结构"
                              >
                                {t.type === 'keyspace' ? (
                                  <KeyRound className="w-3 h-3 text-amber-400 shrink-0" />
                                ) : (
                                  <Table2 className="w-3 h-3 text-blue-400 shrink-0" />
                                )}
                                <span className="truncate font-mono text-[11px]">{t.name}</span>
                              </div>
                            )
                          })
                        )}
                      </div>
                    )}
                  </div>
                )
              })
            )}
          </div>
          <div className="px-2.5 py-1.5 border-t border-surface-800 text-[10px] text-slate-500">
            点击库展开表 · 双击表看数据 · 右键设计表
          </div>
        </div>

        {/* 右侧内容区 */}
        <div className="flex-1 flex flex-col min-w-0">
          {error && (
            <div className="px-3 py-2 bg-red-500/10 border-b border-red-500/30 text-xs text-red-300 font-mono shrink-0">
              {error}
            </div>
          )}

          {viewMode === 'data' && (
            <>
              <div className="h-9 px-3 bg-surface-900/40 border-b border-surface-800 flex items-center justify-between text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <Table2 className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span className="font-mono text-slate-200 truncate">
                    {selectedDb}.{selectedTable || '(未选表)'}
                  </span>
                  {canEditData && (
                    <span className="text-[10px] text-slate-500 hidden lg:inline">
                      · 双击单元格直接编辑
                    </span>
                  )}
                </div>
                {selectedTable && selectedDb && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    {pendingRowCount > 0 && (
                      <>
                        <button
                          disabled={savingEdits}
                          onClick={() => void handleSaveEdits()}
                          className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium flex items-center gap-1 disabled:opacity-50"
                        >
                          <Save className="w-3 h-3" />
                          <span>
                            {savingEdits ? '保存中...' : `保存修改 (${pendingRowCount} 行)`}
                          </span>
                        </button>
                        <button
                          onClick={() => {
                            setPendingEdits({})
                            setEditingCell(null)
                          }}
                          className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-300 flex items-center gap-1"
                        >
                          <RotateCcw className="w-3 h-3" />
                          放弃
                        </button>
                      </>
                    )}
                    {canEditData && selectedRows.size > 0 && (
                      <button
                        disabled={savingEdits}
                        onClick={() => void handleBatchDeleteRows()}
                        className="px-2.5 py-1 rounded bg-red-600/90 hover:bg-red-500 text-white text-[11px] font-medium flex items-center gap-1 disabled:opacity-50"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>批量删除 ({selectedRows.size})</span>
                      </button>
                    )}
                    {canEditData && (
                      <button
                        onClick={openInsertModal}
                        className="px-2 py-1 rounded bg-accent-600/90 hover:bg-accent-500 text-white text-[11px] flex items-center gap-1"
                      >
                        <Plus className="w-3 h-3" />
                        新增行
                      </button>
                    )}
                    {conn.engine === 'redis' ? (
                      <>
                        <button
                          onClick={() => {
                            setRedisDraft((prev) => ({ ...prev, key: selectedTable }))
                            setRedisAddOpen(true)
                          }}
                          className="px-2 py-1 rounded bg-accent-600/90 hover:bg-accent-500 text-white text-[11px] flex items-center gap-1"
                        >
                          <Plus className="w-3 h-3" />
                          写入数据
                        </button>
                        <button
                          onClick={() => void handleRedisDeleteKey(selectedTable)}
                          className="px-2 py-1 rounded bg-red-600/80 hover:bg-red-500 text-white text-[11px] flex items-center gap-1"
                        >
                          <Trash2 className="w-3 h-3" />
                          删除 Key
                        </button>
                      </>
                    ) : (
                      <button
                        onClick={() => void handleOpenStructure(selectedDb, selectedTable, true)}
                        className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
                      >
                        <Pencil className="w-3 h-3" />
                        设计表
                      </button>
                    )}
                    <button
                      onClick={() => void openTableData(selectedDb, selectedTable, page)}
                      className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      刷新数据
                    </button>
                  </div>
                )}
              </div>
              {renderResultTable()}
            </>
          )}

          {viewMode === 'structure' && (
            <div className="flex-1 flex flex-col min-h-0">
              <div className="h-9 px-3 bg-surface-900/40 border-b border-surface-800 flex items-center justify-between text-xs shrink-0">
                <span className="font-mono text-slate-200">
                  表结构：{selectedDb}.{selectedTable || '(请先选择表)'}
                </span>
                {selectedDb && selectedTable && (
                  <div className="flex items-center gap-1.5">
                    <button
                      onClick={() => void handleOpenStructure(selectedDb, selectedTable, true)}
                      className="px-2.5 py-1 rounded bg-accent-600 hover:bg-accent-500 text-white text-[11px] flex items-center gap-1"
                    >
                      <Pencil className="w-3 h-3" />
                      编辑字段 (ALTER)
                    </button>
                    <button
                      onClick={() => void openTableData(selectedDb, selectedTable, 1)}
                      className="px-2.5 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 text-[11px] flex items-center gap-1"
                    >
                      <Eye className="w-3 h-3" />
                      查看数据
                    </button>
                  </div>
                )}
              </div>
              <div className="flex-1 overflow-auto p-3 space-y-4">
                {tableColumns.length > 0 ? (
                  <>
                    <div className="border border-surface-800 rounded-lg overflow-hidden">
                      <table className="w-full text-left border-collapse font-mono text-xs">
                        <thead className="bg-surface-900 text-slate-400">
                          <tr>
                            <th className="px-3 py-2">字段名</th>
                            <th className="px-3 py-2">类型</th>
                            <th className="px-3 py-2">主键</th>
                            <th className="px-3 py-2">可空</th>
                            <th className="px-3 py-2">默认值</th>
                            <th className="px-3 py-2">附加</th>
                            <th className="px-3 py-2">注释</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tableColumns.map((col) => (
                            <tr key={col.name} className="border-t border-surface-800/80">
                              <td className="px-3 py-1.5 text-slate-100">{col.name}</td>
                              <td className="px-3 py-1.5 text-blue-300">{col.type}</td>
                              <td className="px-3 py-1.5 text-amber-400">
                                {col.isPrimaryKey ? 'PK' : ''}
                              </td>
                              <td className="px-3 py-1.5 text-slate-400">
                                {col.nullable ? 'YES' : 'NO'}
                              </td>
                              <td className="px-3 py-1.5 text-slate-400">
                                {col.defaultValue ?? 'NULL'}
                              </td>
                              <td className="px-3 py-1.5 text-slate-500">{col.extra || ''}</td>
                              <td className="px-3 py-1.5 text-slate-400 font-sans">
                                {col.comment || ''}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    {tableDdl && (
                      <div>
                        <div className="text-[11px] text-slate-400 mb-1 flex items-center gap-1">
                          <Code2 className="w-3.5 h-3.5" />
                          <span>建表 DDL</span>
                        </div>
                        <pre className="p-3 rounded-lg bg-surface-900 border border-surface-800 font-mono text-[11px] text-emerald-300 overflow-x-auto whitespace-pre-wrap">
                          {tableDdl}
                        </pre>
                      </div>
                    )}
                  </>
                ) : (
                  <div className="h-full flex items-center justify-center text-xs text-slate-500">
                    在左侧展开数据库并右键点击任意表选择「预览表结构」或「设计表」即可查看
                  </div>
                )}
              </div>
            </div>
          )}

          {viewMode === 'sql' && (
            <>
              {/* 多 SQL 查询页签栏 + 运行控制条 */}
              <div className="h-9 px-2 bg-surface-900/60 border-b border-surface-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-1 overflow-x-auto min-w-0">
                  {querySheets.map((sheet) => {
                    const isAct = sheet.id === activeSheet.id
                    return (
                      <div
                        key={sheet.id}
                        onClick={() => setActiveSheetId(sheet.id)}
                        className={`flex items-center gap-1.5 px-2.5 py-1 rounded text-xs cursor-pointer shrink-0 ${
                          isAct
                            ? 'bg-surface-800 text-white border border-surface-700'
                            : 'text-slate-400 hover:bg-surface-800/50 hover:text-slate-200'
                        }`}
                      >
                        <FileCode2 className="w-3 h-3 text-emerald-400" />
                        <span>{sheet.title}</span>
                        {querySheets.length > 1 && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation()
                              closeQuerySheet(sheet.id)
                            }}
                            className="p-0.5 rounded hover:bg-surface-700 text-slate-400 hover:text-white"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        )}
                      </div>
                    )
                  })}
                  <button
                    onClick={() => openNewQuerySheet()}
                    className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-white shrink-0"
                    title="新建 SQL 查询页签"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex items-center gap-2 shrink-0 text-xs">
                  {selectedDb && (
                    <span className="px-2 py-0.5 rounded bg-surface-800 text-[11px] text-amber-300 font-mono">
                      当前库: {selectedDb}
                    </span>
                  )}
                  <button
                    onClick={() => void runSqlText(selectedSqlText || activeSheet.sql)}
                    disabled={running || !(selectedSqlText || activeSheet.sql).trim()}
                    className="px-2.5 py-1 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium flex items-center gap-1 disabled:opacity-50"
                  >
                    <Play className="w-3 h-3" />
                    <span>
                      {running
                        ? '执行中...'
                        : selectedSqlText
                          ? '运行选中 (⌘/Ctrl+Enter)'
                          : '运行 SQL (⌘/Ctrl+Enter)'}
                    </span>
                  </button>
                </div>
              </div>

              {/* CodeMirror 6 专业 SQL 编辑器（语法高亮 + 关键字/表名/字段自动补全） */}
              <div className="h-56 border-b border-surface-800 shrink-0">
                <SqlEditor
                  value={activeSheet.sql}
                  onChange={updateActiveSheetSql}
                  onRun={(sqlToRun) => void runSqlText(sqlToRun)}
                  onSelectionTextChange={setSelectedSqlText}
                  engine={conn.engine}
                  defaultSchema={selectedDb || undefined}
                  schema={sqlSchema}
                  placeholder={
                    conn.engine === 'redis'
                      ? '输入 Redis 命令，例如: KEYS * 或 GET user:1001（⌘/Ctrl + Enter 运行）'
                      : '输入 SQL 语句（自动高亮关键字并提示当前库表名/字段，支持选中部分执行，⌘/Ctrl + Enter 运行）...'
                  }
                />
              </div>
              {renderResultTable()}
            </>
          )}
        </div>
      </div>

      {/* 表右键菜单 */}
      {contextMenu && (
        <div
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-50 w-48 py-1 rounded-lg bg-surface-900 border border-surface-700 shadow-2xl text-xs text-slate-200"
          onClick={(e) => e.stopPropagation()}
        >
          <button
            onClick={() => {
              const { dbName, tableName } = contextMenu
              setContextMenu(null)
              void openTableData(dbName, tableName, 1)
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-surface-800 flex items-center gap-2"
          >
            <Eye className="w-3.5 h-3.5 text-emerald-400" />
            <span>查看数据 (双击)</span>
          </button>

          {conn.engine !== 'redis' && (
            <>
              <button
                onClick={() => {
                  const { dbName, tableName } = contextMenu
                  setContextMenu(null)
                  void handleOpenStructure(dbName, tableName, false)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-surface-800 flex items-center gap-2"
              >
                <Table2 className="w-3.5 h-3.5 text-blue-400" />
                <span>预览表结构</span>
              </button>
              <button
                onClick={() => {
                  const { dbName, tableName } = contextMenu
                  setContextMenu(null)
                  void handleOpenStructure(dbName, tableName, true)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-surface-800 flex items-center gap-2"
              >
                <Pencil className="w-3.5 h-3.5 text-amber-400" />
                <span>设计表 / 编辑字段</span>
              </button>
              <button
                onClick={() => {
                  const { dbName, tableName } = contextMenu
                  setContextMenu(null)
                  void handlePreviewDdl(dbName, tableName)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-surface-800 flex items-center gap-2"
              >
                <Code2 className="w-3.5 h-3.5 text-purple-400" />
                <span>查看建表 DDL</span>
              </button>
            </>
          )}

          <button
            onClick={() => {
              const { dbName, tableName } = contextMenu
              const sql =
                conn.engine === 'redis'
                  ? `TYPE "${tableName}"`
                  : buildSelectSql(conn.engine, dbName, tableName)
              openNewQuerySheet(dbName, sql)
              setContextMenu(null)
            }}
            className="w-full px-3 py-1.5 text-left hover:bg-surface-800 flex items-center gap-2"
          >
            <TerminalSquare className="w-3.5 h-3.5 text-slate-400" />
            <span>{conn.engine === 'redis' ? '在命令控制台打开' : '在新查询中打开 SQL'}</span>
          </button>

          {conn.engine === 'redis' && (
            <>
              <div className="my-1 border-t border-surface-800" />
              <button
                onClick={() => {
                  const { tableName } = contextMenu
                  setContextMenu(null)
                  void handleRedisDeleteKey(tableName)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-red-500/20 text-red-400 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除 Key (DEL)</span>
              </button>
            </>
          )}

          {conn.engine !== 'redis' && (
            <>
              <div className="my-1 border-t border-surface-800" />
              <button
                onClick={() => {
                  const { dbName, tableName } = contextMenu
                  setContextMenu(null)
                  void handleDangerAction('truncate', dbName, tableName)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-amber-500/15 text-amber-300 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>清空表 (TRUNCATE)</span>
              </button>
              <button
                onClick={() => {
                  const { dbName, tableName } = contextMenu
                  setContextMenu(null)
                  void handleDangerAction('drop', dbName, tableName)
                }}
                className="w-full px-3 py-1.5 text-left hover:bg-red-500/20 text-red-400 flex items-center gap-2"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>删除表 (DROP)</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* 弹窗集合 */}
      {createDbOpen && (
        <CreateDatabaseModal
          connectionId={conn.id}
          engine={conn.engine}
          onClose={() => setCreateDbOpen(false)}
          onCreated={(newDb) => void loadSchema(newDb)}
        />
      )}

      {createTableDb && (
        <CreateTableModal
          connectionId={conn.id}
          engine={conn.engine}
          database={createTableDb}
          onClose={() => setCreateTableDb(null)}
          onCreated={(tbl) => {
            const db = createTableDb
            setCreateTableDb(null)
            void loadSchema(db).then(() => openTableData(db, tbl, 1))
          }}
        />
      )}

      {designModalOpen && selectedDb && selectedTable && (
        <DesignTableModal
          connectionId={conn.id}
          engine={conn.engine}
          database={selectedDb}
          table={selectedTable}
          columns={tableColumns}
          ddl={tableDdl}
          onClose={() => setDesignModalOpen(false)}
          onChanged={() => void loadTableMetadata(selectedDb, selectedTable)}
        />
      )}

      {redisAddOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleRedisAddKey(e)}
            className="w-full max-w-md bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden text-xs"
          >
            <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">
                Redis 新增 / 写入数据
              </span>
              <button
                type="button"
                onClick={() => setRedisAddOpen(false)}
                className="p-1 rounded hover:bg-surface-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 space-y-3">
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-slate-300 mb-1">数据类型</label>
                  <select
                    value={redisDraft.type}
                    onChange={(e) =>
                      setRedisDraft((prev) => ({
                        ...prev,
                        type: e.target.value as typeof prev.type
                      }))
                    }
                    className="w-full bg-surface-950 border border-surface-700 rounded px-2 py-1.5 text-slate-100"
                  >
                    <option value="string">String (SET)</option>
                    <option value="hash">Hash (HSET)</option>
                    <option value="list">List (RPUSH)</option>
                    <option value="set">Set (SADD)</option>
                    <option value="zset">ZSet (ZADD)</option>
                    <option value="stream">Stream (XADD)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-slate-300 mb-1">过期时间 TTL (秒，可选)</label>
                  <input
                    type="number"
                    min={1}
                    value={redisDraft.ttl}
                    onChange={(e) => setRedisDraft((prev) => ({ ...prev, ttl: e.target.value }))}
                    placeholder="留空永不过期"
                    className="w-full bg-surface-950 border border-surface-700 rounded px-2 py-1.5 font-mono text-slate-100"
                  />
                </div>
              </div>

              <div>
                <label className="block text-slate-300 mb-1">Key 名称 *</label>
                <input
                  required
                  value={redisDraft.key}
                  onChange={(e) => setRedisDraft((prev) => ({ ...prev, key: e.target.value }))}
                  placeholder="例如：user:1001"
                  className="w-full bg-surface-950 border border-surface-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
                />
              </div>

              {(redisDraft.type === 'hash' || redisDraft.type === 'stream') && (
                <div>
                  <label className="block text-slate-300 mb-1">Field 字段名 *</label>
                  <input
                    required
                    value={redisDraft.field}
                    onChange={(e) => setRedisDraft((prev) => ({ ...prev, field: e.target.value }))}
                    placeholder={redisDraft.type === 'stream' ? '例如：payload' : '例如：name'}
                    className="w-full bg-surface-950 border border-surface-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
              )}

              {redisDraft.type === 'zset' && (
                <div>
                  <label className="block text-slate-300 mb-1">Score 分值</label>
                  <input
                    type="number"
                    step="any"
                    value={redisDraft.score}
                    onChange={(e) => setRedisDraft((prev) => ({ ...prev, score: e.target.value }))}
                    className="w-full bg-surface-950 border border-surface-700 rounded px-2.5 py-1.5 font-mono text-slate-100"
                  />
                </div>
              )}

              <div>
                <label className="block text-slate-300 mb-1">Value 值 *</label>
                <textarea
                  required
                  rows={3}
                  value={redisDraft.value}
                  onChange={(e) => setRedisDraft((prev) => ({ ...prev, value: e.target.value }))}
                  placeholder="输入要写入的值（支持 JSON 文本）"
                  className="w-full bg-surface-950 border border-surface-700 rounded px-2.5 py-1.5 font-mono text-slate-100 resize-none"
                />
              </div>
            </div>
            <div className="px-4 py-3 border-t border-surface-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRedisAddOpen(false)}
                className="px-3 py-1.5 rounded bg-surface-800 text-slate-300"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingEdits || !redisDraft.key.trim()}
                className="px-4 py-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
              >
                {savingEdits ? '写入中...' : '确认写入'}
              </button>
            </div>
          </form>
        </div>
      )}

      {insertModalOpen && selectedDb && selectedTable && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form
            onSubmit={(e) => void handleInsertRow(e)}
            className="w-full max-w-lg bg-surface-900 border border-surface-700 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh] text-xs"
          >
            <div className="px-4 py-3 border-b border-surface-800 flex items-center justify-between">
              <span className="text-sm font-semibold text-slate-100">
                新增记录：{selectedDb}.{selectedTable}
              </span>
              <button
                type="button"
                onClick={() => setInsertModalOpen(false)}
                className="p-1 rounded hover:bg-surface-800 text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto space-y-2.5">
              <div className="text-[11px] text-slate-400">
                留空字段将不写入 INSERT 语句（使用数据库默认值或自增）。
              </div>
              {Object.entries(insertDraft).map(([col, item]) => {
                const meta = tableColumns.find((c) => c.name === col)
                return (
                  <div key={col} className="grid grid-cols-12 items-center gap-2">
                    <div className="col-span-4 truncate font-mono text-slate-200" title={col}>
                      {col}
                      {meta?.isPrimaryKey && (
                        <span className="ml-1 text-[10px] text-amber-400">PK</span>
                      )}
                    </div>
                    <input
                      disabled={item.isNull}
                      value={item.value}
                      onChange={(e) =>
                        setInsertDraft((prev) => ({
                          ...prev,
                          [col]: { ...prev[col], value: e.target.value }
                        }))
                      }
                      placeholder={meta ? meta.type : '值'}
                      className="col-span-6 bg-surface-950 border border-surface-700 rounded px-2 py-1 font-mono text-slate-100 disabled:opacity-40 focus:outline-none focus:border-accent-500"
                    />
                    <label className="col-span-2 flex items-center gap-1 text-[11px] text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={item.isNull}
                        onChange={(e) =>
                          setInsertDraft((prev) => ({
                            ...prev,
                            [col]: { ...prev[col], isNull: e.target.checked }
                          }))
                        }
                      />
                      NULL
                    </label>
                  </div>
                )
              })}
            </div>
            <div className="px-4 py-3 border-t border-surface-800 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setInsertModalOpen(false)}
                className="px-3 py-1.5 rounded bg-surface-800 text-slate-300"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={savingEdits}
                className="px-4 py-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white font-medium disabled:opacity-50"
              >
                {savingEdits ? '写入中...' : '确认插入'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  )
}
