import { useEffect, useRef, useState } from 'react';
import { FileText, Minus, Plus } from 'lucide-react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import { checkPaperPdfExists, getPaperPdfUrl } from '../api/papers';
import { useReaderStore } from '../store/useReaderStore';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

export function PdfViewer() {
  const paperContent = useReaderStore((s) => s.paperContent);
  const activeBlockId = useReaderStore((s) => s.activeBlockId);
  const syncSource = useReaderStore((s) => s.syncSource);
  const syncNonce = useReaderStore((s) => s.syncNonce);
  const zoom = useReaderStore((s) => s.zoom);
  const setZoom = useReaderStore((s) => s.setZoom);
  const zoomIn = useReaderStore((s) => s.zoomIn);
  const zoomOut = useReaderStore((s) => s.zoomOut);
  const resetZoom = useReaderStore((s) => s.resetZoom);
  const theme = useReaderStore((s) => s.theme);
  const pdfInvertInDark = useReaderStore((s) => s.pdfInvertInDark);
  const setCurrentPage = useReaderStore((s) => s.setCurrentPage);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const suppressObserverUntilRef = useRef<number>(0);
  const [pdfStatus, setPdfStatus] = useState<'checking' | 'ready' | 'missing'>('checking');
  const [numPages, setNumPages] = useState<number>(0);
  const [basePageWidth, setBasePageWidth] = useState<number>(680);
  const hasPaper = Boolean(paperContent);

  useEffect(() => {
    if (!paperContent) return;
    const controller = new AbortController();
    setPdfStatus('checking');
    setNumPages(paperContent.page_count);

    checkPaperPdfExists(paperContent.paper_id, controller.signal).then((exists) => {
      if (!controller.signal.aborted) {
        setPdfStatus(exists ? 'ready' : 'missing');
      }
    });
    return () => controller.abort();
  }, [paperContent?.paper_id, paperContent?.page_count]);

  // Page-level sync when another pane, glossary, or whiteboard jumps to a block/page
  useEffect(() => {
    if (!paperContent || pdfStatus !== 'ready' || !syncSource || syncSource === 'pdf') {
      return;
    }
    const container = containerRef.current;
    if (!container) return;

    const matchedBlock = activeBlockId
      ? paperContent.blocks.find((b) => b.block_id === activeBlockId)
      : undefined;
    const targetPage = matchedBlock?.page ?? useReaderStore.getState().currentPage;
    if (!targetPage || targetPage < 1) return;

    suppressObserverUntilRef.current = Date.now() + 700;
    const pageEl = container.querySelector<HTMLElement>(
      `[data-pdf-page="${targetPage}"]`,
    );
    pageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [activeBlockId, syncSource, syncNonce, paperContent, pdfStatus]);

  // Observe visible PDF pages to update currentPage cleanly on scroll
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !paperContent || pdfStatus !== 'ready') return;

    const pageEls = container.querySelectorAll<HTMLElement>('[data-pdf-page]');
    if (pageEls.length === 0) return;

    const ratios = new Map<Element, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          ratios.set(entry.target, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        if (Date.now() < suppressObserverUntilRef.current) return;
        let bestPage: number | null = null;
        let bestRatio = 0;
        for (const [el, ratio] of ratios.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestPage = Number(el.getAttribute('data-pdf-page'));
          }
        }
        if (bestPage !== null && Number.isFinite(bestPage)) {
          setCurrentPage(bestPage);
        }
      },
      { root: container, threshold: [0, 0.25, 0.5, 0.75] },
    );

    pageEls.forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [paperContent, pdfStatus, numPages, setCurrentPage]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasPaper) return;

    const updateWidth = (width: number) => {
      if (width <= 0) return;
      const next = Math.max(320, Math.floor(width - 48));
      setBasePageWidth((prev) => (prev === next ? prev : next));
    };

    updateWidth(container.clientWidth);
    const observer = new ResizeObserver((entries) => {
      for (const entry of entries) {
        updateWidth(entry.contentRect.width);
      }
    });
    observer.observe(container);
    return () => observer.disconnect();
  }, [hasPaper]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !hasPaper) return;

    const handleWheel = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      if (event.deltaY === 0) return;
      const step = Math.abs(event.deltaY) >= 40 ? 10 : 5;
      const delta = event.deltaY < 0 ? step : -step;
      setZoom(useReaderStore.getState().zoom + delta);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => container.removeEventListener('wheel', handleWheel);
  }, [hasPaper, setZoom]);

  if (!paperContent) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-xs text-muted">
        暂无加载的 PDF
      </div>
    );
  }

  const filterClass = theme === 'dark' && pdfInvertInDark ? 'pdf-dark-filter' : '';
  const totalPages = Math.max(1, numPages || paperContent.page_count);
  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1);
  const renderedWidth = Math.round(basePageWidth * (zoom / 100));

  return (
    <div
      ref={containerRef}
      className="inkpane-scroll relative h-full overflow-auto bg-surface"
    >
      <div className="sticky left-0 top-0 z-10 flex items-center justify-between border-b border-border bg-canvas px-4 py-1.5">
        <span className="text-[11px] font-medium tracking-wide text-muted">
          PDF Original
        </span>
        {pdfStatus === 'ready' && (
          <div className="flex items-center gap-2.5">
            <div className="flex items-center rounded border border-border bg-surface">
              <button
                type="button"
                onClick={zoomOut}
                title="缩小"
                aria-label="缩小 PDF"
                className="flex h-5 w-5 items-center justify-center text-muted transition-colors hover:text-ink"
              >
                <Minus className="h-3 w-3" />
              </button>
              <button
                type="button"
                onClick={resetZoom}
                title="重置缩放至 100%"
                className="h-5 border-x border-border px-1.5 text-[11px] tabular-nums text-ink transition-colors hover:bg-canvas"
              >
                {zoom}%
              </button>
              <button
                type="button"
                onClick={zoomIn}
                title="放大"
                aria-label="放大 PDF"
                className="flex h-5 w-5 items-center justify-center text-muted transition-colors hover:text-ink"
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
            <span className="text-[11px] tabular-nums text-muted">
              {totalPages} pages
            </span>
          </div>
        )}
      </div>

      {pdfStatus === 'checking' && (
        <div className="flex h-64 items-center justify-center text-xs text-muted">
          正在检查 PDF 文档…
        </div>
      )}

      {pdfStatus === 'ready' && (
        <div className="mx-auto flex w-fit flex-col gap-5 px-6 py-6">
          <Document
            file={getPaperPdfUrl(paperContent.paper_id)}
            onLoadSuccess={({ numPages: loaded }) => setNumPages(loaded)}
            onLoadError={() => setPdfStatus('missing')}
            loading={
              <div className="py-12 text-xs text-muted">正在渲染 PDF 页面…</div>
            }
          >
            {pageNumbers.map((pageNum) => (
              <div
                key={pageNum}
                data-pdf-page={pageNum}
                className="relative mb-5 border border-border bg-white shadow-sm"
              >
                <div className={filterClass}>
                  <Page
                    pageNumber={pageNum}
                    width={renderedWidth}
                    renderTextLayer
                    renderAnnotationLayer
                  />
                </div>
              </div>
            ))}
          </Document>
        </div>
      )}

      {pdfStatus === 'missing' && (
        <div className="flex h-[calc(100%-36px)] items-center justify-center p-6">
          <div className="flex max-w-md flex-col items-center gap-3 rounded border border-border bg-canvas px-6 py-8 text-center">
            <div className="flex h-9 w-9 items-center justify-center rounded border border-border bg-surface text-muted">
              <FileText className="h-4 w-4" />
            </div>
            <p className="text-xs leading-relaxed text-muted">
              该论文暂无原始 PDF 文件，请切换至「原文」或「译文」视图，或点击顶栏上传 PDF
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
