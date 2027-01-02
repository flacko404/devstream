import { ApiError } from './http.js';
import { API_BASE_URL, FOREM_API_ACCEPT, POPULAR_TOP_DAYS } from './constants.js';
import { normalizeArticle, normalizeTag, parseArticleList } from '../data/article.js';

export { API_BASE_URL, FOREM_API_ACCEPT, POPULAR_TOP_DAYS };

export function buildApiUrl(baseUrl, path, params = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      query.set(key, String(value));
    }
  }
  const queryString = query.toString();
  return `${baseUrl}${path}${queryString ? `?${queryString}` : ''}`;
}

function expectList(data) {
  if (!Array.isArray(data)) {
    throw new ApiError('DEV.to returned an unexpected response', { kind: 'invalid-response' });
  }
  return data;
}

function positiveInt(value, fallback) {
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : fallback;
}

/**
 * DEV.to (Forem) provider. All requests go through the supplied HTTP client so
 * rate limiting, retries and offline handling apply uniformly.
 */
export function createDevtoClient({ http, baseUrl = API_BASE_URL } = {}) {
  if (!http || typeof http.get !== 'function') {
    throw new Error('createDevtoClient requires an http client with get()');
  }

  function get(path, params) {
    return http.get(buildApiUrl(baseUrl, path, params), {
      headers: { Accept: FOREM_API_ACCEPT },
    });
  }

  return {
    async getPopular({ page = 1, perPage = 10 } = {}) {
      const data = await get('/articles', {
        top: POPULAR_TOP_DAYS,
        page: positiveInt(page, 1),
        per_page: positiveInt(perPage, 10),
      });
      return parseArticleList(expectList(data));
    },

    async getLatest({ page = 1, perPage = 10 } = {}) {
      const data = await get('/articles/latest', {
        page: positiveInt(page, 1),
        per_page: positiveInt(perPage, 10),
      });
      return parseArticleList(expectList(data));
    },

    async getByTag({ tag, page = 1, perPage = 10 } = {}) {
      const slug = typeof tag === 'string' ? tag.trim().toLowerCase() : '';
      if (!slug) {
        throw new Error('getByTag requires a tag slug');
      }
      const data = await get('/articles', {
        tag: slug,
        page: positiveInt(page, 1),
        per_page: positiveInt(perPage, 10),
      });
      return parseArticleList(expectList(data));
    },

    async search({ query, page = 1, perPage = 10 } = {}) {
      const q = typeof query === 'string' ? query.trim() : '';
      if (!q) {
        throw new Error('search requires a query');
      }
      const data = await get('/articles/search', {
        q,
        page: positiveInt(page, 1),
        per_page: positiveInt(perPage, 10),
      });
      return parseArticleList(expectList(data));
    },

    async getArticle(id) {
      const data = await get(`/articles/${encodeURIComponent(id)}`);
      const article = normalizeArticle(data);
      if (!article) {
        throw new ApiError('DEV.to returned an invalid article', { kind: 'invalid-response' });
      }
      return article;
    },

    async getTags({ page = 1, perPage = 10 } = {}) {
      const data = await get('/tags', {
        page: positiveInt(page, 1),
        per_page: positiveInt(perPage, 10),
      });
      return expectList(data).map(normalizeTag).filter((tag) => tag !== null);
    },

    async getComments(articleId) {
      const data = await get('/comments', { a_id: articleId });
      return expectList(data);
    },
  };
}
