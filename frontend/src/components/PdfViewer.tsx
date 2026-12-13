import { useEffect, useMemo, useRef, useState } from 'react';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/TextLayer.css';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'katex/dist/katex.min.css';
import { checkPaperPdfExists, getPaperPdfUrl } from '../api/papers';
import { useReaderStore } from '../store/useReaderStore';
import type { Block } from '../types/paper';
import { MockPdfSheet } from './MockPdfSheet';

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString();

function findBlockAtPoint(blocks: Block[], nx: number, ny: number): Block | null {
  let best: Block | null = null;
  let bestArea = Infinity;
  for (const block of blocks) {
    const [x0, y0, x1, y1] = block.bbox;
    if (nx >= x0 && nx <= x1 && ny >= y0 && ny <= y1) {
      const area = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
      if (area < bestArea) {
        bestArea = area;
        best = block;
      }
    }
  }
  return best;
}

export function PdfViewer() {
  const paperContent = useReaderStore((s) => s.paperContent);
  const activeBlockId = useReaderStore((s) => s.activeBlockId);
  const syncSource = useReaderStore((s) => s.syncSource);
  const syncNonce = useReaderStore((s) => s.syncNonce);
  const zoom = useReaderStore((s) => s.zoom);
  const theme = useReaderStore((s) => s.theme);
  const pdfInvertInDark = useReaderStore((s) => s.pdfInvertInDark);
  const selectBlock = useReaderStore((s) => s.selectBlock);
  const setCurrentPage = useReaderStore((s) => s.setCurrentPage);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const [pdfStatus, setPdfStatus] = useState<'checking' | 'real' | 'mock'>('checking');
  const [numPages, setNumPages] = useState<number>(0);

  useEffect(() => {
    if (!paperContent) return;
    const controller = new AbortController();
    setPdfStatus('checking');
    setNumPages(paperContent.page_count);

    checkPaperPdfExists(paperContent.paper_id, controller.signal).then((exists) => {
      if (!controller.signal.aborted) {
        setPdfStatus(exists ? 'real' : 'mock');
      }
    });
    return () => controller.abort();
  }, [paperContent?.paper_id, paperContent?.page_count]);

  const blocksByPage = useMemo(() => {
    const map = new Map<number, Block[]>();
    if (!paperContent) return map;
    for (const block of paperContent.blocks) {
      const list = map.get(block.page);
      if (list) list.push(block);
      else map.set(block.page, [block]);
    }
    return map;
  }, [paperContent]);

  const suppressObserverUntilRef = useRef<number>(0);

  // Sync scroll when another pane or glossary triggers a block jump
  useEffect(() => {
    if (!activeBlockId || syncSource === 'pdf' || !paperContent) return;
    const container = containerRef.current;
    if (!container) return;

    suppressObserverUntilRef.current = Date.now() + 700;

    const blockEl = container.querySelector<HTMLElement>(
      `[data-pdf-block-id="${CSS.escape(activeBlockId)}"]`,
    );
    if (blockEl) {
      blockEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    const block = paperContent.blocks.find((b) => b.block_id === activeBlockId);
    if (block) {
      const pageEl = container.querySelector<HTMLElement>(
        `[data-pdf-page="${block.page}"]`,
      );
      pageEl?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [activeBlockId, syncSource, syncNonce, paperContent, pdfStatus]);

  // Observe visible pages to update currentPage on scroll
  useEffect(() => {
    const container = containerRef.current;
    if (!container || !paperContent || pdfStatus === 'checking') return;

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

  if (!paperContent) {
    return (
      <div className="flex h-full items-center justify-center bg-canvas text-xs text-muted">
        暂无加载的 PDF
      </div>
    );
  }

  const filterClass = theme === 'dark' && pdfInvertInDark ? 'pdf-dark-filter' : '';
  const totalPages = Math.max(1, pdfStatus === 'real' ? numPages : paperContent.page_count);
  const pageNumbers = Array.from({ length: totalPages }, (_, i) => i + 1);
  const scale = zoom / 100;

  const handleRealPageClick = (
    e: React.MouseEvent<HTMLDivElement>,
    pageBlocks: Block[],
  ) => {
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const hit = findBlockAtPoint(pageBlocks, nx, ny);
    if (hit) selectBlock(hit.block_id, 'pdf', hit.page);
  };

  const handleMockBlockClick = (block: Block) => {
    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;
    selectBlock(block.block_id, 'pdf', block.page);
  };

  return (
    <div
      ref={containerRef}
      className="inkpane-scroll relative h-full overflow-auto bg-surface"
    >
      <div className="sticky top-0 z-10 flex items-center justify-between border-b border-border bg-canvas px-4 py-1.5">
        <span className="text-[11px] font-medium tracking-wide text-muted">
          PDF Original / 原文
        </span>
        {pdfStatus === 'mock' && (
          <span className="rounded border border-border bg-surface px-2 py-0.5 text-[10px] text-muted">
            Mock PDF Preview
          </span>
        )}
      </div>

      {pdfStatus === 'checking' && (
        <div className="flex h-64 items-center justify-center text-xs text-muted">
          正在检查 PDF 文档…
        </div>
      )}

      {pdfStatus === 'real' && (
        <div className="flex flex-col items-center gap-5 px-6 py-6">
          <Document
            file={getPaperPdfUrl(paperContent.paper_id)}
            onLoadSuccess={({ numPages: loaded }) => setNumPages(loaded)}
            onLoadError={() => setPdfStatus('mock')}
            loading={
              <div className="py-12 text-xs text-muted">正在渲染 PDF 页面…</div>
            }
          >
            {pageNumbers.map((pageNum) => {
              const pageBlocks = blocksByPage.get(pageNum) ?? [];
              return (
                <div
                  key={pageNum}
                  data-pdf-page={pageNum}
                  onClick={(e) => handleRealPageClick(e, pageBlocks)}
                  className="relative mb-5 border border-border bg-white shadow-sm"
                >
                  <div className={filterClass}>
                    <Page
                      pageNumber={pageNum}
                      scale={scale}
                      renderTextLayer
                      renderAnnotationLayer
                    />
                  </div>
                  <div className="pointer-events-none absolute inset-0">
                    {pageBlocks.map((block) => {
                      const [x0, y0, x1, y1] = block.bbox;
                      const isActive = activeBlockId === block.block_id;
                      return (
                        <div
                          key={block.block_id}
                          data-pdf-block-id={block.block_id}
                          style={{
                            left: `${x0 * 100}%`,
                            top: `${y0 * 100}%`,
                            width: `${Math.max(0, x1 - x0) * 100}%`,
                            height: `${Math.max(0, y1 - y0) * 100}%`,
                          }}
                          className={`absolute rounded-sm transition-colors ${
                            isActive
                              ? 'border border-accent bg-accent-tint'
                              : 'border border-transparent'
                          }`}
                        />
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </Document>
        </div>
      )}

      {pdfStatus === 'mock' && (
        <div className="flex flex-col items-center gap-6 px-6 py-6">
          {pageNumbers.map((pageNum) => (
            <MockPdfSheet
              key={pageNum}
              pageNum={pageNum}
              blocks={blocksByPage.get(pageNum) ?? []}
              scale={scale}
              filterClass={filterClass}
              activeBlockId={activeBlockId}
              onSelectBlock={handleMockBlockClick}
            />
          ))}
        </div>
      )}
    </div>
  );
}
