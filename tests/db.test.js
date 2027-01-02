import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DB_NAME,
  DB_VERSION,
  DatabaseVersionError,
  MIGRATIONS,
  REQUIRED_STORES,
  applyMigrations,
  openDatabase,
} from '../www/js/data/db.js';
import { createFakeIndexedDB } from './helpers/fake-indexeddb.js';

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('tx error'));
    tx.onabort = () => reject(tx.error || new Error('tx abort'));
  });
}

async function putRecord(db, store, value) {
  const tx = db.transaction([store], 'readwrite');
  tx.objectStore(store).put(value);
  await txDone(tx);
}

async function getRecord(db, store, key) {
  const tx = db.transaction([store], 'readonly');
  const request = tx.objectStore(store).get(key);
  const result = await new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await txDone(tx);
  return result;
}

test('database name, version and required stores match the spec', () => {
  assert.equal(DB_NAME, 'devstream_db');
  assert.equal(DB_VERSION, 1);
  assert.deepEqual(REQUIRED_STORES, [
    'articles',
    'saved_articles',
    'bookmarks',
    'images',
    'reading_history',
    'settings',
  ]);
});

test('version 1 migration creates all stores and indexes with their key paths', async () => {
  const fake = createFakeIndexedDB();
  const db = await openDatabase({ indexedDB: fake.indexedDB });
  assert.equal(db.version, 1);
  const schema = fake.peek(DB_NAME);
  assert.equal(schema.version, 1);
  assert.deepEqual(Object.keys(schema.stores).sort(), [...REQUIRED_STORES].sort());

  assert.equal(schema.stores.articles.keyPath, 'id');
  assert.deepEqual(
    schema.stores.articles.indexes.map((index) => ({ name: index.name, keyPath: index.keyPath, multiEntry: index.multiEntry })),
    [
      { name: 'by_last_accessed', keyPath: 'lastAccessedAt', multiEntry: false },
      { name: 'by_published', keyPath: 'publishedAt', multiEntry: false },
      { name: 'by_tag', keyPath: 'tags', multiEntry: true },
    ]
  );
  assert.equal(schema.stores.saved_articles.keyPath, 'id');
  assert.equal(schema.stores.bookmarks.keyPath, 'articleId');
  assert.equal(schema.stores.images.keyPath, 'url');
  assert.equal(schema.stores.reading_history.keyPath, 'articleId');
  assert.equal(schema.stores.settings.keyPath, 'key');
});

test('applyMigrations runs every version in order from oldVersion + 1', () => {
  const calls = [];
  const migrations = {
    1: () => calls.push(1),
    2: () => calls.push(2),
    3: () => calls.push(3),
  };
  applyMigrations({}, {}, 0, 3, migrations);
  assert.deepEqual(calls, [1, 2, 3]);
  calls.length = 0;
  applyMigrations({}, {}, 1, 3, migrations);
  assert.deepEqual(calls, [2, 3]);
  calls.length = 0;
  applyMigrations({}, {}, 3, 3, migrations);
  assert.deepEqual(calls, []);
  assert.throws(() => applyMigrations({}, {}, 0, 2, { 1: () => {} }), /version 2/);
});

test('opening an existing database at the same version does not rerun migrations', async () => {
  const fake = createFakeIndexedDB();
  await openDatabase({ indexedDB: fake.indexedDB });
  const db = await openDatabase({
    indexedDB: fake.indexedDB,
    migrations: {
      1() {
        throw new Error('migration must not run');
      },
    },
  });
  assert.equal(db.version, 1);
});

