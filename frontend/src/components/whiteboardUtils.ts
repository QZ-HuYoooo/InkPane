import { convertToExcalidrawElements, getSceneVersion } from '@excalidraw/excalidraw';
import type { ExcalidrawElement, OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BoardSnippet, ThemeMode } from '../store/useReaderStore';

export interface AnchorCustomData {
  paperId: string;
  blockId: string;
  page: number;
}

const MAX_SNIPPET_CHARS = 240;

export function sanitizeAppState(
  appState: Record<string, unknown> | null | undefined,
): Record<string, unknown> {
  if (!appState || typeof appState !== 'object') return {};
  const result: Record<string, unknown> = {};

  if (typeof appState.viewBackgroundColor === 'string') {
    result.viewBackgroundColor = appState.viewBackgroundColor;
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

export function buildSaveSignature(
  elements: readonly ExcalidrawElement[],
  appState: Record<string, unknown>,
): string {
  const version = getSceneVersion(elements);
  const safeState = sanitizeAppState(appState);
  return `${version}:${JSON.stringify(safeState)}`;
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

export function buildSnippetElements(
  snippets: BoardSnippet[],
  slotOffset: number,
  theme: ThemeMode,
): OrderedExcalidrawElement[] {
  const created: OrderedExcalidrawElement[] = [];
  const strokeColor = theme === 'dark' ? '#4F6DF5' : '#111827';
  const backgroundColor = theme === 'dark' ? '#1A1C20' : '#F7F7F8';
  const textColor = theme === 'dark' ? '#E6E8EC' : '#111827';

  snippets.forEach((snippet, index) => {
    const slot = slotOffset + index;
    const col = slot % 3;
    const row = Math.floor(slot / 3);
    const x = 80 + col * 340 + (slot % 2) * 16;
    const y = 96 + row * 220 + (slot % 3) * 12;

    const body = formatSnippetText(snippet.text);
    const cardText = `[P.${snippet.page} #${snippet.blockId}]\n\n${body}`;
    const approxLines = Math.max(4, Math.ceil(cardText.length / 28) + (cardText.match(/\n/g)?.length ?? 0));
    const height = Math.max(132, Math.min(280, approxLines * 18 + 32));

    const anchorData: AnchorCustomData = {
      paperId: snippet.paperId,
      blockId: snippet.blockId,
      page: snippet.page,
    };

    const generated = convertToExcalidrawElements([
      {
        type: 'rectangle',
        x,
        y,
        width: 300,
        height,
        strokeColor,
        backgroundColor,
        fillStyle: 'solid',
        strokeWidth: 1,
        roughness: 0,
        roundness: { type: 3 },
        customData: anchorData,
        label: {
          text: cardText,
          fontSize: 14,
          strokeColor: textColor,
          textAlign: 'left',
          verticalAlign: 'top',
        },
      },
    ]);

    for (const el of generated) {
      created.push({ ...el, customData: anchorData } as OrderedExcalidrawElement);
    }
  });

  return created;
}
