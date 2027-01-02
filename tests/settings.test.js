import test from 'node:test';
import assert from 'node:assert/strict';
import { DB_NAME, openDatabase } from '../www/js/data/db.js';
import { createSettingsStore, THEME_SETTING_KEY } from '../www/js/data/settings.js';
import { createThemeManager, THEME_STORAGE_KEY } from '../www/js/theme.js';
import { createMemoryStorage, createStorage } from '../www/js/storage.js';
import { createFakeIndexedDB } from './helpers/fake-indexeddb.js';

async function setup() {
  const fake = createFakeIndexedDB();
  const db = await openDatabase({ indexedDB: fake.indexedDB });
  return { fake, db, settings: createSettingsStore(db) };
}

test('settings store reads, writes and removes values in the settings object store', async () => {
  const { fake, settings } = await setup();

  assert.equal(await settings.get('theme'), null);
  assert.equal(await settings.set('theme', 'dark'), true);
  assert.equal(await settings.get('theme'), 'dark');

  const schema = fake.peek(DB_NAME);
  assert.equal(schema.stores.settings.count, 1);

  assert.equal(await settings.remove('theme'), true);
  assert.equal(await settings.get('theme'), null);
});

test('settings values persist across database connections', async () => {
  const fake = createFakeIndexedDB();
  const first = await openDatabase({ indexedDB: fake.indexedDB });
  await createSettingsStore(first).set('theme', 'dark');

  const reopened = await openDatabase({ indexedDB: fake.indexedDB });
  assert.equal(await createSettingsStore(reopened).get('theme'), 'dark');
});

test('theme choice is persisted in the IndexedDB settings store', async () => {
  const { fake, db } = await setup();
  const storage = createStorage(createMemoryStorage());
  const theme = createThemeManager({ storage, settings: createSettingsStore(db) });

  await theme.hydrate();
  assert.equal(await createSettingsStore(db).get(THEME_SETTING_KEY), 'light');

  theme.set('dark');
  await theme.flush();

  assert.equal(await createSettingsStore(db).get(THEME_SETTING_KEY), 'dark');
  assert.equal(fake.peek(DB_NAME).stores.settings.count, 1);
  assert.equal(storage.get(THEME_STORAGE_KEY), 'dark');
});

test('createSettingsStore requires a database', () => {
  assert.throws(() => createSettingsStore(null), /requires an IndexedDB database/);
});
