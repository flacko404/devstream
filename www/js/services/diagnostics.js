import { API_BASE_URL, FOREM_API_ACCEPT, POPULAR_TOP_DAYS } from '../api/constants.js';
import { createHttpClient } from '../api/http.js';
import { safeImageUrl } from '../data/article.js';

export const DIAGNOSTIC_API_URL = `${API_BASE_URL}/articles?top=${POPULAR_TOP_DAYS}&per_page=1`;
export const DIAGNOSTIC_REDIRECT_URL = `${API_BASE_URL}`;
export const FALLBACK_DIAGNOSTIC_IMAGE_URL =
  'https://media2.dev.to/dynamic/image/width=640,height=640,fit=cover,gravity=auto,format=auto/https%3A%2F%2Fdev-to-uploads.s3.us-east-2.amazonaws.com%2Fuploads%2Fuser%2F2%2Fprofile_image.jpeg';
export const MAX_DIAGNOSTIC_IMAGE_BYTES = 2 * 1024 * 1024;

function readHeader(headers, name) {
  if (!headers) {
    return null;
  }
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const wanted = String(name).toLowerCase();
  for (const key of Object.keys(headers)) {
    if (String(key).toLowerCase() === wanted) {
      const value = headers[key];
      return value === undefined || value === null ? null : String(value);
    }
  }
  return null;
}

function errorDetails(error) {
  const info = {
    name: error && error.name ? String(error.name) : 'Error',
    message: error && error.message ? String(error.message) : String(error),
  };
  if (error && typeof error.kind === 'string') {
    info.kind = error.kind;
  }
  if (error && Number.isInteger(error.status)) {
    info.status = error.status;
  }
  return info;
}

function withTimeout(promise, timeoutMs, label, controller) {
  let timer;
  const timeout = new Promise((resolve, reject) => {
    timer = setTimeout(() => {
      if (controller && typeof controller.abort === 'function') {
        try {
          controller.abort();
        } catch (error) {
          // Ignore abort failures.
        }
      }
      reject(new Error(`${label} timed out after ${timeoutMs} ms`));
    }, timeoutMs);
  });
  return Promise.race([Promise.resolve(promise), timeout]).finally(() => clearTimeout(timer));
}

function fetchWithTimeout(fetchFn, url, init, timeoutMs, label) {
  const controller =
    typeof AbortController === 'function' ? new AbortController() : null;
  const options = controller ? { ...init, signal: controller.signal } : init;
  return withTimeout(fetchFn(url, options), timeoutMs, label, controller);
}

function summarizeArticle(article) {
  if (!article || typeof article !== 'object') {
    return null;
  }
  const rawCover = typeof article.cover_image === 'string' ? article.cover_image : '';
  const rawSocial = typeof article.social_image === 'string' ? article.social_image : '';
  const rawAvatar =
    article.user && typeof article.user.profile_image === 'string'
      ? article.user.profile_image
      : '';
  const hostOf = (value) => {
    try {
      return value ? new URL(value).hostname : null;
    } catch (error) {
      return null;
    }
  };
  return {
    id: Number.isInteger(Number(article.id)) ? Number(article.id) : null,
    rawImageHosts: [...new Set([hostOf(rawCover), hostOf(rawSocial), hostOf(rawAvatar)].filter(Boolean))],
  };
}

function selectImageUrl(article, fallbackUrl) {
  const candidates = [];
  if (article && typeof article === 'object') {
    candidates.push(article.cover_image, article.social_image);
    if (article.user && typeof article.user === 'object') {
      candidates.push(article.user.profile_image);
    }
  }

  for (const candidate of candidates) {
    const safe = safeImageUrl(candidate);
    if (safe) {
      return { url: safe, source: 'api' };
    }
  }

  const raw = candidates.find((value) => typeof value === 'string' && value.trim() !== '');
  let rawHost = null;
  if (raw) {
    try {
      rawHost = new URL(raw).hostname;
    } catch (error) {
      rawHost = 'invalid-url';
    }
  }
  return {
    url: safeImageUrl(fallbackUrl) || FALLBACK_DIAGNOSTIC_IMAGE_URL,
    source: raw ? 'fallback (API image rejected by allowlist)' : 'fallback',
    rawHost,
  };
}

