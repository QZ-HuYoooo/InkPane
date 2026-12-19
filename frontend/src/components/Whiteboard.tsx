import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import type { ExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { AppState, BinaryFiles, ExcalidrawImperativeAPI } from '@excalidraw/excalidraw/types';
import { AlertCircle, ArrowUpLeft, Check, Loader2, RefreshCw } from 'lucide-react';
import { fetchBoard, saveBoard, type BoardResponse } from '../api/board';
import { useReaderStore } from '../store/useReaderStore';
import { resolveBoardSnippets, syncBoardMediaTheme } from './whiteboardMedia';
import {
  buildSaveSignature, extractAnchorFromSelection, pruneUnusedFiles, sanitizeAppState,
  type AnchorCustomData,
} from './whiteboardUtils';

type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

const AUTO_SAVE_DELAY_MS = 800;

export function Whiteboard() {
  const selectedPaperId = useReaderStore((s) => s.selectedPaperId);
  const theme = useReaderStore((s) => s.theme);
  const pendingBoardSnippets = useReaderStore((s) => s.pendingBoardSnippets);
  const clearBoardSnippets = useReaderStore((s) => s.clearBoardSnippets);
  const jumpFromWhiteboard = useReaderStore((s) => s.jumpFromWhiteboard);

  const [excalidrawAPI, setExcalidrawAPI] = useState<ExcalidrawImperativeAPI | null>(null);
  const [loadedBoard, setLoadedBoard] = useState<BoardResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [saveStatus, setSaveStatus] = useState<SaveStatus>('idle');
  const [selectedAnchor, setSelectedAnchor] = useState<AnchorCustomData | null>(null);

  const loadedPaperIdRef = useRef<string | null>(null);
  const sceneInitializedRef = useRef(false);
  const lastSavedSigRef = useRef<string>('');
  const saveTimerRef = useRef<number | null>(null);
  const pendingSaveRef = useRef<{
    paperId: string;
    elements: ExcalidrawElement[];
    appState: Record<string, unknown>;
    files: Record<string, unknown>;
  } | null>(null);
  const snippetSlotRef = useRef(0);

  const clearSaveTimer = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
  }, []);

  const flushPendingSave = useCallback(() => {
    clearSaveTimer();
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    void saveBoard(
      pending.paperId,
      { elements: pending.elements, app_state: pending.appState, files: pending.files },
      { keepalive: true },
    ).catch(() => { /* ignore unmount flush errors */ });
  }, [clearSaveTimer]);

  // Load persisted whiteboard whenever the selected paper changes
  useEffect(() => {
    flushPendingSave();
    loadedPaperIdRef.current = null;
    sceneInitializedRef.current = false;
    lastSavedSigRef.current = '';
    setSelectedAnchor(null);
    setExcalidrawAPI(null);
    setSaveStatus('idle');
    setLoadError(null);

    if (!selectedPaperId) {
      setLoadedBoard(null);
      setIsLoading(false);
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setLoadedBoard(null);

    void fetchBoard(selectedPaperId, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        loadedPaperIdRef.current = selectedPaperId;
        snippetSlotRef.current = Math.floor(data.elements.length / 2);
        setLoadedBoard(data);
        setSaveStatus(data.updated_at ? 'saved' : 'idle');
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setLoadError(err instanceof Error ? err.message : '无法加载白板数据');
        setIsLoading(false);
      });

    return () => {
      controller.abort();
      flushPendingSave();
    };
  }, [selectedPaperId, reloadNonce, flushPendingSave]);

  const scheduleSave = useCallback(
    (
      paperId: string,
      elements: readonly ExcalidrawElement[],
      appState: Record<string, unknown>,
      files: BinaryFiles | undefined,
      signature: string,
    ) => {
      clearSaveTimer();
      setSaveStatus('saving');
      const snapshotElements = elements.filter((el) => !el.isDeleted);
      const snapshotState = sanitizeAppState(appState);
      const snapshotFiles = pruneUnusedFiles(snapshotElements, files);
      pendingSaveRef.current = {
        paperId,
        elements: snapshotElements,
        appState: snapshotState,
        files: snapshotFiles,
      };

      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null;
        pendingSaveRef.current = null;
        void saveBoard(paperId, { elements: snapshotElements, app_state: snapshotState, files: snapshotFiles })
          .then(() => {
            if (loadedPaperIdRef.current !== paperId) return;
            lastSavedSigRef.current = signature;
            setSaveStatus('saved');
          })
          .catch(() => {
            if (loadedPaperIdRef.current === paperId) setSaveStatus('error');
          });
      }, AUTO_SAVE_DELAY_MS);
    },
    [clearSaveTimer],
  );

  // Consume queued "Send to Whiteboard" snippets for the active paper
  useEffect(() => {
    if (!excalidrawAPI || !selectedPaperId || !loadedBoard || loadedBoard.paper_id !== selectedPaperId) return;
    const matching = pendingBoardSnippets.filter((s) => s.paperId === selectedPaperId);
    if (matching.length === 0) return;

    let cancelled = false;
    void (async () => {
      await new Promise<void>((resolve) => { window.requestAnimationFrame(() => resolve()); });
      if (cancelled || loadedPaperIdRef.current !== selectedPaperId) return;

      const initialLive = excalidrawAPI.getSceneElements();
      if (initialLive.length === 0) snippetSlotRef.current = 0;

      const { elements: added, files: newFiles } = await resolveBoardSnippets(matching, snippetSlotRef.current, theme);
      if (cancelled || loadedPaperIdRef.current !== selectedPaperId) return;

      // Always read the live scene (never fall back to stale loadedBoard.elements)
      const baseElements = excalidrawAPI.getSceneElements();
      snippetSlotRef.current += matching.length;
      const nextElements = [...baseElements, ...added];

      if (newFiles.length > 0) excalidrawAPI.addFiles(newFiles);
      excalidrawAPI.updateScene({ elements: nextElements });
      excalidrawAPI.scrollToContent(added, { fitToViewport: false, animate: true });
      clearBoardSnippets(matching.map((s) => s.id));

      const currentAppState = excalidrawAPI.getAppState() as unknown as Record<string, unknown>;
      const currentFiles = excalidrawAPI.getFiles();
      sceneInitializedRef.current = true;
      scheduleSave(
        selectedPaperId, nextElements, currentAppState, currentFiles,
        buildSaveSignature(nextElements, currentAppState, currentFiles),
      );
    })();

    return () => { cancelled = true; };
  }, [excalidrawAPI, selectedPaperId, loadedBoard, pendingBoardSnippets, theme, clearBoardSnippets, scheduleSave]);

  // Upgrade legacy equation/table PNGs & math SVGs when board loads
  useEffect(() => {
    if (!excalidrawAPI || !selectedPaperId || !loadedBoard || loadedBoard.paper_id !== selectedPaperId) return;
    let cancelled = false;
    void (async () => {
      const res = await syncBoardMediaTheme(
        excalidrawAPI.getSceneElements(),
        excalidrawAPI.getFiles(),
        theme,
      );
      if (cancelled || loadedPaperIdRef.current !== selectedPaperId) return;
      const needsBgFix =
        excalidrawAPI.getAppState().viewBackgroundColor?.toLowerCase() === '#121316';
      if (!res && !needsBgFix) return;
      if (res) excalidrawAPI.addFiles(res.files);
      const updatedById = new Map((res?.elements ?? []).map((el) => [el.id, el]));
      const mergedElements = res
        ? excalidrawAPI.getSceneElements().map((live) => updatedById.get(live.id) ?? live)
        : undefined;
      excalidrawAPI.updateScene({
        ...(mergedElements ? { elements: mergedElements } : {}),
        ...(needsBgFix ? { appState: { viewBackgroundColor: '#FFFFFF' } } : {}),
      });
    })();
    return () => { cancelled = true; };
  }, [excalidrawAPI, loadedBoard, selectedPaperId, theme]);

  const handleSceneChange = useCallback(
    (elements: readonly ExcalidrawElement[], appState: AppState, files: BinaryFiles) => {
      const anchor = extractAnchorFromSelection(elements, appState.selectedElementIds);
      setSelectedAnchor((prev) =>
        prev?.blockId === anchor?.blockId && prev?.page === anchor?.page && prev?.paperId === anchor?.paperId
          ? prev
          : anchor,
      );

      const paperId = loadedPaperIdRef.current;
      if (!paperId || paperId !== selectedPaperId) return;

      const rawState = appState as unknown as Record<string, unknown>;
      const sig = buildSaveSignature(elements, rawState, files);
      if (!sceneInitializedRef.current) {
        sceneInitializedRef.current = true;
        lastSavedSigRef.current = sig;
        return;
      }
      if (sig !== lastSavedSigRef.current) {
        scheduleSave(paperId, elements, rawState, files, sig);
      }
    },
    [selectedPaperId, scheduleSave],
  );

  const initialData = useMemo(() => {
    if (!loadedBoard || loadedBoard.paper_id !== selectedPaperId) return undefined;
    const safeState = sanitizeAppState(loadedBoard.app_state);
    const viewBackgroundColor =
      typeof safeState.viewBackgroundColor === 'string' &&
      safeState.viewBackgroundColor.toLowerCase() !== '#121316'
        ? safeState.viewBackgroundColor
        : '#FFFFFF';
    return {
      elements: loadedBoard.elements as unknown as readonly ExcalidrawElement[],
      appState: { ...safeState, viewBackgroundColor },
      files: (loadedBoard.files ?? {}) as BinaryFiles,
    };
  }, [loadedBoard, selectedPaperId]);

  const renderTopRightUI = useCallback(() => {
    if (saveStatus === 'idle') return null;
    const label = saveStatus === 'saving' ? '保存中…' : saveStatus === 'saved' ? '已保存' : '保存失败';
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex h-8 items-center gap-1.5 rounded border border-border bg-surface px-2.5 text-[11px] font-medium text-muted"
      >
        {saveStatus === 'saving' && <Loader2 className="h-3 w-3 animate-spin text-muted" />}
        {saveStatus === 'saved' && <Check className="h-3 w-3 text-ink" />}
        {saveStatus === 'error' && <AlertCircle className="h-3 w-3 text-muted" />}
        <span className={saveStatus === 'saved' ? 'text-ink' : undefined}>{label}</span>
      </div>
    );
  }, [saveStatus]);

  if (!selectedPaperId) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-xs text-muted">
        请先选择一篇论文以打开白板
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 bg-canvas p-6 text-center">
        <AlertCircle className="h-4 w-4 text-muted" />
        <p className="text-xs text-muted">{loadError}</p>
        <button
          type="button"
          onClick={() => setReloadNonce((n) => n + 1)}
          className="inline-flex items-center gap-1 rounded border border-border bg-surface px-2.5 py-1 text-xs text-ink hover:border-accent"
        >
          <RefreshCw className="h-3 w-3" />
          <span>重试</span>
        </button>
      </div>
    );
  }

  if (isLoading || !loadedBoard || loadedBoard.paper_id !== selectedPaperId) {
    return (
      <div className="flex h-full items-center justify-center gap-2 bg-canvas text-xs text-muted">
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
        <span>正在加载白板…</span>
      </div>
    );
  }

  return (
    <div className="relative h-full w-full overflow-hidden bg-canvas">
      {selectedAnchor && (
        <div className="pointer-events-auto absolute left-1/2 top-16 z-30 flex -translate-x-1/2 items-center gap-2 rounded border border-border bg-surface px-2.5 py-1 shadow-sm">
          <span className="font-mono text-[11px] text-muted">
            [P.{selectedAnchor.page} #{selectedAnchor.blockId}]
          </span>
          <button
            type="button"
            onClick={() => jumpFromWhiteboard(selectedAnchor.blockId, selectedAnchor.page)}
            className="inline-flex items-center gap-1 rounded border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent"
          >
            <ArrowUpLeft className="h-3 w-3" />
            <span>跳转回原文</span>
          </button>
        </div>
      )}

      <Excalidraw
        key={selectedPaperId}
        excalidrawAPI={(api) => setExcalidrawAPI(api)}
        theme={theme}
        initialData={initialData}
        onChange={handleSceneChange}
        renderTopRightUI={renderTopRightUI}
        UIOptions={{
          canvasActions: {
            toggleTheme: false,
          },
        }}
      />
    </div>
  );
}
