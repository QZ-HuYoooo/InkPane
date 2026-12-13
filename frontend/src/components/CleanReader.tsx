import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import 'katex/dist/katex.min.css';
import { useReaderStore } from '../store/useReaderStore';
import type { Block, GlossaryItem } from '../types/paper';
import { useGlossaryHighlighter } from './GlossaryTooltip';

const REMARK_PLUGINS = [remarkMath, remarkGfm];
const REHYPE_PLUGINS = [rehypeKatex];

function formatEquationMarkdown(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$')) {
    return trimmed;
  }
  return `$$\n${trimmed}\n$$`;
}

function getHeadingClass(text: string, isFirstBlock: boolean): string {
  const clean = text.trim().replace(/^#+\s*/, '');
  if (isFirstBlock && !/^\d+\./.test(clean)) {
    return 'text-2xl font-semibold tracking-tight text-ink leading-snug';
  }
  if (/^\d+\.\d+/.test(clean)) {
    return 'text-base font-semibold tracking-tight text-ink leading-snug mt-2';
  }
  return 'text-xl font-semibold tracking-tight text-ink leading-snug mt-3';
}

export function CleanReader() {
  const paperContent = useReaderStore((s) => s.paperContent);
  const activeBlockId = useReaderStore((s) => s.activeBlockId);
  const syncSource = useReaderStore((s) => s.syncSource);
  const syncNonce = useReaderStore((s) => s.syncNonce);
  const zoom = useReaderStore((s) => s.zoom);
  const selectBlock = useReaderStore((s) => s.selectBlock);
  const setCurrentPage = useReaderStore((s) => s.setCurrentPage);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [peekOriginals, setPeekOriginals] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setPeekOriginals({});
  }, [paperContent?.paper_id]);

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
    () => ({
      p: ({ children }) => <>{highlightGlossary(children)}</>,
    }),
    [highlightGlossary],
  );

  const suppressObserverUntilRef = useRef<number>(0);

  // Sync scroll when another pane or glossary triggers a block jump
  useEffect(() => {
    if (!activeBlockId || syncSource === 'translation') return;
    const container = containerRef.current;
    if (!container) return;
    suppressObserverUntilRef.current = Date.now() + 700;
    const target = container.querySelector<HTMLElement>(
      `[data-block-id="${CSS.escape(activeBlockId)}"]`,
    );
    target?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [activeBlockId, syncSource, syncNonce]);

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

  if (!paperContent) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-xs text-muted">
        暂无加载的论文内容
      </div>
    );
  }

  const fontSizePx = Math.round(15 * Math.max(0.8, Math.min(1.4, zoom / 100)));

  const handleBlockClick = (block: Block) => {
    if (window.getSelection()?.toString().trim()) return;
    selectBlock(block.block_id, 'translation', block.page);
  };

  const togglePeek = (blockId: string) =>
    setPeekOriginals((prev) => ({ ...prev, [blockId]: !prev[blockId] }));

  return (
    <div
      ref={containerRef}
      className="inkpane-scroll relative h-full overflow-y-auto bg-canvas"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-canvas px-6 py-1.5">
        <span className="text-[11px] font-medium tracking-wide text-muted">
          Clean Translation / 译文
        </span>
        <span className="text-[11px] tabular-nums text-muted">
          {paperContent.blocks.length} blocks
        </span>
      </div>

      <article
        className="mx-auto max-w-[720px] space-y-4 px-8 py-8"
        style={{ fontSize: `${fontSizePx}px` }}
      >
        {paperContent.blocks.map((block, index) => {
          const isActive = activeBlockId === block.block_id;
          const translated = paperContent.translations[block.block_id];
          const hasTranslation = Boolean(translated && translated.trim().length > 0);
          const isPeeking = Boolean(peekOriginals[block.block_id]);

          return (
            <section
              key={block.block_id}
              data-block-id={block.block_id}
              data-page={block.page}
              onClick={() => handleBlockClick(block)}
              className={`group relative cursor-pointer rounded-r border-l-2 py-2 pl-4 pr-3 transition-colors ${
                isActive
                  ? 'border-accent bg-accent-tint'
                  : 'border-transparent hover:border-border'
              }`}
            >
              {block.type === 'heading' && (
                <div className={getHeadingClass(translated ?? block.raw_text, index === 0)}>
                  <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={headingComponents}>
                    {(translated ?? block.raw_text).replace(/^#+\s*/, '')}
                  </ReactMarkdown>
                </div>
              )}

              {block.type === 'text' && (
                <div>
                  <div className="mb-1 flex justify-end">
                    {hasTranslation ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          togglePeek(block.block_id);
                        }}
                        className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted opacity-0 transition-opacity hover:text-ink group-hover:opacity-100 focus:opacity-100"
                      >
                        {isPeeking ? '译文' : '原文'}
                      </button>
                    ) : (
                      <span className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted">
                        原文
                      </span>
                    )}
                  </div>
                  <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={proseComponents}>
                    {hasTranslation && !isPeeking ? translated : block.raw_text}
                  </ReactMarkdown>
                </div>
              )}

              {block.type === 'equation' && (
                <div className="my-1 overflow-x-auto text-center">
                  <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS}>
                    {formatEquationMarkdown(block.raw_text)}
                  </ReactMarkdown>
                </div>
              )}

              {block.type === 'figure' && (
                <figure className="my-1">
                  {block.image_path && (
                    <div className="flex justify-center rounded border border-border bg-surface p-3">
                      <img src={block.image_path} alt={block.raw_text} className="max-h-[420px] max-w-full object-contain" />
                    </div>
                  )}
                  <figcaption className="mt-2 text-center text-xs leading-relaxed text-muted">
                    {block.raw_text}
                  </figcaption>
                </figure>
              )}

              {block.type === 'table' && (
                <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS} components={tableComponents}>
                  {block.raw_text}
                </ReactMarkdown>
              )}
            </section>
          );
        })}
      </article>
    </div>
  );
}
