import React, { useEffect, useState } from 'react'
import {
  ArrowUp,
  Copy,
  Download,
  File as FileIcon,
  Folder,
  FolderPlus,
  Home,
  Link2,
  Pencil,
  RefreshCw,
  Terminal,
  Trash2,
  Upload,
  X
} from 'lucide-react'
import type { SftpEntry, SftpTransferProgress } from '@shared/types'

interface SftpDrawerProps {
  sessionId?: string
  connected: boolean
  followPath?: string | null
  followSignal?: number
  onCwdChange?: (cwd: string, isInitialHome?: boolean) => void
  onClose: () => void
  onSendToTerminal: (cmd: string) => void
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`
}

function parentDir(p: string): string {
  if (!p || p === '/') return '/'
  const cleaned = p.replace(/\/+$/, '')
  const idx = cleaned.lastIndexOf('/')
  if (idx <= 0) return '/'
  return cleaned.slice(0, idx)
}

export const SftpDrawer: React.FC<SftpDrawerProps> = ({
  sessionId,
  connected,
  followPath,
  followSignal,
  onCwdChange,
  onClose,
  onSendToTerminal
}) => {
  const [cwd, setCwd] = useState('')
  const [pathInput, setPathInput] = useState('')
  const [entries, setEntries] = useState<SftpEntry[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [progress, setProgress] = useState<SftpTransferProgress | null>(null)
  const [dragActive, setDragActive] = useState(false)
  const [filter, setFilter] = useState('')
  const [followEnabled, setFollowEnabled] = useState(true)

  const loadDir = async (targetDir?: string, silentError = false) => {
    if (!sessionId || !connected) return
    setLoading(true)
    if (!silentError) setError(null)
    try {
      const res = await window.sterm.sftp.list(sessionId, targetDir)
      setCwd(res.cwd)
      setPathInput(res.cwd)
      setEntries(res.entries)
      onCwdChange?.(res.cwd, !targetDir)
    } catch (err) {
      if (!silentError) {
        setError(err instanceof Error ? err.message : String(err))
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    if (sessionId && connected) {
      void loadDir(followEnabled && followPath ? followPath : undefined)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, connected])

  // 当终端 cd 或发出 OSC 7 路径变化时，若开启「跟随终端」则自动同步 SFTP 目录
  useEffect(() => {
    if (!followEnabled || !followPath || !sessionId || !connected) return
    if (followPath === cwd) return
    void loadDir(followPath, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followPath, followSignal, followEnabled])

  useEffect(() => {
    if (!sessionId) return
    const unsub = window.sterm.sftp.onProgress((p) => {
      if (p.sessionId !== sessionId) return
      setProgress(p)
      if (p.percent >= 100) {
        setTimeout(() => {
          setProgress((cur) => (cur?.fileName === p.fileName ? null : cur))
        }, 1200)
      }
    })
    return () => unsub()
  }, [sessionId])

  const handleUploadDialog = async () => {
    if (!sessionId || !cwd) return
    setError(null)
    setStatusMsg(null)
    try {
      const res = await window.sterm.sftp.uploadDialog(sessionId, cwd)
      if (res.uploaded.length > 0) {
        setStatusMsg(`已上传 ${res.uploaded.length} 个文件`)
        await loadDir(cwd)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress(null)
    }
  }

  const handleDropFiles = async (e: React.DragEvent) => {
    e.preventDefault()
    setDragActive(false)
    if (!sessionId || !cwd) return
    const files = Array.from(e.dataTransfer.files || [])
    if (files.length === 0) return
    const paths = files
      .map((f) => {
        try {
          return window.sterm.sftp.getPathForFile(f)
        } catch {
          return ''
        }
      })
      .filter(Boolean)
    if (paths.length === 0) return
    setError(null)
    setStatusMsg(null)
    try {
      const res = await window.sterm.sftp.uploadFiles(sessionId, cwd, paths)
      if (res.uploaded.length > 0) {
        setStatusMsg(`已拖入上传 ${res.uploaded.length} 个文件`)
        await loadDir(cwd)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress(null)
    }
  }

  const handleDownload = async (entry: SftpEntry) => {
    if (!sessionId || entry.isDir) return
    setError(null)
    setStatusMsg(null)
    try {
      const res = await window.sterm.sftp.download(sessionId, entry.path, entry.name)
      if (!res.canceled && res.savedPath) {
        setStatusMsg(`已下载：${entry.name}`)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setProgress(null)
    }
  }

  const handleMkdir = async () => {
    if (!sessionId || !cwd) return
    const name = prompt('请输入新文件夹名称：')
    if (!name || !name.trim()) return
    const target = `${cwd.replace(/\/+$/, '')}/${name.trim()}`
    setError(null)
    try {
      await window.sterm.sftp.mkdir(sessionId, target)
      setStatusMsg(`已创建目录：${name.trim()}`)
      await loadDir(cwd)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleRename = async (entry: SftpEntry) => {
    if (!sessionId) return
    const nextName = prompt('重命名为：', entry.name)
    if (!nextName || !nextName.trim() || nextName.trim() === entry.name) return
    const newPath = `${parentDir(entry.path).replace(/\/+$/, '')}/${nextName.trim()}`
    setError(null)
    try {
      await window.sterm.sftp.rename(sessionId, entry.path, newPath)
      setStatusMsg(`已重命名为 ${nextName.trim()}`)
      await loadDir(cwd)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const handleDelete = async (entry: SftpEntry) => {
    if (!sessionId) return
    const label = entry.isDir ? '目录（需为空目录）' : '文件'
    if (!confirm(`确定删除远端${label}「${entry.name}」吗？此操作不可撤销。`)) return
    setError(null)
    try {
      await window.sterm.sftp.delete(sessionId, entry.path, entry.isDir)
      setStatusMsg(`已删除：${entry.name}`)
      await loadDir(cwd)
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }

  const visibleEntries = filter.trim()
    ? entries.filter((e) => e.name.toLowerCase().includes(filter.trim().toLowerCase()))
    : entries

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!dragActive) setDragActive(true)
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragActive(false)
      }}
      onDrop={(e) => void handleDropFiles(e)}
      className="w-80 shrink-0 h-full bg-surface-900 border-l border-surface-800 flex flex-col relative select-none"
    >
      {/* 拖拽上传覆盖层 */}
      {dragActive && (
        <div className="absolute inset-2 z-30 rounded-lg border-2 border-dashed border-accent-400 bg-surface-950/90 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <Upload className="w-7 h-7 text-accent-400" />
          <div className="text-xs font-medium text-slate-100">松开鼠标上传文件</div>
          <div className="text-[11px] font-mono text-slate-400 px-3 text-center truncate max-w-full">
            目标：{cwd || '/'}
          </div>
        </div>
      )}

      {/* 顶部标题 */}
      <div className="h-9 px-3 border-b border-surface-800 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <Folder className="w-3.5 h-3.5 text-amber-400" />
          <span>SFTP 文件传输</span>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={() => setFollowEnabled((v) => !v)}
            className={`px-1.5 py-0.5 rounded text-[10px] flex items-center gap-1 ${
              followEnabled
                ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                : 'bg-surface-800 text-slate-400'
            }`}
            title="开启后，在终端 cd 切换目录时右侧 SFTP 自动跟随切换"
          >
            <Link2 className="w-3 h-3" />
            <span>跟随终端</span>
          </button>
          <button
            onClick={onClose}
            className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-slate-200"
            title="收起 SFTP 面板"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* 路径栏 + 操作按钮 */}
      <div className="p-2 border-b border-surface-800 space-y-2 shrink-0">
        <div className="flex items-center gap-1">
          <button
            disabled={!connected || !cwd || cwd === '/'}
            onClick={() => void loadDir(parentDir(cwd))}
            className="p-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 disabled:opacity-40"
            title="返回上级目录"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <button
            disabled={!connected}
            onClick={() => void loadDir('')}
            className="p-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 disabled:opacity-40"
            title="回到家目录 (~)"
          >
            <Home className="w-3.5 h-3.5" />
          </button>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void loadDir(pathInput)
            }}
            className="flex-1 min-w-0"
          >
            <input
              value={pathInput}
              onChange={(e) => setPathInput(e.target.value)}
              placeholder="/path/to/dir"
              className="w-full bg-surface-950 border border-surface-700 rounded px-2 py-1 font-mono text-[11px] text-slate-100 focus:outline-none focus:border-accent-500"
            />
          </form>
          <button
            disabled={!connected || loading}
            onClick={() => void loadDir(cwd)}
            className="p-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 disabled:opacity-40"
            title="刷新目录"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            disabled={!connected || !cwd}
            onClick={() => void handleUploadDialog()}
            className="flex-1 px-2 py-1 rounded bg-accent-600 hover:bg-accent-500 text-white text-[11px] font-medium flex items-center justify-center gap-1 disabled:opacity-40"
          >
            <Upload className="w-3 h-3" />
            <span>上传文件</span>
          </button>
          <button
            disabled={!connected || !cwd}
            onClick={() => void handleMkdir()}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 text-[11px] flex items-center gap-1 disabled:opacity-40"
            title="新建文件夹"
          >
            <FolderPlus className="w-3 h-3 text-amber-400" />
            <span>新建</span>
          </button>
          <button
            disabled={!connected || !cwd}
            onClick={() => onSendToTerminal(`cd "${cwd.replace(/"/g, '\\"')}"\n`)}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-emerald-300 text-[11px] flex items-center gap-1 disabled:opacity-40"
            title="让左侧终端直接 cd 到当前 SFTP 目录"
          >
            <Terminal className="w-3 h-3" />
            <span>终端 cd</span>
          </button>
        </div>

        <input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="筛选当前目录文件..."
          className="w-full bg-surface-950 border border-surface-800 rounded px-2 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-accent-500"
        />
      </div>

      {/* 进度与提示条 */}
      {progress && (
        <div className="px-2.5 py-1.5 bg-blue-500/10 border-b border-blue-500/25 text-[11px] shrink-0 space-y-1">
          <div className="flex items-center justify-between text-blue-300">
            <span className="truncate">
              {progress.direction === 'upload' ? '上传' : '下载'}：{progress.fileName}
            </span>
            <span className="font-mono shrink-0 ml-2">{progress.percent}%</span>
          </div>
          <div className="w-full h-1 rounded bg-surface-800 overflow-hidden">
            <div
              className="h-full bg-accent-500 transition-all"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      )}

      {error && (
        <div className="px-2.5 py-1.5 bg-red-500/10 border-b border-red-500/30 text-[11px] text-red-300 font-mono shrink-0 break-all">
          {error}
        </div>
      )}

      {statusMsg && !error && (
        <div className="px-2.5 py-1 bg-emerald-500/10 border-b border-emerald-500/25 text-[11px] text-emerald-300 shrink-0">
          {statusMsg}
        </div>
      )}

      {/* 文件列表 */}
      <div className="flex-1 overflow-y-auto p-1.5 space-y-0.5">
        {!connected ? (
          <div className="h-full flex items-center justify-center text-xs text-slate-500">
            等待 SSH 连接建立...
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-xs text-slate-500 gap-1">
            <span>{loading ? '正在加载目录...' : '目录为空'}</span>
            <span className="text-[10px]">可直接将本机文件拖入此处上传</span>
          </div>
        ) : (
          visibleEntries.map((entry) => (
            <div
              key={entry.path}
              onDoubleClick={() => {
                if (entry.isDir) void loadDir(entry.path)
                else void handleDownload(entry)
              }}
              className="group flex items-center justify-between px-2 py-1.5 rounded hover:bg-surface-800/80 text-xs cursor-pointer"
              title={`${entry.path}${entry.isDir ? '（双击进入）' : `（${formatBytes(entry.size)}，双击下载）`}`}
            >
              <div className="flex items-center gap-2 min-w-0">
                {entry.isDir ? (
                  <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                ) : (
                  <FileIcon className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <div className="text-[11px] text-slate-200 font-mono truncate">{entry.name}</div>
                  <div className="text-[10px] text-slate-500 flex items-center gap-1.5">
                    {!entry.isDir && <span>{formatBytes(entry.size)}</span>}
                    {entry.permissions && <span className="font-mono">{entry.permissions}</span>}
                  </div>
                </div>
              </div>

              <div className="hidden group-hover:flex items-center gap-0.5 shrink-0">
                {!entry.isDir && (
                  <button
                    onClick={(e) => {
                      e.stopPropagation()
                      void handleDownload(entry)
                    }}
                    className="p-1 rounded hover:bg-surface-700 text-emerald-400"
                    title="下载到本地"
                  >
                    <Download className="w-3 h-3" />
                  </button>
                )}
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    void navigator.clipboard.writeText(entry.path)
                    setStatusMsg(`已复制路径：${entry.path}`)
                  }}
                  className="p-1 rounded hover:bg-surface-700 text-slate-300"
                  title="复制远端绝对路径"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleRename(entry)
                  }}
                  className="p-1 rounded hover:bg-surface-700 text-slate-300"
                  title="重命名"
                >
                  <Pencil className="w-3 h-3" />
                </button>
                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    void handleDelete(entry)
                  }}
                  className="p-1 rounded hover:bg-red-500/20 text-red-400"
                  title="删除"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

      <div className="px-2.5 py-1.5 border-t border-surface-800 text-[10px] text-slate-500 shrink-0">
        支持拖拽本地文件到此面板直接上传 · 双击文件下载
      </div>
    </div>
  )
}
