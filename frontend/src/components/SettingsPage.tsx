import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { AlertCircle, ArrowLeft, Loader2, ShieldCheck } from 'lucide-react';
import {
  fetchLlmSettings,
  resetLlmSettings,
  testLlmSettings,
  updateLlmSettings,
  type LlmSettings,
  type LlmTestResponse,
} from '../api/settings';
import { useReaderStore } from '../store/useReaderStore';
import { LlmSettingsForm, type SaveNotice } from './LlmSettingsForm';
import { getLlmStatusBadge, type ProviderPreset } from './settingsPresets';

export function SettingsPage() {
  const closeSettings = useReaderStore((s) => s.closeSettings);

  const [settings, setSettings] = useState<LlmSettings | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [model, setModel] = useState('');

  const [isSaving, setIsSaving] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isResetting, setIsResetting] = useState(false);
  const [saveNotice, setSaveNotice] = useState<SaveNotice | null>(null);
  const [testResult, setTestResult] = useState<LlmTestResponse | null>(null);

  const loadSettings = useCallback(async (signal?: AbortSignal) => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const data = await fetchLlmSettings(signal);
      setSettings(data);
      setBaseUrl(data.base_url);
      setModel(data.model);
      setApiKey('');
    } catch (err: unknown) {
      if ((err as Error).name !== 'AbortError') {
        setLoadError(
          err instanceof Error ? err.message : '无法加载翻译 API 设置',
        );
      }
    } finally {
      if (!signal?.aborted) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadSettings(controller.signal);
    return () => controller.abort();
  }, [loadSettings]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSettings();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [closeSettings]);

  const handleApplyPreset = (preset: ProviderPreset) => {
    setBaseUrl(preset.baseUrl);
    setModel(preset.model);
    setSaveNotice(null);
    setTestResult(null);
  };

  const handleSelectCustom = () => {
    setSaveNotice(null);
    setTestResult(null);
  };

  const handleSave = async (event: FormEvent) => {
    event.preventDefault();
    setIsSaving(true);
    setSaveNotice(null);
    try {
      const updated = await updateLlmSettings({
        base_url: baseUrl.trim(),
        model: model.trim(),
        ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
      });
      setSettings(updated);
      setBaseUrl(updated.base_url);
      setModel(updated.model);
      setApiKey('');
      if (updated.configured) {
        useReaderStore.getState().setLlmUnconfigured(false);
      }
      setSaveNotice({
        ok: true,
        message: '配置已保存，返回阅读后将自动启用翻译',
      });
    } catch (err: unknown) {
      setSaveNotice({
        ok: false,
        message: err instanceof Error ? err.message : '保存配置失败',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleClearApiKey = async () => {
    setIsSaving(true);
    setSaveNotice(null);
    setTestResult(null);
    try {
      const updated = await updateLlmSettings({ clear_api_key: true });
      setSettings(updated);
      setApiKey('');
      setSaveNotice({ ok: true, message: '已清除本地保存的 API Key' });
    } catch (err: unknown) {
      setSaveNotice({
        ok: false,
        message: err instanceof Error ? err.message : '清除密钥失败',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleTest = async () => {
    setIsTesting(true);
    setTestResult(null);
    setSaveNotice(null);
    try {
      const res = await testLlmSettings({
        base_url: baseUrl.trim() || undefined,
        model: model.trim() || undefined,
        api_key: apiKey.trim() || undefined,
      });
      setTestResult(res);
    } catch (err: unknown) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '连接测试失败',
        latency_ms: 0,
        model: model.trim(),
      });
    } finally {
      setIsTesting(false);
    }
  };

  const handleReset = async () => {
    setIsResetting(true);
    setSaveNotice(null);
    setTestResult(null);
    try {
      const updated = await resetLlmSettings();
      setSettings(updated);
      setBaseUrl(updated.base_url);
      setModel(updated.model);
      setApiKey('');
      if (updated.configured) {
        useReaderStore.getState().setLlmUnconfigured(false);
      }
      setSaveNotice({ ok: true, message: '已恢复为 .env 默认配置' });
    } catch (err: unknown) {
      setSaveNotice({
        ok: false,
        message: err instanceof Error ? err.message : '恢复默认配置失败',
      });
    } finally {
      setIsResetting(false);
    }
  };

  const status = getLlmStatusBadge(settings);

  return (
    <main className="inkpane-scroll h-full flex-1 overflow-y-auto bg-canvas">
      <div className="mx-auto max-w-[680px] space-y-6 px-6 py-8">
        <div className="space-y-2">
          <button
            type="button"
            onClick={closeSettings}
            className="inline-flex items-center gap-1.5 rounded border border-border bg-surface px-2.5 py-1 text-xs font-medium text-muted transition-colors hover:border-accent hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>返回阅读</span>
          </button>
          <div>
            <h1 className="text-lg font-semibold tracking-tight text-ink">
              设置
            </h1>
            <p className="mt-0.5 text-xs text-muted">
              配置本地翻译 API 与服务商参数，保存后立即生效
            </p>
          </div>
        </div>

        <section className="rounded border border-border bg-surface">
          <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3.5">
            <h2 className="text-sm font-semibold text-ink">
              翻译 API (OpenAI 兼容)
            </h2>
            <span
              className={`rounded border px-2 py-0.5 text-[11px] font-medium ${
                status.configured
                  ? 'border-accent bg-accent-tint text-ink'
                  : 'border-border bg-canvas text-muted'
              }`}
            >
              {status.label}
            </span>
          </div>

          {isLoading ? (
            <div className="flex items-center justify-center gap-2 px-5 py-12 text-xs text-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在读取当前配置…</span>
            </div>
          ) : loadError ? (
            <div className="space-y-3 px-5 py-8 text-center">
              <AlertCircle className="mx-auto h-5 w-5 text-muted" />
              <p className="text-xs text-muted">{loadError}</p>
              <button
                type="button"
                onClick={() => void loadSettings()}
                className="inline-flex items-center gap-1.5 rounded border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent"
              >
                重试
              </button>
            </div>
          ) : (
            <LlmSettingsForm
              settings={settings}
              baseUrl={baseUrl}
              apiKey={apiKey}
              model={model}
              isSaving={isSaving}
              isTesting={isTesting}
              isResetting={isResetting}
              saveNotice={saveNotice}
              testResult={testResult}
              onBaseUrlChange={setBaseUrl}
              onApiKeyChange={setApiKey}
              onModelChange={setModel}
              onApplyPreset={handleApplyPreset}
              onSelectCustom={handleSelectCustom}
              onSave={(e) => void handleSave(e)}
              onClearApiKey={() => void handleClearApiKey()}
              onTest={() => void handleTest()}
              onReset={() => void handleReset()}
            />
          )}
        </section>

        <div className="flex items-start gap-2.5 rounded border border-border bg-canvas px-4 py-3 text-xs text-muted">
          <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-muted" />
          <p className="leading-relaxed">
            本地优先隐私说明：以上翻译 API 参数与密钥仅保存在本地{' '}
            <code className="rounded border border-border bg-surface px-1 py-0.5 font-mono text-[11px] text-ink">
              data/app.db
            </code>
            （已配置在{' '}
            <code className="font-mono text-[11px] text-ink">.gitignore</code>{' '}
            中），不会上传至任何第三方服务器或提交至 Git 仓库。
          </p>
        </div>
      </div>
    </main>
  );
}
