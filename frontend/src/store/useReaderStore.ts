import { create } from 'zustand';

export type ThemeMode = 'dark' | 'light';
export type PaneView = 'pdf' | 'translation' | 'whiteboard';

const THEME_STORAGE_KEY = 'inkpane-theme';

function readInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') {
    return 'dark';
  }
  try {
    const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
    if (saved === 'light' || saved === 'dark') {
      return saved;
    }
  } catch {
    // Ignore storage access errors and fall back to default dark theme.
  }
  return 'dark';
}

function syncThemeToDom(theme: ThemeMode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage write errors.
    }
  }
}

interface ReaderState {
  theme: ThemeMode;
  activeBlockId: string | null;
  leftPaneView: PaneView;
  rightPaneView: PaneView;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setActiveBlockId: (blockId: string | null) => void;
  setLeftPaneView: (view: PaneView) => void;
  setRightPaneView: (view: PaneView) => void;
}

export const useReaderStore = create<ReaderState>((set) => ({
  theme: readInitialTheme(),
  activeBlockId: null,
  leftPaneView: 'pdf',
  rightPaneView: 'translation',

  setTheme: (theme) => {
    syncThemeToDom(theme);
    set({ theme });
  },

  toggleTheme: () => {
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      syncThemeToDom(next);
      return { theme: next };
    });
  },

  setActiveBlockId: (activeBlockId) => set({ activeBlockId }),
  setLeftPaneView: (leftPaneView) => set({ leftPaneView }),
  setRightPaneView: (rightPaneView) => set({ rightPaneView }),
}));
