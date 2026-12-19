import { useCallback, useEffect, useState, type RefObject } from 'react';

export interface SelectionAnchor {
  query: string;
  context: string;
  left: number;
  top: number;
  placement: 'below' | 'above';
  blockId?: string;
  page?: number;
}

const MAX_QUERY_LEN = 240;
const MAX_CONTEXT_LEN = 280;
const POPOVER_WIDTH = 300;
const VIEWPORT_MARGIN = 12;

function extractSelectionText(selection: Selection, range: Range): string {
  const fragment = range.cloneContents();
  const hasKatex = Boolean(
    fragment.querySelector('.katex, .katex-mathml, annotation[encoding="application/x-tex"]'),
  );
  if (!hasKatex) {
    return selection.toString().replace(/\s+/g, ' ').trim();
  }

  // Replace KaTeX rendered nodes with their clean original LaTeX source
  const katexNodes = fragment.querySelectorAll('.katex-display, .katex');
  katexNodes.forEach((node) => {
    if (!node.isConnected && !fragment.contains(node)) return;
    const isDisplay = node.classList.contains('katex-display');
    const tex = node.querySelector('annotation[encoding="application/x-tex"]')?.textContent?.trim();
    if (tex) {
      const replacement = document.createTextNode(isDisplay ? `$$${tex}$$` : `$${tex}$`);
      node.replaceWith(replacement);
    }
  });

  // Remove any orphaned visual KaTeX spans if a partial formula was selected
  fragment.querySelectorAll('.katex-html').forEach((el) => el.remove());

  return (fragment.textContent ?? '').replace(/[ \t\r\n]+/g, ' ').trim();
}

function isIgnoredTarget(node: Node | null): boolean {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  return Boolean(
    el?.closest('input, textarea, button, select, [contenteditable="true"]'),
  );
}

function extractAnchorLocation(node: Node | null): {
  blockId?: string;
  page?: number;
} {
  const el = node instanceof Element ? node : node?.parentElement ?? null;
  if (!el) return {};

  const blockEl = el.closest<HTMLElement>('[data-block-id]');
  if (blockEl) {
    const blockId = blockEl.getAttribute('data-block-id') ?? undefined;
    const pageAttr = blockEl.getAttribute('data-page');
    const parsedPage = pageAttr ? Number(pageAttr) : NaN;
    return {
      blockId,
      page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : undefined,
    };
  }

  const pdfPageEl = el.closest<HTMLElement>('[data-pdf-page]');
  if (pdfPageEl) {
    const pageAttr = pdfPageEl.getAttribute('data-pdf-page');
    const parsedPage = pageAttr ? Number(pageAttr) : NaN;
    return {
      page: Number.isFinite(parsedPage) && parsedPage >= 1 ? parsedPage : undefined,
    };
  }

  return {};
}

function extractContext(anchorNode: Node | null, query: string): string {
  const el =
    anchorNode instanceof Element ? anchorNode : anchorNode?.parentElement ?? null;
  if (!el) return '';
  const block =
    el.closest(
      '[data-block-id], p, li, figcaption, td, th, section, .react-pdf__Page__textContent',
    ) ?? el;
  const normalized = (block.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (normalized.length <= MAX_CONTEXT_LEN) return normalized;

  const idx = normalized.toLowerCase().indexOf(query.toLowerCase());
  if (idx === -1) return normalized.slice(0, MAX_CONTEXT_LEN);
  const start = Math.max(0, idx - Math.floor((MAX_CONTEXT_LEN - query.length) / 2));
  return normalized.slice(start, start + MAX_CONTEXT_LEN).trim();
}

export function useTextSelection(
  containerRef: RefObject<HTMLElement | null>,
  popoverRef: RefObject<HTMLElement | null>,
  onDismiss?: () => void,
) {
  const [anchor, setAnchor] = useState<SelectionAnchor | null>(null);

  const clearAnchor = useCallback(() => {
    setAnchor(null);
    onDismiss?.();
  }, [onDismiss]);

  const captureSelection = useCallback(
    (event: Event) => {
      const container = containerRef.current;
      if (!container) return;
      const target = event.target as Node | null;
      if ((target && popoverRef.current?.contains(target)) || isIgnoredTarget(target)) {
        return;
      }

      const selection = window.getSelection();
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        clearAnchor();
        return;
      }

      const range = selection.getRangeAt(0);
      if (
        !container.contains(range.commonAncestorContainer) ||
        popoverRef.current?.contains(range.commonAncestorContainer) ||
        isIgnoredTarget(selection.anchorNode)
      ) {
        return;
      }

      const query = extractSelectionText(selection, range);
      if (!query || query.length > MAX_QUERY_LEN) {
        clearAnchor();
        return;
      }

      const rect = range.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      const maxLeft = Math.max(
        VIEWPORT_MARGIN,
        window.innerWidth - POPOVER_WIDTH - VIEWPORT_MARGIN,
      );
      const left = Math.max(
        VIEWPORT_MARGIN,
        Math.min(rect.left + rect.width / 2 - POPOVER_WIDTH / 2, maxLeft),
      );
      const placeAbove = rect.bottom + 180 > window.innerHeight && rect.top > 180;
      const top = placeAbove
        ? Math.max(VIEWPORT_MARGIN, rect.top - 8)
        : Math.min(window.innerHeight - VIEWPORT_MARGIN, rect.bottom + 8);

      const location = extractAnchorLocation(selection.anchorNode);
      const fallbackLocation =
        location.blockId || location.page
          ? location
          : extractAnchorLocation(range.commonAncestorContainer);

      setAnchor({
        query,
        context: extractContext(selection.anchorNode, query),
        left,
        top,
        placement: placeAbove ? 'above' : 'below',
        blockId: fallbackLocation.blockId,
        page: fallbackLocation.page,
      });
    },
    [containerRef, popoverRef, clearAnchor],
  );

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const onMouseUp = (e: MouseEvent) => captureSelection(e);
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearAnchor();
      else if (e.shiftKey || e.key.startsWith('Arrow')) captureSelection(e);
    };
    container.addEventListener('mouseup', onMouseUp);
    container.addEventListener('keyup', onKeyUp);
    return () => {
      container.removeEventListener('mouseup', onMouseUp);
      container.removeEventListener('keyup', onKeyUp);
    };
  }, [containerRef, captureSelection, clearAnchor]);

  useEffect(() => {
    if (!anchor) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') clearAnchor();
    };
    const onMouseDown = (e: MouseEvent) => {
      if (!popoverRef.current?.contains(e.target as Node)) clearAnchor();
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onMouseDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onMouseDown);
    };
  }, [anchor, popoverRef, clearAnchor]);

  return { anchor, clearAnchor };
}
