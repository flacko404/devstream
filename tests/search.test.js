import test from 'node:test';
import assert from 'node:assert/strict';
import { ApiError } from '../www/js/api/http.js';
import {
  SEARCH_PAGE_CAP,
  SEARCH_PER_PAGE,
  createSearchSession,
} from '../www/js/services/search.js';

function article(id) {
  return { id, title: `Article ${id}`, tags: [] };
}

function dataset(count) {
  return Array.from({ length: count }, (_, index) => article(index + 1));
}

function setupSearch({
  fetchImpl,
  cache = null,
  isOnline = () => true,
  perPage = SEARCH_PER_PAGE,
  pageCap = SEARCH_PAGE_CAP,
} = {}) {
  const calls = [];
  const fetchPage =
    fetchImpl ||
    (async (params) => {
      calls.push(params);
      return [];
    });
  const session = createSearchSession({ fetchPage, cache, isOnline, perPage, pageCap });
  const states = [];
  session.subscribe((state) => states.push(state));
  return { session, calls, states };
}

test('search session validates fetchPage and constants match the spec', () => {
  assert.throws(() => createSearchSession({}));
  assert.equal(SEARCH_PER_PAGE, 10);
  assert.equal(SEARCH_PAGE_CAP, 20);
});

test('empty or whitespace query resets state and makes no request', async () => {
  let fetched = 0;
  const { session } = setupSearch({
    fetchImpl: async () => {
      fetched += 1;
      return [article(1)];
    },
  });
  await session.search('   ');
  const state = session.getState();
  assert.equal(fetched, 0);
  assert.equal(state.query, '');
  assert.deepEqual(state.items, []);
  assert.equal(state.searched, false);
  assert.equal(state.hasMore, false);
  assert.equal(state.error, null);
  await session.search(undefined);
  assert.equal(fetched, 0);
});

test('first network search trims the query, passes perPage and does not assume a short page is last', async () => {
  const cache = { saved: [], async saveArticles(items) { this.saved.push(items); }, async searchLocal() { return []; } };
  const { session, calls } = setupSearch({
    cache,
    fetchImpl: async (params) => {
      calls.push(params);
      return [article(1), article(2)];
    },
  });
  await session.search('  javascript  ');
  const state = session.getState();
  assert.deepEqual(calls, [{ query: 'javascript', page: 1, perPage: 10 }]);
  assert.equal(state.query, 'javascript');
  assert.equal(state.mode, 'network');
  assert.equal(state.searched, true);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2]);
  assert.equal(state.hasMore, true);
  assert.equal(state.nextPage, 2);
  assert.equal(state.pagesFetched, 1);
  assert.equal(state.error, null);
  assert.equal(state.request, null);
  assert.equal(cache.saved.length, 1);
});

test('per_page 2 and 5 walk pages, deduplicate and only stop at an empty page', async () => {
  for (const perPage of [2, 5]) {
    const data = dataset(11);
    const requests = [];
    const { session } = setupSearch({
      perPage,
      fetchImpl: async (params) => {
        requests.push(params);
        const start = (params.page - 1) * perPage;
        return data.slice(start, start + perPage);
      },
    });

    await session.search('js');
    while (session.getState().hasMore) {
      await session.loadMore();
    }
    const state = session.getState();
    const expectedPages = perPage === 2 ? 7 : 4;
    assert.equal(requests.length, expectedPages, `perPage ${perPage}`);
    assert.ok(requests.every((r) => r.perPage === perPage));
    assert.deepEqual(requests.map((r) => r.page), Array.from({ length: expectedPages }, (_, i) => i + 1));
    assert.deepEqual(state.items.map((a) => a.id), data.map((a) => a.id));
    assert.equal(state.hasMore, false);
    // The last request returned an empty page after a short page had not stopped paging.
    const beforeEmpty = requests.length - 1;
    const lastNonEmpty = data.slice((beforeEmpty - 1) * perPage, beforeEmpty * perPage);
    assert.ok(lastNonEmpty.length <= perPage);
    assert.equal(state.pagesFetched, expectedPages);
  }
});

