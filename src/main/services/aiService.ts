import type { AiChatMessage, AiChatRequest, AiProviderConfig } from '@shared/types'

export interface AiStreamCallbacks {
  onChunk: (delta: string) => void
  onDone: () => void
  onError: (message: string) => void
}

function buildSystemPrompt(context?: AiChatRequest['context']): string {
  const base =
    '你是 sterm 内置的智能运维与数据库助手，擅长 Linux/macOS/Windows 终端运维、SSH 排障与多数据库 SQL 编写。回答请使用简体中文，简洁直接。'

  if (!context) return base

  if (context.mode === 'terminal') {
    const lines = [
      base,
      '当前处于【SSH 终端模式】。',
      context.hostName ? `目标主机: ${context.hostName}` : '',
      '当你需要给出可直接执行的命令时，请用 ```bash 代码块包裹。',
      '如涉及高危命令（如 rm -rf、mkfs、dd、kill -9、重启/关机、修改防火墙等），务必明确标出【高危风险提示】。',
      context.terminalSnippet
        ? `以下是用户当前终端的最近输出片段，可供排障参考：\n---\n${context.terminalSnippet.slice(-3000)}\n---`
        : ''
    ]
    return lines.filter(Boolean).join('\n')
  }

  if (context.mode === 'database') {
    const lines = [
      base,
      '当前处于【数据库工作台模式】。',
      context.dbEngine ? `数据库类型: ${context.dbEngine}` : '',
      context.dbName ? `当前连接/库名: ${context.dbName}` : '',
      '当你生成 SQL（或 Redis 命令）时，请用 ```sql 代码块包裹，确保语法符合目标数据库方言。',
      context.schemaSummary
        ? `当前数据库表结构摘要：\n${context.schemaSummary.slice(0, 4000)}`
        : ''
    ]
    return lines.filter(Boolean).join('\n')
  }

  return base
}

export class AiService {
  private controllers = new Map<string, AbortController>()

  async streamChat(
    requestId: string,
    provider: AiProviderConfig,
    request: AiChatRequest,
    callbacks: AiStreamCallbacks
  ): Promise<void> {
    const controller = new AbortController()
    this.controllers.set(requestId, controller)

    const baseUrl = provider.baseUrl.replace(/\/+$/, '')
    const url = baseUrl.endsWith('/chat/completions')
      ? baseUrl
      : `${baseUrl}/chat/completions`

    const systemMessage: AiChatMessage = {
      role: 'system',
      content: buildSystemPrompt(request.context)
    }

    try {
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(provider.apiKey ? { Authorization: `Bearer ${provider.apiKey}` } : {})
        },
        body: JSON.stringify({
          model: provider.model,
          messages: [systemMessage, ...request.messages],
          temperature: provider.temperature ?? 0.2,
          stream: true
        }),
        signal: controller.signal
      })

      if (!response.ok) {
        const errText = await response.text()
        throw new Error(`模型接口返回 ${response.status}: ${errText.slice(0, 300)}`)
      }

      if (!response.body) {
        throw new Error('模型接口未返回响应流')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder('utf-8')
      let buffer = ''

      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const lines = buffer.split('\n')
        buffer = lines.pop() || ''

        for (const rawLine of lines) {
          const line = rawLine.trim()
          if (!line || !line.startsWith('data:')) continue
          const payload = line.slice(5).trim()
          if (payload === '[DONE]') {
            callbacks.onDone()
            return
          }
          try {
            const parsed = JSON.parse(payload) as {
              choices?: Array<{ delta?: { content?: string } }>
            }
            const delta = parsed.choices?.[0]?.delta?.content
            if (delta) {
              callbacks.onChunk(delta)
            }
          } catch {
            // 忽略非标准心跳行
          }
        }
      }

      callbacks.onDone()
    } catch (err) {
      if ((err as Error).name === 'AbortError') {
        callbacks.onDone()
        return
      }
      callbacks.onError(err instanceof Error ? err.message : String(err))
    } finally {
      this.controllers.delete(requestId)
    }
  }

  abort(requestId: string): void {
    const ctrl = this.controllers.get(requestId)
    if (ctrl) {
      ctrl.abort()
      this.controllers.delete(requestId)
    }
  }

  async testProvider(
    provider: Pick<AiProviderConfig, 'baseUrl' | 'apiKey' | 'model'>
  ): Promise<{ ok: boolean; latencyMs: number; message: string; models?: string[] }> {
    const start = Date.now()
    const baseUrl = provider.baseUrl.trim().replace(/\/+$/, '')
    if (!baseUrl) {
      return { ok: false, latencyMs: 0, message: '请先填写 API Base URL' }
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...(provider.apiKey?.trim() ? { Authorization: `Bearer ${provider.apiKey.trim()}` } : {})
    }

    // 1. 优先尝试 GET /models（既验证鉴权又可拉取可用模型列表）
    try {
      const modelsUrl = baseUrl.endsWith('/chat/completions')
        ? baseUrl.replace(/\/chat\/completions$/, '/models')
        : `${baseUrl}/models`
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 12000)
      const res = await fetch(modelsUrl, { method: 'GET', headers, signal: ctrl.signal })
      clearTimeout(timer)

      if (res.ok) {
        const json = (await res.json()) as { data?: Array<{ id?: string }> }
        const models = Array.isArray(json.data)
          ? json.data
              .map((m) => m.id)
              .filter((id): id is string => Boolean(id))
              .slice(0, 60)
          : []
        return {
          ok: true,
          latencyMs: Date.now() - start,
          message:
            models.length > 0
              ? `连接成功，获取到 ${models.length} 个可用模型`
              : '连接成功（接口鉴权通过）',
          models
        }
      }

      if (res.status === 401 || res.status === 403) {
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: `鉴权失败 (HTTP ${res.status})，请检查 API Key`
        }
      }
    } catch {
      // fallback to chat/completions probe
    }

    // 2. Fallback：发送最小化 chat/completions 探测
    try {
      const chatUrl = baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`
      const ctrl = new AbortController()
      const timer = setTimeout(() => ctrl.abort(), 15000)
      const res = await fetch(chatUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          model: provider.model || 'gpt-4o-mini',
          messages: [{ role: 'user', content: 'hi' }],
          max_tokens: 1,
          stream: false
        }),
        signal: ctrl.signal
      })
      clearTimeout(timer)
      if (!res.ok) {
        const txt = await res.text()
        return {
          ok: false,
          latencyMs: Date.now() - start,
          message: `连接失败 (HTTP ${res.status}): ${txt.slice(0, 160)}`
        }
      }
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: '连接测试通过'
      }
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err)
      }
    }
  }
}
