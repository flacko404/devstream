import { THEME_SETTING_KEY } from '../theme.js';

export { THEME_SETTING_KEY };

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error || new Error('IndexedDB request failed'));
  });
}

function transactionDone(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onerror = () =>
      reject(transaction.error || new Error('IndexedDB transaction failed'));
    transaction.onabort = () =>
      reject(transaction.error || new Error('IndexedDB transaction aborted'));
  });
}

/**
 * Key/value wrapper around the IndexedDB `settings` store. Preferences are
 * stored as `{ key, value }` records; the theme uses the key `theme`.
 */
export function createSettingsStore(db) {
  if (!db || typeof db.transaction !== 'function') {
    throw new Error('createSettingsStore requires an IndexedDB database');
  }

  async function get(key) {
    const tx = db.transaction(['settings'], 'readonly');
    const done = transactionDone(tx);
    const request = tx.objectStore('settings').get(key);
    const record = await requestToPromise(request);
    await done;
    return record && Object.prototype.hasOwnProperty.call(record, 'value')
      ? record.value
      : null;
  }

  async function set(key, value) {
    const tx = db.transaction(['settings'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('settings').put({ key, value });
    await done;
    return true;
  }

  async function remove(key) {
    const tx = db.transaction(['settings'], 'readwrite');
    const done = transactionDone(tx);
    tx.objectStore('settings').delete(key);
    await done;
    return true;
  }

  return { get, set, remove };
}
