import { convertToExcalidrawElements, getSceneVersion } from '@excalidraw/excalidraw';
import type {
  ExcalidrawElement,
  FileId,
  OrderedExcalidrawElement,
} from '@excalidraw/excalidraw/element/types';
import type { BinaryFiles } from '@excalidraw/excalidraw/types';
import type { BoardSnippet, ThemeMode } from '../store/useReaderStore';
import type { BlockType } from '../types/paper';

export interface AnchorCustomData {
  paperId: string;
  blockId: string;
  page: number;
  mathSource?: string;
  isEquationBlock?: boolean;
  sourceImagePath?: string;
  blockType?: BlockType;
}

export type BoardMediaMeta = Pick<
  AnchorCustomData,
  'mathSource' | 'isEquationBlock' | 'sourceImagePath' | 'blockType'
>;

const MAX_SNIPPET_CHARS = 240;

export function sanitizeAppState(
  appState: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!appState || typeof appState !== 'object') return {};
  const result: Record<string, unknown> = {};

  if (typeof appState.viewBackgroundColor === 'string') {
    result.viewBackgroundColor =
      appState.viewBackgroundColor.toLowerCase() === '#121316'
        ? '#FFFFFF'
        : appState.viewBackgroundColor;
  }
  if (typeof appState.gridSize === 'number' || appState.gridSize === null) {
    result.gridSize = appState.gridSize;
  }
  if (typeof appState.scrollX === 'number' && Number.isFinite(appState.scrollX)) {
    result.scrollX = Math.round(appState.scrollX * 100) / 100;
  }
  if (typeof appState.scrollY === 'number' && Number.isFinite(appState.scrollY)) {
    result.scrollY = Math.round(appState.scrollY * 100) / 100;
  }
  if (appState.zoom && typeof appState.zoom === 'object') {
    const value = (appState.zoom as { value?: unknown }).value;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      result.zoom = { value: Math.round(value * 1000) / 1000 };
    }
  }
  return result;
}

export function pruneUnusedFiles(
  elements: readonly ExcalidrawElement[],
  files: BinaryFiles | undefined,
): Record<string, unknown> {
  if (!files) return {};
  const referenced = new Set<string>();
  for (const el of elements) {
    if (!el.isDeleted && el.type === 'image' && el.fileId) {
      referenced.add(el.fileId);
    }
  }
  const pruned: Record<string, unknown> = {};
  for (const id of referenced) {
    if (files[id]) {
      pruned[id] = files[id];
    }
  }
  return pruned;
}

export function buildSaveSignature(
  elements: readonly ExcalidrawElement[],
  appState: Record<string, unknown>,
  files?: BinaryFiles,
): string {
  const version = getSceneVersion(elements);
  const safeState = sanitizeAppState(appState);
  const fileKeys = files ? Object.keys(pruneUnusedFiles(elements, files)).sort() : [];
  return `${version}:${fileKeys.length}:${fileKeys.join(',')}:${JSON.stringify(safeState)}`;
}

export function extractAnchorFromSelection(
  elements: readonly ExcalidrawElement[],
  selectedElementIds: Record<string, boolean> | undefined,
): AnchorCustomData | null {
  if (!selectedElementIds) return null;
  for (const el of elements) {
    if (el.isDeleted || !selectedElementIds[el.id]) continue;
    const raw = el.customData as Record<string, unknown> | undefined;
    if (!raw || typeof raw !== 'object') continue;
    const blockId = typeof raw.blockId === 'string' ? raw.blockId.trim() : '';
    const page = typeof raw.page === 'number' && Number.isFinite(raw.page) ? raw.page : NaN;
    const paperId = typeof raw.paperId === 'string' ? raw.paperId : '';
    if (blockId && Number.isFinite(page)) {
      return { paperId, blockId, page };
    }
  }
  return null;
}

function formatSnippetText(rawText: string): string {
  const normalized = rawText.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (normalized.length <= MAX_SNIPPET_CHARS) return normalized;
  return `${normalized.slice(0, MAX_SNIPPET_CHARS - 1).trimEnd()}…`;
}

function computeSlotPosition(slot: number): { x: number; y: number } {
  const col = slot % 3;
  const row = Math.floor(slot / 3);
  return {
    x: 80 + col * 340 + (slot % 2) * 16,
    y: 96 + row * 220 + (slot % 3) * 12,
  };
}

export function buildImageSnippetElement(
  snippet: BoardSnippet,
  fileId: string,
  width: number,
  height: number,
  slot: number,
  mediaMeta?: BoardMediaMeta,
): OrderedExcalidrawElement[] {
  const { x, y } = computeSlotPosition(slot);
  const anchorData: AnchorCustomData = {
    paperId: snippet.paperId,
    blockId: snippet.blockId,
    page: snippet.page,
    ...mediaMeta,
  };

  const generated = convertToExcalidrawElements([
    {
      type: 'image',
      x,
      y,
      width,
      height,
      fileId: fileId as FileId,
      status: 'saved',
      customData: anchorData,
    },
  ]);

  return generated.map(
    (el) =>
      ({
        ...el,
        customData: anchorData,
        fileId: fileId as FileId,
        status: 'saved',
        scale: [1, 1] as [number, number],
      }) as OrderedExcalidrawElement,
  );
}

function wrapSnippetText(text: string, maxCols = 38): string {
  const outLines: string[] = [];
  for (const paragraph of text.split('\n')) {
    if (!paragraph.trim()) {
      outLines.push('');
      continue;
    }
    let current = '';
    let cols = 0;
    for (const ch of paragraph) {
      const charWidth = /[\u2E80-\u9FFF\uF900-\uFAFF\uFE30-\uFE4F\uFF00-\uFFEF]/.test(ch) ? 2 : 1;
      if (cols + charWidth > maxCols && current.length > 0) {
        if (ch === ' ') {
          outLines.push(current.trimEnd());
          current = '';
          cols = 0;
          continue;
        }
        const lastSpace = current.lastIndexOf(' ');
        if (charWidth === 1 && lastSpace > Math.floor(current.length * 0.45)) {
          outLines.push(current.slice(0, lastSpace).trimEnd());
          const tail = current.slice(lastSpace + 1) + ch;
          current = tail;
          cols = tail.length;
          continue;
        }
        outLines.push(current.trimEnd());
        current = ch;
        cols = charWidth;
      } else {
        current += ch;
        cols += charWidth;
      }
    }
    if (current) outLines.push(current.trimEnd());
  }
  return outLines.join('\n');
}

export function buildSnippetElements(
  snippets: BoardSnippet[],
  slotOffset: number,
  _theme: ThemeMode,
): OrderedExcalidrawElement[] {
  const created: OrderedExcalidrawElement[] = [];

  snippets.forEach((snippet, index) => {
    const slot = slotOffset + index;
    const { x, y } = computeSlotPosition(slot);

    const text = wrapSnippetText(formatSnippetText(snippet.text));
    const anchorData: AnchorCustomData = {
      paperId: snippet.paperId,
      blockId: snippet.blockId,
      page: snippet.page,
    };

    const generated = convertToExcalidrawElements([
      {
        type: 'text',
        x,
        y,
        text,
        fontSize: 16,
        strokeColor: '#000000',
        textAlign: 'left',
        customData: anchorData,
      },
    ]);

    for (const el of generated) {
      created.push({ ...el, customData: anchorData } as OrderedExcalidrawElement);
    }
  });

  return created;
}