function decodeBase64ToBytes(value) {
  const clean = String(value || '')
    .replace(/^data:[^,]*,/, '')
    .replace(/\s+/g, '');
  if (!clean) {
    return new Uint8Array(0);
  }
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function blobFromCapacitorData(data, contentType) {
  const type = contentType || 'application/octet-stream';
  if (typeof Blob !== 'undefined' && data instanceof Blob) {
    return { blob: data, bytes: data.size };
  }
  if (typeof data === 'string') {
    const bytes = decodeBase64ToBytes(data);
    return {
      blob: new Blob([bytes], { type }),
      bytes: bytes.length,
    };
  }
  if (typeof ArrayBuffer !== 'undefined' && data instanceof ArrayBuffer) {
    const view = new Uint8Array(data);
    return { blob: new Blob([view], { type }), bytes: view.byteLength };
  }
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView(data)) {
    const view = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    return { blob: new Blob([view], { type }), bytes: view.byteLength };
  }
  throw new Error('CapacitorHttp returned an unexpected data type');
}

async function probeApi({ fetchFn, apiUrl, timeoutMs, now }) {
  const started = now();
  try {
    const response = await fetchWithTimeout(
      fetchFn,
      apiUrl,
      { method: 'GET', headers: { Accept: FOREM_API_ACCEPT } },
      timeoutMs,
      'API request'
    );
    const durationMs = now() - started;
    const output = {
      ok: Boolean(response && response.ok),
      status: Number.isInteger(response && response.status) ? response.status : 0,
      contentType: readHeader(response && response.headers, 'content-type'),
      corsAllowOrigin: readHeader(response && response.headers, 'access-control-allow-origin'),
      durationMs,
    };
    let firstArticle = null;
    if (response && response.ok) {
      try {
        const body = await response.json();
        if (Array.isArray(body)) {
          output.itemCount = body.length;
          firstArticle = body[0] || null;
          output.firstArticle = summarizeArticle(firstArticle);
        } else {
          output.itemCount = null;
          output.bodyType = typeof body;
        }
      } catch (error) {
        output.bodyError = errorDetails(error);
      }
    }
    return { output, firstArticle };
  } catch (error) {
    return {
      output: { ok: false, durationMs: now() - started, error: errorDetails(error) },
      firstArticle: null,
    };
  }
}

async function probeFetchImage({ fetchFn, url, timeoutMs, now }) {
  const started = now();
  try {
    const response = await fetchWithTimeout(
      fetchFn,
      url,
      { method: 'GET', headers: { Accept: 'image/*' } },
      timeoutMs,
      'fetch image download'
    );
    const durationMs = now() - started;
    const contentType = readHeader(response && response.headers, 'content-type');
    const output = {
      ok: Boolean(response && response.ok),
      status: Number.isInteger(response && response.status) ? response.status : 0,
      contentType,
      corsAllowOrigin: readHeader(response && response.headers, 'access-control-allow-origin'),
      durationMs,
    };
    if (!response || !response.ok) {
      return output;
    }
    const blob = await response.blob();
    const blobType = blob && typeof blob.type === 'string' ? blob.type : '';
    const bytes = blob && typeof blob.size === 'number' ? blob.size : 0;
    output.blob = {
      isBlob: Boolean(blob && typeof blob.size === 'number' && typeof blob.slice === 'function'),
      type: blobType,
      bytes,
      imageContentType: /^image\//i.test(blobType || contentType || ''),
      withinLimit: bytes > 0 && bytes <= MAX_DIAGNOSTIC_IMAGE_BYTES,
    };
    return output;
  } catch (error) {
    return { ok: false, durationMs: now() - started, error: errorDetails(error) };
  }
}

