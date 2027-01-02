import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase, DB_NAME } from '../www/js/data/db.js';
import { createArticleCache } from '../www/js/data/article-cache.js';
import { createFakeIndexedDB } from './helpers/fake-indexeddb.js';

function article(id, overrides = {}) {
  return {
    id,
    title: `Article ${id}`,
    description: `Description ${id}`,
    tags: ['javascript'],
    publishedAt: `2027-01-${String((id % 28) + 1).padStart(2, '0')}T00:00:00Z`,
    positiveReactionsCount: id,
    author: { name: 'Ada', username: 'ada' },
    ...overrides,
  };
}

async function setup(options = {}) {
  const fake = createFakeIndexedDB();
  const db = await openDatabase({ indexedDB: fake.indexedDB });
  let time = 1000;
  const cache = createArticleCache(db, {
    now: () => {
      time += 1;
      return time;
    },
    ...options,
  });
  return { fake, db, cache };
}

function txDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('tx error'));
    tx.onabort = () => reject(tx.error || new Error('tx abort'));
  });
}

test('cache saves, reads and refreshes lastAccessedAt', async () => {
  const { cache } = await setup();
  assert.equal(await cache.saveArticles([article(1), article(2)]), 2);
  assert.equal(await cache.count(), 2);

  const first = await cache.getArticle(1);
  assert.equal(first.id, 1);
  assert.equal(first.title, 'Article 1');
  assert.ok(first.lastAccessedAt > 0);

  const all = await cache.getAll();
  assert.deepEqual(all.map((a) => a.id).sort(), [1, 2]);
  assert.equal(await cache.getArticle(999), null);
});

test('saveArticles ignores invalid entries and empty input', async () => {
  const { cache } = await setup();
  assert.equal(await cache.saveArticles([]), 0);
  assert.equal(await cache.saveArticles(null), 0);
  assert.equal(await cache.saveArticles([{ title: 'no id' }, article(3), null, { id: 'x' }]), 1);
  assert.equal(await cache.count(), 1);
});

test('LRU eviction keeps the most recently accessed entries up to the limit', async () => {
  const { fake, cache } = await setup({ limit: 3 });
  for (const id of [1, 2, 3, 4, 5]) {
    await cache.saveArticles([article(id)]);
  }
  let all = await cache.getAll();
  assert.deepEqual(all.map((a) => a.id).sort(), [3, 4, 5]);

  // Touch id 3 so it becomes newer than 4 and 5.
  await cache.getArticle(3);
  await cache.saveArticles([article(6)]);
  all = await cache.getAll();
  assert.deepEqual(all.map((a) => a.id).sort(), [3, 5, 6]);
  const schema = fake.peek(DB_NAME);
  assert.equal(schema.stores.articles.count, 3);
  assert.equal(schema.stores.bookmarks.count, 0);
});

test('cache operations never touch bookmarks, saved articles, images, history or settings', async () => {
  const { cache, db, fake } = await setup({ limit: 2 });
  const protectedRecords = [
    ['bookmarks', { articleId: 50, status: 'downloaded' }],
    ['saved_articles', { id: 50, title: 'Saved' }],
    ['images', { url: 'https://media2.dev.to/x.png', blob: 'x' }],
    ['reading_history', { articleId: 50, openedAt: 123 }],
    ['settings', { key: 'theme', value: 'dark' }],
  ];
  for (const [store, value] of protectedRecords) {
    const tx = db.transaction([store], 'readwrite');
    tx.objectStore(store).put(value);
    await txDone(tx);
  }

  await cache.saveArticles([article(1), article(2), article(3), article(4)]);
  await cache.getFeed('latest');
  await cache.searchLocal('Article');
  await cache.getArticle(2);

  for (const [store, value] of protectedRecords) {
    const key = value.articleId ?? value.id ?? value.url ?? value.key;
    const tx = db.transaction([store], 'readonly');
    const request = tx.objectStore(store).get(key);
    const stored = await new Promise((resolve, reject) => {
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    await txDone(tx);
    assert.deepEqual(stored, value);
  }
  assert.equal(fake.peek(DB_NAME).stores.articles.count, 2);
});

test('getFeed selects cached articles by feed type, trims to the limit and marks access', async () => {
  const { cache } = await setup();
  await cache.saveArticles([
    article(1, { tags: ['javascript'], publishedAt: '2027-01-01T00:00:00Z', positiveReactionsCount: 5 }),
    article(2, { tags: ['python'], publishedAt: '2027-01-03T00:00:00Z', positiveReactionsCount: 2 }),
    article(3, { tags: ['javascript', 'webdev'], publishedAt: '2027-01-02T00:00:00Z', positiveReactionsCount: 9 }),
  ]);

  assert.deepEqual((await cache.getFeed('latest')).map((a) => a.id), [2, 3, 1]);
  assert.deepEqual((await cache.getFeed('popular')).map((a) => a.id), [3, 1, 2]);
  assert.deepEqual((await cache.getFeed('tag', { tag: 'javascript' })).map((a) => a.id), [3, 1]);
  assert.deepEqual((await cache.getFeed('tag', { tag: 'rust' })).map((a) => a.id), []);
  assert.deepEqual((await cache.getFeed('latest', { limit: 2 })).map((a) => a.id), [2, 3]);

  const all = await cache.getAll();
  const accessed = all.map((a) => a.lastAccessedAt);
  assert.ok(accessed.every((value) => typeof value === 'number' && value > 0));
});

test('searchLocal finds cached articles and updates access times', async () => {
  const { cache } = await setup();
  await cache.saveArticles([
    article(1, { title: 'JavaScript loops', tags: ['javascript'] }),
    article(2, { title: 'Python tips', tags: ['python'], description: 'JavaScript too' }),
  ]);
  assert.deepEqual((await cache.searchLocal('javascript')).map((a) => a.id), [1, 2]);
  assert.deepEqual((await cache.searchLocal('python notes')), []);
});

test('createArticleCache requires a database', () => {
  assert.throws(() => createArticleCache(null));
  assert.throws(() => createArticleCache({}));
});
