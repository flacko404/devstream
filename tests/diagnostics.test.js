import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DIAGNOSTIC_API_URL,
  DIAGNOSTIC_REDIRECT_URL,
  FALLBACK_DIAGNOSTIC_IMAGE_URL,
  runDiagnostics,
} from '../www/js/services/diagnostics.js';

const IMAGE_URL = 'https://media2.dev.to/diagnostic-image.webp';
const REDIRECT_TARGET = 'https://developers.forem.com/api';
const IMAGE_BYTES = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);

function base64WithLineBreaks(bytes) {
  return Buffer.from(bytes).toString('base64').replace(/(.{4})/g, '$1\n');
}

function makeFetch({
  apiHandler,
  imageHandler,
  redirectHandler,
} = {}) {
  const calls = [];
  async function fetchFn(url, init = {}) {
    calls.push({ url, init });
    if (url === DIAGNOSTIC_API_URL) {
      if (apiHandler) return apiHandler(url, init);
      return new Response(
        JSON.stringify([{ id: 1, cover_image: IMAGE_URL, social_image: IMAGE_URL }]),
        {
          status: 200,
          headers: {
            'content-type': 'application/json; charset=utf-8',
            'access-control-allow-origin': '*',
          },
        }
      );
    }
    if (url === IMAGE_URL || url === FALLBACK_DIAGNOSTIC_IMAGE_URL) {
      if (imageHandler) return imageHandler(url, init);
      return new Response(IMAGE_BYTES, {
        status: 200,
        headers: {
          'content-type': 'image/webp',
          'access-control-allow-origin': '*',
        },
      });
    }
    if (url === DIAGNOSTIC_REDIRECT_URL) {
      if (redirectHandler) return redirectHandler(url, init);
      if (init.redirect === 'manual') {
        return new Response(null, {
          status: 301,
          headers: {
            location: REDIRECT_TARGET,
            'access-control-allow-origin': '*',
          },
        });
      }
      throw new TypeError('Failed to fetch');
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  }
  return { fetchFn, calls };
}

function makeCapacitorHttp({ imageHandler, redirectHandler } = {}) {
  const calls = [];
  return {
    calls,
    async get(options) {
      calls.push(options);
      if (options.url === IMAGE_URL || options.url === FALLBACK_DIAGNOSTIC_IMAGE_URL) {
        if (imageHandler) return imageHandler(options);
        return {
          status: 200,
          headers: {
            'Content-Type': 'image/webp',
            'Access-Control-Allow-Origin': '*',
          },
          data: base64WithLineBreaks(IMAGE_BYTES),
          url: options.url,
        };
      }
      if (options.url === DIAGNOSTIC_REDIRECT_URL) {
        if (redirectHandler) return redirectHandler(options);
        return {
          status: 301,
          headers: { Location: REDIRECT_TARGET },
          data: '',
          url: options.url,
        };
      }
      throw new Error(`Unexpected CapacitorHttp URL: ${options.url}`);
    },
  };
}

test('diagnostics probe API, fetch image blob, CapacitorHttp blob, redirects and offline guard', async () => {
  const fetchMock = makeFetch();
  const capacitorHttp = makeCapacitorHttp();

  const result = await runDiagnostics({
    fetchFn: fetchMock.fetchFn,
    capacitorHttp,
    isOnline: () => true,
    now: () => 1_700_000_000_000,
  });

  assert.equal(result.online, true);
  assert.equal(result.generatedAt, '2023-11-14T22:13:20.000Z');

  assert.equal(result.api.ok, true);
  assert.equal(result.api.status, 200);
  assert.equal(result.api.itemCount, 1);
  assert.equal(result.api.contentType, 'application/json; charset=utf-8');
  assert.equal(result.api.corsAllowOrigin, '*');
  assert.deepEqual(result.api.firstArticle, { id: 1, rawImageHosts: ['media2.dev.to'] });

  assert.equal(result.image.url, IMAGE_URL);
  assert.equal(result.image.source, 'api');
  assert.equal(result.image.fetch.ok, true);
  assert.equal(result.image.fetch.status, 200);
  assert.equal(result.image.fetch.blob.isBlob, true);
  assert.equal(result.image.fetch.blob.type, 'image/webp');
  assert.equal(result.image.fetch.blob.bytes, IMAGE_BYTES.length);
  assert.equal(result.image.fetch.blob.imageContentType, true);
  assert.equal(result.image.fetch.blob.withinLimit, true);

  assert.equal(result.image.capacitorHttp.available, true);
  assert.equal(result.image.capacitorHttp.ok, true);
  assert.equal(result.image.capacitorHttp.status, 200);
  assert.equal(result.image.capacitorHttp.contentType, 'image/webp');
  assert.equal(result.image.capacitorHttp.blob.isBlob, true);
  assert.equal(result.image.capacitorHttp.blob.bytes, IMAGE_BYTES.length);
  assert.equal(result.image.capacitorHttp.blob.imageContentType, true);
  assert.equal(result.image.capacitorHttp.blob.withinLimit, true);

  assert.equal(result.redirects.fetchManual.mode, 'manual');
  assert.equal(result.redirects.fetchManual.completed, true);
  assert.equal(result.redirects.fetchManual.status, 301);
  assert.equal(result.redirects.fetchManual.location, REDIRECT_TARGET);

  assert.equal(result.redirects.fetchFollow.mode, 'follow');
  assert.equal(result.redirects.fetchFollow.completed, false);
  assert.match(result.redirects.fetchFollow.error.message, /Failed to fetch/);

  assert.equal(result.redirects.capacitorHttpNoRedirect.available, true);
  assert.equal(result.redirects.capacitorHttpNoRedirect.status, 301);
  assert.equal(result.redirects.capacitorHttpNoRedirect.location, REDIRECT_TARGET);
  assert.equal(result.redirects.capacitorHttpNoRedirect.locationHost, 'developers.forem.com');
  assert.equal(result.redirects.capacitorHttpNoRedirect.redirectBlocked, true);

  assert.equal(result.offline.navigatorOnline, true);
  assert.equal(result.offline.clientGuard.blocked, true);
  assert.equal(result.offline.clientGuard.requestsSent, 0);
  assert.equal(result.offline.clientGuard.kind, 'offline');

  // Request headers and safety options are sent as expected.
  const apiCall = fetchMock.calls.find((call) => call.url === DIAGNOSTIC_API_URL);
  assert.equal(apiCall.init.headers.Accept, 'application/vnd.forem.api-v1+json');
  const imageCall = fetchMock.calls.find((call) => call.url === IMAGE_URL);
  assert.equal(imageCall.init.headers.Accept, 'image/*');

  const redirectCapCall = capacitorHttp.calls.find((call) => call.url === DIAGNOSTIC_REDIRECT_URL);
  assert.equal(redirectCapCall.disableRedirects, true);
  const imageCapCall = capacitorHttp.calls.find((call) => call.url === IMAGE_URL);
  assert.equal(imageCapCall.responseType, 'blob');

  // No probe ever requests the cross-host redirect target directly.
  assert.equal(
    fetchMock.calls.some((call) => call.url.includes('developers.forem.com')),
    false
  );
  assert.equal(
    capacitorHttp.calls.some((call) => call.url.includes('developers.forem.com')),
    false
  );

  // The result can be serialised for the copyable text area.
  assert.doesNotThrow(() => JSON.stringify(result, null, 2));
});

test('diagnostics reject unapproved API image hosts and use the approved fallback', async () => {
  const fetchMock = makeFetch({
    apiHandler: () =>
      new Response(
        JSON.stringify([
          {
            id: 7,
            cover_image: 'https://evil.example/cover.png',
            social_image: 'http://media2.dev.to/insecure.png',
          },
        ]),
        { status: 200, headers: { 'content-type': 'application/json' } }
      ),
  });
  const capacitorHttp = makeCapacitorHttp();

  const result = await runDiagnostics({
    fetchFn: fetchMock.fetchFn,
    capacitorHttp,
    isOnline: () => true,
  });

  assert.equal(result.image.url, FALLBACK_DIAGNOSTIC_IMAGE_URL);
  assert.match(result.image.source, /fallback/);
  assert.equal(result.image.rawHost, 'evil.example');
  assert.equal(result.image.fetch.ok, true);
  assert.equal(result.image.capacitorHttp.ok, true);
  assert.equal(
    fetchMock.calls.some((call) => call.url.includes('evil.example')),
    false
  );
  assert.equal(
    fetchMock.calls.some((call) => call.url === 'http://media2.dev.to/insecure.png'),
    false
  );
});

test('diagnostics complete with errors when offline', async () => {
  const fetchCalls = [];
  const fetchFn = async (url) => {
    fetchCalls.push(url);
    throw new TypeError('Failed to fetch');
  };
  const capacitorHttp = {
    calls: [],
    async get(options) {
      this.calls.push(options.url);
      throw new Error('Network is unreachable');
    },
  };

  const result = await runDiagnostics({
    fetchFn,
    capacitorHttp,
    isOnline: () => false,
  });

  assert.equal(result.online, false);
  assert.equal(result.offline.navigatorOnline, false);
  assert.match(result.offline.hint, /offline/i);

  assert.equal(result.api.ok, false);
  assert.equal(result.api.error.message, 'Failed to fetch');
  assert.equal(result.image.url, FALLBACK_DIAGNOSTIC_IMAGE_URL);
  assert.equal(result.image.fetch.ok, false);
  assert.equal(result.image.capacitorHttp.available, true);
  assert.equal(result.image.capacitorHttp.ok, false);
  assert.match(result.image.capacitorHttp.error.message, /unreachable/);
  assert.equal(result.redirects.fetchManual.completed, false);
  assert.equal(result.redirects.fetchFollow.completed, false);
  assert.equal(result.redirects.capacitorHttpNoRedirect.available, true);
  assert.match(result.redirects.capacitorHttpNoRedirect.error.message, /unreachable/);

  assert.equal(result.offline.clientGuard.blocked, true);
  assert.equal(result.offline.clientGuard.requestsSent, 0);
  assert.ok(fetchCalls.length > 0);
});

test('diagnostics report when CapacitorHttp is unavailable', async () => {
  const fetchMock = makeFetch();
  const result = await runDiagnostics({
    fetchFn: fetchMock.fetchFn,
    capacitorHttp: null,
    isOnline: () => true,
  });

  assert.equal(result.image.capacitorHttp.available, false);
  assert.equal(result.image.capacitorHttp.ok, false);
  assert.match(result.image.capacitorHttp.error.message, /not available/);
  assert.equal(result.redirects.capacitorHttpNoRedirect.available, false);
  assert.equal(result.image.fetch.ok, true);
});

test('diagnostics report non-2xx and oversized image results without throwing', async () => {
  const oversized = new Uint8Array(2 * 1024 * 1024 + 1);
  const fetchMock = makeFetch({
    imageHandler: () =>
      new Response(oversized, {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
  });
  const capacitorHttp = makeCapacitorHttp({
    imageHandler: () => ({
      status: 404,
      headers: { 'Content-Type': 'application/json' },
      data: '{}',
      url: IMAGE_URL,
    }),
  });

  const result = await runDiagnostics({
    fetchFn: fetchMock.fetchFn,
    capacitorHttp,
    isOnline: () => true,
  });

  assert.equal(result.image.fetch.ok, true);
  assert.equal(result.image.fetch.blob.bytes, oversized.length);
  assert.equal(result.image.fetch.blob.withinLimit, false);
  assert.equal(result.image.capacitorHttp.ok, false);
  assert.equal(result.image.capacitorHttp.status, 404);
  assert.equal(result.api.ok, true);
});
