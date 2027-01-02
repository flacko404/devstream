// Exact image hosts confirmed in real DEV.to API payloads (see SPEC.md 8.3).
export const ALLOWED_IMAGE_HOSTS = ['media2.dev.to', 'dev.to'];

export function safeImageUrl(value, allowedHosts = ALLOWED_IMAGE_HOSTS) {
  if (typeof value !== 'string' || value.trim() === '') {
    return '';
  }
  let url;
  try {
    url = new URL(value.trim());
  } catch (error) {
    return '';
  }
  if (url.protocol !== 'https:') {
    return '';
  }
  if (!allowedHosts.includes(url.hostname)) {
    return '';
  }
  return url.href;
}

function text(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function count(value) {
  const number = Number(value);
  return Number.isFinite(number) && number > 0 ? number : 0;
}

function parseTags(raw) {
  if (Array.isArray(raw.tag_list)) {
    return raw.tag_list
      .filter((tag) => typeof tag === 'string')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
  }
  if (typeof raw.tags === 'string') {
    return raw.tags
      .split(',')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
  }
  if (Array.isArray(raw.tags)) {
    return raw.tags
      .filter((tag) => typeof tag === 'string')
      .map((tag) => tag.trim())
      .filter((tag) => tag.length > 0);
  }
  return [];
}

/**
 * Converts a raw Forem API article into DevStream's internal article model.
 * Returns null when the record has no usable id. Missing optional fields get
 * safe defaults; image URLs from unapproved hosts or non-HTTPS schemes are dropped.
 */
export function normalizeArticle(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const id = Number(raw.id);
  if (!Number.isInteger(id) || id <= 0) {
    return null;
  }

  const user = raw.user && typeof raw.user === 'object' ? raw.user : {};
  const username = text(user.username);

  return {
    id,
    title: text(raw.title),
    description: text(raw.description),
    url: text(raw.url),
    canonicalUrl: text(raw.canonical_url),
    coverImage: safeImageUrl(raw.cover_image),
    socialImage: safeImageUrl(raw.social_image),
    author: {
      name: text(user.name) || username,
      username,
      avatar: safeImageUrl(user.profile_image),
      avatarSmall: safeImageUrl(user.profile_image_90),
    },
    publishedAt: text(raw.published_at),
    readablePublishDate: text(raw.readable_publish_date),
    readingTimeMinutes: count(raw.reading_time_minutes),
    tags: parseTags(raw),
    positiveReactionsCount: count(raw.positive_reactions_count),
    commentsCount: count(raw.comments_count),
    slug: text(raw.slug),
    path: text(raw.path),
    language: text(raw.language),
    typeOf: text(raw.type_of),
    bodyHtml: typeof raw.body_html === 'string' ? raw.body_html : '',
  };
}

/** Normalizes an array of raw articles, dropping entries without a valid id. */
export function parseArticleList(raw) {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map(normalizeArticle).filter((article) => article !== null);
}

export function normalizeTag(raw) {
  if (!raw || typeof raw !== 'object') {
    return null;
  }
  const name = text(raw.name);
  if (!name) {
    return null;
  }
  return {
    id: Number.isInteger(Number(raw.id)) ? Number(raw.id) : null,
    name,
    summary: text(raw.short_summary),
  };
}
