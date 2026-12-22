import { existsSync, readFileSync, writeFileSync } from 'fs'
import mysql from 'mysql2/promise'
import { Client as PgClient } from 'pg'
import Redis from 'ioredis'
import mssql from 'mssql'
import oracledb from 'oracledb'
import initSqlJs from 'sql.js'
import { resolveHostSshConfig } from '@shared/inheritance'
import type {
  DbColumnInfo,
  DbConnectionItem,
  DbQueryResult,
  DbSchemaTree,
  WorkspaceData
} from '@shared/types'
import { DB_DEFAULT_PORTS } from '@shared/types'
import type { LocalTunnelHandle, SshManager } from './sshManager'

interface DbRuntimeHandle {
  connectionId: string
  engine: DbConnectionItem['engine']
  tunnel?: LocalTunnelHandle
  execute: (sql: string) => Promise<DbQueryResult>
  getSchema: () => Promise<DbSchemaTree>
  getTableColumns?: (database: string, table: string) => Promise<DbColumnInfo[]>
  getTableDdl?: (database: string, table: string) => Promise<string>
  close: () => Promise<void>
}

let sqlJsPromise: ReturnType<typeof initSqlJs> | null = null

function getSqlJs() {
  if (!sqlJsPromise) {
    sqlJsPromise = initSqlJs()
  }
  return sqlJsPromise
}

/**
 * 简易解析 Redis 命令行输入（支持双引号/单引号参数）
 */
function parseCommandTokens(input: string): string[] {
  const tokens: string[] = []
  let current = ''
  let quote: '"' | "'" | null = null
  for (let i = 0; i < input.length; i++) {
    const ch = input[i]
    if (quote) {
      if (ch === quote) {
        quote = null
      } else {
        current += ch
      }
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current)
        current = ''
      }
    } else {
      current += ch
    }
  }
  if (current) tokens.push(current)
  return tokens
}

export class DbManager {
  private handles = new Map<string, DbRuntimeHandle>()

  constructor(private sshManager: SshManager) {}

  private async resolveEndpoint(
    conn: DbConnectionItem,
    workspace: WorkspaceData
  ): Promise<{ host: string; port: number; tunnel?: LocalTunnelHandle }> {
    const targetPort = conn.port || DB_DEFAULT_PORTS[conn.engine]
    if (!conn.useGroupSshTunnel || conn.engine === 'sqlite') {
      return { host: conn.host, port: targetPort }
    }

    // 优先级 1：显式指定隧道主机
    if (conn.tunnelHostId) {
      const tunnel = await this.sshManager.createLocalTunnel(
        conn.host,
        targetPort,
        { hostId: conn.tunnelHostId },
        workspace
      )
      return { host: tunnel.localHost, port: tunnel.localPort, tunnel }
    }

    // 优先级 2：复用所属组的 SSH 配置继承链（jumpHostId 或 组 SSH 模板 + tunnelHostAddress）
    const groupResolved = resolveHostSshConfig(
      {
        host: conn.tunnelHostAddress || '',
        groupId: conn.groupId,
        sshOverrides: {}
      },
      workspace.groups,
      workspace.credentials
    )

    if (groupResolved.jumpHostId) {
      const tunnel = await this.sshManager.createLocalTunnel(
        conn.host,
        targetPort,
        { hostId: groupResolved.jumpHostId },
        workspace
      )
      return { host: tunnel.localHost, port: tunnel.localPort, tunnel }
    }

    if (groupResolved.host) {
      const tunnel = await this.sshManager.createLocalTunnel(
        conn.host,
        targetPort,
        { resolved: groupResolved },
        workspace
      )
      return { host: tunnel.localHost, port: tunnel.localPort, tunnel }
    }

    // 优先级 3：查找同组内第一台 SSH 主机作为隧道入口
    const sameGroupHost = workspace.hosts.find((h) => h.groupId && h.groupId === conn.groupId)
    if (sameGroupHost) {
      const tunnel = await this.sshManager.createLocalTunnel(
        conn.host,
        targetPort,
        { hostId: sameGroupHost.id },
        workspace
      )
      return { host: tunnel.localHost, port: tunnel.localPort, tunnel }
    }

    throw new Error(
      '已勾选「复用组 SSH 隧道」，但当前组未配置跳板机（JumpHost）且未指定隧道主机地址。请在组设置中指定 JumpHost，或在本连接中填写隧道入口。'
    )
  }

