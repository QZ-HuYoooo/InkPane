export interface BoardResponse {
  paper_id: string;
  elements: Record<string, unknown>[];
  app_state: Record<string, unknown>;
  files?: Record<string, unknown>;
  updated_at: string | null;
}

export interface SaveBoardPayload {
  elements: unknown[];
  app_state: Record<string, unknown>;
  files?: Record<string, unknown>;
}

export async function fetchBoard(
  paperId: string,
  signal?: AbortSignal,
): Promise<BoardResponse> {
  const response = await fetch(`/api/board/${encodeURIComponent(paperId)}`, {
    signal,
  });
  if (!response.ok) {
    throw new Error(`Failed to load whiteboard (${response.status})`);
  }
  return (await response.json()) as BoardResponse;
}

export async function saveBoard(
  paperId: string,
  payload: SaveBoardPayload,
  options?: { keepalive?: boolean },
): Promise<BoardResponse> {
  const response = await fetch(`/api/board/${encodeURIComponent(paperId)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    keepalive: options?.keepalive,
  });
  if (!response.ok) {
    throw new Error(`Failed to save whiteboard (${response.status})`);
  }
  return (await response.json()) as BoardResponse;
}
