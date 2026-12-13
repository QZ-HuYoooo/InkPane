import type {
  ExcalidrawElement,
  FileId,
  OrderedExcalidrawElement,
} from '@excalidraw/excalidraw/element/types';
import type { BinaryFileData, DataURL } from '@excalidraw/excalidraw/types';
import type { BoardSnippet, ThemeMode } from '../store/useReaderStore';
import type { BlockType } from '../types/paper';
import {
  hasLatexMath,
  renderRichMathToBinaryFile,
  type ResolvedBoardImage,
} from './whiteboardMath';
import {
  buildImageSnippetElement,
  buildSnippetElements,
  type AnchorCustomData,
} from './whiteboardUtils';

export { hasLatexMath, renderRichMathToBinaryFile, type ResolvedBoardImage };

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
      if (natW * scale < minWidth) scale = Math.min(minWidth / natW, maxHeight / natH);
      resolve({
        width: Math.max(1, Math.round(natW * scale)),
        height: Math.max(1, Math.round(natH * scale)),
      });
    };
    img.onerror = () => reject(new Error('Failed to decode image dimensions'));
    img.src = dataURL;
  });
}

export function tintMonochromeImage(
  dataURL: string,
  _theme: ThemeMode,
): Promise<{ pngDataURL: string; naturalWidth: number; naturalHeight: number }> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        resolve({ pngDataURL: dataURL, naturalWidth: 320, naturalHeight: 200 });
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ pngDataURL: dataURL, naturalWidth: w, naturalHeight: h });
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const { data } = imageData;
      // Canonical `#000000` ink on transparent background; wrapped in SVG so
      // Excalidraw's dark-mode CSS filter inverts it to crisp `#EDEDED`.
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (a === 0 || lum >= 235) {
          data[i + 3] = 0;
        } else {
          data[i] = 0;
          data[i + 1] = 0;
          data[i + 2] = 0;
          data[i + 3] = Math.min(255, Math.round(((255 - lum) / 235) * 255 * (a / 255)));
        }
      }
      ctx.putImageData(imageData, 0, 0);
      resolve({ pngDataURL: canvas.toDataURL('image/png'), naturalWidth: w, naturalHeight: h });
    };
    img.onerror = () => reject(new Error('Failed to decode image for tinting'));
    img.src = dataURL;
  });
}

function wrapPngInSvgDataURL(pngDataURL: string, w: number, h: number): string {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    `<image href="${pngDataURL}" width="${w}" height="${h}" preserveAspectRatio="none"/>` +
    `</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

export async function loadImageAsBinaryFile(
  imagePath: string,
  fileId: string,
  theme: ThemeMode,
  blockType?: BlockType,
): Promise<ResolvedBoardImage> {
  const response = await fetch(imagePath);
  if (!response.ok) throw new Error(`Failed to fetch image (${response.status})`);
  const blob = await response.blob();
  const rawDataURL = await blobToDataURL(blob);
  const isMono = blockType === 'equation' || blockType === 'table';

  if (isMono) {
    const { pngDataURL, naturalWidth, naturalHeight } = await tintMonochromeImage(rawDataURL, theme);
    const { width, height } = await measureImage(pngDataURL);
    const svgDataURL = wrapPngInSvgDataURL(pngDataURL, naturalWidth, naturalHeight);
    return {
      file: {
        id: fileId as FileId,
        dataURL: svgDataURL as DataURL,
        mimeType: 'image/svg+xml',
        created: Date.now(),
      },
      width,
      height,
    };
  }

  const { width, height } = await measureImage(rawDataURL);
  const mimeType = normalizeMimeType(blob.type);

  return {
    file: { id: fileId as FileId, dataURL: rawDataURL as DataURL, mimeType, created: Date.now() },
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
        const resolved = await loadImageAsBinaryFile(snippet.imagePath, fileId, theme, snippet.blockType);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, fileId, resolved.width, resolved.height, slot, {
            sourceImagePath: snippet.imagePath,
            blockType: snippet.blockType,
          }),
        );
        continue;
      } catch { /* fall back to math/text rendering */ }
    }

    const isEquationBlock = snippet.blockType === 'equation';
    if (isEquationBlock || hasLatexMath(snippet.text)) {
      const mathFileId = `${fileId}_v2`;
      try {
        const resolved = renderRichMathToBinaryFile(snippet.text, mathFileId, theme, isEquationBlock);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, mathFileId, resolved.width, resolved.height, slot, {
            mathSource: snippet.text,
            isEquationBlock,
          }),
        );
        continue;
      } catch { /* fall back to plain text element */ }
    }

    elements.push(...buildSnippetElements([snippet], slot, theme));
  }

  return { elements, files };
}

export async function syncBoardMediaTheme(
  elements: readonly ExcalidrawElement[],
  existingFiles: Record<string, BinaryFileData> | undefined,
  theme: ThemeMode,
): Promise<{ files: BinaryFileData[]; elements: OrderedExcalidrawElement[] } | null> {
  const updatedFiles: BinaryFileData[] = [];
  const nextFileIdByEl = new Map<string, FileId>();

  for (const el of elements) {
    if (el.isDeleted || el.type !== 'image' || !el.fileId) continue;
    const meta = el.customData as Partial<AnchorCustomData> | undefined;
    if (!meta || typeof meta !== 'object') continue;

    const currentFile = existingFiles?.[el.fileId];
    const isAlreadySvg = currentFile?.mimeType === 'image/svg+xml';

    if (typeof meta.mathSource === 'string' && meta.mathSource.trim()) {
      // Upgrade any legacy non-black math SVG saved before canonical #000000 ink
      const needsUpgrade = !isAlreadySvg || !el.fileId.endsWith('_v2');
      if (!needsUpgrade) continue;
      const newFileId = `${el.fileId.replace(/_v2$/, '')}_v2` as FileId;
      try {
        const res = renderRichMathToBinaryFile(meta.mathSource, newFileId, theme, Boolean(meta.isEquationBlock));
        updatedFiles.push(res.file);
        nextFileIdByEl.set(el.id, newFileId);
      } catch { /* ignore individual render error */ }
    } else if (
      typeof meta.sourceImagePath === 'string' &&
      meta.sourceImagePath &&
      (meta.blockType === 'equation' || meta.blockType === 'table')
    ) {
      // Upgrade legacy PNG monochrome equation/table to SVG wrapper so Excalidraw
      // applies dark-mode inversion automatically without counter-inverting it.
      if (isAlreadySvg) continue;
      const newFileId = `${el.fileId}_svg` as FileId;
      try {
        const res = await loadImageAsBinaryFile(meta.sourceImagePath, newFileId, theme, meta.blockType);
        updatedFiles.push(res.file);
        nextFileIdByEl.set(el.id, newFileId);
      } catch { /* ignore individual fetch/tint error */ }
    }
  }

  if (nextFileIdByEl.size === 0) return null;

  const nextElements = elements.map((el) => {
    const newFileId = nextFileIdByEl.get(el.id);
    return newFileId
      ? ({
          ...el,
          fileId: newFileId,
          version: el.version + 1,
          versionNonce: Math.floor(Math.random() * 2147483647),
        } as OrderedExcalidrawElement)
      : (el as OrderedExcalidrawElement);
  });

  return { files: updatedFiles, elements: nextElements };
}
