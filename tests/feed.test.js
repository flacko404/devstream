import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../www/js/api/http.js';
import {
  FEED_PAGE_CAP,
  FEED_PAGE_SIZE,
  createFeedController,
} from '../www/js/services/feed.js';

function article(id, overrides = {}) {
  return { id, title: `Article ${id}`, tags: [], ...overrides };
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setupFeed({
  type = 'latest',
  tag,
  pages = {},
  fetchImpl,
  cache = null,
  isOnline = () => true,
  pageSize = FEED_PAGE_SIZE,
  pageCap = FEED_PAGE_CAP,
} = {}) {
  const calls = [];
  const fetchPage =
    fetchImpl ||
    (async (params) => {
      calls.push(params);
      const page = pages[params.page];
      if (page instanceof Error) throw page;
      return page === undefined ? [] : page;
    });
  const controller = createFeedController({
    feed: type === 'tag' ? { type, tag: tag || 'javascript' } : { type },
    fetchPage,
    cache,
    isOnline,
    pageSize,
    pageCap,
  });
  const states = [];
  controller.subscribe((state) => states.push(state));
  return { controller, calls, states };
}

test('feed controller validates feed type, tag and fetchPage', () => {
  assert.throws(() => createFeedController({ feed: { type: 'nope' }, fetchPage: async () => [] }));
  assert.throws(() => createFeedController({ feed: { type: 'tag' }, fetchPage: async () => [] }));
  assert.throws(() => createFeedController({ feed: { type: 'latest' } }));
  assert.equal(FEED_PAGE_SIZE, 10);
  assert.equal(FEED_PAGE_CAP, 20);
});

test('initial load fetches page 1, caches articles and does not treat a short page as the last', async () => {
  const cache = {
    saved: [],
    async saveArticles(articles) {
      this.saved.push(articles);
    },
    async getFeed() {
      return [];
    },
  };
  const { controller, calls, states } = setupFeed({
    pages: { 1: [article(1), article(2)] },
    cache,
  });

  await controller.ensureLoaded();
  const state = controller.getState();
  assert.deepEqual(calls, [{ page: 1, perPage: 10 }]);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2]);
  assert.equal(state.loaded, true);
  assert.equal(state.hasMore, true);
  assert.equal(state.request, null);
  assert.equal(state.error, null);
  assert.equal(state.nextPage, 2);
  assert.equal(state.pagesFetched, 1);
  assert.equal(cache.saved.length, 1);
  assert.deepEqual(cache.saved[0].map((a) => a.id), [1, 2]);
  assert.ok(states.some((s) => s.request === 'initial'));

  await controller.ensureLoaded();
  assert.equal(calls.length, 1);
});

test('an empty first page stops paging and returns no items', async () => {
  const cache = { saved: [], saveArticles: async (a) => { this.saved.push(a); }, getFeed: async () => [] };
  const { controller, calls } = setupFeed({ pages: {}, cache });
  await controller.ensureLoaded();
  const state = controller.getState();
  assert.deepEqual(state.items, []);
  assert.equal(state.hasMore, false);
  assert.equal(state.loaded, true);
  assert.equal(state.error, null);
  assert.equal(calls.length, 1);
  assert.equal(cache.saved.length, 0);
});

test('loadMore appends new items and stops on a page with no new ids', async () => {
  const cache = { saved: [], saveArticles: async (a) => { this.saved.push(a); }, getFeed: async () => [] };
  const { controller, calls } = setupFeed({
    pages: {
      1: [article(1), article(2)],
      2: [article(2), article(3)],
      3: [article(3), article(2)],
    },
    cache,
  });

  await controller.ensureLoaded();
  await controller.loadMore();
  assert.deepEqual(calls.map((c) => c.page), [1, 2]);
  let state = controller.getState();
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.hasMore, true);
  assert.equal(state.nextPage, 3);

  await controller.loadMore();
  state = controller.getState();
  assert.deepEqual(calls.map((c) => c.page), [1, 2, 3]);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.hasMore, false);
  assert.equal(state.pagesFetched, 3);

  await controller.loadMore();
  assert.equal(calls.length, 3);
});

