export const THEMES = ['light', 'dark'];
export const DEFAULT_THEME = 'light';
export const THEME_STORAGE_KEY = 'devstream.theme';
export const THEME_SETTING_KEY = 'theme';

export function normalizeTheme(value) {
  return THEMES.includes(value) ? value : null;
}

export function createThemeManager({
  storage,
  settings,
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
      // The localStorage entry only prevents a first-paint flash; the
      // authoritative copy lives in the IndexedDB settings store.
    }
  }

  const saved = normalizeTheme(readSaved());
  const fallback = normalizeTheme(prefersDark() ? 'dark' : 'light') || DEFAULT_THEME;
  let current = normalizeTheme(initial) || saved || fallback;

  let settingsStore = settings || null;
  let pendingSave = Promise.resolve();
  let hasUserChanged = false;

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

  function persist(value) {
    if (!settingsStore || typeof settingsStore.set !== 'function') {
      return;
    }
    const previous = pendingSave;
    pendingSave = previous
      .then(() => settingsStore.set(THEME_SETTING_KEY, value))
      .catch(() => {
        // Persistence is best-effort; the in-memory choice still applies.
      });
  }

  function set(theme) {
    const next = normalizeTheme(theme);
    if (!next) {
      return null;
    }
    current = next;
    hasUserChanged = true;
    writeSaved(current);
    persist(current);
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
    attachSettings(store) {
      settingsStore = store || null;
      return api;
    },
    /**
     * Loads the authoritative theme from the IndexedDB settings store.
     * When the store has no theme yet (for example after upgrading from a
     * localStorage-only build), the current choice is written to it.
     */
    async hydrate() {
      if (!settingsStore || typeof settingsStore.get !== 'function') {
        return current;
      }

      if (hasUserChanged) {
        persist(current);
        await pendingSave;
        return current;
      }

      let storedRaw;
      try {
        storedRaw = await settingsStore.get(THEME_SETTING_KEY);
      } catch (error) {
        return current;
      }

      if (hasUserChanged) {
        persist(current);
        await pendingSave;
        return current;
      }

      const stored = normalizeTheme(storedRaw);
      if (stored) {
        const changed = stored !== current;
        current = stored;
        writeSaved(current);
        if (changed) {
          applyCurrent();
          notify();
        }
      } else {
        persist(current);
        await pendingSave;
      }
      return current;
    },
    /** Resolves once queued IndexedDB settings writes have settled. */
    flush() {
      return pendingSave;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(current);
      return () => listeners.delete(listener);
    },
  };

  return api;
}
