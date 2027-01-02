import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiError,
  backoffDelay,
  createHttpClient,
  parseRetryAfter,
} from '../www/js/api/http.js';

function createClock() {
  let time = 0;
  const waits = [];
  return {
    now: () => time,
    waits,
    sleep: async (ms) => {
      waits.push(ms);
      time += ms;
    },
  };
}

function jsonResponse(data, { status = 200, headers = {} } = {}) {
  const map = new Map(Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value]));
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get(name) {
        const key = name.toLowerCase();
        return map.has(key) ? map.get(key) : null;
      },
    },
    json: async () => data,
  };
}

function setup(handler, options = {}) {
  const clock = createClock();
  const calls = [];
  const client = createHttpClient({
    fetchFn: async (url, init) => {
      calls.push({ url, init, at: clock.now() });
      return handler(url, init, calls.length);
    },
    now: clock.now,
    sleep: clock.sleep,
    isOnline: () => true,
    ...options,
  });
  return { client, clock, calls };
}

test('parseRetryAfter handles seconds, dates, and garbage', () => {
  assert.equal(parseRetryAfter('2', 1000), 2000);
  assert.equal(parseRetryAfter('0', 1000), 0);
  assert.equal(parseRetryAfter('', 1000), null);
  assert.equal(parseRetryAfter(null, 1000), null);
  assert.equal(parseRetryAfter('not-a-date', 1000), null);
  const now = Date.UTC(2027, 0, 2, 12, 0, 0);
  assert.equal(parseRetryAfter(new Date(now + 5000).toUTCString(), now), 5000);
  assert.equal(parseRetryAfter(new Date(now - 5000).toUTCString(), now), 0);
});

test('backoffDelay doubles and caps', () => {
  assert.equal(backoffDelay(0, { baseMs: 1000, maxMs: 30000 }), 1000);
  assert.equal(backoffDelay(1, { baseMs: 1000, maxMs: 30000 }), 2000);
  assert.equal(backoffDelay(2, { baseMs: 1000, maxMs: 30000 }), 4000);
  assert.equal(backoffDelay(10, { baseMs: 1000, maxMs: 30000 }), 30000);
});

test('GET sends method, Accept header and returns parsed JSON', async () => {
  const { client, calls } = setup(() => jsonResponse({ ok: true }));
  const data = await client.get('https://dev.to/api/articles?top=7', {
    headers: { Accept: 'application/vnd.forem.api-v1+json' },
  });
  assert.deepEqual(data, { ok: true });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.method, 'GET');
  assert.deepEqual(calls[0].init.headers, { Accept: 'application/vnd.forem.api-v1+json' });
});

test('requests are queued with at least 500 ms between starts', async () => {
  const { client, clock, calls } = setup(() => jsonResponse({}));
  await Promise.all([
    client.get('https://dev.to/api/1'),
    client.get('https://dev.to/api/2'),
    client.get('https://dev.to/api/3'),
  ]);
  assert.deepEqual(calls.map((call) => call.at), [0, 500, 1000]);
  assert.deepEqual(clock.waits, [500, 500]);
});

test('retries 5xx responses 3 times with exponential backoff, then throws', async () => {
  const { client, clock, calls } = setup(() => jsonResponse({ error: 'boom' }, { status: 503 }));
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'server' && error.status === 503
  );
  assert.equal(calls.length, 4);
  assert.deepEqual(clock.waits, [1000, 2000, 4000]);
  assert.deepEqual(calls.map((call) => call.at), [0, 1000, 3000, 7000]);
});

test('a retried server error succeeds without throwing', async () => {
  const { client, calls } = setup((url, init, count) => {
    if (count < 3) {
      return jsonResponse({}, { status: 500 });
    }
    return jsonResponse({ id: 7 });
  });
  assert.deepEqual(await client.get('https://dev.to/api/articles/7'), { id: 7 });
  assert.equal(calls.length, 3);
});

