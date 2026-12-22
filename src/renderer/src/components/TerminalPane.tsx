import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Terminal as XTerm } from '@xterm/xterm'
import { FitAddon } from '@xterm/addon-fit'
import { WebLinksAddon } from '@xterm/addon-web-links'
import { FolderOpen, History, RefreshCw, Shield, Sparkles, Trash2 } from 'lucide-react'
import { resolveHostSshConfig } from '@shared/inheritance'
import { useAppStore, type OpenTab } from '../store/useAppStore'
import {
  appendPersistedHistory,
  getCommandSuggestions,
  loadPersistedHistory,
  mergeCommandHistories,
  type CommandSuggestion
} from '../utils/commandSuggestions'
import { extractOsc7Path, resolveCdTarget } from '../utils/cdTracker'
import { SftpDrawer } from './SftpDrawer'

interface TerminalPaneProps {
  tab: Extract<OpenTab, { kind: 'terminal' }>
  active: boolean
}

export const TerminalPane: React.FC<TerminalPaneProps> = ({ tab, active }) => {
  const { workspace, updateTab } = useAppStore()
  const containerRef = useRef<HTMLDivElement | null>(null)
  const termRef = useRef<XTerm | null>(null)
  const fitRef = useRef<FitAddon | null>(null)
  const sessionIdRef = useRef<string | undefined>(tab.sessionId)
  const inputBufferRef = useRef<string>('')

  const [reconnectTick, setReconnectTick] = useState(0)
  const [currentLine, setCurrentLine] = useState('')
  const [cmdHistory, setCmdHistory] = useState<string[]>(() => loadPersistedHistory(tab.hostId))
  const [hintsEnabled, setHintsEnabled] = useState(true)
  const [sftpOpen, setSftpOpen] = useState(false)
  const [ghostDismissed, setGhostDismissed] = useState(false)
  const [trackedCwd, setTrackedCwd] = useState<string | null>(null)
  const [followSignal, setFollowSignal] = useState(0)
  const homeDirRef = useRef<string>('/')
  const currentDirRef = useRef<string>('/')
  const prevDirRef = useRef<string>('/')
  const [cursorPos, setCursorPos] = useState<{
    left: number
    top: number
    cellHeight: number
  } | null>(null)

  const host = workspace.hosts.find((h) => h.id === tab.hostId)
  const resolved = useMemo(() => {
    if (!host) return null
    return resolveHostSshConfig(host, workspace.groups, workspace.credentials)
  }, [host, workspace.groups, workspace.credentials])

  const jumpHostName = useMemo(() => {
    if (!resolved?.jumpHostId) return null
    return workspace.hosts.find((h) => h.id === resolved.jumpHostId)?.name || resolved.jumpHostId
  }, [resolved?.jumpHostId, workspace.hosts])

  const suggestions = useMemo(
    () => (hintsEnabled ? getCommandSuggestions(currentLine, cmdHistory, 6) : []),
    [hintsEnabled, currentLine, cmdHistory]
  )

  // 计算行内淡灰色幽灵补全文本（仅前缀严格匹配时显示）
  const ghostSuggestion = useMemo(() => {
    if (!hintsEnabled || ghostDismissed || !currentLine || suggestions.length === 0) return null
    const best = suggestions.find(
      (s) =>
        s.command.toLowerCase().startsWith(currentLine.toLowerCase()) &&
        s.command.length > currentLine.length
    )
    if (!best) return null
    return {
      item: best,
      suffix: best.command.slice(currentLine.length)
    }
  }, [hintsEnabled, ghostDismissed, currentLine, suggestions])

  const ghostRef = useRef(ghostSuggestion)
  useEffect(() => {
    ghostRef.current = ghostSuggestion
  }, [ghostSuggestion])

  const syncCursorPos = () => {
    const term = termRef.current
    const container = containerRef.current
    if (!term || !container || term.cols <= 0 || term.rows <= 0) return
    const screenEl = container.querySelector('.xterm-screen') as HTMLElement | null
    if (!screenEl) return
    const screenRect = screenEl.getBoundingClientRect()
    const containerRect = container.getBoundingClientRect()
    if (screenRect.width <= 0 || screenRect.height <= 0) return

    const cellW = screenRect.width / term.cols
    const cellH = screenRect.height / term.rows
    const left = screenRect.left - containerRect.left + term.buffer.active.cursorX * cellW
    const top = screenRect.top - containerRect.top + term.buffer.active.cursorY * cellH
    setCursorPos({ left, top, cellHeight: cellH })
  }

  const applySuggestion = (suggestion: CommandSuggestion) => {
    const sid = sessionIdRef.current
    if (!sid) return
    const typed = inputBufferRef.current
    const target = suggestion.command
    if (target.toLowerCase().startsWith(typed.toLowerCase())) {
      const suffix = target.slice(typed.length)
      if (suffix) {
        window.sterm.ssh.write(sid, suffix)
        inputBufferRef.current = target
        setCurrentLine(target)
        setGhostDismissed(false)
      }
    } else {
      // 删除已输入字符再写入完整命令
      const backspaces = '\x7f'.repeat(typed.length)
      window.sterm.ssh.write(sid, backspaces + target)
      inputBufferRef.current = target
      setCurrentLine(target)
      setGhostDismissed(false)
    }
    termRef.current?.focus()
  }

  useEffect(() => {
    sessionIdRef.current = tab.sessionId
  }, [tab.sessionId])

  useEffect(() => {
    if (!containerRef.current || !host) return

    const term = new XTerm({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: "'JetBrains Mono', Menlo, Monaco, Consolas, monospace",
      theme: {
        background: '#0b0e14',
        foreground: '#e2e8f0',
        cursor: '#60a5fa',
        selectionBackground: '#3b82f644',
        black: '#1e293b',
        red: '#f87171',
        green: '#34d399',
        yellow: '#fbbf24',
        blue: '#60a5fa',
        magenta: '#c084fc',
        cyan: '#22d3ee',
        white: '#f1f5f9'
      }
    })

    const fit = new FitAddon()
    term.loadAddon(fit)
    term.loadAddon(new WebLinksAddon())
    term.open(containerRef.current)
    fit.fit()

    termRef.current = term
    fitRef.current = fit

    // 右方向键 →（或 Alt+→）直接采纳行内幽灵补全；Esc 临时隐藏当前幽灵提示
    term.attachCustomKeyEventHandler((ev) => {
      if (ev.type === 'keydown' && ev.key === 'ArrowRight' && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        const ghost = ghostRef.current
        if (ghost) {
          ev.preventDefault()
          applySuggestion(ghost.item)
          return false
        }
      }
      if (ev.type === 'keydown' && ev.key === 'Escape' && ghostRef.current) {
        setGhostDismissed(true)
      }
      if (ev.type === 'keydown' && (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp' || ev.key === 'ArrowDown')) {
        // 用户使用方向键回退编辑或翻历史时，暂停幽灵补全避免错位
        setGhostDismissed(true)
      }
      return true
    })

    const chainText = resolved?.inheritanceChain.map((g) => g.name).join(' / ') || '无分组'
    term.writeln(
      `\x1b[36m[sterm]\x1b[0m 正在连接 ${host.name} (${resolved?.username}@${host.host}:${resolved?.port})...`
    )
    term.writeln(
      `\x1b[90m[继承链] ${chainText}${jumpHostName ? ` · 跳板机: ${jumpHostName}` : ''}\x1b[0m\r\n`
    )

    let disposed = false
    let currentSessionId = ''

    const unsubData = window.sterm.ssh.onData((payload) => {
      if (payload.sessionId !== currentSessionId) return
      const oscPath = extractOsc7Path(payload.data)
      if (oscPath) {
        if (currentDirRef.current !== oscPath) {
          prevDirRef.current = currentDirRef.current
          currentDirRef.current = oscPath
        }
        setTrackedCwd(oscPath)
        setFollowSignal((n) => n + 1)
      }
      term.write(payload.data, () => {
        syncCursorPos()
      })
      updateTab(tab.id, (prev) => {
        if (prev.kind !== 'terminal') return prev
        const nextOut = (prev.recentOutput + payload.data).slice(-4000)
        return { ...prev, recentOutput: nextOut }
      })
    })

    const unsubClose = window.sterm.ssh.onClose((payload) => {
      if (payload.sessionId !== currentSessionId) return
      term.writeln(`\r\n\x1b[33m[sterm] ${payload.reason || '连接已关闭'}\x1b[0m`)
      updateTab(tab.id, (prev) =>
        prev.kind === 'terminal' ? { ...prev, status: 'closed' } : prev
      )
    })

    const unsubError = window.sterm.ssh.onError((payload) => {
      if (payload.sessionId !== currentSessionId) return
      term.writeln(`\r\n\x1b[31m[错误] ${payload.message}\x1b[0m`)
      updateTab(tab.id, (prev) =>
        prev.kind === 'terminal'
          ? { ...prev, status: 'error', errorMessage: payload.message }
          : prev
      )
    })

    const dataDisp = term.onData((data) => {
      if (currentSessionId) {
        window.sterm.ssh.write(currentSessionId, data)
      }
      // 跟踪当前输入行以提供实时行内幽灵补全、底部候选与终端 cd 目录跟随
      if (data === '\r' || data === '\n') {
        const committed = inputBufferRef.current.trim()
        if (committed.length >= 2) {
          appendPersistedHistory(host.id, committed)
          setCmdHistory((prev) => mergeCommandHistories(prev, [committed]))
        }
        const nextDir = resolveCdTarget(
          committed,
          currentDirRef.current,
          homeDirRef.current,
          prevDirRef.current
        )
        if (nextDir) {
          prevDirRef.current = currentDirRef.current
          currentDirRef.current = nextDir
          setTimeout(() => {
            setTrackedCwd(nextDir)
            setFollowSignal((n) => n + 1)
          }, 150)
        }
        inputBufferRef.current = ''
        setCurrentLine('')
        setGhostDismissed(false)
      } else if (data === '\x7f' || data === '\b') {
        inputBufferRef.current = inputBufferRef.current.slice(0, -1)
        setCurrentLine(inputBufferRef.current)
        setGhostDismissed(false)
      } else if (data === '\x03' || data === '\x15') {
        // Ctrl+C / Ctrl+U
        inputBufferRef.current = ''
        setCurrentLine('')
        setGhostDismissed(false)
      } else if (data === '\t') {
        // 原生 Tab 交给远端补全路径，暂隐藏本地幽灵避免冲突
        setGhostDismissed(true)
      } else if (data.length === 1 && data >= ' ' && data <= '~') {
        inputBufferRef.current += data
        setCurrentLine(inputBufferRef.current)
        setGhostDismissed(false)
      } else if (data.startsWith('\x1b')) {
        // 忽略 ANSI 控制序列
      } else if (!/[\r\n\x00-\x1f]/.test(data)) {
        inputBufferRef.current += data
        setCurrentLine(inputBufferRef.current)
        setGhostDismissed(false)
      }
      requestAnimationFrame(() => syncCursorPos())
    })

    const ro = new ResizeObserver(() => {
      try {
        fit.fit()
        syncCursorPos()
        if (currentSessionId) {
          window.sterm.ssh.resize(currentSessionId, term.cols, term.rows)
        }
      } catch {
        // ignore resize when hidden
      }
    })
    ro.observe(containerRef.current)

    void window.sterm.ssh
      .open(host.id, { cols: term.cols, rows: term.rows })
      .then((res) => {
        if (disposed) {
          void window.sterm.ssh.close(res.sessionId)
          return
        }
        currentSessionId = res.sessionId
        sessionIdRef.current = res.sessionId
        updateTab(tab.id, (prev) =>
          prev.kind === 'terminal'
            ? { ...prev, sessionId: res.sessionId, status: 'connected', errorMessage: undefined }
            : prev
        )
        // 后台静默拉取远端 ~/.zsh_history 与 ~/.bash_history 合并进命令补全词库
        void window.sterm.ssh
          .readHistory(res.sessionId)
          .then((remoteHist) => {
            if (!disposed && remoteHist.length > 0) {
              setCmdHistory((prev) => mergeCommandHistories(remoteHist, prev))
            }
          })
          .catch(() => {})
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err)
        term.writeln(`\r\n\x1b[31m[连接失败] ${msg}\x1b[0m`)
        term.writeln(`\x1b[90m提示：请检查主机地址、端口或所属组的 SSH 凭据配置。\x1b[0m`)
        updateTab(tab.id, (prev) =>
          prev.kind === 'terminal'
            ? { ...prev, status: 'error', errorMessage: msg }
            : prev
        )
      })

    return () => {
      disposed = true
      ro.disconnect()
      dataDisp.dispose()
      unsubData()
      unsubClose()
      unsubError()
      if (currentSessionId) {
        void window.sterm.ssh.close(currentSessionId)
      }
      term.dispose()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [host?.id, reconnectTick])

  useEffect(() => {
    if (active && fitRef.current && termRef.current) {
      setTimeout(() => {
        try {
          fitRef.current?.fit()
          termRef.current?.focus()
          if (sessionIdRef.current && termRef.current) {
            window.sterm.ssh.resize(
              sessionIdRef.current,
              termRef.current.cols,
              termRef.current.rows
            )
          }
        } catch {
          // ignore
        }
      }, 40)
    }
  }, [active])

  if (!host || !resolved) {
    return (
      <div className="h-full flex items-center justify-center text-slate-400 text-sm">
        该主机已不存在。
      </div>
    )
  }

  return (
    <div className="h-full flex flex-col bg-surface-950">
      <div className="h-9 px-3 bg-surface-900/90 border-b border-surface-800 flex items-center justify-between text-xs shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              tab.status === 'connected'
                ? 'bg-emerald-400'
                : tab.status === 'connecting'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-red-400'
            }`}
          />
          <span className="font-mono text-slate-200 truncate">
            {resolved.username}@{host.host}:{resolved.port}
          </span>
          {resolved.inheritanceChain.length > 0 && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-500/15 text-blue-300 text-[11px] truncate">
              <Shield className="w-3 h-3 shrink-0" />
              {resolved.inheritanceChain.map((g) => g.name).join(' / ')}
            </span>
          )}
          {jumpHostName && (
            <span className="px-2 py-0.5 rounded bg-purple-500/15 text-purple-300 text-[11px] shrink-0">
              Jump: {jumpHostName}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            onClick={() => setSftpOpen((v) => !v)}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              sftpOpen
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30'
                : 'bg-surface-800 hover:bg-surface-700 text-slate-200'
            }`}
            title="展开/收起右侧 SFTP 文件传输面板"
          >
            <FolderOpen className="w-3 h-3" />
            <span>SFTP 文件</span>
          </button>
          <button
            onClick={() => setHintsEnabled((v) => !v)}
            className={`px-2 py-1 rounded flex items-center gap-1 ${
              hintsEnabled
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/30'
                : 'bg-surface-800 text-slate-400'
            }`}
            title="开关实时命令提示补全（Option/Alt + → 快速采纳）"
          >
            <Sparkles className="w-3 h-3" />
            <span>命令补全</span>
          </button>
          <button
            onClick={() => termRef.current?.clear()}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-300 flex items-center gap-1"
            title="清屏"
          >
            <Trash2 className="w-3 h-3" />
            <span>清屏</span>
          </button>
          <button
            onClick={() => setReconnectTick((n) => n + 1)}
            className="px-2 py-1 rounded bg-surface-800 hover:bg-surface-700 text-slate-200 flex items-center gap-1"
            title="重新连接"
          >
            <RefreshCw className="w-3 h-3" />
            <span>重连</span>
          </button>
        </div>
      </div>

      <div className="flex-1 flex min-h-0 overflow-hidden">
        <div className="flex-1 flex flex-col min-w-0">
          <div className="flex-1 relative overflow-hidden">
            <div ref={containerRef} className="h-full w-full p-2 overflow-hidden" />
            {/* 行内淡灰色幽灵补全提示（紧贴光标正后方，按 → 直接采纳） */}
            {ghostSuggestion && cursorPos && tab.status === 'connected' && (
              <span
                aria-hidden="true"
                style={{
                  left: `${cursorPos.left}px`,
                  top: `${cursorPos.top}px`,
                  lineHeight: `${cursorPos.cellHeight}px`,
                  height: `${cursorPos.cellHeight}px`,
                  fontSize: '13px',
                  fontFamily: "'JetBrains Mono', Menlo, Monaco, Consolas, monospace"
                }}
                className="pointer-events-none select-none absolute z-20 whitespace-pre text-slate-500/75"
              >
                {ghostSuggestion.suffix}
              </span>
            )}
          </div>

          {/* 底部实时命令补全建议条（保留多候选列表） */}
          {hintsEnabled && suggestions.length > 0 && (
            <div className="px-3 py-1.5 bg-surface-900 border-t border-surface-800 flex items-center gap-2 overflow-x-auto shrink-0">
              <span className="text-[10px] text-slate-500 shrink-0">
                建议 (按 → 补全):
              </span>
              {suggestions.map((s) => (
                <button
                  key={s.command}
                  onClick={() => applySuggestion(s)}
                  className="px-2 py-1 rounded bg-surface-850 hover:bg-surface-700 border border-surface-700/80 text-left flex items-center gap-1.5 shrink-0 transition-colors"
                  title={`${s.command} — ${s.description}`}
                >
                  {s.source === 'history' && (
                    <History className="w-3 h-3 text-amber-400 shrink-0" />
                  )}
                  <span className="font-mono text-[11px] text-emerald-300">{s.command}</span>
                  <span className="text-[10px] text-slate-400 max-w-[150px] truncate">
                    {s.description}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        {sftpOpen && (
          <SftpDrawer
            sessionId={tab.sessionId}
            connected={tab.status === 'connected'}
            followPath={trackedCwd}
            followSignal={followSignal}
            onCwdChange={(newCwd, isInitialHome) => {
              if (isInitialHome) {
                homeDirRef.current = newCwd
              }
              if (currentDirRef.current !== newCwd) {
                prevDirRef.current = currentDirRef.current
                currentDirRef.current = newCwd
              }
            }}
            onClose={() => setSftpOpen(false)}
            onSendToTerminal={(cmd) => {
              if (sessionIdRef.current) {
                window.sterm.ssh.write(sessionIdRef.current, cmd)
                termRef.current?.focus()
              }
            }}
          />
        )}
      </div>
    </div>
  )
}
