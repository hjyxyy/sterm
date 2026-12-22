import type { AiProviderConfig } from './types'

export interface AiVendorPreset {
  id: string
  label: string
  baseUrl: string
  models: string[]
  requiresApiKey: boolean
  isCustom?: boolean
}

export const AI_VENDOR_PRESETS: AiVendorPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    models: ['deepseek-chat', 'deepseek-reasoner'],
    requiresApiKey: true
  },
  {
    id: 'gemini',
    label: 'Google Gemini (OpenAI 兼容)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    requiresApiKey: true
  },
  {
    id: 'qwen',
    label: '通义千问 (阿里云百炼)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    models: ['qwen-plus', 'qwen-max', 'qwen-coder-plus', 'qwen-turbo'],
    requiresApiKey: true
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    models: ['gpt-4o-mini', 'gpt-4o', 'o3-mini'],
    requiresApiKey: true
  },
  {
    id: 'zhipu',
    label: '智谱清言 (GLM)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    models: ['glm-4-plus', 'glm-4-flash', 'glm-4-air'],
    requiresApiKey: true
  },
  {
    id: 'ollama',
    label: '本地 Ollama',
    baseUrl: 'http://127.0.0.1:11434/v1',
    models: ['qwen2.5-coder:7b', 'deepseek-r1:8b', 'llama3.1:8b'],
    requiresApiKey: false
  },
  {
    id: 'custom',
    label: '自定义 OpenAI 兼容接口（内网 vLLM / 中转站）',
    baseUrl: '',
    models: [],
    requiresApiKey: false,
    isCustom: true
  }
]

export function detectVendorPreset(baseUrl: string): AiVendorPreset {
  const clean = baseUrl.trim().replace(/\/+$/, '').toLowerCase()
  const matched = AI_VENDOR_PRESETS.find(
    (v) => !v.isCustom && v.baseUrl.replace(/\/+$/, '').toLowerCase() === clean
  )
  return matched || AI_VENDOR_PRESETS[AI_VENDOR_PRESETS.length - 1]
}

export function isProviderConfigured(p: AiProviderConfig): boolean {
  if (!p.baseUrl?.trim() || !p.model?.trim()) return false
  if (p.enabled === false) return false
  return true
}

/**
 * 清理早期版本自动塞入但用户从未填过 Key 的空壳 preset-* 占位项
 */
export function pruneUnconfiguredAutoPresets(existing: AiProviderConfig[]): {
  providers: AiProviderConfig[]
  changed: boolean
} {
  const next = existing.filter((p) => {
    const isAutoPreset = p.id.startsWith('preset-')
    if (!isAutoPreset) return true
    if (p.enabled === true) return true
    if (p.apiKey && p.apiKey.trim().length > 0) return true
    return false
  })
  return { providers: next, changed: next.length !== existing.length }
}
