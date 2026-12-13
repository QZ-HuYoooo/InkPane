import { useCallback, useEffect, useRef, type RefObject } from 'react';
import { translateBlock, TranslationError } from '../api/translate';
import { useReaderStore } from '../store/useReaderStore';
import type { Block } from '../types/paper';

const MAX_CONCURRENCY = 2;

export function isTranslatableBlock(block: Block): boolean {
  return block.type === 'heading' || block.type === 'text';
}

export function useLazyTranslation(
  containerRef: RefObject<HTMLDivElement | null>,
  paperId: string | null,
  blocks: Block[],
) {
  const llmUnconfigured = useReaderStore((s) => s.llmUnconfigured);

  const paperIdRef = useRef<string | null>(paperId);
  const queueRef = useRef<string[]>([]);
  const queuedSetRef = useRef<Set<string>>(new Set());
  const inFlightRef = useRef<Set<string>>(new Set());
  const controllersRef = useRef<Map<string, AbortController>>(new Map());

  paperIdRef.current = paperId;

  const clearQueue = useCallback(() => {
    queueRef.current = [];
    queuedSetRef.current.clear();
  }, []);

  const abortAll = useCallback(() => {
    clearQueue();
    for (const controller of controllersRef.current.values()) {
      controller.abort();
    }
    controllersRef.current.clear();
    inFlightRef.current.clear();
  }, [clearQueue]);

  const runNext = useCallback(() => {
    const activePaperId = paperIdRef.current;
    if (!activePaperId) return;

    while (
      inFlightRef.current.size < MAX_CONCURRENCY &&
      queueRef.current.length > 0
    ) {
      const blockId = queueRef.current.shift();
      if (!blockId) break;
      queuedSetRef.current.delete(blockId);

      const state = useReaderStore.getState();
      if (state.paperContent?.paper_id !== activePaperId) continue;
      if (state.paperContent.translations[blockId]?.trim()) continue;
      if (inFlightRef.current.has(blockId)) continue;

      const controller = new AbortController();
      inFlightRef.current.add(blockId);
      controllersRef.current.set(blockId, controller);
      state.setBlockTranslating(blockId, true);

      void translateBlock(activePaperId, blockId, controller.signal)
        .then((result) => {
          if (paperIdRef.current !== activePaperId) return;
          const store = useReaderStore.getState();
          if (result.translated_text && result.translated_text.trim().length > 0) {
            store.setBlockTranslation(blockId, result.translated_text);
          } else {
            store.setBlockTranslating(blockId, false);
          }
        })
        .catch((err: unknown) => {
          if (paperIdRef.current !== activePaperId) return;
          const store = useReaderStore.getState();
          if (err instanceof DOMException && err.name === 'AbortError') {
            store.setBlockTranslating(blockId, false);
            return;
          }
          if (
            err instanceof TranslationError &&
            (err.code === 'llm_not_configured' || err.status === 503)
          ) {
            store.setLlmUnconfigured(true);
            clearQueue();
            store.setBlockTranslating(blockId, false);
            return;
          }
          const message =
            err instanceof Error && err.message ? err.message : '翻译失败';
          store.setBlockTranslationError(blockId, message);
        })
        .finally(() => {
          inFlightRef.current.delete(blockId);
          controllersRef.current.delete(blockId);
          runNext();
        });
    }
  }, [clearQueue]);

  const enqueue = useCallback(
    (blockId: string, manual: boolean) => {
      const activePaperId = paperIdRef.current;
      if (!activePaperId) return;

      const state = useReaderStore.getState();
      if (state.paperContent?.paper_id !== activePaperId) return;
      if (state.paperContent.translations[blockId]?.trim()) return;
      if (!manual && state.llmUnconfigured) return;
      if (inFlightRef.current.has(blockId) || queuedSetRef.current.has(blockId)) {
        return;
      }

      if (manual && state.llmUnconfigured) {
        state.setLlmUnconfigured(false);
      }

      queuedSetRef.current.add(blockId);
      if (manual) {
        queueRef.current.unshift(blockId);
      } else {
        queueRef.current.push(blockId);
      }
      runNext();
    },
    [runNext],
  );

  // Abort in-flight requests when switching papers or unmounting
  useEffect(() => {
    return () => {
      abortAll();
    };
  }, [paperId, abortAll]);

  // Observe visible heading/text blocks for lazy translation
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !paperId || llmUnconfigured || blocks.length === 0) {
      return;
    }

    const translatableIds = new Set(
      blocks.filter(isTranslatableBlock).map((b) => b.block_id),
    );
    if (translatableIds.size === 0) return;

    const elements = container.querySelectorAll<HTMLElement>('[data-block-id]');
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const state = useReaderStore.getState();
        if (state.llmUnconfigured) return;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const blockId = entry.target.getAttribute('data-block-id');
          if (!blockId || !translatableIds.has(blockId)) continue;
          if (state.paperContent?.translations[blockId]?.trim()) continue;
          if (state.translationErrors[blockId]) continue;
          enqueue(blockId, false);
        }
      },
      { root: container, rootMargin: '120px 0px 240px 0px', threshold: 0 },
    );

    elements.forEach((el) => {
      const id = el.getAttribute('data-block-id');
      if (id && translatableIds.has(id)) {
        observer.observe(el);
      }
    });

    return () => observer.disconnect();
  }, [containerRef, paperId, blocks, llmUnconfigured, enqueue]);

  const requestTranslate = useCallback(
    (blockId: string) => enqueue(blockId, true),
    [enqueue],
  );

  return { requestTranslate };
}
