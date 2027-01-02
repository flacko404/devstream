import { ApiError } from '../api/http.js';
import { appendUnique, shouldStopPaging } from './pagination.js';

export const SEARCH_PER_PAGE = 10;
export const SEARCH_PAGE_CAP = 20;

function offlineError() {
  return new ApiError('No internet connection', { kind: 'offline' });
}

/**
 * Search controller implementing SPEC.md 4.3:
 * - never infer the last page from a short or full page,
 * - stop on an empty page, a page with no new ids, or the page cap (20),
 * - deduplicate ids across pages,
 * - keep collected results when a later page fails or the API deep-page limit is hit,
 * - fall back to local cached articles while offline.
 */
export function createSearchSession({
  fetchPage,
  cache = null,
  perPage = SEARCH_PER_PAGE,
  pageCap = SEARCH_PAGE_CAP,
  isOnline = () => true,
} = {}) {
  if (typeof fetchPage !== 'function') {
    throw new Error('createSearchSession requires fetchPage');
  }

  const listeners = new Set();
  const state = {
    query: '',
    items: [],
    request: null, // 'search' | 'more' | null
    mode: null, // 'network' | 'local' | null
    error: null,
    offline: false,
    searched: false,
    hasMore: false,
    nextPage: 1,
    pagesFetched: 0,
    failedAction: null, // 'search' | 'more' | null
  };

  function snapshot() {
    return { ...state, items: [...state.items] };
  }

  function emit() {
    const view = snapshot();
    for (const listener of [...listeners]) {
      listener(view);
    }
  }

  function update(patch) {
    Object.assign(state, patch);
    emit();
  }

  async function writeCache(articles) {
    if (!cache || typeof cache.saveArticles !== 'function' || articles.length === 0) {
      return;
    }
    try {
      await cache.saveArticles(articles);
    } catch (error) {
      // Best-effort cache.
    }
  }

  async function runLocalSearch(query) {
    let cached = [];
    if (cache && typeof cache.searchLocal === 'function') {
      try {
        cached = await cache.searchLocal(query);
      } catch (error) {
        cached = [];
      }
    }
    update({
      mode: 'local',
      items: cached,
      request: null,
      offline: true,
      error: null,
      failedAction: null,
      hasMore: false,
      nextPage: 1,
      pagesFetched: 0,
      searched: true,
    });
  }

  async function search(rawQuery) {
    if (state.request) {
      return;
    }
    const query = String(rawQuery === undefined || rawQuery === null ? '' : rawQuery).trim();
    if (query === '') {
      update({
        query: '',
        items: [],
        request: null,
        mode: null,
        error: null,
        offline: isOnline() === false,
        searched: false,
        hasMore: false,
        nextPage: 1,
        pagesFetched: 0,
        failedAction: null,
      });
      return;
    }

    state.query = query;
    state.searched = true;
    state.items = [];
    state.error = null;
    state.failedAction = null;
    state.hasMore = false;
    state.nextPage = 1;
    state.pagesFetched = 0;

    if (isOnline() === false) {
      await runLocalSearch(query);
      return;
    }

    update({ request: 'search', mode: null, offline: false });

    try {
      const page = await fetchPage({ query, page: 1, perPage });
      const { items, added } = appendUnique([], page);
      const pagesFetched = 1;
      const hasMore = !shouldStopPaging({
        pageCount: page.length,
        addedCount: added,
        pagesFetched,
        pageCap,
      });
      await writeCache(page);
      update({
        items,
        mode: 'network',
        pagesFetched,
        nextPage: 2,
        hasMore,
        request: null,
        offline: false,
        error: null,
        failedAction: null,
      });
    } catch (error) {
      if (error && error.kind === 'offline') {
        await runLocalSearch(query);
        return;
      }
      update({
        request: null,
        mode: 'network',
        error,
        offline: isOnline() === false,
        failedAction: 'search',
      });
    }
  }

  async function loadMore() {
    if (state.request || !state.hasMore || state.mode !== 'network') {
      return;
    }
    if (isOnline() === false) {
      update({ offline: true, error: offlineError(), failedAction: 'more' });
      return;
    }
    if (state.pagesFetched >= pageCap) {
      update({ hasMore: false });
      return;
    }

    const pageNumber = state.nextPage;
    update({ request: 'more', error: null, failedAction: null });

    try {
      const page = await fetchPage({ query: state.query, page: pageNumber, perPage });
      const { items, added } = appendUnique(state.items, page);
      const pagesFetched = state.pagesFetched + 1;
      const hasMore = !shouldStopPaging({
        pageCount: page.length,
        addedCount: added,
        pagesFetched,
        pageCap,
      });
      await writeCache(page);
      update({
        items,
        pagesFetched,
        nextPage: pageNumber + 1,
        hasMore,
        request: null,
        offline: false,
        error: null,
        failedAction: null,
      });
    } catch (error) {
      update({
        request: null,
        error,
        offline: error && error.kind === 'offline' ? true : isOnline() === false,
        failedAction: 'more',
      });
    }
  }

  async function retry() {
    if (state.request) {
      return;
    }
    if (state.failedAction === 'more') {
      await loadMore();
    } else if (state.query) {
      await search(state.query);
    }
  }

  return {
    getState: snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    search,
    loadMore,
    retry,
  };
}