test('loadMore stops on an empty page and at the page cap', async () => {
  const pages = { 1: [article(1)] };
  const { controller, calls } = setupFeed({ pages });
  await controller.ensureLoaded();
  await controller.loadMore();
  assert.deepEqual(calls.map((c) => c.page), [1, 2]);
  assert.equal(controller.getState().hasMore, false);

  let cappedFetches = 0;
  const capped = setupFeed({
    pageCap: 2,
    fetchImpl: async (params) => {
      cappedFetches += 1;
      return [article(params.page)];
    },
  });
  await capped.controller.ensureLoaded();
  assert.equal(capped.controller.getState().hasMore, true);
  await capped.controller.loadMore();
  assert.equal(capped.controller.getState().pagesFetched, 2);
  assert.equal(capped.controller.getState().hasMore, false);
  await capped.controller.loadMore();
  assert.equal(cappedFetches, 2);
});

test('refresh replaces the list with page 1', async () => {
  const { controller, calls } = setupFeed({
    pages: {
      1: [article(1)],
      2: [article(2)],
    },
  });
  await controller.ensureLoaded();
  await controller.loadMore();
  await controller.refresh();
  const state = controller.getState();
  assert.deepEqual(calls.map((c) => c.page), [1, 2, 1]);
  assert.deepEqual(state.items.map((a) => a.id), [1]);
  assert.equal(state.nextPage, 2);
  assert.equal(state.pagesFetched, 1);
  assert.equal(state.hasMore, true);
});

test('a pending request blocks refresh and loadMore', async () => {
  const gate = deferred();
  let callCount = 0;
  const { controller } = setupFeed({
    fetchImpl: async () => {
      callCount += 1;
      if (callCount === 1) return [article(1)];
      if (callCount === 2) return gate.promise;
      return [article(3)];
    },
  });
  await controller.ensureLoaded();
  const loading = controller.loadMore();
  assert.equal(controller.getState().request, 'more');
  await controller.refresh();
  await controller.loadMore();
  assert.equal(callCount, 2);
  gate.resolve([article(2)]);
  await loading;
  assert.deepEqual(controller.getState().items.map((a) => a.id), [1, 2]);
});

test('offline start serves cached articles without fetching', async () => {
  let fetched = 0;
  const cache = {
    async getFeed(type, options) {
      return type === 'tag' && options.tag === 'python'
        ? [article(8, { tags: ['python'] })]
        : [article(7)];
    },
  };
  const { controller } = setupFeed({
    type: 'tag',
    tag: 'python',
    cache,
    isOnline: () => false,
    fetchImpl: async () => {
      fetched += 1;
      return [];
    },
  });
  await controller.ensureLoaded();
  const state = controller.getState();
  assert.equal(fetched, 0);
  assert.deepEqual(state.items.map((a) => a.id), [8]);
  assert.equal(state.fromCache, true);
  assert.equal(state.offline, true);
  assert.equal(state.hasMore, false);
  assert.equal(state.request, null);
  assert.equal(state.loaded, true);
});

test('offline start with no cache and cache read errors stay safe', async () => {
  const { controller } = setupFeed({
    isOnline: () => false,
    cache: {
      async getFeed() {
        throw new Error('cache broken');
      },
    },
  });
  await controller.ensureLoaded();
  const state = controller.getState();
  assert.deepEqual(state.items, []);
  assert.equal(state.offline, true);
  assert.equal(state.error, null);
  assert.equal(state.hasMore, false);
});

