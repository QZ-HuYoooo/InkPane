import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { Check, Copy, Loader2, MessageSquarePlus, Pin } from 'lucide-react';
import { lookupWord, type WordLookupResponse } from '../api/translate';
import { useTextSelection } from '../hooks/useTextSelection';
import { useReaderStore } from '../store/useReaderStore';

interface LookupPopoverProps {
  containerRef: RefObject<HTMLElement | null>;
}

const SOURCE_LABELS: Record<WordLookupResponse['source'], string> = {
  ecdict: 'ECDICT',
  builtin: '内置词典',
  cache: '本地缓存',
  llm: 'LLM',
  fallback: '本地提示',
};

function formatPhonetic(raw: string): string {
  const t = raw.trim();
  if (!t) return '';
  if ((t.startsWith('/') && t.endsWith('/')) || (t.startsWith('[') && t.endsWith(']'))) {
    return t;
  }
  return `/${t}/`;
}

export function LookupPopover({ containerRef }: LookupPopoverProps) {
  const popoverRef = useRef<HTMLDivElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const [result, setResult] = useState<WordLookupResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);

  const selectedPaperId = useReaderStore((s) => s.selectedPaperId);
  const activeBlockId = useReaderStore((s) => s.activeBlockId);
  const paperContent = useReaderStore((s) => s.paperContent);
  const currentPage = useReaderStore((s) => s.currentPage);
  const enqueueBoardSnippet = useReaderStore((s) => s.enqueueBoardSnippet);

  const clearTimer = useCallback(() => {
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
      feedbackTimerRef.current = null;
    }
  }, []);

  const handleDismiss = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    clearTimer();
    setResult(null);
    setIsLoading(false);
    setError(null);
    setCopied(false);
    setFeedback(null);
  }, [clearTimer]);

  const { anchor } = useTextSelection(containerRef, popoverRef, handleDismiss);

  const showFeedback = useCallback(
    (message: string, isCopy = false) => {
      clearTimer();
      setCopied(isCopy);
      setFeedback(message);
      feedbackTimerRef.current = window.setTimeout(() => {
        setCopied(false);
        setFeedback(null);
        feedbackTimerRef.current = null;
      }, 1800);
    },
    [clearTimer],
  );

  useEffect(() => {
    if (!anchor) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);
    setResult(null);
    setCopied(false);
    setFeedback(null);

    void lookupWord(anchor.query, anchor.context, controller.signal)
      .then((data) => {
        if (controller.signal.aborted) return;
        setResult(data);
        setIsLoading(false);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        setError(err instanceof Error ? err.message : '查词失败');
        setIsLoading(false);
      });

    return () => controller.abort();
  }, [anchor]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  if (!anchor) return null;

  const meaningText = result?.meaning?.trim() ?? '';
  const phoneticText = result?.phonetic ? formatPhonetic(result.phonetic) : '';

  const handleCopy = () => {
    const payload = `${anchor.query}${meaningText ? ` — ${meaningText}` : ''}`;
    void navigator.clipboard
      ?.writeText(payload)
      .then(() => showFeedback('已复制到剪贴板', true))
      .catch(() => showFeedback('复制失败'));
  };

  const handleSendToWhiteboard = () => {
    if (!selectedPaperId) {
      showFeedback('请先选择论文');
      return;
    }
    const targetPage = anchor.page ?? currentPage;
    const blockId =
      anchor.blockId ??
      paperContent?.blocks.find((b) => b.page === targetPage)?.block_id ??
      activeBlockId ??
      paperContent?.blocks[0]?.block_id ??
      `p${targetPage}_b1`;
    const text = `${anchor.query}${meaningText ? `\n${meaningText}` : ''}`;
    enqueueBoardSnippet({
      paperId: selectedPaperId,
      blockId,
      page: targetPage,
      text,
    });
    showFeedback('已发送到白板');
  };

  return (
    <div
      ref={popoverRef}
      role="dialog"
      aria-label="词句查询"
      style={{
        left: `${anchor.left}px`,
        top: `${anchor.top}px`,
        transform: anchor.placement === 'above' ? 'translateY(-100%)' : undefined,
      }}
      className="fixed z-50 w-[300px] rounded border border-border bg-surface p-3 shadow-sm"
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <span className="break-words text-sm font-semibold text-ink line-clamp-2">
            {anchor.query}
          </span>
          {result?.pos && (
            <span className="shrink-0 rounded border border-border bg-canvas px-1.5 py-0.5 text-[11px] text-muted">
              {result.pos}
            </span>
          )}
        </div>
        {result && (
          <span className="shrink-0 rounded border border-border bg-canvas px-1.5 py-0.5 text-[10px] text-muted">
            {SOURCE_LABELS[result.source]}
          </span>
        )}
      </div>

      {phoneticText && (
        <div className="mt-1 font-mono text-xs text-muted">{phoneticText}</div>
      )}

      <div className="mt-2 min-h-[24px]">
        {isLoading ? (
          <div className="flex items-center gap-1.5 text-xs text-muted">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            <span>查询中…</span>
          </div>
        ) : error ? (
          <p className="text-xs leading-relaxed text-muted">{error}</p>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-ink">
              {meaningText || '暂无释义'}
            </p>
            {result?.note && (
              <p className="mt-1 text-[11px] leading-snug text-muted">{result.note}</p>
            )}
          </>
        )}
      </div>

      <div className="mt-3 flex items-center gap-1.5 border-t border-border pt-2">
        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 rounded border border-border bg-canvas px-2 py-1 text-[11px] text-ink transition-colors hover:bg-accent-tint"
        >
          {copied ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
          <span>{copied ? '已复制' : '复制'}</span>
        </button>
        <button
          type="button"
          onClick={handleSendToWhiteboard}
          className="inline-flex items-center gap-1 rounded border border-border bg-canvas px-2 py-1 text-[11px] text-ink transition-colors hover:bg-accent-tint"
        >
          <Pin className="h-3 w-3" />
          <span>发送到白板</span>
        </button>
        <button
          type="button"
          onClick={() => showFeedback('批注功能将在后续版本启用')}
          className="inline-flex items-center gap-1 rounded border border-border bg-canvas px-2 py-1 text-[11px] text-ink transition-colors hover:bg-accent-tint"
        >
          <MessageSquarePlus className="h-3 w-3" />
          <span>添加批注</span>
        </button>
      </div>

      {feedback && <div className="mt-1.5 text-[11px] text-muted">{feedback}</div>}
    </div>
  );
}
