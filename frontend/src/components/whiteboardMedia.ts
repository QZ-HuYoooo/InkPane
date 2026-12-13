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

const MATH_TOKEN_RE =
  /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]|(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)|(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)(?<!\\)\$/g;

export function hasLatexMath(text: string): boolean {
  MATH_TOKEN_RE.lastIndex = 0;
  return MATH_TOKEN_RE.test(text);
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatProseHtml(raw: string): string {
  const escaped = escapeHtml(raw)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br/>');
  return escaped;
}

function renderRichMathHtml(rawText: string, isEquationBlock: boolean): string {
  if (isEquationBlock) {
    const latex = stripLatexDelimiters(rawText);
    const mathml = katex.renderToString(latex, {
      displayMode: true,
      output: 'mathml',
      throwOnError: false,
    });
    return `<div style="text-align:center;">${mathml}</div>`;
  }

  MATH_TOKEN_RE.lastIndex = 0;
  let html = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = MATH_TOKEN_RE.exec(rawText)) !== null) {
    if (match.index > lastIndex) {
      html += formatProseHtml(rawText.slice(lastIndex, match.index));
    }
    const displayLatex = match[1] ?? match[2];
    const inlineLatex = match[3] ?? match[4];
    const isDisplay = displayLatex !== undefined;
    const latex = (displayLatex ?? inlineLatex ?? '').trim();
    const mathml = katex.renderToString(latex, {
      displayMode: isDisplay,
      output: 'mathml',
      throwOnError: false,
    });
    html += isDisplay
      ? `<div style="margin:6px 0;text-align:center;">${mathml}</div>`
      : `<span style="display:inline-block;vertical-align:middle;margin:0 2px;">${mathml}</span>`;
    lastIndex = match.index + match[0].length;
  }

  if (lastIndex < rawText.length) {
    html += formatProseHtml(rawText.slice(lastIndex));
  }
  return html;
}

export function renderRichMathToBinaryFile(
  rawText: string,
  fileId: string,
  theme: ThemeMode,
  isEquationBlock = false,
): ResolvedBoardImage {
  const html = renderRichMathHtml(rawText.trim(), isEquationBlock);
  const fontSize = isEquationBlock ? 20 : 16;
  const maxWidth = isEquationBlock ? 640 : 480;
  const textColor = theme === 'dark' ? '#E6E8EC' : '#111827';
  const fontFamily =
    "Inter,-apple-system,BlinkMacSystemFont,'Segoe UI','PingFang SC','Microsoft YaHei',sans-serif";

  const probe = document.createElement('div');
  probe.style.cssText =
    `position:fixed;left:-99999px;top:-99999px;visibility:hidden;max-width:${maxWidth}px;` +
    `width:max-content;font-size:${fontSize}px;line-height:1.65;font-family:${fontFamily};` +
    'padding:6px 8px;box-sizing:border-box;word-wrap:break-word;overflow-wrap:break-word;';
  probe.innerHTML = html;
  document.body.appendChild(probe);

  let width = 240;
  let height = 56;
  try {
    const rect = probe.getBoundingClientRect();
    width = Math.max(80, Math.min(680, Math.ceil(rect.width) + 8));
    height = Math.max(36, Math.min(720, Math.ceil(rect.height) + 8));
  } finally {
    probe.remove();
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject x="0" y="0" width="${width}" height="${height}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:100%;height:100%;color:${textColor};font-size:${fontSize}px;line-height:1.65;font-family:${fontFamily};box-sizing:border-box;padding:6px 8px;word-wrap:break-word;overflow-wrap:break-word;">${html}</div>` +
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
        // Fall back to math/text rendering if image fails to load
      }
    }

    const isEquationBlock = snippet.blockType === 'equation';
    if (isEquationBlock || hasLatexMath(snippet.text)) {
      try {
        const resolved = renderRichMathToBinaryFile(snippet.text, fileId, theme, isEquationBlock);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, fileId, resolved.width, resolved.height, slot),
        );
        continue;
      } catch {
        // Fall back to plain text element if SVG render fails
      }
    }

    elements.push(...buildSnippetElements([snippet], slot, theme));
  }

  return { elements, files };
}
