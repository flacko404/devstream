import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createThemeManager,
  THEME_STORAGE_KEY,
  THEME_SETTING_KEY,
} from '../www/js/theme.js';
import { createMemoryStorage, createStorage } from '../www/js/storage.js';

function makeStorage(initial = {}) {
  const store = createMemoryStorage();
  for (const [key, value] of Object.entries(initial)) {
    store.setItem(key, value);
  }
  return createStorage(store);
}

test('defaults to light when nothing is saved and system is light', () => {
  const applied = [];
  const theme = createThemeManager({
    storage: makeStorage(),
    apply: (value) => applied.push(value),
    systemPrefersDark: () => false,
  });

  assert.equal(theme.get(), 'light');
  assert.equal(theme.init(), 'light');
  assert.deepEqual(applied, ['light']);
});

test('follows a dark system preference when nothing is saved', () => {
  const theme = createThemeManager({
    storage: makeStorage(),
    systemPrefersDark: () => true,
  });
  assert.equal(theme.get(), 'dark');
});

test('restores the saved choice over the system preference', () => {
  const theme = createThemeManager({
    storage: makeStorage({ [THEME_STORAGE_KEY]: 'light' }),
    systemPrefersDark: () => true,
  });
  assert.equal(theme.get(), 'light');
});

test('ignores invalid saved values', () => {
  const theme = createThemeManager({
    storage: makeStorage({ [THEME_STORAGE_KEY]: 'neon' }),
    systemPrefersDark: () => false,
  });
  assert.equal(theme.get(), 'light');
  assert.equal(theme.set('neon'), null);
  assert.equal(theme.get(), 'light');
});

test('set saves the choice, applies it and notifies subscribers', () => {
  const raw = createMemoryStorage();
  const storage = createStorage(raw);
  const applied = [];
  const seen = [];
  const theme = createThemeManager({
    storage,
    apply: (value) => applied.push(value),
  });
  theme.subscribe((value) => seen.push(value));

  assert.equal(theme.set('dark'), 'dark');
  assert.equal(theme.get(), 'dark');
  assert.equal(raw.getItem(THEME_STORAGE_KEY), 'dark');
  assert.deepEqual(applied, ['dark']);
  assert.deepEqual(seen, ['light', 'dark']);

  // A fresh manager on the same storage restores the saved theme.
  const restored = createThemeManager({ storage });
  assert.equal(restored.get(), 'dark');
});

test('toggle flips between light and dark and persists each change', () => {
  const raw = createMemoryStorage();
  const storage = createStorage(raw);
  const theme = createThemeManager({ storage });

  assert.equal(theme.toggle(), 'dark');
  assert.equal(raw.getItem(THEME_STORAGE_KEY), 'dark');
  assert.equal(theme.toggle(), 'light');
  assert.equal(raw.getItem(THEME_STORAGE_KEY), 'light');
});

test('works when storage throws', () => {
  const broken = {
    get() {
      throw new Error('denied');
    },
    set() {
      throw new Error('quota');
    },
  };
  const applied = [];
  const theme = createThemeManager({
    storage: broken,
    apply: (value) => applied.push(value),
  });

  assert.equal(theme.get(), 'light');
  assert.equal(theme.toggle(), 'dark');
  assert.equal(theme.get(), 'dark');
  assert.deepEqual(applied, ['dark']);
});

test('subscribe immediately emits the current theme and can unsubscribe', () => {
  const theme = createThemeManager({ storage: makeStorage() });
  const seen = [];
  const unsubscribe = theme.subscribe((value) => seen.push(value));

  theme.set('dark');
  unsubscribe();
  theme.set('light');

  assert.deepEqual(seen, ['light', 'dark']);
});

function makeSettings(initial = {}) {
  const data = new Map(Object.entries(initial));
  const calls = { gets: [], sets: [] };
  return {
    data,
    calls,
    async get(key) {
      calls.gets.push(key);
      return data.has(key) ? data.get(key) : null;
    },
    async set(key, value) {
      calls.sets.push({ key, value });
      data.set(key, value);
      return true;
    },
  };
}

test('hydrate loads the authoritative theme from the settings store and updates the boot mirror', async () => {
  const raw = createMemoryStorage();
  raw.setItem(THEME_STORAGE_KEY, 'light');
  const storage = createStorage(raw);
  const settings = makeSettings({ [THEME_SETTING_KEY]: 'dark' });
  const applied = [];
  const seen = [];
  const theme = createThemeManager({
    storage,
    settings,
    apply: (value) => applied.push(value),
    systemPrefersDark: () => false,
  });
  theme.subscribe((value) => seen.push(value));

  assert.equal(theme.get(), 'light');
  assert.equal(await theme.hydrate(), 'dark');
  assert.equal(theme.get(), 'dark');
  assert.equal(raw.getItem(THEME_STORAGE_KEY), 'dark');
  assert.deepEqual(settings.calls.gets, [THEME_SETTING_KEY]);
  assert.deepEqual(applied, ['dark']);
  assert.deepEqual(seen, ['light', 'dark']);
});

test('hydrate writes the current theme into an empty settings store', async () => {
  const raw = createMemoryStorage();
  raw.setItem(THEME_STORAGE_KEY, 'dark');
  const storage = createStorage(raw);
  const settings = makeSettings();
  const theme = createThemeManager({ storage, settings });

  assert.equal(await theme.hydrate(), 'dark');
  assert.equal(settings.data.get(THEME_SETTING_KEY), 'dark');
  assert.deepEqual(settings.calls.sets, [{ key: THEME_SETTING_KEY, value: 'dark' }]);
});

test('set and toggle write the theme to the settings store', async () => {
  const settings = makeSettings();
  const theme = createThemeManager({ storage: makeStorage(), settings });

  theme.set('dark');
  await theme.flush();
  assert.equal(settings.data.get(THEME_SETTING_KEY), 'dark');

  theme.toggle();
  await theme.flush();
  assert.equal(settings.data.get(THEME_SETTING_KEY), 'light');
  assert.deepEqual(settings.calls.sets, [
    { key: THEME_SETTING_KEY, value: 'dark' },
    { key: THEME_SETTING_KEY, value: 'light' },
  ]);
});

test('a user choice made before hydrate wins over the stored value', async () => {
  const settings = makeSettings({ [THEME_SETTING_KEY]: 'dark' });
  const theme = createThemeManager({
    storage: makeStorage({ [THEME_STORAGE_KEY]: 'light' }),
    settings,
  });

  theme.set('light');
  await theme.hydrate();

  assert.equal(theme.get(), 'light');
  assert.equal(settings.data.get(THEME_SETTING_KEY), 'light');
});

test('theme persistence tolerates a failing settings store', async () => {
  const settings = {
    async get() {
      throw new Error('read failed');
    },
    async set() {
      throw new Error('quota');
    },
  };
  const applied = [];
  const theme = createThemeManager({
    storage: makeStorage(),
    settings,
    apply: (value) => applied.push(value),
  });

  assert.equal(await theme.hydrate(), 'light');
  assert.equal(theme.set('dark'), 'dark');
  await theme.flush();
  assert.equal(theme.get(), 'dark');
  assert.deepEqual(applied, ['dark']);
});
