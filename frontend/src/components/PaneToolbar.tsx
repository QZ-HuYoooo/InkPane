import {
  Contrast,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import { type PaneView, useReaderStore } from '../store/useReaderStore';

const VIEW_OPTIONS: { value: PaneView; label: string }[] = [
  { value: 'pdf', label: 'PDF' },
  { value: 'source', label: '原文' },
  { value: 'translation', label: '译文' },
  { value: 'whiteboard', label: '白板' },
];

const VIEW_LABELS: Record<PaneView, string> = {
  pdf: 'PDF Original',
  source: 'Transcribed Source',
  translation: 'Clean Translation',
  whiteboard: 'Whiteboard',
};

interface PaneSegmentedControlProps {
  ariaLabel: string;
  value: PaneView;
  dimmed?: boolean;
  onChange: (view: PaneView) => void;
}

function PaneSegmentedControl({
  ariaLabel,
  value,
  dimmed = false,
  onChange,
}: PaneSegmentedControlProps) {
  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className={`inline-flex items-center rounded border border-border bg-canvas p-0.5 transition-opacity ${
        dimmed ? 'opacity-50' : 'opacity-100'
      }`}
    >
      {VIEW_OPTIONS.map((option) => {
        const isActive = value === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(option.value)}
            className={`rounded-sm px-2.5 py-0.5 text-[11px] font-medium transition-colors ${
              isActive
                ? 'bg-accent text-accent-fg'
                : 'text-muted hover:text-ink'
            }`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

export function PaneToolbar() {
  const theme = useReaderStore((state) => state.theme);
  const leftPaneView = useReaderStore((state) => state.leftPaneView);
  const rightPaneView = useReaderStore((state) => state.rightPaneView);
  const setLeftPaneView = useReaderStore((state) => state.setLeftPaneView);
  const setRightPaneView = useReaderStore((state) => state.setRightPaneView);
  const collapsedPane = useReaderStore((state) => state.collapsedPane);
  const setCollapsedPane = useReaderStore((state) => state.setCollapsedPane);
  const toggleCollapsePane = useReaderStore(
    (state) => state.toggleCollapsePane,
  );
  const pdfInvertInDark = useReaderStore((state) => state.pdfInvertInDark);
  const togglePdfInvertInDark = useReaderStore(
    (state) => state.togglePdfInvertInDark,
  );

  const isLeftPdfVisible = collapsedPane !== 'left' && leftPaneView === 'pdf';
  const isRightPdfVisible =
    collapsedPane !== 'right' && rightPaneView === 'pdf';
  const showPdfDarkToggle =
    theme === 'dark' && (isLeftPdfVisible || isRightPdfVisible);

  const activePrimaryLabel =
    collapsedPane === 'left'
      ? VIEW_LABELS[rightPaneView]
      : VIEW_LABELS[leftPaneView];

  const handleLeftViewChange = (view: PaneView) => {
    setLeftPaneView(view);
    if (collapsedPane === 'left') {
      setCollapsedPane(null);
    }
  };

  const handleRightViewChange = (view: PaneView) => {
    setRightPaneView(view);
    if (collapsedPane === 'right') {
      setCollapsedPane(null);
    }
  };

  return (
    <div className="flex h-9 shrink-0 select-none items-center justify-between gap-3 border-b border-border bg-surface/80 px-3.5">
      {/* Left: Active Pane Label & Optional PDF Dark Filter Toggle */}
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <span className="truncate text-xs font-medium text-muted">
          {activePrimaryLabel}
        </span>

        {showPdfDarkToggle && (
          <button
            type="button"
            onClick={togglePdfInvertInDark}
            title={
              pdfInvertInDark
                ? '当前：暗色滤镜（点击切换为原色）'
                : '当前：原色（点击开启暗色滤镜）'
            }
            className={`inline-flex h-6 shrink-0 items-center gap-1 rounded border px-1.5 text-[11px] transition-colors ${
              pdfInvertInDark
                ? 'border-accent bg-accent-tint text-ink'
                : 'border-border bg-canvas text-muted hover:text-ink'
            }`}
          >
            <Contrast className="h-3 w-3" />
            <span>{pdfInvertInDark ? '暗色滤镜' : '原色'}</span>
          </button>
        )}
      </div>

      {/* Center: Independent Left & Right View Switchers */}
      <div className="flex shrink-0 items-center gap-2">
        <PaneSegmentedControl
          ariaLabel="左栏视图切换"
          value={leftPaneView}
          dimmed={collapsedPane === 'left'}
          onChange={handleLeftViewChange}
        />
        <span aria-hidden="true" className="h-4 w-px bg-border" />
        <PaneSegmentedControl
          ariaLabel="右栏视图切换"
          value={rightPaneView}
          dimmed={collapsedPane === 'right'}
          onChange={handleRightViewChange}
        />
      </div>

      {/* Right: Single-Pane Collapse / Dual-Pane Restore Controls */}
      <div className="flex flex-1 items-center justify-end gap-1.5">
        <button
          type="button"
          onClick={() => toggleCollapsePane('left')}
          title={collapsedPane === 'left' ? '展开左栏' : '收起左栏'}
          aria-label={collapsedPane === 'left' ? '展开左栏' : '收起左栏'}
          aria-pressed={collapsedPane === 'left'}
          className={`flex h-6 w-6 items-center justify-center rounded border transition-colors ${
            collapsedPane === 'left'
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-muted hover:text-ink'
          }`}
        >
          {collapsedPane === 'left' ? (
            <PanelLeftOpen className="h-3.5 w-3.5" />
          ) : (
            <PanelLeftClose className="h-3.5 w-3.5" />
          )}
        </button>

        <button
          type="button"
          onClick={() => toggleCollapsePane('right')}
          title={collapsedPane === 'right' ? '展开右栏' : '收起右栏'}
          aria-label={collapsedPane === 'right' ? '展开右栏' : '收起右栏'}
          aria-pressed={collapsedPane === 'right'}
          className={`flex h-6 w-6 items-center justify-center rounded border transition-colors ${
            collapsedPane === 'right'
              ? 'border-accent bg-accent-tint text-ink'
              : 'border-border bg-canvas text-muted hover:text-ink'
          }`}
        >
          {collapsedPane === 'right' ? (
            <PanelRightOpen className="h-3.5 w-3.5" />
          ) : (
            <PanelRightClose className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
