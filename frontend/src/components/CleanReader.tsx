import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Components } from 'react-markdown';
import 'katex/dist/katex.min.css';
import { useLazyTranslation } from '../hooks/useLazyTranslation';
import { useReaderStore } from '../store/useReaderStore';
import type { Block, GlossaryItem } from '../types/paper';
import { CleanReaderBlock } from './CleanReaderBlock';
import { useGlossaryHighlighter } from './GlossaryTooltip';

interface CleanReaderProps {
  mode?: 'source' | 'translation';
}

export function CleanReader({ mode = 'translation' }: CleanReaderProps) {
  const isTranslationMode = mode === 'translation';
  const paperContent = useReaderStore((s) => s.paperContent);
  const activeBlockId = useReaderStore((s) => s.activeBlockId);
  const syncSource = useReaderStore((s) => s.syncSource);
  const syncNonce = useReaderStore((s) => s.syncNonce);
  const zoom = useReaderStore((s) => s.zoom);
  const translatingBlocks = useReaderStore((s) => s.translatingBlocks);
  const translationErrors = useReaderStore((s) => s.translationErrors);
  const llmUnconfigured = useReaderStore((s) => s.llmUnconfigured);
  const openSettings = useReaderStore((s) => s.openSettings);
  const selectBlock = useReaderStore((s) => s.selectBlock);
  const setCurrentPage = useReaderStore((s) => s.setCurrentPage);
  const enqueueBoardSnippet = useReaderStore((s) => s.enqueueBoardSnippet);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressObserverUntilRef = useRef<number>(0);
  const [peekOriginals, setPeekOriginals] = useState<Record<string, boolean>>({});
  const [dismissedLlmNotice, setDismissedLlmNotice] = useState(false);

  const { requestTranslate } = useLazyTranslation(
    containerRef,
    isTranslationMode ? (paperContent?.paper_id ?? null) : null,
    isTranslationMode ? (paperContent?.blocks ?? []) : [],
  );

  useEffect(() => {
    setPeekOriginals({});
    setDismissedLlmNotice(false);
  }, [paperContent?.paper_id]);

  useEffect(() => {
    if (llmUnconfigured) setDismissedLlmNotice(false);
  }, [llmUnconfigured]);

  const handleGlossaryJump = useCallback(
    (item: GlossaryItem) => {
      selectBlock(item.first_block_id, 'glossary', item.first_page);
    },
    [selectBlock],
  );

  const highlightGlossary = useGlossaryHighlighter(
    paperContent?.glossary ?? [],
    handleGlossaryJump,
  );

  const proseComponents = useMemo<Components>(
    () => ({
      p: ({ children }) => (
        <p className="leading-[1.75] text-ink [&:not(:last-child)]:mb-3">
          {highlightGlossary(children)}
        </p>
      ),
      li: ({ children }) => (
        <li className="leading-[1.75] text-ink">{highlightGlossary(children)}</li>
      ),
      strong: ({ children }) => (
        <strong className="font-semibold text-ink">{highlightGlossary(children)}</strong>
      ),
      em: ({ children }) => <em className="italic text-ink">{highlightGlossary(children)}</em>,
      ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
      ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
      code: ({ children }) => (
        <code className="rounded border border-border bg-surface px-1 py-0.5 font-mono text-[0.88em] text-ink">
          {children}
        </code>
      ),
    }),
    [highlightGlossary],
  );

  const tableComponents = useMemo<Components>(
    () => ({
      table: ({ children }) => (
        <div className="my-1 overflow-x-auto">
          <table className="w-full border-collapse border border-border text-xs text-ink">
            {children}
          </table>
        </div>
      ),
      thead: ({ children }) => <thead className="bg-surface">{children}</thead>,
      th: ({ children }) => (
        <th className="border border-border px-3 py-2 text-left font-semibold text-ink">
          {highlightGlossary(children)}
        </th>
      ),
      td: ({ children }) => (
        <td className="border border-border px-3 py-1.5 text-ink">
          {highlightGlossary(children)}
        </td>
      ),
    }),
    [highlightGlossary],
  );

  const headingComponents = useMemo<Components>(
    () => ({ p: ({ children }) => <>{highlightGlossary(children)}</> }),
    [highlightGlossary],
  );

  // Sync scroll when another pane or glossary triggers a block jump
  useEffect(() => {
    if (!activeBlockId || syncSource === mode) return;
    const container = containerRef.current;
    if (!container) return;
    suppressObserverUntilRef.current = Date.now() + 700;
    const target = container.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(activeBlockId)}"]`,
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeBlockId, syncSource, syncNonce, mode]);

  // Observe visible blocks to update currentPage on scroll
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !paperContent) return;
    const elements = container.querySelectorAll<HTMLElement>('[data-block-id]');
    if (elements.length === 0) return;

    const visiblePages = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const pageAttr = entry.target.getAttribute('data-page');
          if (!pageAttr) continue;
          if (entry.isIntersecting) visiblePages.set(entry.target, Number(pageAttr));
          else visiblePages.delete(entry.target);
        }
        if (Date.now() < suppressObserverUntilRef.current) return;
        if (visiblePages.size > 0) {
          const minPage = Math.min(...visiblePages.values());
          if (Number.isFinite(minPage)) setCurrentPage(minPage);
        }
      },
      { root: container, rootMargin: '-10% 0px -65% 0px', threshold: 0 },
    );

    elements.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [paperContent, setCurrentPage]);

  const handleBlockClick = useCallback(
    (block: Block) => {
      if (window.getSelection()?.toString().trim()) return;
      selectBlock(block.block_id, mode, block.page);
    },
    [selectBlock, mode],
  );

  const togglePeek = useCallback((blockId: string) => {
    setPeekOriginals((prev) => ({ ...prev, [blockId]: !prev[blockId] }));
  }, []);

  const handleSendToWhiteboard = useCallback(
    (block: Block, displaySnippet: string) => {
      if (!paperContent) return;
      enqueueBoardSnippet({
        paperId: paperContent.paper_id,
        blockId: block.block_id,
        page: block.page,
        text: displaySnippet,
        blockType: block.type,
        imagePath: block.image_path,
      });
    },
    [paperContent, enqueueBoardSnippet],
  );

  if (!paperContent) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-xs text-muted">
        暂无加载的论文内容
      </div>
    );
  }

  const fontSizePx = Math.round(15 * Math.max(0.8, Math.min(1.4, zoom / 100)));

  return (
    <div
      ref={containerRef}
      className="inkpane-scroll relative h-full overflow-y-auto bg-canvas"
    >
      <div className="sticky top-0 z-10 border-b border-border bg-canvas">
        <div className="flex items-center justify-between px-6 py-1.5">
          <span className="text-[11px] font-medium tracking-wide text-muted">
            {isTranslationMode
              ? 'Clean Translation / 译文'
              : 'Transcribed Source / 英文原文'}
          </span>
          <span className="text-[11px] tabular-nums text-muted">
            {paperContent.blocks.length} blocks
          </span>
        </div>
        {isTranslationMode && llmUnconfigured && !dismissedLlmNotice && (
          <div className="flex items-center justify-between gap-2 border-t border-border bg-surface px-6 py-1 text-[11px] text-muted">
            <span className="truncate">
              未配置翻译 API，当前显示原文；配置后即可自动翻译
            </span>
            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                onClick={openSettings}
                className="rounded border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink transition-colors hover:border-accent"
              >
                前往设置
              </button>
              <button
                type="button"
                aria-label="关闭提示"
                onClick={() => setDismissedLlmNotice(true)}
                className="rounded p-0.5 text-muted hover:text-ink"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      <article
        className="mx-auto max-w-[720px] space-y-4 px-8 py-8"
        style={{ fontSize: `${fontSizePx}px` }}
      >
        {paperContent.blocks.map((block, index) => (
          <CleanReaderBlock
            key={block.block_id}
            mode={mode}
            block={block}
            isFirstBlock={index === 0}
            isActive={activeBlockId === block.block_id}
            translated={
              isTranslationMode ? paperContent.translations[block.block_id] : undefined
            }
            isPeeking={isTranslationMode && Boolean(peekOriginals[block.block_id])}
            isTranslating={
              isTranslationMode && Boolean(translatingBlocks[block.block_id])
            }
            blockError={
              isTranslationMode ? translationErrors[block.block_id] : undefined
            }
            llmUnconfigured={isTranslationMode && llmUnconfigured}
            headingComponents={headingComponents}
            proseComponents={proseComponents}
            tableComponents={tableComponents}
            onSelect={handleBlockClick}
            onTogglePeek={togglePeek}
            onRequestTranslate={requestTranslate}
            onSendToWhiteboard={handleSendToWhiteboard}
          />
        ))}
      </article>
    </div>
  );
}
