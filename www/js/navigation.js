export const TAB_SCREENS = ['home', 'explore', 'search', 'bookmarks', 'settings'];
export const HOME_SCREEN = 'home';
export const TOPIC_SCREEN = 'topic';
export const SCREENS = [...TAB_SCREENS, TOPIC_SCREEN];

function cloneParams(params) {
  if (!params || typeof params !== 'object') {
    return {};
  }
  return { ...params };
}

function sameParams(a, b) {
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) {
    return false;
  }
  return aKeys.every((key) => Object.prototype.hasOwnProperty.call(b, key) && a[key] === b[key]);
}

/**
 * In-memory screen navigator with a back stack.
 * Each route is { screen, params }. navigate() pushes the current route onto
 * history; back() pops it. The Home tab is the root of the stack.
 */
export function createNavigator({
  screens = SCREENS,
  home = HOME_SCREEN,
  initial = home,
  initialParams = {},
} = {}) {
  if (!screens.includes(home)) {
    throw new Error(`Home screen "${home}" is not in the screen list`);
  }
  if (!screens.includes(initial)) {
    throw new Error(`Initial screen "${initial}" is not in the screen list`);
  }

  let current = { screen: initial, params: cloneParams(initialParams) };
  let history = [];
  const listeners = new Set();

  function cloneRoute(route) {
    return { screen: route.screen, params: cloneParams(route.params) };
  }

  function snapshot() {
    return {
      screen: current.screen,
      params: cloneParams(current.params),
      route: cloneRoute(current),
      history: history.map(cloneRoute),
      canGoBack: history.length > 0,
      canGoHome: current.screen !== home,
    };
  }

  function notify() {
    const state = snapshot();
    for (const listener of [...listeners]) {
      listener(state);
    }
  }

  return {
    getHome() {
      return home;
    },
    getScreen() {
      return current.screen;
    },
    getParams() {
      return cloneParams(current.params);
    },
    getRoute() {
      return cloneRoute(current);
    },
    getHistory() {
      return history.map(cloneRoute);
    },
    getState: snapshot,
    canGoBack() {
      return history.length > 0;
    },
    canGoHome() {
      return current.screen !== home;
    },
    navigate(screen, params = {}) {
      if (!screens.includes(screen)) {
        return false;
      }
      const nextParams = cloneParams(params);
      if (screen === current.screen && sameParams(current.params, nextParams)) {
        return false;
      }
      history.push(cloneRoute(current));
      current = { screen, params: nextParams };
      notify();
      return true;
    },
    back() {
      if (history.length === 0) {
        return null;
      }
      current = history.pop();
      notify();
      return current.screen;
    },
    goHome() {
      if (current.screen === home && history.length === 0) {
        return false;
      }
      current = { screen: home, params: {} };
      history = [];
      notify();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
  };
}
