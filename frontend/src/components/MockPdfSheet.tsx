import type { CSSProperties } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import remarkGfm from 'remark-gfm';
import rehypeKatex from 'rehype-katex';
import type { Block } from '../types/paper';

const REMARK_PLUGINS = [remarkMath, remarkGfm];
const REHYPE_PLUGINS = [rehypeKatex];

const SHEET_LIGHT_VARS = {
  '--text-primary': '#111827',
  '--text-secondary': '#4B5563',
  '--border-hairline': '#D1D5DB',
  '--bg-surface': '#F9FAFB',
} as CSSProperties;

function formatEquation(raw: string): string {
  const trimmed = raw.trim();
  return trimmed.startsWith('$$') && trimmed.endsWith('$$')
    ? trimmed
    : `$$\n${trimmed}\n$$`;
}

interface MockPdfSheetProps {
  pageNum: number;
  blocks: Block[];
  scale: number;
  filterClass: string;
  activeBlockId: string | null;
  onSelectBlock: (block: Block) => void;
}

export function MockPdfSheet({
  pageNum,
  blocks,
  scale,
  filterClass,
  activeBlockId,
  onSelectBlock,
}: MockPdfSheetProps) {
  const sheetWidth = Math.round(640 * scale);
  const widthStyle: CSSProperties =
    scale <= 1
      ? { width: '100%', maxWidth: `${sheetWidth}px`, ...SHEET_LIGHT_VARS }
      : { width: `${sheetWidth}px`, ...SHEET_LIGHT_VARS };

  return (
    <div
      data-pdf-page={pageNum}
      style={widthStyle}
      className={`border border-border bg-white text-[#111827] shadow-sm ${filterClass}`}
    >
      <div
        className="space-y-3.5 px-10 py-9 font-serif"
        style={{ fontSize: `${Math.round(13.5 * scale)}px` }}
      >
        {blocks.map((block, idx) => {
          const isActive = activeBlockId === block.block_id;
          return (
            <div
              key={block.block_id}
              data-pdf-block-id={block.block_id}
              onClick={() => onSelectBlock(block)}
              className={`cursor-pointer rounded-sm border-l-2 px-2.5 py-1.5 transition-colors ${
                isActive
                  ? 'border-[#4F6DF5] bg-[#4F6DF5]/15'
                  : 'border-transparent hover:border-[#D1D5DB]'
              }`}
            >
              {block.type === 'heading' && (
                <h3
                  className={
                    idx === 0 && pageNum === 1
                      ? 'text-center text-[1.3em] font-bold leading-snug'
                      : 'font-sans text-[1.08em] font-semibold leading-snug'
                  }
                >
                  {block.raw_text.replace(/^#+\s*/, '')}
                </h3>
              )}
              {block.type === 'text' && (
                <div className="leading-relaxed">
                  <ReactMarkdown
                    remarkPlugins={REMARK_PLUGINS}
                    rehypePlugins={REHYPE_PLUGINS}
                  >
                    {block.raw_text}
                  </ReactMarkdown>
                </div>
              )}
              {block.type === 'equation' && (
                <div className="overflow-x-auto text-center">
                  <ReactMarkdown
                    remarkPlugins={REMARK_PLUGINS}
                    rehypePlugins={REHYPE_PLUGINS}
                  >
                    {formatEquation(block.raw_text)}
                  </ReactMarkdown>
                </div>
              )}
              {block.type === 'figure' && (
                <figure className="my-1 text-center">
                  {block.image_path && (
                    <img
                      src={block.image_path}
                      alt={block.raw_text}
                      className="mx-auto max-h-[340px] max-w-full border border-[#E5E7EB] object-contain p-2"
                    />
                  )}
                  <figcaption className="mt-1.5 text-[0.82em] text-[#4B5563]">
                    {block.raw_text}
                  </figcaption>
                </figure>
              )}
              {block.type === 'table' && (
                <div className="overflow-x-auto text-[0.85em]">
                  <ReactMarkdown
                    remarkPlugins={REMARK_PLUGINS}
                    rehypePlugins={REHYPE_PLUGINS}
                    components={{
                      table: ({ children }) => (
                        <table className="w-full border-collapse border border-[#D1D5DB]">
                          {children}
                        </table>
                      ),
                      th: ({ children }) => (
                        <th className="border border-[#D1D5DB] bg-[#F3F4F6] px-2 py-1 text-left font-semibold">
                          {children}
                        </th>
                      ),
                      td: ({ children }) => (
                        <td className="border border-[#D1D5DB] px-2 py-1">
                          {children}
                        </td>
                      ),
                    }}
                  >
                    {block.raw_text}
                  </ReactMarkdown>
                </div>
              )}
            </div>
          );
        })}
      </div>
      <div className="border-t border-[#E5E7EB] px-10 py-2 text-center font-sans text-[11px] text-[#6B7280]">
        Page {pageNum}
      </div>
    </div>
  );
}
