const ERROR_MESSAGES = {
  'rate-limit': 'DEV.to is rate limiting requests. Please wait a moment and try again.',
  server: 'DEV.to is having trouble right now. Try again in a moment.',
  network: 'Couldn’t reach DEV.to. Check your connection and try again.',
  client: 'DEV.to couldn’t complete that request.',
  'invalid-response': 'DEV.to returned an unexpected response.',
  offline: 'You’re offline. Connect to the internet to load articles.',
  unknown: 'Something went wrong while loading from DEV.to.',
};

/**
 * Turns a controller failure/offline state into a friendly banner.
 * Returns null when there is nothing to show.
 */
export function describeStatus({ offline = false, error = null, itemCount = 0, local = false } = {}) {
  if (offline) {
    if (local) {
      return {
        tone: 'offline',
        canRetry: false,
        text:
          itemCount > 0
            ? 'You’re offline. Showing results from locally cached articles.'
            : 'You’re offline. No locally cached articles match this search.',
      };
    }
    return {
      tone: 'offline',
      canRetry: false,
      text:
        itemCount > 0
          ? 'You’re offline. Showing cached articles.'
          : 'You’re offline. Connect to the internet to load articles.',
    };
  }

  if (!error) {
    return null;
  }

  const kind = typeof error.kind === 'string' ? error.kind : 'unknown';
  return {
    tone: 'error',
    canRetry: true,
    text: ERROR_MESSAGES[kind] || ERROR_MESSAGES.unknown,
  };
}
