import type { LlmSettings } from '../api/settings';

export interface ProviderPreset {
  id: string;
  label: string;
  baseUrl: string;
  model: string;
}

export const LLM_PROVIDER_PRESETS: readonly ProviderPreset[] = [
  {
    id: 'openai',
    label: 'OpenAI',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseUrl: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
  },
  {
    id: 'siliconflow',
    label: 'SiliconFlow',
    baseUrl: 'https://api.siliconflow.cn/v1',
    model: 'Qwen/Qwen2.5-7B-Instruct',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    model: 'openai/gpt-4o-mini',
  },
  {
    id: 'ollama',
    label: 'Ollama (本地)',
    baseUrl: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
  },
] as const;

export function getLlmStatusBadge(settings: LlmSettings | null): {
  label: string;
  configured: boolean;
} {
  if (!settings || !settings.configured) {
    return { label: '未配置', configured: false };
  }
  if (settings.source === 'database') {
    return { label: '已配置 · 本地设置', configured: true };
  }
  return { label: '已配置 · 环境变量', configured: true };
}