  async connect(connectionId: string, workspace: WorkspaceData): Promise<{ ok: boolean; message: string }> {
    await this.disconnect(connectionId)

    const conn = workspace.databases.find((d) => d.id === connectionId)
    if (!conn) {
      throw new Error(`未找到数据库连接: ${connectionId}`)
    }

    const endpoint = await this.resolveEndpoint(conn, workspace)

    try {
      let handle: DbRuntimeHandle
      switch (conn.engine) {
        case 'mysql':
          handle = await this.createMysqlHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        case 'postgres':
          handle = await this.createPostgresHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        case 'redis':
          handle = await this.createRedisHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        case 'sqlite':
          handle = await this.createSqliteHandle(conn)
          break
        case 'oracle':
          handle = await this.createOracleHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        case 'mssql':
          handle = await this.createMssqlHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        case 'dm':
          handle = await this.createDmHandle(conn, endpoint.host, endpoint.port, endpoint.tunnel)
          break
        default:
          throw new Error(`暂不支持的数据库引擎: ${conn.engine}`)
      }

      this.handles.set(connectionId, handle)
      return {
        ok: true,
        message: endpoint.tunnel
          ? `已通过组 SSH 隧道 (127.0.0.1:${endpoint.port}) 连接到 ${conn.name}`
          : `已连接到 ${conn.name}`
      }
    } catch (err) {
      if (endpoint.tunnel) {
        await endpoint.tunnel.close()
      }
      throw err
    }
  }

  async disconnect(connectionId: string): Promise<void> {
    const existing = this.handles.get(connectionId)
    if (!existing) return
    this.handles.delete(connectionId)
    try {
      await existing.close()
    } finally {
      if (existing.tunnel) {
        await existing.tunnel.close()
      }
    }
  }

  async execute(connectionId: string, sql: string, workspace: WorkspaceData): Promise<DbQueryResult> {
    if (!this.handles.has(connectionId)) {
      await this.connect(connectionId, workspace)
    }
    const handle = this.handles.get(connectionId)!
    return handle.execute(sql)
  }

  async getSchema(connectionId: string, workspace: WorkspaceData): Promise<DbSchemaTree> {
    if (!this.handles.has(connectionId)) {
      await this.connect(connectionId, workspace)
    }
    const handle = this.handles.get(connectionId)!
    return handle.getSchema()
  }

  async getTableColumns(
    connectionId: string,
    database: string,
    table: string,
    workspace: WorkspaceData
  ): Promise<DbColumnInfo[]> {
    if (!this.handles.has(connectionId)) {
      await this.connect(connectionId, workspace)
    }
    const handle = this.handles.get(connectionId)!
    if (!handle.getTableColumns) return []
    return handle.getTableColumns(database, table)
  }

  async getTableDdl(
    connectionId: string,
    database: string,
    table: string,
    workspace: WorkspaceData
  ): Promise<string> {
    if (!this.handles.has(connectionId)) {
      await this.connect(connectionId, workspace)
    }
    const handle = this.handles.get(connectionId)!
    if (!handle.getTableDdl) {
      return '-- 当前数据库引擎暂不支持自动导出 DDL'
    }
    return handle.getTableDdl(database, table)
  }

  async testConnection(
    connectionId: string,
    workspace: WorkspaceData
  ): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now()
    try {
      const res = await this.connect(connectionId, workspace)
      await this.disconnect(connectionId)
      return { ok: true, latencyMs: Date.now() - start, message: res.message }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }

  private async createMysqlHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    const client = await mysql.createConnection({
      host,
      port,
      user: conn.username || 'root',
      password: conn.password || '',
      database: conn.database || undefined,
      ssl: conn.ssl ? { rejectUnauthorized: false } : undefined,
      multipleStatements: true,
      dateStrings: true,
      supportBigNumbers: true,
      bigNumberStrings: true
    })

