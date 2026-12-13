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