test('offline refresh and loadMore do not fetch and expose offline errors for retry', async () => {
  let online = true;
  const calls = [];
  const { controller } = setupFeed({
    isOnline: () => online,
    fetchImpl: async (params) => {
      calls.push(params);
      return [article(1)];
    },
  });
  await controller.ensureLoaded();
  online = false;

  await controller.loadMore();
  assert.equal(calls.length, 1);
  assert.equal(controller.getState().offline, true);
  assert.equal(controller.getState().error.kind, 'offline');
  assert.equal(controller.getState().failedAction, 'more');

  await controller.refresh();
  assert.equal(calls.length, 1);
  assert.equal(controller.getState().failedAction, 'refresh');

  await controller.retry();
  assert.equal(calls.length, 1);

  online = true;
  await controller.retry();
  assert.equal(calls.length, 2);
  assert.deepEqual(controller.getState().items.map((a) => a.id), [1]);
  assert.equal(controller.getState().error, null);
  assert.equal(controller.getState().offline, false);
});

test('initial network failure sets error, keeps cache fallback and retry refreshes', async () => {
  let fail = true;
  const cache = { async getFeed() { return [article(5)]; }, async saveArticles() {} };
  const { controller } = setupFeed({
    cache,
    fetchImpl: async () => {
      if (fail) throw new ApiError('boom', { kind: 'server', status: 503 });
      return [article(6)];
    },
  });
  await controller.ensureLoaded();
  let state = controller.getState();
  assert.equal(state.error.kind, 'server');
  assert.equal(state.failedAction, 'initial');
  assert.deepEqual(state.items.map((a) => a.id), [5]);
  assert.equal(state.fromCache, true);
  assert.equal(state.offline, false);

  fail = false;
  await controller.retry();
  state = controller.getState();
  assert.equal(state.error, null);
  assert.deepEqual(state.items.map((a) => a.id), [6]);
  assert.equal(state.fromCache, false);
  assert.equal(state.failedAction, null);
});

test('offline loadMore keeps items and retry fetches the same page once online', async () => {
  let online = true;
  const { controller } = setupFeed({
    isOnline: () => online,
    fetchImpl: async (params) => {
      if (params.page === 1) return [article(1), article(2)];
      return [article(3)];
    },
  });
  await controller.ensureLoaded();
  online = false;
  await controller.loadMore();
  let state = controller.getState();
  assert.equal(state.failedAction, 'more');
  assert.equal(state.offline, true);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2]);
  assert.equal(state.nextPage, 2);

  online = true;
  await controller.retry();
  state = controller.getState();
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.error, null);
  assert.equal(state.offline, false);
  assert.equal(state.failedAction, null);
});

test('real network failure (not offline flag) still retries the same page', async () => {
  let fail = false;
  const seen = [];
  const { controller } = setupFeed({
    fetchImpl: async (params) => {
      seen.push(params.page);
      if (params.page === 1) return [article(1), article(2)];
      if (params.page === 2 && fail) throw new ApiError('network down', { kind: 'network' });
      return [article(3)];
    },
  });
  await controller.ensureLoaded();
  fail = true;
  await controller.loadMore();
  let state = controller.getState();
  assert.equal(state.error.kind, 'network');
  assert.equal(state.offline, false);
  assert.equal(state.failedAction, 'more');
  assert.deepEqual(state.items.map((a) => a.id), [1, 2]);

  fail = false;
  await controller.retry();
  state = controller.getState();
  assert.deepEqual(seen, [1, 2, 2]);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.error, null);
});

test('cache write failures do not break feed loading or pagination', async () => {
  const cache = {
    async getFeed() {
      return [];
    },
    async saveArticles() {
      throw new Error('quota exceeded');
    },
  };
  const { controller } = setupFeed({ pages: { 1: [article(1)], 2: [article(2)] }, cache });
  await controller.ensureLoaded();
  await controller.loadMore();
  assert.deepEqual(controller.getState().items.map((a) => a.id), [1, 2]);
  assert.equal(controller.getState().error, null);
});