    return {
      connectionId: conn.id,
      engine: 'mysql',
      tunnel,
      execute: async (sql: string) => {
        const start = Date.now()
        const [rows, fields] = await client.query(sql)
        const elapsed = Date.now() - start
        if (Array.isArray(rows)) {
          const recordRows = rows as Record<string, unknown>[]
          const columns =
            Array.isArray(fields) && fields.length > 0
              ? fields.map((f) => f.name)
              : recordRows[0]
                ? Object.keys(recordRows[0])
                : []
          return {
            columns,
            rows: recordRows,
            executionTimeMs: elapsed,
            message: `返回 ${recordRows.length} 行`
          }
        }
        const okPacket = rows as mysql.ResultSetHeader
        return {
          columns: ['affectedRows', 'insertId', 'info'],
          rows: [
            {
              affectedRows: okPacket.affectedRows,
              insertId: okPacket.insertId,
              info: okPacket.info || 'OK'
            }
          ],
          affectedRows: okPacket.affectedRows,
          executionTimeMs: elapsed,
          message: `影响 ${okPacket.affectedRows} 行`
        }
      },
      getSchema: async () => {
        const systemDbs = new Set(['information_schema', 'mysql', 'performance_schema', 'sys'])
        const map = new Map<string, Array<{ name: string; type: 'table' | 'view' }>>()

        if (conn.database) {
          map.set(conn.database, [])
        } else {
          const [dbRows] = await client.query('SHOW DATABASES')
          for (const r of dbRows as Array<{ Database: string }>) {
            if (!systemDbs.has(r.Database)) {
              map.set(r.Database, [])
            }
          }
        }

        const dbFilter = conn.database
          ? `WHERE TABLE_SCHEMA = ${mysql.escape(conn.database)}`
          : `WHERE TABLE_SCHEMA NOT IN ('information_schema', 'mysql', 'performance_schema', 'sys')`
        const [rows] = await client.query(
          `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE FROM information_schema.TABLES ${dbFilter} ORDER BY TABLE_SCHEMA, TABLE_NAME LIMIT 2000`
        )
        for (const r of rows as Array<{ TABLE_SCHEMA: string; TABLE_NAME: string; TABLE_TYPE: string }>) {
          const list = map.get(r.TABLE_SCHEMA) || []
          list.push({
            name: r.TABLE_NAME,
            type: r.TABLE_TYPE?.includes('VIEW') ? 'view' : 'table'
          })
          map.set(r.TABLE_SCHEMA, list)
        }
        return {
          databases: Array.from(map.entries()).map(([name, tables]) => ({ name, tables }))
        }
      },
      getTableColumns: async (database: string, table: string) => {
        const [rows] = await client.query(
          `SELECT COLUMN_NAME AS col_name,
                  COLUMN_TYPE AS col_type,
                  IS_NULLABLE AS is_nullable,
                  COLUMN_KEY AS col_key,
                  COLUMN_DEFAULT AS col_default,
                  EXTRA AS col_extra,
                  COLUMN_COMMENT AS col_comment
           FROM information_schema.COLUMNS
           WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?
           ORDER BY ORDINAL_POSITION`,
          [database, table]
        )
        return (rows as Array<Record<string, unknown>>).map((r) => ({
          name: String(r.col_name ?? r.COLUMN_NAME ?? ''),
          type: String(r.col_type ?? r.COLUMN_TYPE ?? ''),
          nullable: String(r.is_nullable ?? r.IS_NULLABLE ?? 'YES') === 'YES',
          isPrimaryKey: String(r.col_key ?? r.COLUMN_KEY ?? '') === 'PRI',
          defaultValue:
            r.col_default !== undefined
              ? (r.col_default as string | null)
              : ((r.COLUMN_DEFAULT as string | null) ?? null),
          extra: String(r.col_extra ?? r.EXTRA ?? ''),
          comment: String(r.col_comment ?? r.COLUMN_COMMENT ?? '')
        }))
      },
      getTableDdl: async (database: string, table: string) => {
        const safeDb = database.replace(/`/g, '``')
        const safeTbl = table.replace(/`/g, '``')
        const [rows] = await client.query(`SHOW CREATE TABLE \`${safeDb}\`.\`${safeTbl}\``)
        const first = (rows as Array<Record<string, unknown>>)[0]
        if (!first) return ''
        return String(first['Create Table'] || first['Create View'] || '')
      },
      close: async () => {
        await client.end()
      }
    }
  }

  private async createPostgresHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    const client = new PgClient({
      host,
      port,
      user: conn.username || 'postgres',
      password: conn.password || '',
      database: conn.database || 'postgres',
      ssl: conn.ssl ? { rejectUnauthorized: false } : false
    })
    await client.connect()

    return {
      connectionId: conn.id,
      engine: 'postgres',
      tunnel,
      execute: async (sql: string) => {
        const start = Date.now()
        const result = await client.query(sql)
        const elapsed = Date.now() - start
        const columns = result.fields.map((f) => f.name)
        return {
          columns,
          rows: result.rows as Record<string, unknown>[],
          affectedRows: result.rowCount ?? undefined,
          executionTimeMs: elapsed,
          message: `返回 ${result.rows.length} 行`
        }
      },
      getSchema: async () => {
        const schemaRes = await client.query(
          `SELECT schema_name FROM information_schema.schemata WHERE schema_name NOT IN ('pg_catalog', 'information_schema') AND schema_name NOT LIKE 'pg_%' ORDER BY schema_name`
        )
        const map = new Map<string, Array<{ name: string; type: 'table' | 'view' }>>()
        for (const s of schemaRes.rows as Array<{ schema_name: string }>) {
          map.set(s.schema_name, [])
        }
        const res = await client.query(
          `SELECT table_schema, table_name, table_type FROM information_schema.tables WHERE table_schema NOT IN ('pg_catalog', 'information_schema') ORDER BY table_schema, table_name LIMIT 2000`
        )
        for (const r of res.rows as Array<{ table_schema: string; table_name: string; table_type: string }>) {
          const list = map.get(r.table_schema) || []
          list.push({
            name: r.table_name,
            type: r.table_type?.includes('VIEW') ? 'view' : 'table'
          })
          map.set(r.table_schema, list)
        }
        return {
          databases: Array.from(map.entries()).map(([name, tables]) => ({ name, tables }))
        }
      },
      getTableColumns: async (schema: string, table: string) => {
        const res = await client.query(
          `SELECT c.column_name, c.data_type, c.is_nullable, c.column_default,
                  EXISTS (
                    SELECT 1 FROM information_schema.table_constraints tc
                    JOIN information_schema.key_column_usage kcu
                      ON tc.constraint_name = kcu.constraint_name AND tc.table_schema = kcu.table_schema
                    WHERE tc.constraint_type = 'PRIMARY KEY'
                      AND tc.table_schema = c.table_schema
                      AND tc.table_name = c.table_name
                      AND kcu.column_name = c.column_name
                  ) AS is_pk
           FROM information_schema.columns c
           WHERE c.table_schema = $1 AND c.table_name = $2
           ORDER BY c.ordinal_position`,
          [schema, table]
        )
        return (
          res.rows as Array<{
            column_name: string
            data_type: string
            is_nullable: string
            column_default: string | null
            is_pk: boolean
          }>
        ).map((r) => ({
          name: r.column_name,
          type: r.data_type,
          nullable: r.is_nullable === 'YES',
          isPrimaryKey: Boolean(r.is_pk),
          defaultValue: r.column_default
        }))
      },
      getTableDdl: async (schema: string, table: string) => {
        const cols = await client.query(
          `SELECT column_name, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2 ORDER BY ordinal_position`,
          [schema, table]
        )
        const lines = (
          cols.rows as Array<{
            column_name: string
            data_type: string
            is_nullable: string
            column_default: string | null
          }>
        ).map(
          (c) =>
            `  "${c.column_name}" ${c.data_type}${c.is_nullable === 'NO' ? ' NOT NULL' : ''}${c.column_default ? ` DEFAULT ${c.column_default}` : ''}`
        )
        return `CREATE TABLE "${schema}"."${table}" (\n${lines.join(',\n')}\n);`
      },
      close: async () => {
        await client.end()
      }
    }
  }

  private async createRedisHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    const client = new Redis({
      host,
      port,
      username: conn.username || undefined,
      password: conn.password || undefined,
      db: conn.redisDb ?? 0,
      lazyConnect: true,
      maxRetriesPerRequest: 1
    })
    await client.connect()

    return {
      connectionId: conn.id,
      engine: 'redis',
      tunnel,
      execute: async (commandText: string) => {
        const start = Date.now()
        const trimmed = commandText.trim()
        if (!trimmed) {
          return { columns: [], rows: [], executionTimeMs: 0, message: '空命令' }
        }

        // 内置智能查看指令：自动按 TYPE + TTL 识别 string / hash / list / set / zset / stream
        if (trimmed.startsWith('__STERM_INSPECT__ ')) {
          const key = trimmed.slice('__STERM_INSPECT__ '.length)
          const [keyType, ttl] = await Promise.all([client.type(key), client.ttl(key)])
          const ttlLabel = ttl === -1 ? '永不过期' : ttl === -2 ? '不存在' : `${ttl}s`

          if (keyType === 'none') {
            return {
              columns: ['info'],
              rows: [{ info: 'Key 不存在或已过期' }],
              executionTimeMs: Date.now() - start,
              message: 'Key 不存在'
            }
          }

          if (keyType === 'string') {
            const val = await client.get(key)
            return {
              columns: ['key', 'type', 'ttl', 'value'],
              rows: [{ key, type: 'string', ttl: ttlLabel, value: val ?? '(nil)' }],
              executionTimeMs: Date.now() - start,
              message: `String · TTL: ${ttlLabel}`
            }
          }

          if (keyType === 'hash') {
            const obj = await client.hgetall(key)
            const entries = Object.entries(obj)
            return {
              columns: ['field', 'value'],
              rows: entries.map(([field, value]) => ({ field, value })),
              executionTimeMs: Date.now() - start,
              message: `Hash · ${entries.length} 个字段 · TTL: ${ttlLabel}`
            }
          }

          if (keyType === 'list') {
            const [total, items] = await Promise.all([client.llen(key), client.lrange(key, 0, 199)])
            return {
              columns: ['index', 'value'],
              rows: items.map((value, index) => ({ index, value })),
              executionTimeMs: Date.now() - start,
              message: `List · 共 ${total} 项（展示前 ${items.length} 项）· TTL: ${ttlLabel}`
            }
          }

          if (keyType === 'set') {
            const members = await client.smembers(key)
            return {
              columns: ['index', 'member'],
              rows: members.slice(0, 200).map((member, index) => ({ index, member })),
              executionTimeMs: Date.now() - start,
              message: `Set · 共 ${members.length} 项 · TTL: ${ttlLabel}`
            }
          }

          if (keyType === 'zset') {
            const [total, raw] = await Promise.all([
              client.zcard(key),
              client.zrange(key, 0, 199, 'WITHSCORES')
            ])
            const rows: Array<{ rank: number; member: string; score: string }> = []
            for (let i = 0; i < raw.length; i += 2) {
              rows.push({ rank: i / 2, member: raw[i], score: raw[i + 1] })
            }
            return {
              columns: ['rank', 'member', 'score'],
              rows,
              executionTimeMs: Date.now() - start,
              message: `ZSet · 共 ${total} 项（展示前 ${rows.length} 项）· TTL: ${ttlLabel}`
            }
          }

          if (keyType === 'stream') {
            const [total, rawEntries] = await Promise.all([
              client.xlen(key),
              client.xrange(key, '-', '+', 'COUNT', 200)
            ])
            const rows = (rawEntries as Array<[string, string[]]>).map(([id, kv]) => {
              const payload: Record<string, string> = {}
              for (let i = 0; i < kv.length; i += 2) {
                payload[kv[i]] = kv[i + 1]
              }
              return { id, fields: JSON.stringify(payload) }
            })
            return {
              columns: ['id', 'fields'],
              rows,
              executionTimeMs: Date.now() - start,
              message: `Stream · 共 ${total} 条消息（展示前 ${rows.length} 条）· TTL: ${ttlLabel}`
            }
          }

          return {
            columns: ['key', 'type', 'ttl'],
            rows: [{ key, type: keyType, ttl: ttlLabel }],
            executionTimeMs: Date.now() - start,
            message: `类型: ${keyType} · TTL: ${ttlLabel}`
          }
        }

        const tokens = parseCommandTokens(trimmed)
        if (tokens.length === 0) {
          return { columns: [], rows: [], executionTimeMs: 0, message: '空命令' }
        }
        const [cmd, ...args] = tokens
        const result = await client.call(cmd, ...args)
        const elapsed = Date.now() - start

        if (Array.isArray(result)) {
          return {
            columns: ['index', 'value'],
            rows: result.map((v, i) => ({
              index: i,
              value: typeof v === 'object' ? JSON.stringify(v) : String(v ?? '(nil)')
            })),
            executionTimeMs: elapsed,
            message: `返回 ${result.length} 项`
          }
        }
        return {
          columns: ['result'],
          rows: [{ result: result === null ? '(nil)' : String(result) }],
          executionTimeMs: elapsed,
          message: '执行成功'
        }
      },
      getSchema: async () => {
        const keys = await client.keys('*')
        return {
          databases: [
            {
              name: `db${conn.redisDb ?? 0}`,
              tables: keys.slice(0, 200).map((k) => ({ name: k, type: 'keyspace' as const }))
            }
          ]
        }
      },
      close: async () => {
        await client.quit()
      }
    }
  }

  private async createSqliteHandle(conn: DbConnectionItem): Promise<DbRuntimeHandle> {
    if (!conn.filePath) {
      throw new Error('请填写 SQLite 数据库文件路径')
    }
    const SQL = await getSqlJs()
    const fileBuffer = existsSync(conn.filePath) ? readFileSync(conn.filePath) : undefined
    const db = new SQL.Database(fileBuffer)

    const persistIfNeeded = (sql: string) => {
      if (/^\s*(insert|update|delete|create|drop|alter|replace)/i.test(sql) && conn.filePath) {
        const data = db.export()
        writeFileSync(conn.filePath, Buffer.from(data))
      }
    }

    return {
      connectionId: conn.id,
      engine: 'sqlite',
      execute: async (sql: string) => {
        const start = Date.now()
        const results = db.exec(sql)
        persistIfNeeded(sql)
        const elapsed = Date.now() - start
        if (results.length === 0) {
          return {
            columns: ['status'],
            rows: [{ status: 'OK' }],
            executionTimeMs: elapsed,
            message: '执行完成（无返回结果集）'
          }
        }
        const first = results[0]
        const rows = first.values.map((vals: unknown[]) => {
          const obj: Record<string, unknown> = {}
          first.columns.forEach((col: string, i: number) => {
            obj[col] = vals[i]
          })
          return obj
        })
        return {
          columns: first.columns,
          rows,
          executionTimeMs: elapsed,
          message: `返回 ${rows.length} 行`
        }
      },
      getSchema: async () => {
        const results = db.exec(
          `SELECT name, type FROM sqlite_master WHERE type IN ('table', 'view') AND name NOT LIKE 'sqlite_%' ORDER BY name`
        )
        const tables: Array<{ name: string; type: 'table' | 'view' }> = []
        if (results[0]) {
          for (const row of results[0].values) {
            tables.push({
              name: String(row[0]),
              type: String(row[1]) === 'view' ? 'view' : 'table'
            })
          }
        }
        return {
          databases: [{ name: conn.database || 'main', tables }]
        }
      },
      getTableColumns: async (_dbName: string, table: string) => {
        const safeTbl = table.replace(/"/g, '""')
        const results = db.exec(`PRAGMA table_info("${safeTbl}")`)
        if (!results[0]) return []
        return results[0].values.map((row: unknown[]) => ({
          name: String(row[1]),
          type: String(row[2] || 'TEXT'),
          nullable: Number(row[3]) === 0,
          defaultValue: row[4] !== null && row[4] !== undefined ? String(row[4]) : null,
          isPrimaryKey: Number(row[5]) > 0
        }))
      },
      getTableDdl: async (_dbName: string, table: string) => {
        const safeTbl = table.replace(/'/g, "''")
        const results = db.exec(`SELECT sql FROM sqlite_master WHERE name = '${safeTbl}'`)
        return results[0]?.values?.[0]?.[0] ? String(results[0].values[0][0]) : ''
      },
      close: async () => {
        db.close()
      }
    }
  }

  private async createOracleHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    const connectString = `${host}:${port}/${conn.serviceName || conn.database || 'ORCL'}`
    const client = await oracledb.getConnection({
      user: conn.username || 'system',
      password: conn.password || '',
      connectString
    })

    return {
      connectionId: conn.id,
      engine: 'oracle',
      tunnel,
      execute: async (sql: string) => {
        const start = Date.now()
        const cleaned = sql.trim().replace(/;$/, '')
        const res = await client.execute(cleaned, [], {
          outFormat: oracledb.OUT_FORMAT_OBJECT,
          autoCommit: true
        })
        const elapsed = Date.now() - start
        const rows = (res.rows || []) as Record<string, unknown>[]
        const columns = (res.metaData || []).map((m: { name: string }) => m.name)
        return {
          columns,
          rows,
          affectedRows: res.rowsAffected,
          executionTimeMs: elapsed,
          message: rows.length > 0 ? `返回 ${rows.length} 行` : `影响 ${res.rowsAffected ?? 0} 行`
        }
      },
      getSchema: async () => {
        const res = await client.execute(
          `SELECT table_name FROM user_tables ORDER BY table_name`,
          [],
          { outFormat: oracledb.OUT_FORMAT_OBJECT }
        )
        const rows = (res.rows || []) as Array<{ TABLE_NAME: string }>
        return {
          databases: [
            {
              name: conn.serviceName || conn.database || 'USER_SCHEMA',
              tables: rows.map((r) => ({ name: r.TABLE_NAME, type: 'table' as const }))
            }
          ]
        }
      },
      close: async () => {
        await client.close()
      }
    }
  }

  private async createMssqlHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    const pool = await new mssql.ConnectionPool({
      server: host,
      port,
      user: conn.username || 'sa',
      password: conn.password || '',
      database: conn.database || 'master',
      options: {
        encrypt: Boolean(conn.ssl),
        trustServerCertificate: true
      }
    }).connect()

    return {
      connectionId: conn.id,
      engine: 'mssql',
      tunnel,
      execute: async (sql: string) => {
        const start = Date.now()
        const res = await pool.request().query(sql)
        const elapsed = Date.now() - start
        const rows = (res.recordset || []) as Record<string, unknown>[]
        const columns = rows[0] ? Object.keys(rows[0]) : []
        return {
          columns,
          rows,
          affectedRows: res.rowsAffected?.[0],
          executionTimeMs: elapsed,
          message: `返回 ${rows.length} 行`
        }
      },
      getSchema: async () => {
        const res = await pool
          .request()
          .query(
            `SELECT TABLE_SCHEMA, TABLE_NAME, TABLE_TYPE FROM INFORMATION_SCHEMA.TABLES ORDER BY TABLE_SCHEMA, TABLE_NAME`
          )
        const map = new Map<string, Array<{ name: string; type: 'table' | 'view' }>>()
        for (const r of res.recordset as Array<{
          TABLE_SCHEMA: string
          TABLE_NAME: string
          TABLE_TYPE: string
        }>) {
          const list = map.get(r.TABLE_SCHEMA) || []
          list.push({
            name: r.TABLE_NAME,
            type: r.TABLE_TYPE?.includes('VIEW') ? 'view' : 'table'
          })
          map.set(r.TABLE_SCHEMA, list)
        }
        return {
          databases: Array.from(map.entries()).map(([name, tables]) => ({ name, tables }))
        }
      },
      close: async () => {
        await pool.close()
      }
    }
  }

  private async createDmHandle(
    conn: DbConnectionItem,
    host: string,
    port: number,
    tunnel?: LocalTunnelHandle
  ): Promise<DbRuntimeHandle> {
    // 达梦 DM8 官方 Node 驱动 `dmdb` 为可选外挂依赖，运行时动态加载
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    let dmdb: any
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      dmdb = require('dmdb')
    } catch {
      throw new Error(
        '达梦 (DM8) 驱动 `dmdb` 尚未安装。请从达梦官方安装包获取 Node 驱动并在项目根目录执行 `pnpm add dmdb` 后即可直接使用（已支持组 SSH 隧道）。'
      )
    }

    const connectString = `dm://${encodeURIComponent(conn.username || 'SYSDBA')}:${encodeURIComponent(conn.password || '')}@${host}:${port}`
    const client = await dmdb.getConnection(connectString)

    return {
      connectionId: conn.id,
      engine: 'dm',
      tunnel,
      execute: async (sql: string) => {
        const start = Date.now()
        const res = await client.execute(sql, [], { outFormat: dmdb.OUT_FORMAT_OBJECT })
        const elapsed = Date.now() - start
        const rows = (res.rows || []) as Record<string, unknown>[]
        const columns = (res.metaData || []).map((m: { name: string }) => m.name)
        return {
          columns,
          rows,
          affectedRows: res.rowsAffected,
          executionTimeMs: elapsed,
          message: `返回 ${rows.length} 行`
        }
      },
      getSchema: async () => {
        const res = await client.execute(
          `SELECT TABLE_NAME FROM USER_TABLES ORDER BY TABLE_NAME`,
          [],
          { outFormat: dmdb.OUT_FORMAT_OBJECT }
        )
        const rows = (res.rows || []) as Array<{ TABLE_NAME: string }>
        return {
          databases: [
            {
              name: conn.database || 'SYSDBA',
              tables: rows.map((r) => ({ name: r.TABLE_NAME, type: 'table' as const }))
            }
          ]
        }
      },
      close: async () => {
        await client.close()
      }
    }
  }

  async disposeAll(): Promise<void> {
    for (const id of Array.from(this.handles.keys())) {
      await this.disconnect(id)
    }
  }
}