test('search deduplicates ids across pages and stops when a page adds nothing new', async () => {
  const { session, calls } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params.page);
      if (params.page === 1) return [article(1), article(2)];
      if (params.page === 2) return [article(2), article(3)];
      return [article(2), article(3)];
    },
  });
  await session.search('js');
  await session.loadMore();
  let state = session.getState();
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.hasMore, true);

  await session.loadMore();
  state = session.getState();
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.hasMore, false);
  assert.deepEqual(calls, [1, 2, 3]);

  await session.loadMore();
  assert.deepEqual(calls, [1, 2, 3]);
});

test('search stops at the 20 page cap', async () => {
  const data = dataset(120);
  const { session, calls } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params.page);
      const start = (params.page - 1) * 5;
      return data.slice(start, start + 5);
    },
    perPage: 5,
  });
  await session.search('js');
  while (session.getState().hasMore) {
    await session.loadMore();
  }
  const state = session.getState();
  assert.equal(SEARCH_PAGE_CAP, 20);
  assert.equal(calls.length, 20);
  assert.equal(state.pagesFetched, 20);
  assert.equal(state.hasMore, false);
  assert.deepEqual(state.items.map((a) => a.id), data.slice(0, 100).map((a) => a.id));
  await session.loadMore();
  assert.equal(calls.length, 20);
});

test('a configurable page cap is respected', async () => {
  const { session, calls } = setupSearch({
    pageCap: 2,
    fetchImpl: async (params) => {
      calls.push(params.page);
      return [article(params.page)];
    },
  });
  await session.search('js');
  await session.loadMore();
  const state = session.getState();
  assert.equal(calls.length, 2);
  assert.equal(state.hasMore, false);
  assert.equal(state.pagesFetched, 2);
});

test('first-page failure sets error and retry reruns page 1', async () => {
  let fail = true;
  const calls = [];
  const { session } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params);
      if (fail) throw new ApiError('server down', { kind: 'server', status: 502 });
      return [article(9)];
    },
  });
  await session.search('css');
  let state = session.getState();
  assert.equal(state.error.kind, 'server');
  assert.equal(state.failedAction, 'search');
  assert.deepEqual(state.items, []);
  assert.equal(state.hasMore, false);
  assert.equal(state.mode, 'network');

  fail = false;
  await session.retry();
  state = session.getState();
  assert.deepEqual(calls.map((c) => c.page), [1, 1]);
  assert.deepEqual(state.items.map((a) => a.id), [9]);
  assert.equal(state.error, null);
  assert.equal(state.failedAction, null);
});

test('loadMore failure preserves collected items and retries the same page', async () => {
  let fail = false;
  const calls = [];
  const { session } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params.page);
      if (params.page === 1) return [article(1), article(2)];
      if (fail) throw new ApiError('network', { kind: 'network' });
      return [article(3)];
    },
  });
  await session.search('js');
  fail = true;
  await session.loadMore();
  let state = session.getState();
  assert.equal(state.error.kind, 'network');
  assert.equal(state.failedAction, 'more');
  assert.deepEqual(state.items.map((a) => a.id), [1, 2]);
  assert.equal(state.nextPage, 2);
  assert.equal(state.hasMore, true);

  fail = false;
  await session.retry();
  state = session.getState();
  assert.deepEqual(calls, [1, 2, 2]);
  assert.deepEqual(state.items.map((a) => a.id), [1, 2, 3]);
  assert.equal(state.error, null);
  assert.equal(state.failedAction, null);
});

test('starting a new search resets items and pagination', async () => {
  const { session, calls } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params);
      if (params.query === 'first') return [article(1), article(2)];
      return [article(7)];
    },
  });
  await session.search('first');
  await session.search('second');
  const state = session.getState();
  assert.equal(state.query, 'second');
  assert.deepEqual(state.items.map((a) => a.id), [7]);
  assert.equal(state.nextPage, 2);
  assert.equal(state.pagesFetched, 1);
  assert.deepEqual(calls.map((c) => c.query), ['first', 'second']);
});

