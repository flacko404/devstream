import test from 'node:test';
import assert from 'node:assert/strict';
import { createDevtoClient, buildApiUrl } from '../www/js/api/devto.js';
import { API_BASE_URL, FOREM_API_ACCEPT, POPULAR_TOP_DAYS } from '../www/js/api/constants.js';
import { ApiError } from '../www/js/api/http.js';

function rawArticle(overrides = {}) {
  return {
    id: 1,
    title: 'Hello',
    description: 'Desc',
    url: 'https://dev.to/a/hello',
    cover_image: 'https://media2.dev.to/dynamic/image/cover.png',
    published_at: '2027-01-01T00:00:00Z',
    reading_time_minutes: 3,
    tag_list: ['javascript'],
    positive_reactions_count: 5,
    comments_count: 1,
    user: { name: 'Ada', username: 'ada', profile_image: 'https://media2.dev.to/avatar.png' },
    ...overrides,
  };
}

function createFakeHttp(responses = []) {
  const queue = [...responses];
  const calls = [];
  return {
    calls,
    get: async (url, options) => {
      calls.push({ url, options });
      if (queue.length === 0) {
        throw new Error(`No fake response queued for ${url}`);
      }
      const next = queue.shift();
      if (next instanceof Error) {
        throw next;
      }
      return next;
    },
  };
}

test('buildApiUrl builds query strings and skips empty values', () => {
  assert.equal(
    buildApiUrl('https://dev.to/api', '/articles', { top: 7, page: 1, per_page: 10 }),
    'https://dev.to/api/articles?top=7&page=1&per_page=10'
  );
  assert.equal(buildApiUrl('https://dev.to/api', '/tags'), 'https://dev.to/api/tags');
  assert.equal(
    buildApiUrl('https://dev.to/api', '/articles', { tag: undefined, page: null, x: '' }),
    'https://dev.to/api/articles'
  );
});

test('getPopular requests top=7 with pagination and Forem Accept header', async () => {
  const http = createFakeHttp([[rawArticle()]]);
  const devto = createDevtoClient({ http });
  const articles = await devto.getPopular({ page: 2, perPage: 5 });
  assert.equal(articles.length, 1);
  assert.equal(articles[0].title, 'Hello');
  assert.equal(
    http.calls[0].url,
    'https://dev.to/api/articles?top=7&page=2&per_page=5'
  );
  assert.deepEqual(http.calls[0].options.headers, { Accept: FOREM_API_ACCEPT });
  assert.equal(POPULAR_TOP_DAYS, 7);
  assert.equal(API_BASE_URL, 'https://dev.to/api');
});

test('getLatest, getByTag and search build the documented endpoints', async () => {
  const http = createFakeHttp([[rawArticle()], [rawArticle()], [rawArticle()]]);
  const devto = createDevtoClient({ http });

  await devto.getLatest({ page: 1, perPage: 10 });
  await devto.getByTag({ tag: 'JavaScript', page: 3, perPage: 2 });
  await devto.search({ query: 'hello world', page: 2, perPage: 5 });

  assert.equal(http.calls[0].url, 'https://dev.to/api/articles/latest?page=1&per_page=10');
  assert.equal(http.calls[1].url, 'https://dev.to/api/articles?tag=javascript&page=3&per_page=2');
  assert.equal(
    http.calls[2].url,
    'https://dev.to/api/articles/search?q=hello+world&page=2&per_page=5'
  );
});

test('getByTag encodes tag slugs and rejects empty tags', async () => {
  const http = createFakeHttp([[rawArticle()]]);
  const devto = createDevtoClient({ http });
  await devto.getByTag({ tag: 'c#' });
  assert.equal(http.calls[0].url, 'https://dev.to/api/articles?tag=c%23&page=1&per_page=10');
  await assert.rejects(() => devto.getByTag({ tag: '   ' }));
  await assert.rejects(() => devto.getByTag({}));
});

test('search rejects an empty query and getPopular validates the response list', async () => {
  const http = createFakeHttp([{ not: 'an array' }]);
  const devto = createDevtoClient({ http });
  await assert.rejects(() => devto.search({ query: '  ' }));
  await assert.rejects(
    () => devto.getPopular(),
    (error) => error instanceof ApiError && error.kind === 'invalid-response'
  );
});

test('getArticle fetches by id and normalizes the detail article', async () => {
  const http = createFakeHttp([rawArticle({ id: 42, body_html: '<p>Body</p>' })]);
  const devto = createDevtoClient({ http });
  const article = await devto.getArticle(42);
  assert.equal(http.calls[0].url, 'https://dev.to/api/articles/42');
  assert.equal(article.id, 42);
  assert.equal(article.bodyHtml, '<p>Body</p>');
});

test('getArticle rejects invalid payloads', async () => {
  const http = createFakeHttp([{ title: 'no id' }]);
  const devto = createDevtoClient({ http });
  await assert.rejects(
    () => devto.getArticle(1),
    (error) => error instanceof ApiError && error.kind === 'invalid-response'
  );
});

test('getTags and getComments use the documented endpoints', async () => {
  const http = createFakeHttp([
    [{ id: 1, name: 'javascript', short_summary: 'JS' }, { name: '' }],
    [{ id: 10, body_html: '<p>hi</p>' }],
  ]);
  const devto = createDevtoClient({ http });
  const tags = await devto.getTags({ page: 1, perPage: 2 });
  assert.deepEqual(tags, [{ id: 1, name: 'javascript', summary: 'JS' }]);
  assert.equal(http.calls[0].url, 'https://dev.to/api/tags?page=1&per_page=2');

  const comments = await devto.getComments(99);
  assert.equal(http.calls[1].url, 'https://dev.to/api/comments?a_id=99');
  assert.equal(comments.length, 1);
});

test('non-array getComments response is rejected', async () => {
  const http = createFakeHttp([{ error: 'nope' }]);
  const devto = createDevtoClient({ http });
  await assert.rejects(
    () => devto.getComments(99),
    (error) => error instanceof ApiError && error.kind === 'invalid-response'
  );
});

test('supports a custom base URL and propagates http errors', async () => {
  const http = createFakeHttp([new ApiError('offline', { kind: 'offline' })]);
  const devto = createDevtoClient({ http, baseUrl: 'https://example.test/api' });
  await assert.rejects(
    () => devto.getLatest(),
    (error) => error instanceof ApiError && error.kind === 'offline'
  );
  assert.equal(http.calls[0].url, 'https://example.test/api/articles/latest?page=1&per_page=10');
});

test('createDevtoClient requires an http client', () => {
  assert.throws(() => createDevtoClient({}));
});
