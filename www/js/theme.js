export const THEMES = ['light', 'dark'];
export const DEFAULT_THEME = 'light';
export const THEME_STORAGE_KEY = 'devstream.theme';

export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : null;
}

export function createThemeManager({
  storage,
  apply,
  systemPrefersDark,
  initial,
} = {}) {
  const prefersDark = typeof systemPrefersDark === 'function' ? systemPrefersDark : () => false;

  function readSaved() {
    try {
      return storage && typeof storage.get === 'function' ? storage.get(THEME_STORAGE_KEY) : null;
    } catch (error) {
      return null;
    }
  }

  function writeSaved(value) {
    try {
      if (storage && typeof storage.set === 'function') {
        storage.set(THEME_STORAGE_KEY, value);
      }
    } catch (error) {
      // Persisting the theme is best-effort; the in-memory choice still applies.
    }
  }

  const saved = normalizeTheme(readSaved());
  const fallback = normalizeTheme(prefersDark() ? 'dark' : 'light') || DEFAULT_THEME;
  let current = normalizeTheme(initial) || saved || fallback;

  const listeners = new Set();

  function notify() {
    for (const listener of [...listeners]) {
      listener(current);
    }
  }

  function applyCurrent() {
    if (typeof apply === 'function') {
      apply(current);
    }
  }

  function set(theme) {
    const next = normalizeTheme(theme);
    if (!next) {
      return null;
    }
    current = next;
    writeSaved(current);
    applyCurrent();
    notify();
    return current;
  }

  const api = {
    get() {
      return current;
    },
    set,
    toggle() {
      return set(current === 'dark' ? 'light' : 'dark');
    },
    init() {
      applyCurrent();
      notify();
      return current;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
  };

  return api;
}
