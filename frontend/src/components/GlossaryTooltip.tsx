import React, { useMemo, useRef, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import type { GlossaryItem } from '../types/paper';

interface GlossaryTermBadgeProps {
  item: GlossaryItem;
  onJump: (item: GlossaryItem) => void;
}

export function GlossaryTermBadge({ item, onJump }: GlossaryTermBadgeProps) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{
    left: number;
    top: number;
    placement: 'top' | 'bottom';
  }>({ left: 12, top: 0, placement: 'top' });
  const triggerRef = useRef<HTMLSpanElement | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  const clearCloseTimer = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openPopover = () => {
    clearCloseTimer();
    const el = triggerRef.current;
    if (el) {
      const rect = el.getBoundingClientRect();
      const tooltipWidth = Math.min(256, window.innerWidth - 24);
      const placement: 'top' | 'bottom' = rect.top < 170 ? 'bottom' : 'top';
      const rawLeft = rect.left + rect.width / 2 - tooltipWidth / 2;
      const clampedLeft = Math.max(
        12,
        Math.min(rawLeft, window.innerWidth - tooltipWidth - 12),
      );
      const top = placement === 'top' ? rect.top - 8 : rect.bottom + 8;
      setCoords({ left: clampedLeft, top, placement });
    }
    setOpen(true);
  };

  const scheduleClose = () => {
    clearCloseTimer();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 120);
  };

  return (
    <span
      ref={triggerRef}
      className="relative inline-block"
      onMouseEnter={openPopover}
      onMouseLeave={scheduleClose}
      onFocus={openPopover}
      onBlur={scheduleClose}
    >
      <span
        tabIndex={0}
        role="button"
        aria-label={`${item.term}: ${item.full_name}`}
        className="cursor-help border-b border-dotted border-accent font-medium text-ink outline-none focus-visible:bg-accent-tint"
      >
        {item.term}
      </span>

      {open && (
        <span
          role="tooltip"
          onMouseEnter={clearCloseTimer}
          onMouseLeave={scheduleClose}
          style={{
            left: `${coords.left}px`,
            top: `${coords.top}px`,
            transform: coords.placement === 'top' ? 'translateY(-100%)' : 'none',
          }}
          className="fixed z-50 block w-64 max-w-[calc(100vw-24px)] rounded border border-border bg-surface p-2.5 text-left text-xs leading-normal shadow-sm"
        >
          <span className="flex items-baseline justify-between gap-2">
            <span className="font-semibold text-ink">{item.term}</span>
            <span className="truncate text-[11px] text-muted">
              {item.full_name}
            </span>
          </span>
          <span className="mt-1 block text-xs leading-relaxed text-ink">
            {item.definition}
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setOpen(false);
              onJump(item);
            }}
            className="mt-2 inline-flex items-center gap-1 rounded border border-border bg-canvas px-2 py-0.5 text-[11px] font-medium text-accent transition-colors hover:bg-accent-tint"
          >
            <span>跳转至第 {item.first_page} 页</span>
            <ArrowUpRight className="h-3 w-3" />
          </button>
        </span>
      )}
    </span>
  );
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

interface CompiledGlossary {
  regex: RegExp;
  byTerm: Map<string, GlossaryItem>;
}

function compileGlossary(glossary: GlossaryItem[]): CompiledGlossary | null {
  const valid = glossary.filter((item) => item.term.trim().length > 0);
  if (valid.length === 0) return null;

  const sorted = [...valid].sort((a, b) => b.term.length - a.term.length);
  const byTerm = new Map<string, GlossaryItem>();
  for (const item of sorted) {
    if (!byTerm.has(item.term)) {
      byTerm.set(item.term, item);
    }
  }
  const pattern = sorted.map((item) => escapeRegExp(item.term)).join('|');
  const regex = new RegExp(`(?<![A-Za-z0-9_])(${pattern})(?![A-Za-z0-9_])`, 'g');
  return { regex, byTerm };
}

export function renderTextWithGlossary(
  text: string,
  glossary: GlossaryItem[],
  onJump: (item: GlossaryItem) => void,
): React.ReactNode {
  const compiled = compileGlossary(glossary);
  if (!compiled) return text;
  return splitTextWithCompiled(text, compiled, onJump);
}

function splitTextWithCompiled(
  text: string,
  compiled: CompiledGlossary,
  onJump: (item: GlossaryItem) => void,
): React.ReactNode {
  const { regex, byTerm } = compiled;
  regex.lastIndex = 0;

  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = null;

  while ((match = regex.exec(text)) !== null) {
    const matchedTerm = match[1];
    const item = byTerm.get(matchedTerm);
    if (!item) continue;

    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    parts.push(
      <GlossaryTermBadge
        key={`${item.term}-${match.index}`}
        item={item}
        onJump={onJump}
      />,
    );
    lastIndex = match.index + matchedTerm.length;
  }

  if (parts.length === 0) return text;
  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts;
}

const SKIP_TAGS = new Set(['code', 'pre', 'svg', 'math', 'script', 'style']);

function isKatexNode(element: React.ReactElement): boolean {
  const props = element.props as { className?: unknown };
  return typeof props.className === 'string' && props.className.includes('katex');
}

function walkNodes(
  node: React.ReactNode,
  compiled: CompiledGlossary,
  onJump: (item: GlossaryItem) => void,
): React.ReactNode {
  if (typeof node === 'string') {
    return splitTextWithCompiled(node, compiled, onJump);
  }
  if (Array.isArray(node)) {
    return node.map((child, idx) => (
      <React.Fragment key={idx}>{walkNodes(child, compiled, onJump)}</React.Fragment>
    ));
  }
  if (React.isValidElement(node)) {
    if (typeof node.type === 'string' && SKIP_TAGS.has(node.type)) {
      return node;
    }
    if (isKatexNode(node)) {
      return node;
    }
    const props = node.props as { children?: React.ReactNode };
    if (props.children === undefined) {
      return node;
    }
    return React.cloneElement(node, undefined, walkNodes(props.children, compiled, onJump));
  }
  return node;
}

export function useGlossaryHighlighter(
  glossary: GlossaryItem[],
  onJump: (item: GlossaryItem) => void,
): (nodes: React.ReactNode) => React.ReactNode {
  const compiled = useMemo(() => compileGlossary(glossary), [glossary]);
  return useMemo(() => {
    if (!compiled) return (nodes: React.ReactNode) => nodes;
    return (nodes: React.ReactNode) => walkNodes(nodes, compiled, onJump);
  }, [compiled, onJump]);
}
