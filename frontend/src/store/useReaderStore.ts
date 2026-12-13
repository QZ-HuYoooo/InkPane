import { create } from 'zustand';
import type { BlockType, PaperContent, PaperSummary } from '../types/paper';

export type ThemeMode = 'dark' | 'light';
export type PaneView = 'pdf' | 'source' | 'translation' | 'whiteboard';
export type SyncSource = 'pdf' | 'source' | 'translation' | 'glossary' | 'whiteboard' | null;
export type CollapsedPane = 'left' | 'right' | null;

export interface BoardSnippet {
  id: string;
  paperId: string;
  blockId: string;
  page: number;
  text: string;
  blockType?: BlockType;
  imagePath?: string | null;
}

const THEME_STORAGE_KEY = 'inkpane-theme';
const MIN_ZOOM = 50;
const MAX_ZOOM = 250;
const ZOOM_STEP = 10;

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'dark';
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') return saved;
  } catch { /* ignore */ }
  return 'dark';
}

function syncThemeToDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  try {
    window?.localStorage.setItem(THEME_STORAGE_KEY, theme);
  } catch { /* ignore */ }
}

interface ReaderState {
  theme: ThemeMode;
  leftPaneView: PaneView;
  rightPaneView: PaneView;
  collapsedPane: CollapsedPane;
  activeBlockId: string | null;
  syncSource: SyncSource;
  syncNonce: number;
  currentPage: number;
  zoom: number;
  pdfInvertInDark: boolean;
  isGlossaryOpen: boolean;
  isSettingsOpen: boolean;
  glossaryQuery: string;
  papers: PaperSummary[];
  selectedPaperId: string | null;
  paperContent: PaperContent | null;
  isLoadingPaper: boolean;
  paperError: string | null;
  translatingBlocks: Record<string, boolean>;
  translationErrors: Record<string, string>;
  llmUnconfigured: boolean;
  pendingBoardSnippets: BoardSnippet[];

  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setLeftPaneView: (view: PaneView) => void;
  setRightPaneView: (view: PaneView) => void;
  setCollapsedPane: (pane: CollapsedPane) => void;
  toggleCollapsePane: (pane: 'left' | 'right') => void;
  setActiveBlockId: (blockId: string | null) => void;
  selectBlock: (blockId: string, source: Exclude<SyncSource, null>, page?: number) => void;
  setCurrentPage: (page: number) => void;
  setZoom: (zoom: number) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  resetZoom: () => void;
  togglePdfInvertInDark: () => void;
  toggleGlossary: () => void;
  setGlossaryOpen: (open: boolean) => void;
  openSettings: () => void;
  closeSettings: () => void;
  toggleSettings: () => void;
  setGlossaryQuery: (query: string) => void;
  setPapers: (papers: PaperSummary[]) => void;
  addPaper: (paper: PaperSummary) => void;
  setSelectedPaperId: (paperId: string | null) => void;
  setPaperContent: (content: PaperContent | null) => void;
  setPaperLoading: (loading: boolean) => void;
  setPaperError: (error: string | null) => void;
  setBlockTranslation: (blockId: string, translatedText: string) => void;
  setBlockTranslating: (blockId: string, loading: boolean) => void;
  setBlockTranslationError: (blockId: string, error: string | null) => void;
  setLlmUnconfigured: (unconfigured: boolean) => void;
  enqueueBoardSnippet: (snippet: Omit<BoardSnippet, 'id'>) => void;
  consumeBoardSnippets: () => BoardSnippet[];
  clearBoardSnippets: (ids: string[]) => void;
  jumpFromWhiteboard: (blockId: string, page: number) => void;
}

