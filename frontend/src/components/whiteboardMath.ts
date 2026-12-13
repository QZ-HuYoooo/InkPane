import katex from 'katex';
import type { FileId } from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types';
import type { ThemeMode } from '../store/useReaderStore';

export interface ResolvedBoardImage {
  file: BinaryFileData;
  width: number;
  height: number;
}

const MATH_TOKEN_RE =
  /(?<!\\)\$\$([\s\S]+?)(?<!\\)\$\$|(?<!\\)\\\[([\s\S]+?)(?<!\\)\\\]|(?<!\\)\\\(([\s\S]+?)(?<!\\)\\\)|(?<!\\)\$([^\s$](?:[^$\n]*?[^\s$])?)(?<!\\)\$/g;

function stripLatexDelimiters(raw: string): string {
  const trimmed = raw.trim();
  if (
    ((trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
      (trimmed.startsWith('\\[') && trimmed.endsWith('\\]'))) &&
    trimmed.length >= 4
  ) {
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

export function hasLatexMath(text: string): boolean {
  MATH_TOKEN_RE.lastIndex = 0;
  return MATH_TOKEN_RE.test(text);
}

function formatProseHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br/>');
}

function renderRichMathHtml(rawText: string, isEquationBlock: boolean): string {
  if (isEquationBlock) {
    const mathml = katex.renderToString(stripLatexDelimiters(rawText), {
      displayMode: true, output: 'mathml', throwOnError: false,
    });
    return `<div style="text-align:center;">${mathml}</div>`;
  }

  MATH_TOKEN_RE.lastIndex = 0;
  let html = '';
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MATH_TOKEN_RE.exec(rawText)) !== null) {
    if (match.index > lastIndex) html += formatProseHtml(rawText.slice(lastIndex, match.index));
    const displayLatex = match[1] ?? match[2];
    const isDisplay = displayLatex !== undefined;
    const latex = (displayLatex ?? match[3] ?? match[4] ?? '').trim();
    const mathml = katex.renderToString(latex, {
      displayMode: isDisplay, output: 'mathml', throwOnError: false,
    });
    html += isDisplay
      ? `<div style="margin:6px 0;text-align:center;">${mathml}</div>`
      : `<span style="display:inline-block;vertical-align:middle;margin:0 2px;">${mathml}</span>`;
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < rawText.length) html += formatProseHtml(rawText.slice(lastIndex));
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
  // Excalidraw applies `filter: invert(93%) hue-rotate(180deg)` to the entire
  // dark-mode canvas, so canonical `#000000` renders pure black in Day mode
  // and crisp `#EDEDED` off-white in Night mode automatically.
  const textColor = '#000000';
  void theme;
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
    `</foreignObject></svg>`;

  return {
    file: {
      id: fileId as FileId,
      dataURL: `data:image/svg+xml;base64,${utf8ToBase64(svg)}` as DataURL,
      mimeType: 'image/svg+xml',
      created: Date.now(),
    },
    width,
    height,
  };
}
