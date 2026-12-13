import type { PaperContent, PaperSummary } from '../types/paper';

export async function fetchPapers(
  signal?: AbortSignal,
): Promise<PaperSummary[]> {
  const response = await fetch('/api/papers', { signal });
  if (!response.ok) {
    throw new Error(`Failed to load papers (${response.status})`);
  }
  return (await response.json()) as PaperSummary[];
}

export async function fetchPaperContent(
  paperId: string,
  signal?: AbortSignal,
): Promise<PaperContent> {
  const response = await fetch(
    `/api/papers/${encodeURIComponent(paperId)}/content`,
    { signal },
  );
  if (!response.ok) {
    throw new Error(`Failed to load paper content (${response.status})`);
  }
  return (await response.json()) as PaperContent;
}

export function getPaperPdfUrl(paperId: string): string {
  return `/static/papers/${encodeURIComponent(paperId)}/original.pdf`;
}

export async function checkPaperPdfExists(
  paperId: string,
  signal?: AbortSignal,
): Promise<boolean> {
  try {
    const response = await fetch(getPaperPdfUrl(paperId), {
      method: 'HEAD',
      signal,
    });
    return response.ok;
  } catch {
    return false;
  }
}

export async function uploadPaper(file: File): Promise<PaperSummary> {
  const formData = new FormData();
  formData.append('file', file);

  const response = await fetch('/api/papers/upload', {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    let message = `上传失败 (${response.status})`;
    try {
      const data = (await response.json()) as { detail?: unknown };
      if (typeof data.detail === 'string' && data.detail.trim()) {
        message = data.detail.trim();
      } else if (Array.isArray(data.detail) && data.detail.length > 0) {
        const first = data.detail[0] as { msg?: unknown };
        if (typeof first?.msg === 'string' && first.msg.trim()) {
          message = first.msg.trim();
        }
      }
    } catch {
      // Fall back to default status message.
    }
    throw new Error(message);
  }

  return (await response.json()) as PaperSummary;
}
