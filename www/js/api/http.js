export const DEFAULT_MIN_INTERVAL_MS = 500;
export const DEFAULT_MAX_RETRIES = 3;
export const DEFAULT_BASE_DELAY_MS = 1000;
export const DEFAULT_MAX_DELAY_MS = 30000;
export const DEFAULT_MAX_RETRY_AFTER_MS = 60000;

/**
 * Error raised for any failed API request. `kind` is one of:
 * 'offline' | 'network' | 'rate-limit' | 'server' | 'client' | 'invalid-response' | 'unknown'.
 */
export class ApiError extends Error {
  constructor(message, { kind = 'unknown', status = null, retryAfterMs = null, cause } = {}) {
    super(message);
    this.name = 'ApiError';
    this.kind = kind;
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    if (cause !== undefined) {
      this.cause = cause;
    }
  }
}

/**
 * Parse a Retry-After header value (delta seconds or HTTP date) into milliseconds.
 * Returns null when the value is missing or unreadable.
 */
export function parseRetryAfter(value, nowMs = Date.now()) {
  if (value === null || value === undefined) {
    return null;
  }
  const raw = String(value).trim();
  if (raw === '') {
    return null;
  }
  if (/^\d+$/.test(raw)) {
    return Number(raw) * 1000;
  }
  const dateMs = Date.parse(raw);
  if (Number.isNaN(dateMs)) {
    return null;
  }
  return Math.max(0, dateMs - nowMs);
}

/** Exponential backoff delay for retry number `attempt` (0-based): base, 2*base, 4*base, ... capped. */
export function backoffDelay(attempt, { baseMs = DEFAULT_BASE_DELAY_MS, maxMs = DEFAULT_MAX_DELAY_MS } = {}) {
  const exponent = Math.max(0, attempt);
  return Math.min(maxMs, baseMs * 2 ** exponent);
}

function readHeader(response, name) {
  const headers = response && response.headers;
  if (!headers) {
    return null;
  }
  if (typeof headers.get === 'function') {
    return headers.get(name);
  }
  const wanted = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === wanted) {
      return headers[key];
    }
  }
  return null;
}

function defaultSleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Creates a rate-limited HTTP client for GET requests.
 *
 * - All calls share a serial queue with at least `minIntervalMs` between request starts.
 * - Network errors, 429 and 5xx responses are retried with exponential backoff (or
 *   Retry-After when the header is readable), at most `maxRetries` times.
 * - Requests are not attempted and retries stop while `isOnline()` reports offline.
 */
export function createHttpClient({
  fetchFn,
  minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  baseDelayMs = DEFAULT_BASE_DELAY_MS,
  maxDelayMs = DEFAULT_MAX_DELAY_MS,
  maxRetryAfterMs = DEFAULT_MAX_RETRY_AFTER_MS,
  isOnline = () => true,
  now = () => Date.now(),
  sleep,
} = {}) {
  const doFetch = fetchFn || ((url, init) => globalThis.fetch(url, init));
  const wait = sleep || defaultSleep;

  let tail = Promise.resolve();
  let lastRequestStart = null;

  function offlineError(cause) {
    return new ApiError('No internet connection', { kind: 'offline', cause });
  }

  async function waitForSlot() {
    if (lastRequestStart !== null) {
      const elapsed = now() - lastRequestStart;
      const remaining = minIntervalMs - elapsed;
      if (remaining > 0) {
        await wait(remaining);
      }
    }
    lastRequestStart = now();
  }

  async function parseBody(response) {
    try {
      if (typeof response.json === 'function') {
        return await response.json();
      }
      if (typeof response.text === 'function') {
        return JSON.parse(await response.text());
      }
      throw new Error('Response has no readable body');
    } catch (error) {
      throw new ApiError('DEV.to returned a response we could not read', {
        kind: 'invalid-response',
        status: Number.isInteger(response.status) ? response.status : null,
        cause: error,
      });
    }
  }

  async function execute(url, headers) {
    for (let attempt = 0; ; attempt += 1) {
      if (isOnline() === false) {
        throw offlineError();
      }

      await waitForSlot();

      let response;
      try {
        response = await doFetch(url, { method: 'GET', headers });
      } catch (error) {
        if (isOnline() === false) {
          throw offlineError(error);
        }
        if (attempt < maxRetries) {
          await wait(backoffDelay(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs }));
          continue;
        }
        throw new ApiError('Network request failed', { kind: 'network', cause: error });
      }

      if (response && response.ok) {
        return parseBody(response);
      }

      const status = response && Number.isInteger(response.status) ? response.status : 0;
      let kind = 'unknown';
      if (status === 429) {
        kind = 'rate-limit';
      } else if (status >= 500) {
        kind = 'server';
      } else if (status >= 400) {
        kind = 'client';
      }

      const retryAfterMs = parseRetryAfter(readHeader(response, 'retry-after'), now());
      const retryable = kind === 'rate-limit' || kind === 'server';

      if (retryable && attempt < maxRetries) {
        if (isOnline() === false) {
          throw offlineError();
        }
        // A WebView can only read Retry-After when the server exposes it through CORS.
        const delay = retryAfterMs !== null
          ? Math.min(retryAfterMs, maxRetryAfterMs)
          : backoffDelay(attempt, { baseMs: baseDelayMs, maxMs: maxDelayMs });
        await wait(delay);
        continue;
      }

      throw new ApiError(`Request failed with status ${status}`, { kind, status, retryAfterMs });
    }
  }

  function enqueue(task) {
    const run = tail.then(task);
    tail = run.then(
      () => undefined,
      () => undefined
    );
    return run;
  }

  return {
    get(url, { headers = {} } = {}) {
      return enqueue(() => execute(url, { ...headers }));
    },
  };
}