async function probeCapacitorHttpImage({ capacitorHttp, url, timeoutMs, now }) {
  if (!capacitorHttp || typeof capacitorHttp.get !== 'function') {
    return {
      available: false,
      ok: false,
      error: { name: 'Unavailable', message: 'CapacitorHttp plugin is not available' },
    };
  }
  const started = now();
  try {
    const response = await withTimeout(
      capacitorHttp.get({
        url,
        headers: { Accept: 'image/*' },
        responseType: 'blob',
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      }),
      timeoutMs,
      'CapacitorHttp image download'
    );
    const durationMs = now() - started;
    const status = Number.isInteger(response && response.status) ? response.status : 0;
    const contentType = readHeader(response && response.headers, 'content-type');
    const corsAllowOrigin = readHeader(response && response.headers, 'access-control-allow-origin');
    const output = {
      available: true,
      ok: status >= 200 && status < 300,
      status,
      contentType,
      corsAllowOrigin,
      responseUrl: response && typeof response.url === 'string' ? response.url : null,
      durationMs,
    };
    if (!output.ok) {
      return output;
    }
    const decoded = blobFromCapacitorData(response && response.data, contentType);
    const blobType = decoded.blob && typeof decoded.blob.type === 'string' ? decoded.blob.type : '';
    output.blob = {
      isBlob: Boolean(
        decoded.blob &&
          typeof decoded.blob.size === 'number' &&
          typeof decoded.blob.slice === 'function'
      ),
      type: blobType,
      bytes: decoded.bytes,
      imageContentType: /^image\//i.test(blobType || contentType || ''),
      withinLimit: decoded.bytes > 0 && decoded.bytes <= MAX_DIAGNOSTIC_IMAGE_BYTES,
    };
    return output;
  } catch (error) {
    return { available: true, ok: false, durationMs: now() - started, error: errorDetails(error) };
  }
}

async function probeFetchRedirect({ fetchFn, url, timeoutMs, now, redirectMode }) {
  const started = now();
  try {
    const response = await fetchWithTimeout(
      fetchFn,
      url,
      { method: 'GET', redirect: redirectMode, headers: { Accept: FOREM_API_ACCEPT } },
      timeoutMs,
      `fetch redirect (${redirectMode})`
    );
    return {
      mode: redirectMode,
      completed: true,
      status: Number.isInteger(response && response.status) ? response.status : 0,
      type: response && typeof response.type === 'string' ? response.type : '',
      location: readHeader(response && response.headers, 'location'),
      redirected: Boolean(response && response.redirected),
      finalUrl: response && typeof response.url === 'string' ? response.url : null,
      durationMs: now() - started,
    };
  } catch (error) {
    return {
      mode: redirectMode,
      completed: false,
      durationMs: now() - started,
      error: errorDetails(error),
    };
  }
}

async function probeCapacitorHttpRedirect({ capacitorHttp, url, timeoutMs, now }) {
  if (!capacitorHttp || typeof capacitorHttp.get !== 'function') {
    return {
      available: false,
      error: { name: 'Unavailable', message: 'CapacitorHttp plugin is not available' },
    };
  }
  const started = now();
  try {
    const response = await withTimeout(
      capacitorHttp.get({
        url,
        headers: { Accept: FOREM_API_ACCEPT },
        disableRedirects: true,
        connectTimeout: timeoutMs,
        readTimeout: timeoutMs,
      }),
      timeoutMs,
      'CapacitorHttp redirect check'
    );
    const status = Number.isInteger(response && response.status) ? response.status : 0;
    return {
      available: true,
      ok: status >= 200 && status < 300,
      status,
      location: readHeader(response && response.headers, 'location'),
      locationHost: (() => {
        const location = readHeader(response && response.headers, 'location');
        try {
          return location ? new URL(location).hostname : null;
        } catch (error) {
          return 'invalid-url';
        }
      })(),
      responseUrl: response && typeof response.url === 'string' ? response.url : null,
      redirectBlocked: status >= 300 && status < 400,
      durationMs: now() - started,
    };
  } catch (error) {
    return { available: true, durationMs: now() - started, error: errorDetails(error) };
  }
}

