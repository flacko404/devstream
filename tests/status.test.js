import test from 'node:test';
import assert from 'node:assert/strict';
import { describeStatus } from '../www/js/ui/status.js';
import { formatArticleDate, formatByline, formatReadingTime } from '../www/js/ui/format.js';

test('describeStatus returns null when online with no error', () => {
  assert.equal(describeStatus({}), null);
  assert.equal(describeStatus({ offline: false, error: null, itemCount: 3 }), null);
});

test('offline messages mention cache when items exist and never offer retry', () => {
  const withCache = describeStatus({ offline: true, itemCount: 4 });
  assert.equal(withCache.tone, 'offline');
  assert.equal(withCache.canRetry, false);
  assert.match(withCache.text, /cached articles/i);

  const empty = describeStatus({ offline: true, itemCount: 0 });
  assert.equal(empty.tone, 'offline');
  assert.equal(empty.canRetry, false);
  assert.match(empty.text, /offline/i);
  assert.match(empty.text, /connect/i);

  const local = describeStatus({ offline: true, itemCount: 2, local: true });
  assert.match(local.text, /local/i);
  assert.equal(local.canRetry, false);

  const localEmpty = describeStatus({ offline: true, itemCount: 0, local: true });
  assert.match(localEmpty.text, /search/i);
});

test('offline takes precedence over a stored error', () => {
  const status = describeStatus({ offline: true, error: { kind: 'rate-limit' }, itemCount: 0 });
  assert.equal(status.tone, 'offline');
  assert.equal(status.canRetry, false);
});

test('each error kind maps to a friendly retryable message', () => {
  for (const kind of ['rate-limit', 'server', 'network', 'client', 'invalid-response', 'unknown']) {
    const status = describeStatus({ error: { kind }, itemCount: 0 });
    assert.equal(status.tone, 'error', kind);
    assert.equal(status.canRetry, true, kind);
    assert.ok(status.text.length > 10, kind);
  }
  assert.match(describeStatus({ error: { kind: 'rate-limit' } }).text, /rate limiting/i);
  const missingKind = describeStatus({ error: {} });
  assert.equal(missingKind.tone, 'error');
  assert.equal(missingKind.canRetry, true);
});

test('formatReadingTime returns empty for missing or invalid values', () => {
  assert.equal(formatReadingTime(4), '4 min read');
  assert.equal(formatReadingTime('7'), '7 min read');
  assert.equal(formatReadingTime(0), '');
  assert.equal(formatReadingTime(-2), '');
  assert.equal(formatReadingTime(null), '');
  assert.equal(formatReadingTime('abc'), '');
});

test('formatArticleDate prefers publishedAt and falls back to the readable date', () => {
  assert.equal(formatArticleDate({ publishedAt: '2027-01-02T10:00:00Z' }), 'Jan 2, 2027');
  assert.equal(
    formatArticleDate({ publishedAt: 'not-a-date', readablePublishDate: 'Jan 2' }),
    'Jan 2'
  );
  assert.equal(formatArticleDate({ readablePublishDate: '  ' }), '');
  assert.equal(formatArticleDate(null), '');
});

test('formatByline joins available author, date and reading time', () => {
  assert.equal(
    formatByline({
      author: { name: 'Ada Lovelace', username: 'ada' },
      publishedAt: '2027-01-02T00:00:00Z',
      readingTimeMinutes: 3,
    }),
    'Ada Lovelace · Jan 2, 2027 · 3 min read'
  );
  assert.equal(
    formatByline({ author: { name: '', username: 'solo' }, publishedAt: '', readingTimeMinutes: 0 }),
    'solo'
  );
  assert.equal(formatByline({}), '');
  assert.equal(formatByline(null), '');
});
