import type { DbColumnInfo, DbEngine } from '@shared/types'

export function quoteIdentifier(engine: DbEngine, name: string): string {
  if (engine === 'mysql') return `\`${name.replace(/`/g, '``')}\``
  if (engine === 'mssql') return `[${name.replace(/\]/g, ']]')}]`
  return `"${name.replace(/"/g, '""')}"`
}

export function formatTableRef(engine: DbEngine, database: string, table: string): string {
  if (engine === 'sqlite' || !database) return quoteIdentifier(engine, table)
  return `${quoteIdentifier(engine, database)}.${quoteIdentifier(engine, table)}`
}

export function formatSqlLiteral(val: unknown): string {
  if (val === null || val === undefined) return 'NULL'
  if (typeof val === 'number' && Number.isFinite(val)) return String(val)
  if (typeof val === 'boolean') return val ? '1' : '0'
  if (val instanceof Date) {
    const pad = (n: number) => String(n).padStart(2, '0')
    const local = `${val.getFullYear()}-${pad(val.getMonth() + 1)}-${pad(val.getDate())} ${pad(val.getHours())}:${pad(val.getMinutes())}:${pad(val.getSeconds())}`
    return `'${local}'`
  }
  const str = typeof val === 'object' ? JSON.stringify(val) : String(val)
  return `'${str.replace(/\\/g, '\\\\').replace(/'/g, "''")}'`
}

export function buildWhereClause(
  engine: DbEngine,
  row: Record<string, unknown>,
  columns: DbColumnInfo[]
): string {
  const pkCols = columns.filter((c) => c.isPrimaryKey).map((c) => c.name)
  const keys = pkCols.length > 0 ? pkCols : Object.keys(row)

  const parts = keys.map((k) => {
    const qk = quoteIdentifier(engine, k)
    const v = row[k]
    if (v === null || v === undefined) return `${qk} IS NULL`
    return `${qk} = ${formatSqlLiteral(v)}`
  })

  return parts.join(' AND ')
}

export function buildUpdateRowSql(
  engine: DbEngine,
  database: string,
  table: string,
  originalRow: Record<string, unknown>,
  changes: Record<string, unknown>,
  columns: DbColumnInfo[]
): string {
  const target = formatTableRef(engine, database, table)
  const setParts = Object.entries(changes).map(
    ([col, val]) => `${quoteIdentifier(engine, col)} = ${formatSqlLiteral(val)}`
  )
  const where = buildWhereClause(engine, originalRow, columns)
  const limitSuffix = engine === 'mysql' ? ' LIMIT 1' : ''
  return `UPDATE ${target} SET ${setParts.join(', ')} WHERE ${where}${limitSuffix};`
}

export function buildDeleteRowSql(
  engine: DbEngine,
  database: string,
  table: string,
  originalRow: Record<string, unknown>,
  columns: DbColumnInfo[]
): string {
  const target = formatTableRef(engine, database, table)
  const where = buildWhereClause(engine, originalRow, columns)
  const limitSuffix = engine === 'mysql' ? ' LIMIT 1' : ''
  return `DELETE FROM ${target} WHERE ${where}${limitSuffix};`
}

export function buildInsertRowSql(
  engine: DbEngine,
  database: string,
  table: string,
  values: Record<string, unknown>
): string {
  const target = formatTableRef(engine, database, table)
  const entries = Object.entries(values)
  const cols = entries.map(([k]) => quoteIdentifier(engine, k)).join(', ')
  const vals = entries.map(([, v]) => formatSqlLiteral(v)).join(', ')
  return `INSERT INTO ${target} (${cols}) VALUES (${vals});`
}