test('429 with readable Retry-After waits that long', async () => {
  const { client, clock, calls } = setup((url, init, count) => {
    if (count === 1) {
      return jsonResponse({}, { status: 429, headers: { 'Retry-After': '2' } });
    }
    return jsonResponse({ ok: true });
  });
  assert.deepEqual(await client.get('https://dev.to/api/articles'), { ok: true });
  assert.equal(calls.length, 2);
  assert.deepEqual(clock.waits, [2000]);
  assert.equal(calls[1].at, 2000);
});

test('429 without Retry-After uses exponential backoff and maps to rate-limit', async () => {
  const { client, clock, calls } = setup(
    () => jsonResponse({}, { status: 429 }),
    { maxRetries: 1 }
  );
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'rate-limit' && error.status === 429
  );
  assert.equal(calls.length, 2);
  assert.deepEqual(clock.waits, [1000]);
});

test('4xx responses other than 429 are not retried', async () => {
  const { client, calls } = setup(() => jsonResponse({ error: 'nope' }, { status: 401 }));
  await assert.rejects(
    () => client.get('https://dev.to/api/articles/search?page=9999'),
    (error) => error instanceof ApiError && error.kind === 'client' && error.status === 401
  );
  assert.equal(calls.length, 1);
});

test('network failures retry with backoff and then throw a network error', async () => {
  const { client, clock, calls } = setup(() => {
    throw new TypeError('Failed to fetch');
  }, { maxRetries: 2 });
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'network'
  );
  assert.equal(calls.length, 3);
  assert.deepEqual(clock.waits, [1000, 2000]);
});

test('offline devices make no requests and do not retry', async () => {
  let online = false;
  const { client, clock, calls } = setup(() => jsonResponse({}), { isOnline: () => online });
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'offline'
  );
  assert.equal(calls.length, 0);
  assert.deepEqual(clock.waits, []);
  assert.equal(online, false);
});

test('going offline during a network failure stops further retries', async () => {
  let online = true;
  const { client, calls } = setup(
    () => {
      online = false;
      throw new TypeError('Failed to fetch');
    },
    { isOnline: () => online }
  );
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'offline'
  );
  assert.equal(calls.length, 1);
});

test('going offline after a 5xx stops retries immediately', async () => {
  let online = true;
  const { client, calls } = setup(
    () => {
      online = false;
      return jsonResponse({}, { status: 500 });
    },
    { isOnline: () => online }
  );
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'offline'
  );
  assert.equal(calls.length, 1);
});

test('unreadable JSON becomes an invalid-response error without retry', async () => {
  const { client, calls } = setup(() => ({
    ok: true,
    status: 200,
    headers: { get: () => null },
    json: async () => {
      throw new SyntaxError('Unexpected token');
    },
  }));
  await assert.rejects(
    () => client.get('https://dev.to/api/articles'),
    (error) => error instanceof ApiError && error.kind === 'invalid-response'
  );
  assert.equal(calls.length, 1);
});

test('plain-object headers are supported for Retry-After', async () => {
  const { client, clock, calls } = setup((url, init, count) => {
    if (count === 1) {
      return {
        ok: false,
        status: 429,
        headers: { 'retry-after': '3' },
        json: async () => ({}),
      };
    }
    return jsonResponse({ ok: true });
  });
  await client.get('https://dev.to/api/articles');
  assert.deepEqual(clock.waits, [3000]);
  assert.equal(calls.length, 2);
});

test('Retry-After is capped at maxRetryAfterMs', async () => {
  const { client, clock } = setup(
    (url, init, count) =>
      count === 1
        ? jsonResponse({}, { status: 429, headers: { 'Retry-After': '999' } })
        : jsonResponse({ ok: true }),
    { maxRetryAfterMs: 5000 }
  );
  await client.get('https://dev.to/api/articles');
  assert.deepEqual(clock.waits, [5000]);
});
