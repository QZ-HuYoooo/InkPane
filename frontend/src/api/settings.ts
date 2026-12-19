export type LlmSettingsSource = 'database' | 'env' | 'none';

export interface LlmSettings {
  configured: boolean;
  has_api_key: boolean;
  api_key_masked: string;
  base_url: string;
  model: string;
  source: LlmSettingsSource;
  updated_at: string | null;
}

export interface LlmSettingsUpdate {
  api_key?: string | null;
  base_url?: string | null;
  model?: string | null;
  clear_api_key?: boolean;
}

export interface LlmTestRequest {
  api_key?: string | null;
  base_url?: string | null;
  model?: string | null;
}

export interface LlmTestResponse {
  ok: boolean;
  message: string;
  latency_ms: number;
  model: string;
}

async function parseErrorDetail(
  response: Response,
  fallback: string,
): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown };
    if (typeof data.detail === 'string' && data.detail.trim()) {
      return data.detail.trim();
    }
    if (Array.isArray(data.detail) && data.detail.length > 0) {
      const first = data.detail[0] as { msg?: unknown };
      if (typeof first?.msg === 'string' && first.msg.trim()) {
        return first.msg.trim();
      }
    }
    if (
      data.detail &&
      typeof data.detail === 'object' &&
      'message' in data.detail
    ) {
      const msg = (data.detail as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim()) {
        return msg.trim();
      }
    }
  } catch {
    // Ignore non-JSON error payloads and fall back to status text.
  }
  return `${fallback} (${response.status})`;
}

export async function fetchLlmSettings(
  signal?: AbortSignal,
): Promise<LlmSettings> {
  const response = await fetch('/api/settings/llm', { signal });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, '无法读取翻译 API 设置'));
  }
  return (await response.json()) as LlmSettings;
}

export async function updateLlmSettings(
  payload: LlmSettingsUpdate,
): Promise<LlmSettings> {
  const response = await fetch('/api/settings/llm', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, '保存翻译 API 设置失败'));
  }
  return (await response.json()) as LlmSettings;
}

export async function resetLlmSettings(): Promise<LlmSettings> {
  const response = await fetch('/api/settings/llm', { method: 'DELETE' });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, '恢复默认设置失败'));
  }
  return (await response.json()) as LlmSettings;
}

export async function testLlmSettings(
  payload: LlmTestRequest,
): Promise<LlmTestResponse> {
  const response = await fetch('/api/settings/llm/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, '测试连接请求失败'));
  }
  return (await response.json()) as LlmTestResponse;
}
