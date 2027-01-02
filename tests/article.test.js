import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALLOWED_IMAGE_HOSTS,
  normalizeArticle,
  normalizeTag,
  parseArticleList,
  safeImageUrl,
} from '../www/js/data/article.js';

function raw(overrides = {}) {
  return {
    id: 123,
    title: '  Hello DEV  ',
    description: '  A description  ',
    url: 'https://dev.to/ada/hello-123',
    canonical_url: 'https://dev.to/ada/hello-123',
    cover_image: 'https://media2.dev.to/dynamic/image/width=1000/https%3A%2F%2Fexample.com%2Fa.png',
    social_image: 'https://media2.dev.to/dynamic/image/width=1200/a.png',
    published_at: '2027-01-02T10:00:00Z',
    readable_publish_date: 'Jan 2',
    reading_time_minutes: 4,
    tag_list: ['javascript', ' webdev ', '', 7],
    positive_reactions_count: 12,
    comments_count: 3,
    slug: 'hello-123',
    path: '/ada/hello-123',
    language: 'en',
    type_of: 'article',
    user: {
      name: 'Ada Lovelace',
      username: 'ada',
      profile_image: 'https://media2.dev.to/profile.png',
      profile_image_90: 'https://media2.dev.to/profile90.png',
    },
    ...overrides,
  };
}

test('allowed image hosts match the confirmed DEV.to payload hosts', () => {
  assert.deepEqual(ALLOWED_IMAGE_HOSTS, ['media2.dev.to', 'dev.to']);
});

test('safeImageUrl allows only HTTPS URLs on approved hosts', () => {
  assert.equal(
    safeImageUrl('https://media2.dev.to/dynamic/image/a.png'),
    'https://media2.dev.to/dynamic/image/a.png'
  );
  assert.equal(safeImageUrl('https://dev.to/assets/a.png'), 'https://dev.to/assets/a.png');
  assert.equal(safeImageUrl('http://media2.dev.to/a.png'), '');
  assert.equal(safeImageUrl('https://dev-to-uploads.s3.us-east-2.amazonaws.com/a.png'), '');
  assert.equal(safeImageUrl('https://media2.dev.to.evil.example/a.png'), '');
  assert.equal(safeImageUrl('javascript:alert(1)'), '');
  assert.equal(safeImageUrl('data:image/png;base64,AAAA'), '');
  assert.equal(safeImageUrl('not a url'), '');
  assert.equal(safeImageUrl(null), '');
  assert.equal(safeImageUrl(''), '');
});

test('normalizeArticle maps API fields into the internal model', () => {
  const article = normalizeArticle(raw());
  assert.deepEqual(article, {
    id: 123,
    title: 'Hello DEV',
    description: 'A description',
    url: 'https://dev.to/ada/hello-123',
    canonicalUrl: 'https://dev.to/ada/hello-123',
    coverImage: 'https://media2.dev.to/dynamic/image/width=1000/https%3A%2F%2Fexample.com%2Fa.png',
    socialImage: 'https://media2.dev.to/dynamic/image/width=1200/a.png',
    author: {
      name: 'Ada Lovelace',
      username: 'ada',
      avatar: 'https://media2.dev.to/profile.png',
      avatarSmall: 'https://media2.dev.to/profile90.png',
    },
    publishedAt: '2027-01-02T10:00:00Z',
    readablePublishDate: 'Jan 2',
    readingTimeMinutes: 4,
    tags: ['javascript', 'webdev'],
    positiveReactionsCount: 12,
    commentsCount: 3,
    slug: 'hello-123',
    path: '/ada/hello-123',
    language: 'en',
    typeOf: 'article',
    bodyHtml: '',
  });
});

test('normalizeArticle drops image URLs from unapproved hosts', () => {
  const article = normalizeArticle(
    raw({
      cover_image: 'https://evil.example/cover.png',
      social_image: 'http://dev.to/insecure.png',
      user: {
        name: 'Ada',
        username: 'ada',
        profile_image: 'https://amazonaws.com/avatar.png',
        profile_image_90: 'javascript:alert(1)',
      },
    })
  );
  assert.equal(article.coverImage, '');
  assert.equal(article.socialImage, '');
  assert.equal(article.author.avatar, '');
  assert.equal(article.author.avatarSmall, '');
});

test('normalizeArticle rejects records without a valid positive integer id', () => {
  assert.equal(normalizeArticle(null), null);
  assert.equal(normalizeArticle({}), null);
  assert.equal(normalizeArticle(raw({ id: 0 })), null);
  assert.equal(normalizeArticle(raw({ id: -3 })), null);
  assert.equal(normalizeArticle(raw({ id: 1.5 })), null);
  assert.equal(normalizeArticle(raw({ id: 'abc' })), null);
  assert.ok(normalizeArticle(raw({ id: '12' })).id === 12);
});

test('normalizeArticle fills safe defaults for missing metadata', () => {
  const article = normalizeArticle({
    id: 9,
    user: { username: 'solo' },
  });
  assert.equal(article.title, '');
  assert.equal(article.description, '');
  assert.equal(article.author.name, 'solo');
  assert.equal(article.author.avatar, '');
  assert.deepEqual(article.tags, []);
  assert.equal(article.readingTimeMinutes, 0);
  assert.equal(article.positiveReactionsCount, 0);
  assert.equal(article.commentsCount, 0);
  assert.equal(article.publishedAt, '');
  assert.equal(article.bodyHtml, '');
  const noUser = normalizeArticle({ id: 10 });
  assert.deepEqual(noUser.author, { name: '', username: '', avatar: '', avatarSmall: '' });
});

test('tags fall back to the comma-separated tags field', () => {
  const article = normalizeArticle(raw({ tag_list: undefined, tags: 'css, html , ,webdev' }));
  assert.deepEqual(article.tags, ['css', 'html', 'webdev']);
  const fromArray = normalizeArticle(raw({ tag_list: undefined, tags: ['ai', '  ', 5] }));
  assert.deepEqual(fromArray.tags, ['ai']);
});

test('counts ignore negative, NaN and non-numeric values', () => {
  const article = normalizeArticle(
    raw({ reading_time_minutes: 'abc', positive_reactions_count: -5, comments_count: null })
  );
  assert.equal(article.readingTimeMinutes, 0);
  assert.equal(article.positiveReactionsCount, 0);
  assert.equal(article.commentsCount, 0);
});

test('bodyHtml is kept only when it is a string', () => {
  assert.equal(normalizeArticle(raw({ body_html: '<p>Hi</p>' })).bodyHtml, '<p>Hi</p>');
  assert.equal(normalizeArticle(raw({ body_html: { evil: true } })).bodyHtml, '');
});

test('parseArticleList filters out invalid entries', () => {
  const list = parseArticleList([raw({ id: 1 }), { id: 'bad' }, null, raw({ id: 2 })]);
  assert.deepEqual(list.map((article) => article.id), [1, 2]);
  assert.deepEqual(parseArticleList('nope'), []);
});

test('normalizeTag maps tag records and rejects entries without a name', () => {
  assert.deepEqual(normalizeTag({ id: 5, name: 'ai', short_summary: ' Artificial ' }), {
    id: 5,
    name: 'ai',
    summary: 'Artificial',
  });
  assert.equal(normalizeTag({ id: 5, name: '  ' }), null);
  assert.equal(normalizeTag(null), null);
});
