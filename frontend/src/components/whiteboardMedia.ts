import katex from 'katex';
import type { FileId, OrderedExcalidrawElement } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types';
import type { BoardSnippet, ThemeMode } from '../store/useReaderStore';
import { buildImageSnippetElement, buildSnippetElements } from './whiteboardUtils';

export interface ResolvedBoardImage {
  file: BinaryFileData;
  width: number;
  height: number;
}

const SUPPORTED_IMAGE_MIMES = new Set<BinaryFileData['mimeType']>([
  'image/svg+xml', 'image/png', 'image/jpeg', 'image/gif',
  'image/webp', 'image/bmp', 'image/x-icon', 'image/avif', 'image/jfif',
]);

function normalizeMimeType(rawType: string): BinaryFileData['mimeType'] {
  const normalized = rawType.split(';')[0]?.trim().toLowerCase() as BinaryFileData['mimeType'];
  return SUPPORTED_IMAGE_MIMES.has(normalized) ? normalized : 'image/png';
}

function blobToDataURL(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Failed to read image as DataURL'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('FileReader error'));
    reader.readAsDataURL(blob);
  });
}

function measureImage(dataURL: string): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const natW = img.naturalWidth || 320;
      const natH = img.naturalHeight || 200;
      const maxWidth = 420;
      const maxHeight = 320;
      const minWidth = 120;
      let scale = Math.min(maxWidth / natW, maxHeight / natH, 1);
      if (natW * scale < minWidth) {
        scale = Math.min(minWidth / natW, maxHeight / natH);
      }
      resolve({
        width: Math.max(1, Math.round(natW * scale)),
        height: Math.max(1, Math.round(natH * scale)),
      });
    };
    img.onerror = () => reject(new Error('Failed to decode image dimensions'));
    img.src = dataURL;
  });
}

export async function loadImageAsBinaryFile(
  imagePath: string,
  fileId: string,
): Promise<ResolvedBoardImage> {
  const response = await fetch(imagePath);
  if (!response.ok) {
    throw new Error(`Failed to fetch image (${response.status})`);
  }
  const blob = await response.blob();
  const dataURL = await blobToDataURL(blob);
  const { width, height } = await measureImage(dataURL);
  const mimeType = normalizeMimeType(blob.type);

  return {
    file: {
      id: fileId as FileId,
      dataURL: dataURL as DataURL,
      mimeType,
      created: Date.now(),
    },
    width,
    height,
  };
}

function stripLatexDelimiters(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  if (trimmed.startsWith('\\[') && trimmed.endsWith('\\]') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim();
  }
  return trimmed;
}

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary);
}

export function renderEquationToBinaryFile(
  rawLatex: string,
  fileId: string,
  theme: ThemeMode,
): ResolvedBoardImage {
  const latex = stripLatexDelimiters(rawLatex);
  const mathml = katex.renderToString(latex, {
    displayMode: true,
    output: 'mathml',
    throwOnError: false,
  });

  const probe = document.createElement('div');
  probe.style.cssText =
    'position:fixed;left:-99999px;top:-99999px;visibility:hidden;font-size:20px;padding:14px 20px;display:inline-block;line-height:1.4;';
  probe.innerHTML = mathml;
  document.body.appendChild(probe);

  let width = 240;
  let height = 72;
  try {
    const rect = probe.getBoundingClientRect();
    width = Math.max(120, Math.min(680, Math.ceil(rect.width) + 8));
    height = Math.max(56, Math.min(360, Math.ceil(rect.height) + 8));
  } finally {
    probe.remove();
  }

  const bgColor = theme === 'dark' ? '#1A1C20' : '#FFFFFF';
  const borderColor = theme === 'dark' ? '#2A2D35' : '#E5E7EB';
  const textColor = theme === 'dark' ? '#E6E8EC' : '#111827';

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="6" fill="${bgColor}" stroke="${borderColor}" stroke-width="1"/>` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;color:${textColor};font-size:20px;line-height:1.4;box-sizing:border-box;padding:12px 18px;overflow:hidden;">${mathml}</div>` +
    `</foreignObject>` +
    `</svg>`;

  const dataUrl = `data:image/svg+xml;base64,${utf8ToBase64(svg)}`;

  return {
    file: {
      id: fileId as FileId,
      dataURL: dataUrl as DataURL,
      mimeType: 'image/svg+xml',
      created: Date.now(),
    },
    width,
    height,
  };
}

export async function resolveBoardSnippets(
  snippets: BoardSnippet[],
  slotOffset: number,
  theme: ThemeMode,
): Promise<{ elements: OrderedExcalidrawElement[]; files: BinaryFileData[] }> {
  const elements: OrderedExcalidrawElement[] = [];
  const files: BinaryFileData[] = [];

  for (let i = 0; i < snippets.length; i += 1) {
    const snippet = snippets[i];
    const slot = slotOffset + i;
    const fileId = `img_${snippet.id}_${i}`;

    if (snippet.imagePath) {
      try {
        const resolved = await loadImageAsBinaryFile(snippet.imagePath, fileId);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, fileId, resolved.width, resolved.height, slot),
        );
        continue;
      } catch {
        // Fall back to text card if image fails to load
      }
    } else if (snippet.blockType === 'equation') {
      try {
        const resolved = renderEquationToBinaryFile(snippet.text, fileId, theme);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, fileId, resolved.width, resolved.height, slot),
        );
        continue;
      } catch {
        // Fall back to text card if equation SVG render fails
      }
    }

    elements.push(...buildSnippetElements([snippet], slot, theme));
  }

  return { elements, files };
}
