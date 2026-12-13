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

export function tintMonochromeImage(dataURL: string, theme: ThemeMode): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (!w || !h) {
        resolve(dataURL);
        return;
      }
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataURL);
        return;
      }
      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      const { data } = imageData;
      // Excalidraw inverts the dark-mode canvas via CSS filter, so canonical
      // black ink on a transparent background renders pure black in Day mode
      // and crisp `#EDEDED` off-white in Night mode automatically.
      void theme;
      const [tr, tg, tb] = [0, 0, 0];
      for (let i = 0; i < data.length; i += 4) {
        const a = data[i + 3];
        const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
        if (a === 0 || lum >= 235) {
          data[i + 3] = 0;
        } else {
          data[i] = tr;
          data[i + 1] = tg;
          data[i + 2] = tb;
          data[i + 3] = Math.min(255, Math.round(((255 - lum) / 235) * 255 * (a / 255)));
        }
      }
      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Failed to decode image for tinting'));
    img.src = dataURL;
  });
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
  const dataURL = isMono ? await tintMonochromeImage(rawDataURL, theme) : rawDataURL;
  const { width, height } = await measureImage(dataURL);
  const mimeType: BinaryFileData['mimeType'] = isMono ? 'image/png' : normalizeMimeType(blob.type);

  return {
    file: { id: fileId as FileId, dataURL: dataURL as DataURL, mimeType, created: Date.now() },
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
      try {
        const resolved = renderRichMathToBinaryFile(snippet.text, fileId, theme, isEquationBlock);
        files.push(resolved.file);
        elements.push(
          ...buildImageSnippetElement(snippet, fileId, resolved.width, resolved.height, slot, {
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
  theme: ThemeMode,
): Promise<{ files: BinaryFileData[]; elements: OrderedExcalidrawElement[] } | null> {
  const updatedFiles: BinaryFileData[] = [];
  const updatedIds = new Set<string>();

  for (const el of elements) {
    if (el.isDeleted || el.type !== 'image' || !el.fileId) continue;
    const meta = el.customData as Partial<AnchorCustomData> | undefined;
    if (!meta || typeof meta !== 'object') continue;

    if (typeof meta.mathSource === 'string' && meta.mathSource.trim()) {
      try {
        const res = renderRichMathToBinaryFile(meta.mathSource, el.fileId, theme, Boolean(meta.isEquationBlock));
        updatedFiles.push(res.file);
        updatedIds.add(el.id);
      } catch { /* ignore individual render error */ }
    } else if (
      typeof meta.sourceImagePath === 'string' &&
      meta.sourceImagePath &&
      (meta.blockType === 'equation' || meta.blockType === 'table')
    ) {
      try {
        const res = await loadImageAsBinaryFile(meta.sourceImagePath, el.fileId, theme, meta.blockType);
        updatedFiles.push(res.file);
        updatedIds.add(el.id);
      } catch { /* ignore individual fetch/tint error */ }
    }
  }

  if (updatedIds.size === 0) return null;

  const nextElements = elements.map((el) =>
    updatedIds.has(el.id)
      ? ({
          ...el,
          version: el.version + 1,
          versionNonce: Math.floor(Math.random() * 2147483647),
        } as OrderedExcalidrawElement)
      : (el as OrderedExcalidrawElement),
  );

  return { files: updatedFiles, elements: nextElements };
}