async function probeOfflineGuard(apiUrl) {
  const calls = [];
  const client = createHttpClient({
    fetchFn: (url) => {
      calls.push(url);
      return Promise.reject(new Error('Network must not be called while offline'));
    },
    isOnline: () => false,
    minIntervalMs: 0,
    maxRetries: 0,
  });
  try {
    await client.get(apiUrl, { headers: { Accept: FOREM_API_ACCEPT } });
    return { blocked: false, requestsSent: calls.length, kind: null };
  } catch (error) {
    return {
      blocked: Boolean(error && error.kind === 'offline'),
      requestsSent: calls.length,
      kind: error && typeof error.kind === 'string' ? error.kind : 'unknown',
      message: error && error.message ? String(error.message) : String(error),
    };
  }
}

/**
 * Temporary Phase 2 diagnostics: probes API access, WebView `fetch` image
 * download, `CapacitorHttp` image download, redirect handling and offline
 * behaviour. Returns a plain object that the Settings screen serialises as
 * copyable text.
 */
export async function runDiagnostics({
  fetchFn = (...args) => globalThis.fetch(...args),
  capacitorHttp = null,
  isOnline = () => true,
  now = () => Date.now(),
  timeoutMs = 15000,
  apiUrl = DIAGNOSTIC_API_URL,
  redirectUrl = DIAGNOSTIC_REDIRECT_URL,
  fallbackImageUrl = FALLBACK_DIAGNOSTIC_IMAGE_URL,
} = {}) {
  const started = now();
  const online = Boolean(isOnline());

  const apiProbe = await probeApi({ fetchFn, apiUrl, timeoutMs, now });
  const imageSelection = selectImageUrl(apiProbe.firstArticle, fallbackImageUrl);

  const imageFetch = await probeFetchImage({
    fetchFn,
    url: imageSelection.url,
    timeoutMs,
    now,
  });
  const capacitorHttpImage = await probeCapacitorHttpImage({
    capacitorHttp,
    url: imageSelection.url,
    timeoutMs,
    now,
  });

  const fetchRedirectManual = await probeFetchRedirect({
    fetchFn,
    url: redirectUrl,
    timeoutMs,
    now,
    redirectMode: 'manual',
  });
  const fetchRedirectFollow = await probeFetchRedirect({
    fetchFn,
    url: redirectUrl,
    timeoutMs,
    now,
    redirectMode: 'follow',
  });
  const capacitorHttpRedirect = await probeCapacitorHttpRedirect({
    capacitorHttp,
    url: redirectUrl,
    timeoutMs,
    now,
  });

  const offlineGuard = await probeOfflineGuard(apiUrl);

  return {
    generatedAt: new Date(started).toISOString(),
    online,
    api: apiProbe.output,
    image: {
      url: imageSelection.url,
      source: imageSelection.source,
      rawHost: imageSelection.rawHost || null,
      fetch: imageFetch,
      capacitorHttp: capacitorHttpImage,
    },
    redirects: {
      url: redirectUrl,
      fetchManual: fetchRedirectManual,
      fetchFollow: fetchRedirectFollow,
      capacitorHttpNoRedirect: capacitorHttpRedirect,
    },
    offline: {
      navigatorOnline: online,
      clientGuard: offlineGuard,
      hint: online
        ? 'Turn on airplane mode and run diagnostics again to observe real offline failures.'
        : 'Device reports offline; network probes above show the actual failures.',
    },
    totalMs: now() - started,
  };
}
