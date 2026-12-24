import { create } from 'zustand';

const THEME_KEY = 'payme.theme';
const mediaQuery = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: dark)') : null;

function resolveMode(mode) {
  if (mode === 'system') {
    return mediaQuery?.matches ? 'dark' : 'light';
  }
  return mode === 'light' ? 'light' : 'dark';
}

function applyTheme(mode) {
  if (typeof document === 'undefined') return;
  document.documentElement.dataset.theme = resolveMode(mode);
}

const initialMode = (() => {
  const stored = typeof localStorage !== 'undefined' ? localStorage.getItem(THEME_KEY) : null;
  return stored === 'light' || stored === 'dark' || stored === 'system' ? stored : 'dark';
})();
applyTheme(initialMode);

export const useThemeStore = create((set, get) => ({
  mode: initialMode,
  resolved: resolveMode(initialMode),
  setMode(mode) {
    if (!['dark', 'light', 'system'].includes(mode)) return;
    localStorage.setItem(THEME_KEY, mode);
    applyTheme(mode);
    set({ mode, resolved: resolveMode(mode) });
  },
  syncSystem() {
    if (get().mode === 'system') {
      applyTheme('system');
      set({ resolved: resolveMode('system') });
    }
  },
}));

mediaQuery?.addEventListener('change', () => {
  useThemeStore.getState().syncSystem();
});
