import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ARTICLE_CACHE_LIMIT,
  CACHED_FEED_LIMIT,
  filterByTag,
  searchLocalArticles,
  selectFeedArticles,
  selectLruEvictions,
  sortLatest,
  sortPopular,
} from '../www/js/data/article-cache.js';

function article(id, overrides = {}) {
  return {
    id,
    title: `Title ${id}`,
    description: '',
    tags: [],
    publishedAt: '2027-01-01T00:00:00Z',
    positiveReactionsCount: 0,
    author: { name: 'Author', username: 'author' },
    ...overrides,
  };
}

test('cache and offline feed limits match the specification', () => {
  assert.equal(ARTICLE_CACHE_LIMIT, 200);
  assert.equal(CACHED_FEED_LIMIT, 50);
});

test('sortLatest orders newest first with id tie-breaker', () => {
  const list = [
    article(1, { publishedAt: '2027-01-01T00:00:00Z' }),
    article(2, { publishedAt: '2027-01-03T00:00:00Z' }),
    article(3, { publishedAt: '2027-01-02T00:00:00Z' }),
    article(4, { publishedAt: 'not-a-date' }),
    article(5, { publishedAt: '2027-01-03T00:00:00Z' }),
  ];
  assert.deepEqual(sortLatest(list).map((a) => a.id), [5, 2, 3, 1, 4]);
});

test('sortPopular orders by reactions, then date, then id', () => {
  const list = [
    article(1, { positiveReactionsCount: 10, publishedAt: '2027-01-01T00:00:00Z' }),
    article(2, { positiveReactionsCount: 30, publishedAt: '2027-01-01T00:00:00Z' }),
    article(3, { positiveReactionsCount: 10, publishedAt: '2027-01-02T00:00:00Z' }),
    article(4, { positiveReactionsCount: 10, publishedAt: '2027-01-02T00:00:00Z' }),
    article(5, { positiveReactionsCount: -2 }),
  ];
  assert.deepEqual(sortPopular(list).map((a) => a.id), [2, 4, 3, 1, 5]);
});

test('filterByTag matches tag slugs case-insensitively and ignores empty tags', () => {
  const list = [
    article(1, { tags: ['javascript', 'webdev'] }),
    article(2, { tags: ['python'] }),
    article(3, { tags: ['JavaScript'] }),
    article(4, {}),
  ];
  assert.deepEqual(filterByTag(list, 'javascript').map((a) => a.id), [1, 3]);
  assert.deepEqual(filterByTag(list, ' JAVASCRIPT ').map((a) => a.id), [1, 3]);
  assert.deepEqual(filterByTag(list, ''), []);
  assert.deepEqual(filterByTag(list, 'rust'), []);
});

test('selectFeedArticles selects and trims cached entries per feed type', () => {
  const records = [
    article(1, { tags: ['javascript'], publishedAt: '2027-01-01T00:00:00Z', positiveReactionsCount: 5 }),
    article(2, { tags: ['javascript', 'webdev'], publishedAt: '2027-01-03T00:00:00Z', positiveReactionsCount: 2 }),
    article(3, { tags: ['python'], publishedAt: '2027-01-02T00:00:00Z', positiveReactionsCount: 9 }),
  ];
  assert.deepEqual(selectFeedArticles(records, { type: 'latest' }).map((a) => a.id), [2, 3, 1]);
  assert.deepEqual(selectFeedArticles(records, { type: 'popular' }).map((a) => a.id), [3, 1, 2]);
  assert.deepEqual(
    selectFeedArticles(records, { type: 'tag', tag: 'javascript' }).map((a) => a.id),
    [2, 1]
  );
  assert.deepEqual(
    selectFeedArticles(records, { type: 'latest', limit: 2 }).map((a) => a.id),
    [2, 3]
  );
  assert.throws(() => selectFeedArticles(records, { type: 'unknown' }));
});

test('selectLruEvictions picks the least recently accessed entries first', () => {
  const records = [
    { id: 1, lastAccessedAt: 100 },
    { id: 2, lastAccessedAt: 300 },
    { id: 3, lastAccessedAt: 200 },
    { id: 4, lastAccessedAt: 200 },
  ];
  assert.deepEqual(selectLruEvictions(records, 4), []);
  assert.deepEqual(selectLruEvictions(records, 2), [1, 3]);
  assert.deepEqual(selectLruEvictions(records, 1), [1, 3, 4]);
  assert.deepEqual(selectLruEvictions([], 2), []);
});

test('searchLocalArticles matches all tokens across title, description, tags and author', () => {
  const records = [
    article(1, { title: 'Learn JavaScript today', tags: ['javascript'], description: 'Basics' }),
    article(2, { title: 'Python tips', tags: ['python'], description: 'JavaScript interop' }),
    article(3, { title: 'CSS layout', tags: ['css'], description: 'Grid', author: { name: 'JavaScript Jane', username: 'jj' } }),
    article(4, { title: 'Rust ownership', tags: ['rust'], description: '' }),
  ];
  assert.deepEqual(searchLocalArticles(records, 'javascript').map((a) => a.id), [1, 3, 2]);
  assert.deepEqual(searchLocalArticles(records, 'JAVASCRIPT basics').map((a) => a.id), [1]);
  assert.deepEqual(searchLocalArticles(records, 'jane css').map((a) => a.id), [3]);
  assert.deepEqual(searchLocalArticles(records, 'missing'), []);
  assert.deepEqual(searchLocalArticles(records, '   '), []);
  assert.deepEqual(searchLocalArticles(records, 'javascript', { limit: 1 }).map((a) => a.id), [1]);
});

test('searchLocalArticles prefers title matches and breaks ties by recency', () => {
  const records = [
    article(1, { title: 'Other', description: 'javascript', publishedAt: '2027-01-05T00:00:00Z' }),
    article(2, { title: 'JavaScript guide', description: '', publishedAt: '2027-01-01T00:00:00Z' }),
    article(3, { title: 'JavaScript news', description: '', publishedAt: '2027-01-03T00:00:00Z' }),
  ];
  assert.deepEqual(searchLocalArticles(records, 'javascript').map((a) => a.id), [3, 2, 1]);
});
