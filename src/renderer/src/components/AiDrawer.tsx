import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle,
  Bot,
  CornerDownLeft,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  X
} from 'lucide-react'
import { isProviderConfigured } from '@shared/aiPresets'
import type { AiChatMessage } from '@shared/types'
import { useAppStore } from '../store/useAppStore'

interface AiDrawerProps {
  onOpenAiSettings: () => void
}

interface UiMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  error?: boolean
}

const DANGEROUS_CMD_REGEX = /\b(rm\s+-rf|mkfs|dd\s+if=|shutdown|reboot|kill\s+-9|DROP\s+DATABASE|TRUNCATE\s+TABLE)\b/i

function extractCodeBlocks(text: string): Array<{ lang: string; code: string }> {
  const blocks: Array<{ lang: string; code: string }> = []
  const regex = /```(\w*)\n([\s\S]*?)```/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(text)) !== null) {
    blocks.push({ lang: match[1] || 'text', code: match[2].trim() })
  }
  return blocks
}

export const AiDrawer: React.FC<AiDrawerProps> = ({ onOpenAiSettings }) => {
  const {
    workspace,
    tabs,
    activeTabId,
    activeProviderId,
    setActiveProviderId,
    updateTab,
    toggleAiDrawer
  } = useAppStore()
  const [messages, setMessages] = useState<UiMessage[]>([])
  const [input, setInput] = useState('')
  const [streamingReqId, setStreamingReqId] = useState<string | null>(null)
  const listRef = useRef<HTMLDivElement | null>(null)

  const configuredProviders = useMemo(
    () => workspace.aiProviders.filter(isProviderConfigured),
    [workspace.aiProviders]
  )

  useEffect(() => {
    if (configuredProviders.length === 0) {
      if (activeProviderId !== null) setActiveProviderId(null)
      return
    }
    if (!configuredProviders.some((p) => p.id === activeProviderId)) {
      const def = configuredProviders.find((p) => p.isDefault) || configuredProviders[0]
      setActiveProviderId(def.id)
    }
  }, [configuredProviders, activeProviderId, setActiveProviderId])

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) || null,
    [tabs, activeTabId]
  )

  useEffect(() => {
    const unsubChunk = window.sterm.ai.onChunk(({ requestId, delta }) => {
      setMessages((prev) =>
        prev.map((m) => (m.id === requestId ? { ...m, content: m.content + delta } : m))
      )
    })

    const unsubDone = window.sterm.ai.onDone(({ requestId }) => {
      setStreamingReqId((cur) => (cur === requestId ? null : cur))
    })

    const unsubError = window.sterm.ai.onError(({ requestId, message }) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.id === requestId
            ? { ...m, content: m.content ? `${m.content}\n\n[错误] ${message}` : message, error: true }
            : m
        )
      )
      setStreamingReqId((cur) => (cur === requestId ? null : cur))
    })

    return () => {
      unsubChunk()
      unsubDone()
      unsubError()
    }
  }, [])

  useEffect(() => {
    if (listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight
    }
  }, [messages])

  const sendMessage = async (customPrompt?: string) => {
    const text = (customPrompt ?? input).trim()
    if (!text || streamingReqId) return

    const userMsg: UiMessage = { id: `u-${Date.now()}`, role: 'user', content: text }
    const reqId = `a-${Date.now()}`
    const assistantMsg: UiMessage = { id: reqId, role: 'assistant', content: '' }

    const historyForApi: AiChatMessage[] = [
      ...messages.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
      { role: 'user', content: text }
    ]

    setMessages((prev) => [...prev, userMsg, assistantMsg])
    if (!customPrompt) setInput('')
    setStreamingReqId(reqId)

    let context: {
      mode: 'terminal' | 'database' | 'general'
      hostName?: string
      terminalSnippet?: string
      dbEngine?: 'mysql' | 'postgres' | 'redis' | 'sqlite' | 'oracle' | 'mssql' | 'dm'
      dbName?: string
      schemaSummary?: string
    } = { mode: 'general' }

    if (activeTab?.kind === 'terminal') {
      context = {
        mode: 'terminal',
        hostName: activeTab.title,
        terminalSnippet: activeTab.recentOutput
      }
    } else if (activeTab?.kind === 'database') {
      const schemaSummary = activeTab.schema?.databases
        .map((db) => `${db.name}: ${db.tables.map((t) => t.name).slice(0, 40).join(', ')}`)
        .join('\n')
      context = {
        mode: 'database',
        dbEngine: activeTab.engine,
        dbName: activeTab.title,
        schemaSummary
      }
    }

    try {
      await window.sterm.ai.chat(reqId, {
        providerId: activeProviderId || undefined,
        messages: historyForApi,
        context
      })
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      setMessages((prev) =>
        prev.map((m) => (m.id === reqId ? { ...m, content: msg, error: true } : m))
      )
      setStreamingReqId(null)
    }
  }

  const handleApplyCode = (code: string) => {
    if (!activeTab) return
    if (activeTab.kind === 'terminal' && activeTab.sessionId) {
      if (
        DANGEROUS_CMD_REGEX.test(code) &&
        !confirm(`检测到高危操作命令：\n\n${code}\n\n确认填入终端吗？（仅填入不自动回车）`)
      ) {
        return
      }
      window.sterm.ssh.write(activeTab.sessionId, code)
    } else if (activeTab.kind === 'database') {
      updateTab(activeTab.id, (prev) =>
        prev.kind === 'database' ? { ...prev, sql: code } : prev
      )
    }
  }

  return (
    <aside className="w-80 shrink-0 bg-surface-900 border-l border-surface-800 flex flex-col h-full">
      <div className="p-2.5 border-b border-surface-800 space-y-2">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
            <Sparkles className="w-3.5 h-3.5 text-accent-400" />
            <span>AI 运维助手</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              onClick={() => setMessages([])}
              className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-slate-200"
              title="清空对话"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={onOpenAiSettings}
              className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-slate-200"
              title="配置大模型 Provider"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => toggleAiDrawer(false)}
              className="p-1 rounded hover:bg-surface-800 text-slate-400 hover:text-slate-200"
              title="收起 AI 助手"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {configuredProviders.length === 0 ? (
          <button
            onClick={onOpenAiSettings}
            className="w-full py-1.5 px-2.5 rounded-md bg-surface-950 border border-dashed border-surface-700 hover:border-accent-500 text-[11px] text-slate-400 hover:text-slate-200 text-left flex items-center justify-between transition-colors"
          >
            <span>尚未配置模型，点击配置 API Key</span>
            <Settings className="w-3.5 h-3.5 text-accent-400 shrink-0" />
          </button>
        ) : (
          <select
            value={activeProviderId || ''}
            onChange={(e) => setActiveProviderId(e.target.value)}
            className="w-full bg-surface-950 border border-surface-700 rounded-md px-2 py-1 text-xs text-slate-200 focus:outline-none focus:border-accent-500"
          >
            {configuredProviders.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.model})
              </option>
            ))}
          </select>
        )}

        <div className="text-[10px] text-slate-400 flex items-center justify-between">
          <span>
            上下文：
            {activeTab?.kind === 'terminal'
              ? `终端 (${activeTab.title})`
              : activeTab?.kind === 'database'
                ? `数据库 (${activeTab.engine})`
                : '通用模式'}
          </span>
        </div>
      </div>

      {/* 消息列表 */}
      <div ref={listRef} className="flex-1 overflow-y-auto p-3 space-y-3">
        {messages.length === 0 ? (
          <div className="space-y-2 pt-4">
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <Bot className="w-4 h-4 text-accent-400" />
              <span>已接入 OpenAI 兼容协议，支持内网/公网模型</span>
            </div>
            <div className="space-y-1.5 pt-2">
              {(activeTab?.kind === 'database'
                ? [
                    '根据当前表结构，写一个统计各表数据量的 SQL',
                    '帮我优化当前编辑器里的 SQL 查询性能'
                  ]
                : [
                    '帮我排查当前终端里的报错日志原因',
                    '给我一条排查 Linux 磁盘与大文件占用的命令'
                  ]
              ).map((prompt) => (
                <button
                  key={prompt}
                  onClick={() => void sendMessage(prompt)}
                  className="w-full text-left px-2.5 py-2 rounded-md bg-surface-850 hover:bg-surface-800 border border-surface-800 text-[11px] text-slate-300 transition-colors"
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => {
            const codeBlocks = m.role === 'assistant' ? extractCodeBlocks(m.content) : []
            return (
              <div
                key={m.id}
                className={`rounded-lg p-2.5 text-xs leading-relaxed ${
                  m.role === 'user'
                    ? 'bg-accent-600/20 border border-accent-500/30 text-slate-100 ml-4'
                    : m.error
                      ? 'bg-red-500/10 border border-red-500/30 text-red-300'
                      : 'bg-surface-850 border border-surface-800 text-slate-200'
                }`}
              >
                <div className="whitespace-pre-wrap break-words font-sans">
                  {m.content || (streamingReqId === m.id ? '思考中...' : '')}
                </div>

                {codeBlocks.length > 0 && activeTab && (
                  <div className="mt-2 pt-2 border-t border-surface-700/70 space-y-1.5">
                    {codeBlocks.map((b, idx) => {
                      const isDanger = DANGEROUS_CMD_REGEX.test(b.code)
                      return (
                        <div key={idx} className="flex items-center justify-between gap-2">
                          {isDanger ? (
                            <span className="inline-flex items-center gap-1 text-[10px] text-amber-400">
                              <AlertTriangle className="w-3 h-3" />
                              含高危操作
                            </span>
                          ) : (
                            <span className="text-[10px] text-slate-500 uppercase">{b.lang}</span>
                          )}
                          <button
                            onClick={() => handleApplyCode(b.code)}
                            className="px-2 py-0.5 rounded bg-accent-600/80 hover:bg-accent-500 text-white text-[11px] flex items-center gap-1"
                          >
                            <CornerDownLeft className="w-3 h-3" />
                            <span>
                              {activeTab.kind === 'terminal' ? '填入终端' : '填入 SQL 编辑器'}
                            </span>
                          </button>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })
        )}
      </div>

      {/* 输入框 */}
      <div className="p-2.5 border-t border-surface-800">
        <div className="relative">
          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void sendMessage()
              }
            }}
            placeholder="输入问题，Enter 发送..."
            className="w-full bg-surface-950 border border-surface-700 rounded-md pl-2.5 pr-9 py-2 text-xs text-slate-100 placeholder:text-slate-500 resize-none focus:outline-none focus:border-accent-500"
          />
          {streamingReqId ? (
            <button
              onClick={() => {
                void window.sterm.ai.abort(streamingReqId)
                setStreamingReqId(null)
              }}
              className="absolute right-2 bottom-2.5 p-1.5 rounded bg-red-500/80 hover:bg-red-500 text-white"
              title="停止生成"
            >
              <Square className="w-3 h-3" />
            </button>
          ) : (
            <button
              onClick={() => void sendMessage()}
              disabled={!input.trim()}
              className="absolute right-2 bottom-2.5 p-1.5 rounded bg-accent-600 hover:bg-accent-500 text-white disabled:opacity-40"
              title="发送"
            >
              <Send className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>
    </aside>
  )
}
