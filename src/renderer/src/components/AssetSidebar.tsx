import React, { useMemo, useState } from 'react'
import {
  ChevronDown,
  ChevronRight,
  Database,
  Folder,
  FolderPlus,
  Layers,
  Pencil,
  Plus,
  Search,
  Server,
  Shield,
  Terminal,
  Trash2
} from 'lucide-react'
import { resolveHostSshConfig } from '@shared/inheritance'
import type { DbConnectionItem, GroupItem, SshHostItem } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

interface AssetSidebarProps {
  onCreateGroup: (parentId: string | null) => void
  onEditGroup: (group: GroupItem) => void
  onCreateHost: (groupId: string | null) => void
  onEditHost: (host: SshHostItem) => void
  onCreateDatabase: (groupId: string | null) => void
  onEditDatabase: (db: DbConnectionItem) => void
}

export const AssetSidebar: React.FC<AssetSidebarProps> = ({
  onCreateGroup,
  onEditGroup,
  onCreateHost,
  onEditHost,
  onCreateDatabase,
  onEditDatabase
}) => {
  const { workspace, openTerminalTab, openDatabaseTab, deleteGroup, deleteHost, deleteDatabase } =
    useAppStore()
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({})

  const query = search.trim().toLowerCase()

  const groupsByParent = useMemo(() => {
    const map = new Map<string | null, GroupItem[]>()
    for (const g of workspace.groups) {
      const key = g.parentId || null
      const list = map.get(key) || []
      list.push(g)
      map.set(key, list)
    }
    return map
  }, [workspace.groups])

  const hostsByGroup = useMemo(() => {
    const map = new Map<string | null, SshHostItem[]>()
    for (const h of workspace.hosts) {
      if (
        query &&
        !h.name.toLowerCase().includes(query) &&
        !h.host.toLowerCase().includes(query)
      ) {
        continue
      }
      const key = h.groupId || null
      const list = map.get(key) || []
      list.push(h)
      map.set(key, list)
    }
    return map
  }, [workspace.hosts, query])

  const dbsByGroup = useMemo(() => {
    const map = new Map<string | null, DbConnectionItem[]>()
    for (const d of workspace.databases) {
      if (
        query &&
        !d.name.toLowerCase().includes(query) &&
        !d.host.toLowerCase().includes(query) &&
        !d.engine.toLowerCase().includes(query)
      ) {
        continue
      }
      const key = d.groupId || null
      const list = map.get(key) || []
      list.push(d)
      map.set(key, list)
    }
    return map
  }, [workspace.databases, query])

  const toggleCollapse = (id: string) => {
    setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
  }

  const renderHostRow = (host: SshHostItem, depth: number) => {
    const resolved = resolveHostSshConfig(host, workspace.groups, workspace.credentials)
    const inheritedCount = Object.values(resolved.provenance).filter(
      (p) => p.source === 'group' || p.source === 'credential'
    ).length

    return (
      <div
        key={host.id}
        onDoubleClick={() => openTerminalTab(host)}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className="group flex items-center justify-between pr-2 py-1.5 rounded-md cursor-pointer hover:bg-surface-800/80 text-slate-200 transition-colors"
        title={`双击连接 SSH · ${resolved.username}@${host.host}:${resolved.port}`}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Terminal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <div className="min-w-0">
            <div className="text-xs font-medium truncate">{host.name}</div>
            <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
              <span>
                {resolved.username}@{host.host}:{resolved.port}
              </span>
              {inheritedCount > 0 && (
                <span className="px-1 rounded bg-blue-500/15 text-blue-300 text-[9px]">
                  继承
                </span>
              )}
            </div>
          </div>
        </div>
        <div className="hidden group-hover:flex items-center gap-1 shrink-0">
          <button
            onClick={(e) => {
              e.stopPropagation()
              openTerminalTab(host)
            }}
            className="p-1 rounded hover:bg-surface-700 text-emerald-400"
            title="连接终端"
          >
            <Server className="w-3 h-3" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              onEditHost(host)
            }}
            className="p-1 rounded hover:bg-surface-700 text-slate-300"
            title="编辑主机与继承覆盖"
          >
            <Pencil className="w-3 h-3" />
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation()
              if (confirm(`确定删除主机「${host.name}」吗？`)) {
                void deleteHost(host.id)
              }
            }}
            className="p-1 rounded hover:bg-red-500/20 text-red-400"
            title="删除"
          >
            <Trash2 className="w-3 h-3" />
          </button>
        </div>
      </div>
    )
  }

  const renderDbRow = (db: DbConnectionItem, depth: number) => (
    <div
      key={db.id}
      onDoubleClick={() => openDatabaseTab(db)}
      style={{ paddingLeft: `${depth * 14 + 10}px` }}
      className="group flex items-center justify-between pr-2 py-1.5 rounded-md cursor-pointer hover:bg-surface-800/80 text-slate-200 transition-colors"
      title={`双击打开数据库 · ${db.engine.toUpperCase()} ${db.host}:${db.port}`}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Database className="w-3.5 h-3.5 text-amber-400 shrink-0" />
        <div className="min-w-0">
          <div className="text-xs font-medium truncate">{db.name}</div>
          <div className="text-[10px] text-slate-400 truncate flex items-center gap-1">
            <span className="uppercase">{db.engine}</span>
            <span>·</span>
            <span>{db.engine === 'sqlite' ? db.filePath || '本地文件' : `${db.host}:${db.port}`}</span>
            {db.useGroupSshTunnel && (
              <span className="px-1 rounded bg-emerald-500/15 text-emerald-300 text-[9px]">
                组隧道
              </span>
            )}
          </div>
        </div>
      </div>
      <div className="hidden group-hover:flex items-center gap-1 shrink-0">
        <button
          onClick={(e) => {
            e.stopPropagation()
            onEditDatabase(db)
          }}
          className="p-1 rounded hover:bg-surface-700 text-slate-300"
          title="编辑数据库连接"
        >
          <Pencil className="w-3 h-3" />
        </button>
        <button
          onClick={(e) => {
            e.stopPropagation()
            if (confirm(`确定删除数据库连接「${db.name}」吗？`)) {
              void deleteDatabase(db.id)
            }
          }}
          className="p-1 rounded hover:bg-red-500/20 text-red-400"
          title="删除"
        >
          <Trash2 className="w-3 h-3" />
        </button>
      </div>
    </div>
  )

  const renderGroupNode = (group: GroupItem, depth: number) => {
    const isCollapsed = collapsed[group.id]
    const childGroups = groupsByParent.get(group.id) || []
    const childHosts = hostsByGroup.get(group.id) || []
    const childDbs = dbsByGroup.get(group.id) || []
    const sshTemplateBadge = [
      group.sshDefaults.username,
      group.sshDefaults.port ? `:${group.sshDefaults.port}` : null,
      group.sshDefaults.jumpHostId ? 'Jump' : null,
      group.sshDefaults.credentialId ? 'Key' : null
    ]
      .filter(Boolean)
      .join(' ')

    return (
      <div key={group.id}>
        <div
          style={{ paddingLeft: `${depth * 14 + 6}px` }}
          className="group flex items-center justify-between pr-2 py-1.5 rounded-md hover:bg-surface-800/70 cursor-pointer select-none"
          onClick={() => toggleCollapse(group.id)}
        >
          <div className="flex items-center gap-1.5 min-w-0">
            {isCollapsed ? (
              <ChevronRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            )}
            <Folder
              className="w-3.5 h-3.5 shrink-0"
              style={{ color: group.color || '#3b82f6' }}
            />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-100 truncate">{group.name}</div>
              {sshTemplateBadge && (
                <div className="text-[10px] text-blue-300/80 truncate flex items-center gap-1">
                  <Shield className="w-2.5 h-2.5 shrink-0" />
                  <span>{sshTemplateBadge}</span>
                </div>
              )}
            </div>
          </div>

          <div
            className="hidden group-hover:flex items-center gap-0.5 shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              onClick={() => onCreateHost(group.id)}
              className="p-1 rounded hover:bg-surface-700 text-emerald-400"
              title="在此组下新建 SSH 主机（自动复用组 SSH 配置）"
            >
              <Terminal className="w-3 h-3" />
            </button>
            <button
              onClick={() => onCreateDatabase(group.id)}
              className="p-1 rounded hover:bg-surface-700 text-amber-400"
              title="在此组下新建数据库（可复用组 SSH 隧道）"
            >
              <Database className="w-3 h-3" />
            </button>
            <button
              onClick={() => onCreateGroup(group.id)}
              className="p-1 rounded hover:bg-surface-700 text-blue-400"
              title="新建子组"
            >
              <FolderPlus className="w-3 h-3" />
            </button>
            <button
              onClick={() => onEditGroup(group)}
              className="p-1 rounded hover:bg-surface-700 text-slate-300"
              title="配置组 SSH 模板"
            >
              <Pencil className="w-3 h-3" />
            </button>
            <button
              onClick={() => {
                if (confirm(`确定删除组「${group.name}」及其子组吗？（主机和数据库将移至未分组）`)) {
                  void deleteGroup(group.id)
                }
              }}
              className="p-1 rounded hover:bg-red-500/20 text-red-400"
              title="删除组"
            >
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        </div>

        {!isCollapsed && (
          <div className="mt-0.5 space-y-0.5">
            {childGroups.map((cg) => renderGroupNode(cg, depth + 1))}
            {childHosts.map((h) => renderHostRow(h, depth + 1))}
            {childDbs.map((d) => renderDbRow(d, depth + 1))}
          </div>
        )}
      </div>
    )
  }

  const rootGroups = groupsByParent.get(null) || []
  const ungroupedHosts = hostsByGroup.get(null) || []
  const ungroupedDbs = dbsByGroup.get(null) || []

  return (
    <aside className="w-72 shrink-0 bg-surface-900 border-r border-surface-800 flex flex-col h-full">
      <div className="p-2.5 border-b border-surface-800 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-300">
            <Layers className="w-3.5 h-3.5 text-accent-400" />
            <span>资产分组树</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => onCreateGroup(null)}
              className="px-1.5 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
              title="新建根组"
            >
              <FolderPlus className="w-3 h-3 text-blue-400" />
              <span>组</span>
            </button>
            <button
              onClick={() => onCreateHost(null)}
              className="px-1.5 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
              title="新建主机"
            >
              <Plus className="w-3 h-3 text-emerald-400" />
              <span>SSH</span>
            </button>
            <button
              onClick={() => onCreateDatabase(null)}
              className="px-1.5 py-1 rounded bg-surface-800 hover:bg-surface-700 text-[11px] text-slate-200 flex items-center gap-1"
              title="新建数据库"
            >
              <Plus className="w-3 h-3 text-amber-400" />
              <span>DB</span>
            </button>
          </div>
        </div>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="搜索主机、IP、数据库..."
            className="w-full bg-surface-950 border border-surface-700 rounded-md pl-8 pr-2.5 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-accent-500"
          />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {rootGroups.map((g) => renderGroupNode(g, 0))}

        {(ungroupedHosts.length > 0 || ungroupedDbs.length > 0) && (
          <div className="pt-2 mt-2 border-t border-surface-800">
            <div className="px-2 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              未分组资产
            </div>
            <div className="space-y-0.5">
              {ungroupedHosts.map((h) => renderHostRow(h, 0))}
              {ungroupedDbs.map((d) => renderDbRow(d, 0))}
            </div>
          </div>
        )}
      </div>
    </aside>
  )
}
