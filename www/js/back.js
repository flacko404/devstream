export const BACK_ACTIONS = {
  CLOSE_OVERLAY: 'close-overlay',
  GO_BACK: 'go-back',
  GO_HOME: 'go-home',
  MINIMIZE: 'minimize',
};

/**
 * Decides what an Android back press should do, in priority order:
 *   1. close an open dialog/overlay
 *   2. go to the previous screen
 *   3. return to Home
 *   4. minimize the app
 */
export function resolveBack({ overlays, navigator }) {
  if (overlays.hasOpen()) {
    return { action: BACK_ACTIONS.CLOSE_OVERLAY, overlay: overlays.top() };
  }
  if (navigator.canGoBack()) {
    const history = navigator.getHistory();
    return { action: BACK_ACTIONS.GO_BACK, screen: history[history.length - 1].screen };
  }
  if (navigator.canGoHome()) {
    return { action: BACK_ACTIONS.GO_HOME, screen: navigator.getHome() };
  }
  return { action: BACK_ACTIONS.MINIMIZE };
}

/**
 * Performs the next back action and returns which one was taken.
 */
export function handleBack({ overlays, navigator, minimize }) {
  const decision = resolveBack({ overlays, navigator });

  switch (decision.action) {
    case BACK_ACTIONS.CLOSE_OVERLAY:
      overlays.closeTop();
      break;
    case BACK_ACTIONS.GO_BACK:
      navigator.back();
      break;
    case BACK_ACTIONS.GO_HOME:
      navigator.goHome();
      break;
    case BACK_ACTIONS.MINIMIZE:
      if (typeof minimize === 'function') {
        minimize();
      }
      break;
    default:
      break;
  }

  return decision.action;
}
