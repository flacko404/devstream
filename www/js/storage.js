/**
 * Small wrapper around a synchronous key/value store (localStorage by default).
 * Falls back to in-memory storage when localStorage is unavailable or throws.
 */

export function createMemoryStorage() {
  const data = new Map();
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(String(key), String(value));
    },
    removeItem(key) {
      data.delete(key);
    },
  };
}

function resolveBackend(backend) {
  if (backend) {
    return backend;
  }
  try {
    const storage = window.localStorage;
    return storage || createMemoryStorage();
  } catch (error) {
    return createMemoryStorage();
  }
}

export function createStorage(backend) {
  const store = resolveBackend(backend);
  return {
    get(key) {
      try {
        return store.getItem(key);
      } catch (error) {
        return null;
      }
    },
    set(key, value) {
      try {
        store.setItem(key, value);
        return true;
      } catch (error) {
        return false;
      }
    },
    remove(key) {
      try {
        store.removeItem(key);
        return true;
      } catch (error) {
        return false;
      }
    },
  };
}
