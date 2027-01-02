export const ARTICLE_CACHE_LIMIT = 200;
export const CACHED_FEED_LIMIT = 50;

function publishedMs(article) {
  const parsed = Date.parse(article && article.publishedAt);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function reactions(article) {
  const value = Number(article && article.positiveReactionsCount);
  return Number.isFinite(value) ? value : 0;
}

export function sortLatest(articles) {
  return [...articles].sort(
    (a, b) => publishedMs(b) - publishedMs(a) || Number(b.id) - Number(a.id)
  );
}

export function sortPopular(articles) {
  return [...articles].sort(
    (a, b) =>
      reactions(b) - reactions(a) ||
      publishedMs(b) - publishedMs(a) ||
      Number(b.id) - Number(a.id)
  );
}

export function filterByTag(articles, tag) {
  const slug = String(tag || '').trim().toLowerCase();
  if (!slug) {
    return [];
  }
  return articles.filter(
    (article) =>
      Array.isArray(article.tags) &&
      article.tags.some((entry) => String(entry).toLowerCase() === slug)
  );
}

/** Selects cached articles for a feed (offline fallback). */
export function selectFeedArticles(records, { type, tag, limit = CACHED_FEED_LIMIT } = {}) {
  let selected;
  if (type === 'latest') {
    selected = sortLatest(records);
  } else if (type === 'popular') {
    selected = sortPopular(records);
  } else if (type === 'tag') {
    selected = sortLatest(filterByTag(records, tag));
  } else {
    throw new Error(`Unknown feed type: ${type}`);
  }
  return selected.slice(0, limit);
}

/**
 * Returns the ids that must be evicted to bring a cache of `records` down to
 * `limit` entries, least recently accessed first.
 */
export function selectLruEvictions(records, limit = ARTICLE_CACHE_LIMIT) {
  if (!Array.isArray(records) || records.length <= limit) {
    return [];
  }
  const ordered = [...records].sort(
    (a, b) =>
      (Number(a.lastAccessedAt) || 0) - (Number(b.lastAccessedAt) || 0) ||
      Number(a.id) - Number(b.id)
  );
  return ordered.slice(0, records.length - limit).map((record) => record.id);
}

function searchableText(article) {
  const author = article.author && typeof article.author === 'object' ? article.author : {};
  return {
    title: String(article.title || '').toLowerCase(),
    description: String(article.description || '').toLowerCase(),
    tags: Array.isArray(article.tags) ? article.tags.join(' ').toLowerCase() : '',
    author: `${author.name || ''} ${author.username || ''}`.toLowerCase(),
  };
}

/**
 * Offline search across locally cached articles. Every query token must match
 * the title, description, tags or author; title matches rank highest.
 */
export function searchLocalArticles(articles, query, { limit = CACHED_FEED_LIMIT } = {}) {
  const tokens = String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
  if (tokens.length === 0) {
    return [];
  }

  const matches = [];
  for (const article of articles) {
    const fields = searchableText(article);
    const haystack = `${fields.title} ${fields.description} ${fields.tags} ${fields.author}`;
    if (!tokens.every((token) => haystack.includes(token))) {
      continue;
    }
    let score = 0;
    for (const token of tokens) {
      if (fields.title.includes(token)) score += 4;
      if (fields.tags.includes(token)) score += 2;
      if (fields.description.includes(token)) score += 1;
      if (fields.author.includes(token)) score += 1;
    }
    matches.push({ article, score });
  }

  matches.sort(
    (a, b) =>
      b.score - a.score ||
      publishedMs(b.article) - publishedMs(a.article) ||
      Number(b.article.id) - Number(a.article.id)
  );

  return matches.slice(0, limit).map((match) => match.article);
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error || new Error('IndexedDB transaction failed'));
    transaction.onabort = () => reject(transaction.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Temporary article cache backed by the IndexedDB `articles` store.
 * At most `limit` (200) entries are kept; the least recently accessed entries
 * are evicted first. Never touches bookmarks, saved articles or images.
 */
export function createArticleCache(db, { now = () => Date.now(), limit = ARTICLE_CACHE_LIMIT } = {}) {
  if (!db || typeof db.transaction !== 'function') {
    throw new Error('createArticleCache requires an IndexedDB database');
  }

  async function saveArticles(articles) {
    const list = Array.isArray(articles)
      ? articles.filter((article) => article && Number.isInteger(article.id))
      : [];
    if (list.length === 0) {
      return 0;
    }

    const timestamp = now();
    const saveTx = db.transaction(['articles'], 'readwrite');
    const store = saveTx.objectStore('articles');
    for (const article of list) {
      store.put({ ...article, lastAccessedAt: timestamp });
    }
    await transactionDone(saveTx);

    // Evict least recently used entries beyond the limit in a separate transaction.
    const evictTx = db.transaction(['articles'], 'readwrite');
    const evictStore = evictTx.objectStore('articles');
    const countRequest = evictStore.count();
    countRequest.onsuccess = () => {
      const excess = countRequest.result - limit;
      if (excess <= 0) {
        return;
      }
      let removed = 0;
      const cursorRequest = evictStore.index('by_last_accessed').openCursor();
      cursorRequest.onsuccess = () => {
        const cursor = cursorRequest.result;
        if (!cursor || removed >= excess) {
          return;
        }
        cursor.delete();
        removed += 1;
        cursor.continue();
      };
    };
    await transactionDone(evictTx);

    return list.length;
  }

  async function getArticle(id) {
    const tx = db.transaction(['articles'], 'readwrite');
    const store = tx.objectStore('articles');
    const request = store.get(id);
    let found = null;
    request.onsuccess = () => {
      if (request.result) {
        found = { ...request.result, lastAccessedAt: now() };
        store.put(found);
      }
    };
    await transactionDone(tx);
    return found;
  }

  async function getFeed(type, { tag, limit: feedLimit = CACHED_FEED_LIMIT } = {}) {
    const tx = db.transaction(['articles'], 'readwrite');
    const store = tx.objectStore('articles');
    const request = store.getAll();
    let selected = [];
    request.onsuccess = () => {
      selected = selectFeedArticles(request.result || [], { type, tag, limit: feedLimit });
      const timestamp = now();
      for (const article of selected) {
        article.lastAccessedAt = timestamp;
        store.put(article);
      }
    };
    await transactionDone(tx);
    return selected;
  }

  async function searchLocal(query, { limit: feedLimit = CACHED_FEED_LIMIT } = {}) {
    const tx = db.transaction(['articles'], 'readwrite');
    const store = tx.objectStore('articles');
    const request = store.getAll();
    let selected = [];
    request.onsuccess = () => {
      selected = searchLocalArticles(request.result || [], query, { limit: feedLimit });
      const timestamp = now();
      for (const article of selected) {
        article.lastAccessedAt = timestamp;
        store.put(article);
      }
    };
    await transactionDone(tx);
    return selected;
  }

  async function count() {
    const tx = db.transaction(['articles'], 'readonly');
    const request = tx.objectStore('articles').count();
    const result = await requestToPromise(request);
    await transactionDone(tx);
    return result;
  }

  async function getAll() {
    const tx = db.transaction(['articles'], 'readonly');
    const request = tx.objectStore('articles').getAll();
    const result = await requestToPromise(request);
    await transactionDone(tx);
    return result || [];
  }

  return {
    saveArticles,
    getArticle,
    getFeed,
    searchLocal,
    count,
    getAll,
  };
}
