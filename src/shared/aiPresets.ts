import type { AiProviderConfig } from './types'

export interface AiProviderPreset {
  key: string
  name: string
  baseUrl: string
  model: string
  apiKeyPlaceholder?: string
  temperature?: number
  defaultInclude?: boolean
}

export const BUILTIN_AI_PRESETS: AiProviderPreset[] = [
  {
    key: 'deepseek-chat',
    name: 'DeepSeek (V3 / Chat)',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'deepseek-r1',
    name: 'DeepSeek (R1 推理)',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-reasoner',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'gemini-flash',
    name: 'Google Gemini (2.5 Flash)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-flash',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'gemini-pro',
    name: 'Google Gemini (2.5 Pro)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    model: 'gemini-2.5-pro',
    temperature: 0.2,
    defaultInclude: false
  },
  {
    key: 'qwen-plus',
    name: '通义千问 (Qwen Plus)',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'openai-gpt4o',
    name: 'OpenAI (GPT-4o mini)',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'zhipu-glm',
    name: '智谱清言 (GLM-4)',
    baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
    model: 'glm-4-plus',
    temperature: 0.2,
    defaultInclude: false
  },
  {
    key: 'ollama-local',
    name: '本地 Ollama (Qwen2.5 Coder)',
    baseUrl: 'http://127.0.0.1:11434/v1',
    model: 'qwen2.5-coder:7b',
    apiKeyPlaceholder: 'ollama',
    temperature: 0.2,
    defaultInclude: true
  },
  {
    key: 'vllm-internal',
    name: '内网 vLLM / OpenAI 兼容',
    baseUrl: 'http://127.0.0.1:8000/v1',
    model: 'Qwen2.5-Coder-32B-Instruct',
    temperature: 0.2,
    defaultInclude: false
  }
]

export function isProviderConfigured(p: AiProviderConfig): boolean {
  if (!p.baseUrl?.trim() || !p.model?.trim()) return false
  if (p.enabled === false) return false
  const isLocal = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?(\/|$)/i.test(p.baseUrl.trim())
  if (isLocal) {
    // 本地模型仅当用户显式开启 (enabled === true) 才展示，避免默认未部署的 Ollama 占位
    return p.enabled === true
  }
  // 云端模型必须填写了有效 API Key 才展示
  return Boolean(p.apiKey && p.apiKey.trim().length > 0)
}

export function createDefaultAiProviders(): AiProviderConfig[] {
  return BUILTIN_AI_PRESETS.filter((p) => p.defaultInclude).map((p, idx) => ({
    id: `preset-${p.key}`,
    name: p.name,
    baseUrl: p.baseUrl,
    apiKey: '',
    model: p.model,
    temperature: p.temperature ?? 0.2,
    isDefault: idx === 0,
    enabled: false
  }))
}

/**
 * 为老用户已有配置平滑补齐缺失的内置通用模型（按 baseUrl + model 去重，绝不覆盖已有项）
 */
export function mergeMissingBuiltinProviders(existing: AiProviderConfig[]): {
  providers: AiProviderConfig[]
  changed: boolean
} {
  const result = [...existing]
  const sig = new Set(
    existing.map((p) => `${p.baseUrl.replace(/\/+$/, '').toLowerCase()}|${p.model.toLowerCase()}`)
  )
  let changed = false

  for (const preset of BUILTIN_AI_PRESETS.filter((p) => p.defaultInclude)) {
    const key = `${preset.baseUrl.replace(/\/+$/, '').toLowerCase()}|${preset.model.toLowerCase()}`
    if (!sig.has(key)) {
      sig.add(key)
      result.push({
        id: `preset-${preset.key}`,
        name: preset.name,
        baseUrl: preset.baseUrl,
        apiKey: '',
        model: preset.model,
        temperature: preset.temperature ?? 0.2,
        isDefault: result.length === 0,
        enabled: false
      })
      changed = true
    }
  }

  return { providers: result, changed }
}
