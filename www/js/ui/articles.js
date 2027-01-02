import { formatByline } from './format.js';

const MAX_VISIBLE_TAGS = 4;

function el(doc, tag, className, text) {
  const node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

/**
 * Builds an article preview card using only DOM APIs; all article data is
 * untrusted text and is inserted with textContent. Cover images are limited to
 * approved hosts by the data layer and the CSP.
 */
export function createArticleCard(doc, article) {
  const card = el(doc, 'article', 'card article-card');

  if (article.coverImage) {
    const cover = doc.createElement('img');
    cover.className = 'article-cover';
    cover.src = article.coverImage;
    cover.alt = '';
    cover.loading = 'lazy';
    cover.decoding = 'async';
    cover.referrerPolicy = 'no-referrer';
    cover.width = 640;
    cover.height = 360;
    cover.addEventListener('error', () => {
      cover.hidden = true;
    });
    card.appendChild(cover);
  }

  const body = el(doc, 'div', 'article-body');
  body.appendChild(el(doc, 'h3', 'article-title', article.title || 'Untitled article'));

  const byline = formatByline(article);
  if (byline) {
    body.appendChild(el(doc, 'p', 'article-byline', byline));
  }

  const tags = Array.isArray(article.tags) ? article.tags.filter((tag) => tag) : [];
  if (tags.length > 0) {
    const tagRow = el(doc, 'div', 'article-tags');
    for (const tag of tags.slice(0, MAX_VISIBLE_TAGS)) {
      tagRow.appendChild(el(doc, 'span', 'chip', `#${tag}`));
    }
    if (tags.length > MAX_VISIBLE_TAGS) {
      tagRow.appendChild(el(doc, 'span', 'chip chip-more', `+${tags.length - MAX_VISIBLE_TAGS}`));
    }
    body.appendChild(tagRow);
  }

  card.appendChild(body);
  return card;
}

export function renderArticleList(doc, container, items) {
  container.textContent = '';
  const fragment = doc.createDocumentFragment();
  for (const article of items || []) {
    if (!article || !Number.isInteger(article.id)) continue;
    fragment.appendChild(createArticleCard(doc, article));
  }
  container.appendChild(fragment);
}

export function renderSkeletons(doc, container, count = 3) {
  container.textContent = '';
  const fragment = doc.createDocumentFragment();
  for (let i = 0; i < count; i += 1) {
    const card = el(doc, 'article', 'card placeholder-card');
    card.setAttribute('aria-hidden', 'true');
    card.appendChild(el(doc, 'div', 'skeleton skeleton-title'));
    card.appendChild(el(doc, 'div', 'skeleton'));
    card.appendChild(el(doc, 'div', 'skeleton skeleton-short'));
    const meta = el(doc, 'div', 'card-meta');
    meta.appendChild(el(doc, 'span', 'skeleton skeleton-chip'));
    meta.appendChild(el(doc, 'span', 'skeleton skeleton-chip'));
    card.appendChild(meta);
    fragment.appendChild(card);
  }
  container.appendChild(fragment);
}

export function renderEmptyState(doc, container, { icon = '◌', title = '', text = '' } = {}) {
  container.textContent = '';
  const wrap = el(doc, 'div', 'empty-state');
  const iconEl = el(doc, 'span', 'empty-icon', icon);
  iconEl.setAttribute('aria-hidden', 'true');
  wrap.appendChild(iconEl);
  if (title) wrap.appendChild(el(doc, 'p', 'empty-title', title));
  if (text) wrap.appendChild(el(doc, 'p', 'muted', text));
  container.appendChild(wrap);
}
