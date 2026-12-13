export interface TranslateBlockResponse {
  paper_id: string;
  block_id: string;
  translated_text: string;
  cached: boolean;
  skipped: boolean;
  source: 'cache' | 'llm' | 'skipped';
}

export interface WordLookupResponse {
  query: string;
  is_single_word: boolean;
  phonetic: string;
  pos: string;
  meaning: string;
  source: 'ecdict' | 'builtin' | 'cache' | 'llm' | 'fallback';
  note: string | null;
}

export class TranslationError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'TranslationError';
    this.status = status;
    this.code = code;
  }
}

async function parseErrorResponse(
  response: Response,
  fallbackMessage: string,
): Promise<TranslationError> {
  try {
    const data: unknown = await response.json();
    if (data && typeof data === 'object' && 'detail' in data) {
      const detail = (data as { detail: unknown }).detail;
      if (typeof detail === 'string' && detail.trim()) {
        return new TranslationError(detail, response.status);
      }
      if (detail && typeof detail === 'object') {
        const { code, message } = detail as {
          code?: unknown;
          message?: unknown;
        };
        return new TranslationError(
          typeof message === 'string' && message.trim()
            ? message
            : fallbackMessage,
          response.status,
          typeof code === 'string' ? code : undefined,
        );
      }
    }
  } catch {
    // Ignore JSON parse failures and use fallback error message.
  }
  return new TranslationError(fallbackMessage, response.status);
}

export async function translateBlock(
  paperId: string,
  blockId: string,
  signal?: AbortSignal,
): Promise<TranslateBlockResponse> {
  const response = await fetch('/api/translate/block', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ paper_id: paperId, block_id: blockId }),
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      `Translation failed (${response.status})`,
    );
  }
  return (await response.json()) as TranslateBlockResponse;
}

export async function lookupWord(
  query: string,
  context?: string,
  signal?: AbortSignal,
): Promise<WordLookupResponse> {
  const params = new URLSearchParams({ q: query });
  if (context && context.trim().length > 0) {
    params.set('context', context.trim());
  }
  const response = await fetch(`/api/translate/word?${params.toString()}`, {
    signal,
  });
  if (!response.ok) {
    throw await parseErrorResponse(
      response,
      `Word lookup failed (${response.status})`,
    );
  }
  return (await response.json()) as WordLookupResponse;
}
