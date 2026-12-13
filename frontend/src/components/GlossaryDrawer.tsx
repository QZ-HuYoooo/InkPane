import { ChevronRight, Search, X } from 'lucide-react';
import type { RefObject } from 'react';
import { useMemo } from 'react';
import { useReaderStore } from '../store/useReaderStore';

interface GlossaryDrawerProps {
  searchInputRef?: RefObject<HTMLInputElement>;
}

export function GlossaryDrawer({ searchInputRef }: GlossaryDrawerProps) {
  const isGlossaryOpen = useReaderStore((state) => state.isGlossaryOpen);
  const setGlossaryOpen = useReaderStore((state) => state.setGlossaryOpen);
  const glossaryQuery = useReaderStore((state) => state.glossaryQuery);
  const setGlossaryQuery = useReaderStore((state) => state.setGlossaryQuery);
  const paperContent = useReaderStore((state) => state.paperContent);
  const activeBlockId = useReaderStore((state) => state.activeBlockId);
  const selectBlock = useReaderStore((state) => state.selectBlock);

  const glossary = paperContent?.glossary ?? [];

  const filteredGlossary = useMemo(() => {
    const query = glossaryQuery.trim().toLowerCase();
    if (!query) {
      return glossary;
    }
    return glossary.filter(
      (item) =>
        item.term.toLowerCase().includes(query) ||
        item.full_name.toLowerCase().includes(query) ||
        item.definition.toLowerCase().includes(query),
    );
  }, [glossary, glossaryQuery]);

  if (!isGlossaryOpen) {
    return null;
  }

  return (
    <aside
      aria-label="术语表"
      className="flex h-full w-[264px] shrink-0 flex-col border-l border-border bg-surface"
    >
      {/* Header */}
      <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
        <span className="text-xs font-semibold tracking-tight text-ink">
          术语表 ({glossary.length})
        </span>
        <button
          type="button"
          onClick={() => setGlossaryOpen(false)}
          title="收起术语表"
          aria-label="收起术语表"
          className="flex h-6 w-6 items-center justify-center rounded text-muted transition-colors hover:bg-canvas hover:text-ink"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Live Search */}
      <div className="shrink-0 border-b border-border p-2.5">
        <div className="relative flex items-center">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-2.5 h-3.5 w-3.5 text-muted"
          />
          <input
            ref={searchInputRef}
            type="text"
            value={glossaryQuery}
            onChange={(event) => setGlossaryQuery(event.target.value)}
            placeholder="搜索术语..."
            aria-label="搜索术语"
            className="h-7 w-full rounded border border-border bg-canvas pl-8 pr-7 text-xs text-ink placeholder:text-muted focus:border-accent focus:outline-none"
          />
          {glossaryQuery && (
            <button
              type="button"
              onClick={() => setGlossaryQuery('')}
              title="清除搜索"
              aria-label="清除搜索"
              className="absolute right-1.5 flex h-5 w-5 items-center justify-center rounded text-muted transition-colors hover:text-ink"
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Glossary List */}
      <div className="inkpane-scroll flex-1 space-y-2 overflow-y-auto p-2.5">
        {filteredGlossary.length === 0 ? (
          <div className="flex flex-col items-center justify-center rounded border border-dashed border-border bg-canvas px-3 py-8 text-center">
            <p className="text-xs text-muted">
              {glossary.length === 0 ? '当前论文暂无术语条目' : '未找到匹配的术语'}
            </p>
            {glossaryQuery && (
              <button
                type="button"
                onClick={() => setGlossaryQuery('')}
                className="mt-2 rounded border border-border bg-surface px-2 py-0.5 text-[11px] text-ink transition-colors hover:border-accent"
              >
                清空筛选
              </button>
            )}
          </div>
        ) : (
          filteredGlossary.map((item) => {
            const isActive =
              activeBlockId !== null && activeBlockId === item.first_block_id;
            return (
              <div
                key={`${item.term}-${item.first_block_id}`}
                role="button"
                tabIndex={0}
                onClick={() =>
                  selectBlock(item.first_block_id, 'glossary', item.first_page)
                }
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectBlock(
                      item.first_block_id,
                      'glossary',
                      item.first_page,
                    );
                  }
                }}
                className={`cursor-pointer rounded border p-2.5 transition-colors ${
                  isActive
                    ? 'border-accent bg-accent-tint'
                    : 'border-border bg-canvas hover:border-muted'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    {item.term}
                  </span>
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      selectBlock(
                        item.first_block_id,
                        'glossary',
                        item.first_page,
                      );
                    }}
                    className="shrink-0 rounded border border-border bg-canvas px-1.5 py-0.5 text-[11px] tabular-nums text-muted transition-colors hover:border-accent hover:text-ink"
                  >
                    第 {item.first_page} 页
                  </button>
                </div>

                {item.full_name && (
                  <p className="mt-1 text-xs text-muted">{item.full_name}</p>
                )}

                {item.definition && (
                  <p className="mt-1.5 text-xs leading-relaxed text-ink/85">
                    {item.definition}
                  </p>
                )}
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
