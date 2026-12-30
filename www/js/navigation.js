export const SCREENS = ['home', 'explore', 'search', 'bookmarks', 'settings'];
export const HOME_SCREEN = 'home';

/**
 * In-memory screen navigator with a back stack.
 * navigate() pushes the current screen onto history; back() pops it.
 */
export function createNavigator({ screens = SCREENS, home = HOME_SCREEN, initial = home } = {}) {
  if (!screens.includes(home)) {
    throw new Error(`Home screen "${home}" is not in the screen list`);
  }
  if (!screens.includes(initial)) {
    throw new Error(`Initial screen "${initial}" is not in the screen list`);
  }

  let current = initial;
  let history = [];
  const listeners = new Set();

  function snapshot() {
    return {
      screen: current,
      history: [...history],
      canGoBack: history.length > 0,
      canGoHome: current !== home,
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
      return current;
    },
    getHistory() {
      return [...history];
    },
    getState: snapshot,
    canGoBack() {
      return history.length > 0;
    },
    canGoHome() {
      return current !== home;
    },
    navigate(screen) {
      if (!screens.includes(screen)) {
        return false;
      }
      if (screen === current) {
        return false;
      }
      history.push(current);
      current = screen;
      notify();
      return true;
    },
    back() {
      if (history.length === 0) {
        return null;
      }
      current = history.pop();
      notify();
      return current;
    },
    goHome() {
      if (current === home && history.length === 0) {
        return false;
      }
      current = home;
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