test('offline search uses local cached articles and never fetches', async () => {
  let fetched = 0;
  const localCalls = [];
  const cache = {
    async searchLocal(query) {
      localCalls.push(query);
      return [article(4), article(5)];
    },
  };
  const { session } = setupSearch({
    cache,
    isOnline: () => false,
    fetchImpl: async () => {
      fetched += 1;
      return [];
    },
  });
  await session.search('android');
  const state = session.getState();
  assert.equal(fetched, 0);
  assert.deepEqual(localCalls, ['android']);
  assert.equal(state.mode, 'local');
  assert.equal(state.offline, true);
  assert.equal(state.searched, true);
  assert.deepEqual(state.items.map((a) => a.id), [4, 5]);
  assert.equal(state.hasMore, false);
  assert.equal(state.error, null);

  await session.loadMore();
  assert.equal(fetched, 0);
});

test('offline local search tolerates cache errors and returns empty results', async () => {
  const { session } = setupSearch({
    isOnline: () => false,
    cache: {
      async searchLocal() {
        throw new Error('cache broken');
      },
    },
  });
  await session.search('android');
  const state = session.getState();
  assert.equal(state.mode, 'local');
  assert.deepEqual(state.items, []);
  assert.equal(state.offline, true);
});

test('an offline error during network search falls back to local search', async () => {
  const cache = { async searchLocal(query) { return [{ id: 3, title: query }]; } };
  const { session } = setupSearch({
    cache,
    fetchImpl: async () => {
      throw new ApiError('offline', { kind: 'offline' });
    },
  });
  await session.search('python');
  const state = session.getState();
  assert.equal(state.mode, 'local');
  assert.equal(state.offline, true);
  assert.deepEqual(state.items.map((a) => a.id), [3]);
  assert.equal(state.error, null);
});

test('going offline before loadMore fails without fetching and keeps results', async () => {
  let online = true;
  const calls = [];
  const { session } = setupSearch({
    isOnline: () => online,
    fetchImpl: async (params) => {
      calls.push(params.page);
      return [article(params.page)];
    },
  });
  await session.search('js');
  online = false;
  await session.loadMore();
  const state = session.getState();
  assert.equal(calls.length, 1);
  assert.equal(state.error.kind, 'offline');
  assert.equal(state.offline, true);
  assert.equal(state.failedAction, 'more');
  assert.deepEqual(state.items.map((a) => a.id), [1]);
  assert.equal(state.hasMore, true);
});

test('requests in flight block duplicate search and loadMore calls', async () => {
  let release;
  let callCount = 0;
  const { session } = setupSearch({
    fetchImpl: async () => {
      callCount += 1;
      if (callCount === 1) {
        return new Promise((resolve) => {
          release = () => resolve([article(1)]);
        });
      }
      return [article(2)];
    },
  });
  const pending = session.search('js');
  assert.equal(session.getState().request, 'search');
  await session.search('other');
  await session.loadMore();
  release();
  await pending;
  assert.equal(callCount, 1);
  assert.equal(session.getState().query, 'js');
});

test('cache write failures never break search', async () => {
  const cache = {
    async saveArticles() {
      throw new Error('quota');
    },
    async searchLocal() {
      return [];
    },
  };
  const { session } = setupSearch({
    cache,
    fetchImpl: async (params) => [article(params.page)],
  });
  await session.search('js');
  const state = session.getState();
  assert.deepEqual(state.items.map((a) => a.id), [1]);
  assert.equal(state.error, null);
});

test('an empty network page stops paging with no results', async () => {
  const { session, calls } = setupSearch({
    fetchImpl: async (params) => {
      calls.push(params);
      return [];
    },
  });
  await session.search('nothing');
  const state = session.getState();
  assert.equal(calls.length, 1);
  assert.deepEqual(state.items, []);
  assert.equal(state.hasMore, false);
  assert.equal(state.error, null);
  assert.equal(state.mode, 'network');
});
