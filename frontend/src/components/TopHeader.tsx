import { useRef, useState, type ChangeEvent } from 'react';
import {
  BookOpen,
  Loader2,
  Minus,
  Moon,
  Plus,
  Search,
  Settings,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { uploadPaper } from '../api/papers';
import { useReaderStore } from '../store/useReaderStore';

interface TopHeaderProps {
  onFocusGlossarySearch?: () => void;
}

export function TopHeader({ onFocusGlossarySearch }: TopHeaderProps) {
  const theme = useReaderStore((state) => state.theme);
  const toggleTheme = useReaderStore((state) => state.toggleTheme);
  const currentPage = useReaderStore((state) => state.currentPage);
  const zoom = useReaderStore((state) => state.zoom);
  const zoomIn = useReaderStore((state) => state.zoomIn);
  const zoomOut = useReaderStore((state) => state.zoomOut);
  const resetZoom = useReaderStore((state) => state.resetZoom);
  const isGlossaryOpen = useReaderStore((state) => state.isGlossaryOpen);
  const toggleGlossary = useReaderStore((state) => state.toggleGlossary);
  const setGlossaryOpen = useReaderStore((state) => state.setGlossaryOpen);
  const isSettingsOpen = useReaderStore((state) => state.isSettingsOpen);
  const toggleSettings = useReaderStore((state) => state.toggleSettings);
  const closeSettings = useReaderStore((state) => state.closeSettings);
  const papers = useReaderStore((state) => state.papers);
  const selectedPaperId = useReaderStore((state) => state.selectedPaperId);
  const setSelectedPaperId = useReaderStore((state) => state.setSelectedPaperId);
  const addPaper = useReaderStore((state) => state.addPaper);
  const paperContent = useReaderStore((state) => state.paperContent);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const handleUploadChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setIsUploading(true);
    setUploadError(null);
    try {
      const summary = await uploadPaper(file);
      addPaper(summary);
    } catch (err: unknown) {
      setUploadError(err instanceof Error ? err.message : 'PDF 上传失败');
    } finally {
      setIsUploading(false);
    }
  };

  const activePaper =
    papers.find((paper) => paper.id === selectedPaperId) ?? papers[0] ?? null;
  const paperTitle =
    paperContent?.title ?? activePaper?.title ?? 'Untitled Paper';
  const pageCount = paperContent?.page_count ?? activePaper?.page_count ?? 0;
  const glossaryCount = paperContent?.glossary.length ?? 0;
  const metadataBadge = activePaper?.filename || activePaper?.status || null;

  const handleSearchClick = () => {
    if (isSettingsOpen) closeSettings();
    setGlossaryOpen(true);
    if (onFocusGlossarySearch) {
      requestAnimationFrame(() => onFocusGlossarySearch());
    }
  };

  return (
    <header className="flex h-11 shrink-0 select-none items-center justify-between gap-3 border-b border-border bg-surface px-3.5">
      {/* Left: Logo, Breadcrumb & Paper Switcher */}
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          onClick={() => {
            if (isSettingsOpen) closeSettings();
          }}
          title={isSettingsOpen ? '返回阅读工作区' : 'InkPane'}
          className="flex shrink-0 items-center gap-2 rounded focus:outline-none"
        >
          <span
            aria-hidden="true"
            className="flex h-6 w-6 items-center justify-center rounded border border-border bg-canvas text-xs font-semibold tracking-tight text-ink"
          >
            I
          </span>
          <span className="text-sm font-semibold tracking-tight text-ink">
            InkPane
          </span>
        </button>

        <span aria-hidden="true" className="text-xs text-muted">
          /
        </span>
        <span className="shrink-0 text-xs text-muted">Papers</span>
        <span aria-hidden="true" className="text-xs text-muted">
          /
        </span>

        {papers.length > 1 ? (
          <select
            aria-label="选择论文"
            title={paperTitle}
            value={selectedPaperId ?? activePaper?.id ?? ''}
            onChange={(event) => setSelectedPaperId(event.target.value)}
            className="max-w-[260px] truncate rounded border border-border bg-canvas px-2 py-0.5 text-xs font-medium text-ink focus:border-accent focus:outline-none"
          >
            {papers.map((paper) => (
              <option key={paper.id} value={paper.id}>
                {paper.title}
              </option>
            ))}
          </select>
        ) : (
          <span
            title={paperTitle}
            className="max-w-[280px] truncate text-xs font-medium text-ink"
          >
            {paperTitle}
          </span>
        )}

        {metadataBadge && (
          <span
            title={metadataBadge}
            className="hidden max-w-[160px] shrink-0 truncate rounded border border-border bg-canvas px-1.5 py-0.5 text-[11px] text-muted sm:inline-block"
          >
            {metadataBadge}
          </span>
        )}
      </div>

      {/* Right: Upload, Page Indicator, Zoom, Search, Glossary & Theme */}
      <div className="flex shrink-0 items-center gap-2">
        <input
          ref={fileInputRef}
          type="file"
          accept=".pdf,application/pdf"
          onChange={(event) => void handleUploadChange(event)}
          className="hidden"
        />

        {uploadError && (
          <div
            role="alert"
            title={uploadError}
            className="flex h-7 max-w-[200px] items-center gap-1 rounded border border-border bg-canvas px-2 text-[11px] text-muted"
          >
            <span className="truncate">{uploadError}</span>
            <button
              type="button"
              aria-label="关闭上传错误提示"
              onClick={() => setUploadError(null)}
              className="shrink-0 text-muted hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        <button
          type="button"
          disabled={isUploading}
          onClick={() => fileInputRef.current?.click()}
          title="上传 PDF 论文"
          className="flex h-7 items-center gap-1.5 rounded border border-border bg-canvas px-2 text-xs font-medium text-ink transition-colors hover:border-accent disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isUploading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin text-muted" />
          ) : (
            <Upload className="h-3.5 w-3.5 text-muted" />
          )}
          <span>{isUploading ? '上传中…' : '上传 PDF'}</span>
        </button>

        <span className="text-xs tabular-nums text-muted">
          Page {pageCount > 0 ? currentPage : 0} / {pageCount}
        </span>

        <div className="flex items-center rounded border border-border bg-canvas">
          <button
            type="button"
            onClick={zoomOut}
            title="缩小"
            aria-label="缩小"
            className="flex h-6 w-6 items-center justify-center text-muted transition-colors hover:text-ink"
          >
            <Minus className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            title="重置缩放至 100%"
            className="h-6 border-x border-border px-1.5 text-[11px] tabular-nums text-ink transition-colors hover:bg-surface"
          >
            {zoom}%
          </button>
          <button
            type="button"
            onClick={zoomIn}
            title="放大"
            aria-label="放大"
            className="flex h-6 w-6 items-center justify-center text-muted transition-colors hover:text-ink"
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>

        <button
          type="button"
          onClick={handleSearchClick}
          title="搜索术语"
          aria-label="搜索术语"
          className="flex h-7 w-7 items-center justify-center rounded border border-border bg-canvas text-muted transition-colors hover:text-ink"
        >
          <Search className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleGlossary}
          aria-pressed={isGlossaryOpen}
          className={`flex h-7 items-center gap-1.5 rounded border px-2 text-xs font-medium transition-colors ${
            isGlossaryOpen
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-muted hover:text-ink'
          }`}
        >
          <BookOpen className="h-3.5 w-3.5" />
          <span>术语表 ({glossaryCount})</span>
        </button>

        <button
          type="button"
          onClick={toggleSettings}
          aria-pressed={isSettingsOpen}
          title="翻译 API 设置"
          aria-label="翻译 API 设置"
          className={`flex h-7 w-7 items-center justify-center rounded border transition-colors ${
            isSettingsOpen
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-muted hover:text-ink'
          }`}
        >
          <Settings className="h-3.5 w-3.5" />
        </button>

        <button
          type="button"
          onClick={toggleTheme}
          title={theme === 'dark' ? '切换至日间模式' : '切换至夜间模式'}
          aria-label={theme === 'dark' ? '切换至日间模式' : '切换至夜间模式'}
          className="flex h-7 w-7 items-center justify-center rounded border border-border bg-canvas text-muted transition-colors hover:text-ink"
        >
          {theme === 'dark' ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </header>
  );
}