export const useReaderStore = create<ReaderState>((set, get) => ({
  theme: readInitialTheme(),
  leftPaneView: 'pdf',
  rightPaneView: 'translation',
  collapsedPane: null,
  activeBlockId: null,
  syncSource: null,
  syncNonce: 0,
  currentPage: 1,
  zoom: 100,
  pdfInvertInDark: true,
  isGlossaryOpen: true,
  isSettingsOpen: false,
  glossaryQuery: '',
  papers: [],
  selectedPaperId: null,
  paperContent: null,
  isLoadingPaper: false,
  paperError: null,
  translatingBlocks: {},
  translationErrors: {},
  llmUnconfigured: false,
  pendingBoardSnippets: [],

  setTheme: (theme) => {
    syncThemeToDom(theme);
    set({ theme });
  },
  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      syncThemeToDom(next);
      return { theme: next };
    }),
  setLeftPaneView: (leftPaneView) => set({ leftPaneView }),
  setRightPaneView: (rightPaneView) => set({ rightPaneView }),
  setCollapsedPane: (collapsedPane) => set({ collapsedPane }),
  toggleCollapsePane: (pane) =>
    set((state) => ({ collapsedPane: state.collapsedPane === pane ? null : pane })),
  setActiveBlockId: (activeBlockId) => set({ activeBlockId }),
  selectBlock: (blockId, source, page) =>
    set((state) => ({
      activeBlockId: blockId,
      syncSource: source,
      syncNonce: state.syncNonce + 1,
      currentPage: page ?? state.currentPage,
    })),
  setCurrentPage: (currentPage) =>
    set((state) => ({
      currentPage: Math.max(1, Math.min(currentPage, state.paperContent?.page_count ?? currentPage)),
    })),

  setZoom: (zoom) =>
    set({ zoom: Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, Math.round(zoom))) }),
  zoomIn: () => set((state) => ({ zoom: Math.min(MAX_ZOOM, state.zoom + ZOOM_STEP) })),
  zoomOut: () => set((state) => ({ zoom: Math.max(MIN_ZOOM, state.zoom - ZOOM_STEP) })),
  resetZoom: () => set({ zoom: 100 }),
  togglePdfInvertInDark: () =>
    set((state) => ({ pdfInvertInDark: !state.pdfInvertInDark })),
  toggleGlossary: () => set((state) => ({ isGlossaryOpen: !state.isGlossaryOpen })),
  setGlossaryOpen: (isGlossaryOpen) => set({ isGlossaryOpen }),
  openSettings: () => set({ isSettingsOpen: true }),
  closeSettings: () => set({ isSettingsOpen: false }),
  toggleSettings: () => set((state) => ({ isSettingsOpen: !state.isSettingsOpen })),
  setGlossaryQuery: (glossaryQuery) => set({ glossaryQuery }),
  setPapers: (papers) => set({ papers }),

  addPaper: (paper) =>
    set((state) => ({
      papers: [paper, ...state.papers.filter((item) => item.id !== paper.id)],
      selectedPaperId: paper.id,
      paperError: null,
    })),

  setSelectedPaperId: (selectedPaperId) => set({ selectedPaperId }),

  setPaperContent: (paperContent) =>
    set({
      paperContent,
      currentPage: 1,
      activeBlockId: paperContent?.blocks[0]?.block_id ?? null,
      syncSource: null,
      translatingBlocks: {},
      translationErrors: {},
      llmUnconfigured: false,
    }),

  setPaperLoading: (isLoadingPaper) => set({ isLoadingPaper }),
  setPaperError: (paperError) => set({ paperError }),

  setBlockTranslation: (blockId, translatedText) =>
    set((state) => {
      const nextTranslating = { ...state.translatingBlocks };
      delete nextTranslating[blockId];
      const nextErrors = { ...state.translationErrors };
      delete nextErrors[blockId];
      if (!state.paperContent) {
        return { translatingBlocks: nextTranslating, translationErrors: nextErrors };
      }
      return {
        paperContent: {
          ...state.paperContent,
          translations: { ...state.paperContent.translations, [blockId]: translatedText },
        },
        translatingBlocks: nextTranslating,
        translationErrors: nextErrors,
      };
    }),

  setBlockTranslating: (blockId, loading) =>
    set((state) => {
      const nextTranslating = { ...state.translatingBlocks };
      const nextErrors = { ...state.translationErrors };
      if (loading) {
        nextTranslating[blockId] = true;
        delete nextErrors[blockId];
      } else {
        delete nextTranslating[blockId];
      }
      return { translatingBlocks: nextTranslating, translationErrors: nextErrors };
    }),

  setBlockTranslationError: (blockId, error) =>
    set((state) => {
      const nextTranslating = { ...state.translatingBlocks };
      delete nextTranslating[blockId];
      const nextErrors = { ...state.translationErrors };
      if (error) nextErrors[blockId] = error;
      else delete nextErrors[blockId];
      return { translatingBlocks: nextTranslating, translationErrors: nextErrors };
    }),

  setLlmUnconfigured: (llmUnconfigured) => set({ llmUnconfigured }),

  enqueueBoardSnippet: (snippet) =>
    set((state) => {
      const id = `snip_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      const nextSnippets = [...state.pendingBoardSnippets, { ...snippet, id }];
      const leftVisibleWb =
        state.collapsedPane !== 'left' && state.leftPaneView === 'whiteboard';
      const rightVisibleWb =
        state.collapsedPane !== 'right' && state.rightPaneView === 'whiteboard';

      if (leftVisibleWb || rightVisibleWb) {
        return { pendingBoardSnippets: nextSnippets };
      }
      return {
        pendingBoardSnippets: nextSnippets,
        rightPaneView: 'whiteboard',
        collapsedPane: state.collapsedPane === 'right' ? null : state.collapsedPane,
      };
    }),

  consumeBoardSnippets: () => {
    const current = get().pendingBoardSnippets;
    if (current.length > 0) set({ pendingBoardSnippets: [] });
    return current;
  },

  clearBoardSnippets: (ids) => {
    if (ids.length === 0) return;
    const idSet = new Set(ids);
    set((state) => ({
      pendingBoardSnippets: state.pendingBoardSnippets.filter((s) => !idSet.has(s.id)),
    }));
  },

  jumpFromWhiteboard: (blockId, page) =>
    set((state) => {
      const leftHasReader =
        state.collapsedPane !== 'left' &&
        (state.leftPaneView === 'pdf' ||
          state.leftPaneView === 'source' ||
          state.leftPaneView === 'translation');
      const rightHasReader =
        state.collapsedPane !== 'right' &&
        (state.rightPaneView === 'pdf' ||
          state.rightPaneView === 'source' ||
          state.rightPaneView === 'translation');
      const needsReaderPane = !leftHasReader && !rightHasReader;

      return {
        activeBlockId: blockId,
        syncSource: 'whiteboard',
        syncNonce: state.syncNonce + 1,
        currentPage: page,
        ...(needsReaderPane
          ? {
              leftPaneView: 'translation' as PaneView,
              collapsedPane: state.collapsedPane === 'left' ? null : state.collapsedPane,
            }
          : {}),
      };
    }),
}));
