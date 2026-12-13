import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { useReaderStore } from './store/useReaderStore';

type HealthStatus = 'checking' | 'ok' | 'offline';

export function App() {
  const theme = useReaderStore((state) => state.theme);
  const toggleTheme = useReaderStore((state) => state.toggleTheme);
  const [health, setHealth] = useState<HealthStatus>('checking');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  useEffect(() => {
    const controller = new AbortController();

    async function checkHealth() {
      try {
        const response = await fetch('/api/health', {
          signal: controller.signal,
        });
        setHealth(response.ok ? 'ok' : 'offline');
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setHealth('offline');
        }
      }
    }

    void checkHealth();
    return () => controller.abort();
  }, []);

  const healthLabel =
    health === 'ok'
      ? 'API Ready'
      : health === 'checking'
        ? 'Checking API'
        : 'API Offline';

  const healthDotClass =
    health === 'ok'
      ? 'bg-emerald-500'
      : health === 'checking'
        ? 'bg-amber-400'
        : 'bg-muted';

  return (
    <div className="flex h-full flex-col bg-canvas text-ink">
      <header className="flex h-11 shrink-0 items-center justify-between border-b border-border bg-surface px-4">
        <div className="flex items-center gap-2.5">
          <span className="text-sm font-semibold tracking-tight text-ink">
            InkPane
          </span>
          <span className="h-3.5 w-px bg-border" aria-hidden="true" />
          <span className="text-xs text-muted">Workspace Bootstrap</span>
        </div>

        <div className="flex items-center gap-2">
          <div
            className="flex items-center gap-1.5 rounded border border-border bg-canvas px-2 py-1 text-xs text-muted"
            role="status"
            aria-live="polite"
          >
            <span
              className={`h-1.5 w-1.5 rounded-full ${healthDotClass}`}
              aria-hidden="true"
            />
            <span>{healthLabel}</span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex h-7 w-7 items-center justify-center rounded border border-border bg-canvas text-muted transition-colors hover:text-ink"
            aria-label={
              theme === 'dark' ? 'Switch to Day mode' : 'Switch to Night mode'
            }
            title={
              theme === 'dark' ? 'Switch to Day mode' : 'Switch to Night mode'
            }
          >
            {theme === 'dark' ? (
              <Sun className="h-3.5 w-3.5" />
            ) : (
              <Moon className="h-3.5 w-3.5" />
            )}
          </button>
        </div>
      </header>

      <main className="flex flex-1 items-center justify-center p-6">
        <section className="w-full max-w-md rounded border border-border bg-surface p-6">
          <p className="text-xs font-medium uppercase tracking-wider text-muted">
            InkPane
          </p>
          <h1 className="mt-1.5 text-base font-medium text-ink">
            Frontend shell initialized
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            Dual-pane reader, formula-safe translation view, and whiteboard
            workspace will mount here in upcoming phases.
          </p>
        </section>
      </main>
    </div>
  );
}

export default App;
