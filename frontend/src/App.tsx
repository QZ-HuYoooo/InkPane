import { useCallback, useEffect, useRef } from 'react';
import { AlertCircle, Loader2, RefreshCw } from 'lucide-react';
import { fetchPaperContent, fetchPapers } from './api/papers';
import { PaneToolbar } from './components/PaneToolbar';
import { SettingsPage } from './components/SettingsPage';
import { SplitLayout } from './components/SplitLayout';
import { TopHeader } from './components/TopHeader';
import { useReaderStore } from './store/useReaderStore';

export function App() {
  const theme = useReaderStore((state) => state.theme);
  const isSettingsOpen = useReaderStore((state) => state.isSettingsOpen);
  const selectedPaperId = useReaderStore((state) => state.selectedPaperId);
  const paperContent = useReaderStore((state) => state.paperContent);
  const isLoadingPaper = useReaderStore((state) => state.isLoadingPaper);
  const paperError = useReaderStore((state) => state.paperError);

  const setPapers = useReaderStore((state) => state.setPapers);
  const setSelectedPaperId = useReaderStore((state) => state.setSelectedPaperId);
  const setPaperContent = useReaderStore((state) => state.setPaperContent);
  const setPaperLoading = useReaderStore((state) => state.setPaperLoading);
  const setPaperError = useReaderStore((state) => state.setPaperError);

  const glossarySearchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const loadPapersList = useCallback(
    async (signal?: AbortSignal) => {
      setPaperLoading(true);
      setPaperError(null);
      try {
        const list = await fetchPapers(signal);
        setPapers(list);
        if (list.length > 0) {
          const current = useReaderStore.getState().selectedPaperId;
          if (!current || !list.some((p) => p.id === current)) {
            setSelectedPaperId(list[0].id);
          }
        } else {
          setPaperContent(null);
          setPaperLoading(false);
        }
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setPaperError(
            error instanceof Error ? error.message : 'Unable to load papers',
          );
          setPaperLoading(false);
        }
      }
    },
    [setPaperContent, setPaperError, setPaperLoading, setPapers, setSelectedPaperId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadPapersList(controller.signal);
    return () => controller.abort();
  }, [loadPapersList]);

  useEffect(() => {
    if (!selectedPaperId) {
      return;
    }
    const controller = new AbortController();

    async function loadContent(paperId: string) {
      setPaperLoading(true);
      setPaperError(null);
      try {
        const content = await fetchPaperContent(paperId, controller.signal);
        setPaperContent(content);
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setPaperError(
            error instanceof Error
              ? error.message
              : 'Unable to load paper content',
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setPaperLoading(false);
        }
      }
    }

    void loadContent(selectedPaperId);
    return () => controller.abort();
  }, [selectedPaperId, setPaperContent, setPaperError, setPaperLoading]);

  const handleFocusGlossarySearch = useCallback(() => {
    glossarySearchRef.current?.focus();
    glossarySearchRef.current?.select();
  }, []);

  return (
    <div className="flex h-full flex-col overflow-hidden bg-canvas text-ink">
      <TopHeader onFocusGlossarySearch={handleFocusGlossarySearch} />

      {isSettingsOpen && <SettingsPage />}

      <div className={isSettingsOpen ? 'hidden' : 'flex min-h-0 flex-1 flex-col'}>
        <PaneToolbar />

        {paperError ? (
          <main className="flex flex-1 items-center justify-center p-6">
            <div className="w-full max-w-md rounded border border-border bg-surface p-6 text-center">
              <AlertCircle className="mx-auto h-5 w-5 text-muted" />
              <h1 className="mt-3 text-sm font-semibold text-ink">
                无法加载论文数据
              </h1>
              <p className="mt-1.5 text-xs leading-relaxed text-muted">
                {paperError}
              </p>
              <button
                type="button"
                onClick={() => void loadPapersList()}
                className="mt-4 inline-flex items-center gap-1.5 rounded border border-border bg-canvas px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>重试</span>
              </button>
            </div>
          </main>
        ) : isLoadingPaper && !paperContent ? (
          <main className="flex flex-1 items-center justify-center p-6">
            <div className="flex items-center gap-2 text-xs text-muted">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>正在加载论文工作区…</span>
            </div>
          </main>
        ) : (
          <SplitLayout glossarySearchRef={glossarySearchRef} />
        )}
      </div>
    </div>
  );
}

export default App;
