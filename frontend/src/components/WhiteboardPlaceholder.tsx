import { PenTool } from 'lucide-react';

export function WhiteboardPlaceholder() {
  return (
    <div className="flex h-full w-full items-center justify-center bg-canvas p-6">
      <div className="w-full max-w-sm rounded border border-border bg-surface p-6 text-center">
        <div className="mx-auto flex h-9 w-9 items-center justify-center rounded border border-border bg-canvas text-muted">
          <PenTool className="h-4 w-4" />
        </div>
        <h2 className="mt-3 text-sm font-semibold tracking-tight text-ink">
          白板视图
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-muted">
          Excalidraw 交互式白板与双向段落锚点跳转将在 Phase 4 启用，届时将自动同步日间/夜间主题。
        </p>
        <div className="mt-4 inline-flex items-center rounded border border-border bg-canvas px-2 py-0.5 text-[11px] text-muted">
          Phase 4 · Excalidraw &amp; Anchors
        </div>
      </div>
    </div>
  );
}