test('upgrading from version 1 runs only newer migrations and preserves data', async () => {
  const fake = createFakeIndexedDB();
  const v1 = await openDatabase({ indexedDB: fake.indexedDB });
  await putRecord(v1, 'bookmarks', { articleId: 99, status: 'downloaded' });
  await putRecord(v1, 'saved_articles', { id: 99, title: 'Saved' });
  await putRecord(v1, 'images', { url: 'https://media2.dev.to/a.png', blob: 'fake-blob' });
  await putRecord(v1, 'settings', { key: 'theme', value: 'dark' });

  const called = [];
  const db = await openDatabase({
    indexedDB: fake.indexedDB,
    version: 3,
    migrations: {
      2(database, transaction) {
        called.push([2, transaction.mode]);
        database.createObjectStore('notes', { keyPath: 'id' });
      },
      3(database) {
        called.push([3]);
        const store = database.createObjectStore('tags', { keyPath: 'name' });
        store.createIndex('by_count', 'count', { unique: false });
      },
    },
  });

  assert.equal(db.version, 3);
  assert.deepEqual(called, [[2, 'versionchange'], [3]]);
  assert.equal(db.objectStoreNames.contains('notes'), true);
  assert.equal(db.objectStoreNames.contains('tags'), true);
  assert.equal(db.objectStoreNames.contains('bookmarks'), true);

  assert.deepEqual(await getRecord(db, 'bookmarks', 99), { articleId: 99, status: 'downloaded' });
  assert.deepEqual(await getRecord(db, 'saved_articles', 99), { id: 99, title: 'Saved' });
  assert.deepEqual(await getRecord(db, 'images', 'https://media2.dev.to/a.png'), {
    url: 'https://media2.dev.to/a.png',
    blob: 'fake-blob',
  });
  assert.deepEqual(await getRecord(db, 'settings', 'theme'), { key: 'theme', value: 'dark' });

  const schema = fake.peek(DB_NAME);
  assert.equal(schema.version, 3);
  assert.equal(schema.stores.notes.keyPath, 'id');
  assert.equal(schema.stores.tags.keyPath, 'name');
  assert.deepEqual(schema.stores.tags.indexes.map((index) => index.name), ['by_count']);
});

test('upgrade migrations across multiple steps run in order', async () => {
  const fake = createFakeIndexedDB();
  await openDatabase({ indexedDB: fake.indexedDB, version: 1 });
  const called = [];
  await openDatabase({
    indexedDB: fake.indexedDB,
    version: 4,
    migrations: {
      2() {
        called.push(2);
      },
      3() {
        called.push(3);
      },
      4() {
        called.push(4);
      },
    },
  });
  assert.deepEqual(called, [2, 3, 4]);
});

test('opening a newer database with a lower app version throws DatabaseVersionError and leaves data intact', async () => {
  const fake = createFakeIndexedDB();
  await openDatabase({ indexedDB: fake.indexedDB, version: 1 });
  const v1 = await openDatabase({ indexedDB: fake.indexedDB, version: 1 });
  await putRecord(v1, 'bookmarks', { articleId: 1, status: 'pending' });

  // Simulate data created by a newer app version (schema v2 with an extra store).
  const newer = await openDatabase({
    indexedDB: fake.indexedDB,
    version: 2,
    migrations: {
      2(database) {
        database.createObjectStore('future_store', { keyPath: 'id' });
      },
    },
  });
  assert.equal(newer.version, 2);
  await putRecord(newer, 'future_store', { id: 7 });

  await assert.rejects(
    () => openDatabase({ indexedDB: fake.indexedDB, version: 1 }),
    (error) => {
      assert.ok(error instanceof DatabaseVersionError);
      assert.equal(error.name, 'DatabaseVersionError');
      assert.match(error.message, /update/i);
      return true;
    }
  );

  const schema = fake.peek(DB_NAME);
  assert.equal(schema.version, 2);
  assert.ok(schema.stores.future_store);
  assert.equal(schema.stores.bookmarks.count, 1);
  assert.deepEqual(await getRecord(newer, 'bookmarks', 1), { articleId: 1, status: 'pending' });
  assert.deepEqual(await getRecord(newer, 'future_store', 7), { id: 7 });
});

test('a failing migration rejects the open and leaves the old version and data untouched', async () => {
  const fake = createFakeIndexedDB();
  const v1 = await openDatabase({ indexedDB: fake.indexedDB, version: 1 });
  await putRecord(v1, 'settings', { key: 'theme', value: 'light' });

  await assert.rejects(
    () =>
      openDatabase({
        indexedDB: fake.indexedDB,
        version: 2,
        migrations: {
          2(database) {
            database.createObjectStore('half_done', { keyPath: 'id' });
            throw new Error('migration boom');
          },
        },
      }),
    /migration boom/
  );

  const schema = fake.peek(DB_NAME);
  assert.equal(schema.version, 1);
  assert.equal(schema.stores.half_done, undefined);
  assert.equal(schema.stores.settings.count, 1);
});

test('missing migration versions reject the open instead of silently skipping', async () => {
  const fake = createFakeIndexedDB();
  await openDatabase({ indexedDB: fake.indexedDB, version: 1 });
  await assert.rejects(
    () => openDatabase({ indexedDB: fake.indexedDB, version: 2, migrations: {} }),
    /Missing IndexedDB migration for version 2/
  );
  assert.equal(fake.peek(DB_NAME).version, 1);
});

test('openDatabase rejects when IndexedDB is unavailable', async () => {
  await assert.rejects(() => openDatabase({ indexedDB: null }), /IndexedDB is not available/);
  await assert.rejects(() => openDatabase({ indexedDB: {} }), /IndexedDB is not available/);
});
