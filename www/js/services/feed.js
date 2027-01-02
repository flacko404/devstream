import { ApiError } from '../api/http.js';
import { appendUnique, shouldStopPaging } from './pagination.js';

export const FEED_PAGE_SIZE = 10;
export const FEED_PAGE_CAP = 20;

function offlineError() {
  return new ApiError('No internet connection', { kind: 'offline' });
}

/**
 * Paginated feed controller for Home (popular/latest) and topic (tag) feeds.
 * DOM-free so feed behaviour can be unit tested; the UI subscribes to state.
 */
export function createFeedController({
  feed,
  fetchPage,
  cache = null,
  pageSize = FEED_PAGE_SIZE,
  pageCap = FEED_PAGE_CAP,
  isOnline = () => true,
} = {}) {
  if (!feed || !['popular', 'latest', 'tag'].includes(feed.type)) {
    throw new Error('createFeedController requires a feed of type popular, latest or tag');
  }
  if (feed.type === 'tag' && !feed.tag) {
    throw new Error('A tag feed requires feed.tag');
  }
  if (typeof fetchPage !== 'function') {
    throw new Error('createFeedController requires fetchPage');
  }

  const listeners = new Set();
  const state = {
    items: [],
    request: null, // 'initial' | 'refresh' | 'more' | null
    loaded: false,
    error: null,
    offline: false,
    fromCache: false,
    hasMore: false,
    nextPage: 1,
    pagesFetched: 0,
    failedAction: null, // 'initial' | 'refresh' | 'more' | null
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

  async function readCache() {
    if (!cache || typeof cache.getFeed !== 'function') {
      return [];
    }
    try {
      return await cache.getFeed(feed.type, { tag: feed.tag });
    } catch (error) {
      return [];
    }
  }

  async function writeCache(articles) {
    if (!cache || typeof cache.saveArticles !== 'function' || articles.length === 0) {
      return;
    }
    try {
      await cache.saveArticles(articles);
    } catch (error) {
      // The temporary cache is best-effort; a failed write must not break the feed.
    }
  }

  async function loadFirstPage(kind) {
    update({ request: 'initial', error: null, failedAction: null });
    try {
      const page = await fetchPage({ page: 1, perPage: pageSize });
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
        pagesFetched,
        nextPage: 2,
        hasMore,
        fromCache: false,
        offline: false,
        error: null,
        failedAction: null,
        request: null,
      });
    } catch (error) {
      update({
        request: null,
        error,
        offline: error && error.kind === 'offline' ? true : isOnline() === false,
        failedAction: kind === 'refresh' ? 'refresh' : 'initial',
      });
    }
  }

  async function ensureLoaded() {
    if (state.loaded) {
      return;
    }
    state.loaded = true;

    const cached = await readCache();
    if (cached.length > 0 && state.pagesFetched === 0 && state.items.length === 0) {
      update({ items: cached, fromCache: true });
    }

    if (isOnline() === false) {
      update({ offline: true, hasMore: false, request: null });
      return;
    }

    await loadFirstPage('initial');
  }

  async function refresh() {
    if (state.request) {
      return;
    }
    if (isOnline() === false) {
      update({ offline: true, error: offlineError(), failedAction: 'refresh' });
      return;
    }
    await loadFirstPage('refresh');
  }

  async function loadMore() {
    if (state.request || !state.hasMore) {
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
      const page = await fetchPage({ page: pageNumber, perPage: pageSize });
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
        offline: false,
        error: null,
        failedAction: null,
        request: null,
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
    } else {
      await refresh();
    }
  }

  return {
    feed: { ...feed },
    getState: snapshot,
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
    ensureLoaded,
    refresh,
    loadMore,
    retry,
  };
}
