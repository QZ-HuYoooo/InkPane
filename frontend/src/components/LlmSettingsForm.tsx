import { useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  RotateCcw,
} from 'lucide-react';
import type { LlmSettings, LlmTestResponse } from '../api/settings';
import {
  LLM_PROVIDER_PRESETS,
  type ProviderPreset,
} from './settingsPresets';

export interface SaveNotice {
  ok: boolean;
  message: string;
}

interface LlmSettingsFormProps {
  settings: LlmSettings | null;
  baseUrl: string;
  apiKey: string;
  model: string;
  isSaving: boolean;
  isTesting: boolean;
  isResetting: boolean;
  saveNotice: SaveNotice | null;
  testResult: LlmTestResponse | null;
  onBaseUrlChange: (value: string) => void;
  onApiKeyChange: (value: string) => void;
  onModelChange: (value: string) => void;
  onApplyPreset: (preset: ProviderPreset) => void;
  onSelectCustom: () => void;
  onSave: (event: FormEvent) => void;
  onClearApiKey: () => void;
  onTest: () => void;
  onReset: () => void;
}

export function LlmSettingsForm({
  settings,
  baseUrl,
  apiKey,
  model,
  isSaving,
  isTesting,
  isResetting,
  saveNotice,
  testResult,
  onBaseUrlChange,
  onApiKeyChange,
  onModelChange,
  onApplyPreset,
  onSelectCustom,
  onSave,
  onClearApiKey,
  onTest,
  onReset,
}: LlmSettingsFormProps) {
  const [showApiKey, setShowApiKey] = useState(false);
  const [isCustomMode, setIsCustomMode] = useState(false);
  const baseUrlInputRef = useRef<HTMLInputElement | null>(null);
  const busy = isSaving || isTesting || isResetting;
  const trimmedBaseUrl = baseUrl.trim();
  const matchesNamedPreset = LLM_PROVIDER_PRESETS.some(
    (preset) => preset.baseUrl === trimmedBaseUrl,
  );
  const isCustomActive =
    isCustomMode || (trimmedBaseUrl !== '' && !matchesNamedPreset);

  const handleCustomClick = () => {
    setIsCustomMode(true);
    onSelectCustom();
    baseUrlInputRef.current?.focus();
    baseUrlInputRef.current?.select();
  };

  return (
    <form onSubmit={onSave} className="space-y-5 p-5">
      <div className="space-y-2">
        <span className="block text-xs font-medium text-muted">快捷预设</span>
        <div className="flex flex-wrap gap-1.5">
          {LLM_PROVIDER_PRESETS.map((preset) => {
            const active = !isCustomMode && trimmedBaseUrl === preset.baseUrl;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => {
                  setIsCustomMode(false);
                  onApplyPreset(preset);
                }}
                className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
                  active
                    ? 'border-accent bg-accent-tint text-ink'
                    : 'border-border bg-canvas text-muted hover:text-ink'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={handleCustomClick}
            className={`rounded border px-2.5 py-1 text-xs font-medium transition-colors ${
              isCustomActive
                ? 'border-accent bg-accent-tint text-ink'
                : 'border-border bg-canvas text-muted hover:text-ink'
            }`}
          >
            其他
          </button>
        </div>
      </div>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="llm-base-url" className="block text-xs font-medium text-ink">
            Base URL
          </label>
          <input
            ref={baseUrlInputRef}
            id="llm-base-url"
            type="text"
            value={baseUrl}
            onChange={(e) => onBaseUrlChange(e.target.value)}
            placeholder="https://api.openai.com/v1"
            className="w-full rounded border border-border bg-canvas px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="llm-api-key" className="block text-xs font-medium text-ink">
              API Key
            </label>
            {settings?.source === 'database' && settings.has_api_key && (
              <button
                type="button"
                disabled={busy}
                onClick={onClearApiKey}
                className="text-[11px] text-muted underline-offset-2 transition-colors hover:text-ink hover:underline disabled:opacity-50"
              >
                清除密钥
              </button>
            )}
          </div>
          <div className="relative">
            <input
              id="llm-api-key"
              type={showApiKey ? 'text' : 'password'}
              autoComplete="off"
              value={apiKey}
              onChange={(e) => onApiKeyChange(e.target.value)}
              placeholder={
                settings?.has_api_key ? '留空则保持现有密钥不变' : 'sk-...'
              }
              className="w-full rounded border border-border bg-canvas py-2 pl-3 pr-9 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowApiKey((v) => !v)}
              aria-label={showApiKey ? '隐藏 API Key' : '显示 API Key'}
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted transition-colors hover:text-ink"
            >
              {showApiKey ? (
                <EyeOff className="h-3.5 w-3.5" />
              ) : (
                <Eye className="h-3.5 w-3.5" />
              )}
            </button>
          </div>
          {settings?.has_api_key && (
            <p className="text-[11px] text-muted">
              当前已保存：{settings.api_key_masked}（留空则保持现有密钥不变）
            </p>
          )}
        </div>

        <div className="space-y-1.5">
          <label htmlFor="llm-model" className="block text-xs font-medium text-ink">
            Model
          </label>
          <input
            id="llm-model"
            type="text"
            value={model}
            onChange={(e) => onModelChange(e.target.value)}
            placeholder="gpt-4o-mini"
            className="w-full rounded border border-border bg-canvas px-3 py-2 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
        </div>
      </div>

      {testResult && (
        <div
          role="status"
          className={`flex items-start gap-2 rounded border px-3 py-2 text-xs ${
            testResult.ok
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-ink'
          }`}
        >
          {testResult.ok ? (
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink" />
          ) : (
            <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          )}
          <div className="min-w-0 flex-1">
            <p className="break-words">{testResult.message}</p>
            {testResult.latency_ms > 0 && (
              <p className="mt-0.5 text-[11px] tabular-nums text-muted">
                响应耗时 {testResult.latency_ms} ms
                {testResult.model ? ` · ${testResult.model}` : ''}
              </p>
            )}
          </div>
        </div>
      )}

      {saveNotice && (
        <div
          role="status"
          className={`flex items-center gap-2 rounded border px-3 py-2 text-xs ${
            saveNotice.ok
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-ink'
          }`}
        >
          {saveNotice.ok ? (
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-ink" />
          ) : (
            <AlertCircle className="h-3.5 w-3.5 shrink-0 text-muted" />
          )}
          <span>{saveNotice.message}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onTest}
            className="inline-flex h-8 items-center gap-1.5 rounded border border-border bg-canvas px-3 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isTesting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            <span>测试连接</span>
          </button>

          {settings?.source === 'database' && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setIsCustomMode(false);
                onReset();
              }}
              className="inline-flex h-8 items-center gap-1.5 rounded border border-border bg-canvas px-3 text-xs font-medium text-muted transition-colors hover:border-accent hover:text-ink disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isResetting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RotateCcw className="h-3.5 w-3.5" />
              )}
              <span>恢复默认 (.env)</span>
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded border border-accent bg-accent px-4 text-xs font-medium text-accent-fg transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {isSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
          <span>保存配置</span>
        </button>
      </div>
    </form>
  );
}
