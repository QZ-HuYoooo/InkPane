import { useRef, type RefObject } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import { useReaderStore, type PaneView } from '../store/useReaderStore';
import { CleanReader } from './CleanReader';
import { GlossaryDrawer } from './GlossaryDrawer';
import { LookupPopover } from './LookupPopover';
import { PdfViewer } from './PdfViewer';
import { Whiteboard } from './Whiteboard';

interface SplitLayoutProps {
  glossarySearchRef?: RefObject<HTMLInputElement>;
}

function renderPaneView(view: PaneView) {
  switch (view) {
    case 'pdf':
      return <PdfViewer />;
    case 'source':
      return <CleanReader key="source" mode="source" />;
    case 'translation':
      return <CleanReader key="translation" mode="translation" />;
    case 'whiteboard':
      return <Whiteboard />;
  }
}

export function SplitLayout({ glossarySearchRef }: SplitLayoutProps) {
  const leftPaneView = useReaderStore((state) => state.leftPaneView);
  const rightPaneView = useReaderStore((state) => state.rightPaneView);
  const collapsedPane = useReaderStore((state) => state.collapsedPane);
  const workspaceRef = useRef<HTMLDivElement | null>(null);

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden bg-canvas">
      <div ref={workspaceRef} className="min-w-0 flex-1 overflow-hidden">
        {collapsedPane === 'left' ? (
          <section
            aria-label="Right reading pane"
            className="h-full w-full overflow-hidden"
          >
            {renderPaneView(rightPaneView)}
          </section>
        ) : collapsedPane === 'right' ? (
          <section
            aria-label="Left reading pane"
            className="h-full w-full overflow-hidden"
          >
            {renderPaneView(leftPaneView)}
          </section>
        ) : (
          <PanelGroup
            direction="horizontal"
            autoSaveId="inkpane-split-layout"
            className="h-full w-full"
          >
            <Panel
              id="left-pane"
              order={1}
              defaultSize={50}
              minSize={20}
              className="min-w-0 overflow-hidden"
            >
              <section
                aria-label="Left reading pane"
                className="h-full w-full overflow-hidden"
              >
                {renderPaneView(leftPaneView)}
              </section>
            </Panel>

            <PanelResizeHandle
              aria-label="Resize reading panes"
              className="group relative w-px shrink-0 cursor-col-resize bg-border transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none data-[resize-handle-active]:bg-accent"
            >
              <span
                aria-hidden="true"
                className="absolute inset-y-0 -left-1.5 -right-1.5 z-10"
              />
            </PanelResizeHandle>

            <Panel
              id="right-pane"
              order={2}
              defaultSize={50}
              minSize={20}
              className="min-w-0 overflow-hidden"
            >
              <section
                aria-label="Right reading pane"
                className="h-full w-full overflow-hidden"
              >
                {renderPaneView(rightPaneView)}
              </section>
            </Panel>
          </PanelGroup>
        )}
      </div>

      <GlossaryDrawer searchInputRef={glossarySearchRef} />
      <LookupPopover containerRef={workspaceRef} />
    </div>
  );
}
