import { CornerUpRight, Loader2 } from 'lucide-react';
import ReactMarkdown, { type Components } from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import type { Block } from '../types/paper';

const REMARK_PLUGINS = [remarkMath, remarkGfm];
const REHYPE_PLUGINS = [rehypeKatex];

function formatEquationMarkdown(raw: string): string {
  let inner = raw.trim();
  if (inner.startsWith('$$') && inner.endsWith('$$') && inner.length > 4) {
    inner = inner.slice(2, -2).trim();
  }
  return `$$\n${inner}\n$$`;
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

interface CleanReaderBlockProps {
  mode?: 'source' | 'translation';
  block: Block;
  isFirstBlock: boolean;
  isActive: boolean;
  translated?: string;
  isPeeking: boolean;
  isTranslating: boolean;
  blockError?: string;
  llmUnconfigured: boolean;
  headingComponents: Components;
  proseComponents: Components;
  tableComponents: Components;
  onSelect: (block: Block) => void;
  onTogglePeek: (blockId: string) => void;
  onRequestTranslate: (blockId: string) => void;
  onSendToWhiteboard: (block: Block, displaySnippet: string) => void;
}

export function CleanReaderBlock({
  mode = 'translation',
  block,
  isFirstBlock,
  isActive,
  translated,
  isPeeking,
  isTranslating,
  blockError,
  llmUnconfigured,
  headingComponents,
  proseComponents,
  tableComponents,
  onSelect,
  onTogglePeek,
  onRequestTranslate,
  onSendToWhiteboard,
}: CleanReaderBlockProps) {
  const isSourceMode = mode === 'source';
  const hasTranslation = !isSourceMode && Boolean(translated && translated.trim().length > 0);
  const displaySnippet =
    hasTranslation && !isPeeking && translated ? translated : block.raw_text;
  const headingText = hasTranslation && translated ? translated : block.raw_text;

  const renderWhiteboardButton = () => (
    <button
      type="button"
      title="发送到白板"
      onClick={(e) => {
        e.stopPropagation();
        onSendToWhiteboard(block, displaySnippet);
      }}
      className={`inline-flex items-center gap-0.5 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted transition-opacity hover:border-accent hover:text-ink ${
        isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 focus:opacity-100'
      }`}
    >
      <CornerUpRight className="h-2.5 w-2.5" />
      <span>白板</span>
    </button>
  );

  const renderStatusControl = (compactHeading: boolean) => {
    if (isSourceMode) return null;
    if (hasTranslation) {
      if (compactHeading) return null;
      return (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onTogglePeek(block.block_id);
          }}
          className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted opacity-0 transition-opacity hover:text-ink group-hover:opacity-100 focus:opacity-100"
        >
          {isPeeking ? '译文' : '原文'}
        </button>
      );
    }
    if (isTranslating) {
      return (
        <span className="inline-flex items-center gap-1 rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          翻译中…
        </span>
      );
    }
    if (blockError || llmUnconfigured) {
      return (
        <button
          type="button"
          title={blockError || '点击尝试翻译'}
          onClick={(e) => {
            e.stopPropagation();
            onRequestTranslate(block.block_id);
          }}
          className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted transition-colors hover:text-ink"
        >
          {blockError ? '重试' : '翻译'}
        </button>
      );
    }
    if (compactHeading) return null;
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onRequestTranslate(block.block_id);
        }}
        className="rounded border border-border bg-surface px-1.5 py-0.5 text-[10px] text-muted transition-colors hover:text-ink"
      >
        原文
      </button>
    );
  };

  return (
    <section
      data-block-id={block.block_id}
      data-page={block.page}
      onClick={() => onSelect(block)}
      className={`group relative cursor-pointer rounded-r border-l-2 py-2 pl-4 pr-3 transition-colors ${
        isActive
          ? 'border-accent bg-accent-tint'
          : 'border-transparent hover:border-border'
      }`}
    >
      {block.type === 'heading' && (
        <div className="flex items-start justify-between gap-2">
          <div className={getHeadingClass(headingText, isFirstBlock)}>
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS}
              components={headingComponents}
            >
              {headingText.replace(/^#+\s*/, '')}
            </ReactMarkdown>
          </div>
          <div className="mt-1 flex shrink-0 items-center gap-1">
            {renderWhiteboardButton()}
            {renderStatusControl(true)}
          </div>
        </div>
      )}

      {block.type === 'text' && (
        <div>
          <div className="mb-1 flex items-center justify-end gap-1">
            {renderWhiteboardButton()}
            {renderStatusControl(false)}
          </div>
          <ReactMarkdown
            remarkPlugins={REMARK_PLUGINS}
            rehypePlugins={REHYPE_PLUGINS}
            components={proseComponents}
          >
            {hasTranslation && !isPeeking ? translated : block.raw_text}
          </ReactMarkdown>
        </div>
      )}

      {block.type === 'equation' && (
        <div className="relative my-1 overflow-x-auto text-center">
          <div className="mb-1 flex justify-end">{renderWhiteboardButton()}</div>
          {block.image_path ? (
            <div className="flex justify-center px-2 py-2">
              <img
                src={block.image_path}
                alt={block.raw_text || 'Equation'}
                className="max-h-[260px] max-w-full object-contain mix-blend-multiply dark:invert dark:hue-rotate-180 dark:mix-blend-screen dark:opacity-90"
              />
            </div>
          ) : (
            <ReactMarkdown remarkPlugins={REMARK_PLUGINS} rehypePlugins={REHYPE_PLUGINS}>
              {formatEquationMarkdown(block.raw_text)}
            </ReactMarkdown>
          )}
        </div>
      )}

      {block.type === 'figure' && (
        <figure className="my-1">
          <div className="mb-1 flex justify-end">{renderWhiteboardButton()}</div>
          {block.image_path && (
            <div className="flex justify-center rounded border border-border bg-surface p-3">
              <img
                src={block.image_path}
                alt={block.raw_text}
                className="max-h-[420px] max-w-full object-contain"
              />
            </div>
          )}
          <figcaption className="mt-2 text-center text-xs leading-relaxed text-muted">
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS}
              components={headingComponents}
            >
              {block.raw_text}
            </ReactMarkdown>
          </figcaption>
        </figure>
      )}

      {block.type === 'table' && (
        <div>
          <div className="mb-1 flex justify-end">{renderWhiteboardButton()}</div>
          {block.image_path ? (
            <figure className="my-1">
              <div className="flex justify-center rounded border border-border bg-canvas p-3">
                <img
                  src={block.image_path}
                  alt={block.raw_text || 'Table'}
                  className="max-h-[480px] max-w-full object-contain mix-blend-multiply dark:invert dark:hue-rotate-180 dark:mix-blend-screen dark:opacity-90"
                />
              </div>
              {block.raw_text && (
                <figcaption className="mt-2 text-center text-xs leading-relaxed text-muted">
                  <ReactMarkdown
                    remarkPlugins={REMARK_PLUGINS}
                    rehypePlugins={REHYPE_PLUGINS}
                    components={headingComponents}
                  >
                    {block.raw_text}
                  </ReactMarkdown>
                </figcaption>
              )}
            </figure>
          ) : (
            <ReactMarkdown
              remarkPlugins={REMARK_PLUGINS}
              rehypePlugins={REHYPE_PLUGINS}
              components={tableComponents}
            >
              {block.raw_text}
            </ReactMarkdown>
          )}
        </div>
      )}
    </section>
  );
}
