/**
 * Tracks open dialogs/overlays as a LIFO stack so the Android back button
 * can close the most recently opened one first.
 */
export function createOverlayManager() {
  let stack = [];
  const listeners = new Set();

  function snapshot() {
    return {
      open: [...stack],
      hasOpen: stack.length > 0,
      top: stack.length > 0 ? stack[stack.length - 1] : null,
    };
  }

  function notify() {
    const state = snapshot();
    for (const listener of [...listeners]) {
      listener(state);
    }
  }

  const api = {
    getOpen() {
      return [...stack];
    },
    hasOpen() {
      return stack.length > 0;
    },
    top() {
      return stack.length > 0 ? stack[stack.length - 1] : null;
    },
    isOpen(id) {
      return stack.includes(id);
    },
    open(id) {
      if (typeof id !== 'string' || id.length === 0) {
        return false;
      }
      if (stack.includes(id)) {
        return false;
      }
      stack.push(id);
      notify();
      return true;
    },
    closeTop() {
      if (stack.length === 0) {
        return null;
      }
      const closed = stack.pop();
      notify();
      return closed;
    },
    close(id) {
      if (!stack.includes(id)) {
        return false;
      }
      stack = stack.filter((entry) => entry !== id);
      notify();
      return true;
    },
    subscribe(listener) {
      listeners.add(listener);
      listener(snapshot());
      return () => listeners.delete(listener);
    },
  };

  return api;
}
