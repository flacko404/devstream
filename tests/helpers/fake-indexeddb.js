// Minimal in-memory IndexedDB test double covering the API surface used by
// the app: open/upgrade/VersionError, object stores, put/get/getAll/count/delete,
// indexes with openCursor, and transaction completion/abort.

function clone(value) {
  return value === undefined ? undefined : structuredClone(value);
}

function compareKeys(a, b) {
  if (a === b) return 0;
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const as = String(a);
  const bs = String(b);
  return as < bs ? -1 : as > bs ? 1 : 0;
}

function makeRequest() {
  return { result: undefined, error: undefined, onsuccess: null, onerror: null };
}

function createStoreData(keyPath) {
  return { keyPath, records: new Map(), indexes: new Map() };
}

function collectIndexEntries(storeData, def) {
  const entries = [];
  for (const [primaryKey, value] of storeData.records) {
    const rawKey = value && value[def.keyPath];
    if (rawKey === undefined) continue;
    if (def.multiEntry && Array.isArray(rawKey)) {
      const seen = new Set();
      for (const key of rawKey) {
        if (key === undefined) continue;
        const id = `${typeof key}:${key}`;
        if (seen.has(id)) continue;
        seen.add(id);
        entries.push({ indexKey: key, primaryKey });
      }
    } else {
      entries.push({ indexKey: rawKey, primaryKey });
    }
  }
  entries.sort(
    (a, b) => compareKeys(a.indexKey, b.indexKey) || compareKeys(a.primaryKey, b.primaryKey)
  );
  return entries;
}

function createStoreHandle(storeData, tx) {
  function run(request, action) {
    if (!tx) {
      try {
        request.result = action();
        if (request.onsuccess) request.onsuccess({ target: request });
      } catch (error) {
        request.error = error;
        if (request.onerror) request.onerror({ target: request });
      }
      return request;
    }
    tx.enqueue(() => {
      try {
        request.result = action();
        if (request.onsuccess) request.onsuccess({ target: request });
      } catch (error) {
        request.error = error;
        tx.fail(error);
        if (request.onerror) request.onerror({ target: request });
      }
    });
    return request;
  }

  function put(value) {
    const request = makeRequest();
    const copy = clone(value);
    const key = copy ? copy[storeData.keyPath] : undefined;
    if (key === undefined) {
      throw new Error(`Missing keyPath "${storeData.keyPath}"`);
    }
    run(request, () => {
      storeData.records.set(key, copy);
      return key;
    });
    return request;
  }

  function get(key) {
    const request = makeRequest();
    run(request, () => clone(storeData.records.get(key)));
    return request;
  }

  function getAll() {
    const request = makeRequest();
    run(request, () => [...storeData.records.values()].map((value) => clone(value)));
    return request;
  }

  function count() {
    const request = makeRequest();
    run(request, () => storeData.records.size);
    return request;
  }

  function del(key) {
    const request = makeRequest();
    run(request, () => {
      storeData.records.delete(key);
      return undefined;
    });
    return request;
  }

  function createIndex(name, keyPath, options = {}) {
    if (storeData.indexes.has(name)) {
      throw new Error(`Index "${name}" already exists`);
    }
    const def = { name, keyPath, multiEntry: Boolean(options.multiEntry) };
    storeData.indexes.set(name, def);
    return { name, keyPath, multiEntry: def.multiEntry };
  }

  function index(name) {
    const def = storeData.indexes.get(name);
    if (!def) {
      throw new Error(`Index "${name}" not found`);
    }
    return {
      openCursor() {
        const request = makeRequest();
        const entries = collectIndexEntries(storeData, def);
        let position = 0;
        const emitNext = () => {
          if (position >= entries.length) {
            request.result = null;
            if (request.onsuccess) request.onsuccess({ target: request });
            return;
          }
          const entry = entries[position];
          const cursor = {
            key: entry.indexKey,
            primaryKey: entry.primaryKey,
            get value() {
              return clone(storeData.records.get(entry.primaryKey));
            },
            delete() {
              storeData.records.delete(entry.primaryKey);
            },
            continue() {
              position += 1;
              if (tx) tx.enqueue(emitNext);
              else emitNext();
            },
          };
          request.result = cursor;
          if (request.onsuccess) request.onsuccess({ target: request });
        };
        if (tx) tx.enqueue(emitNext);
        else emitNext();
        return request;
      },
    };
  }

  return { put, get, getAll, count, delete: del, createIndex, index };
}

function createTransaction(storeMap, storeNames, mode) {
  const tx = {
    oncomplete: null,
    onerror: null,
    onabort: null,
    error: null,
    _queue: [],
    _scheduled: false,
    _finished: false,
    _aborted: false,
    _mode: mode,
  };

  const finish = () => {
    if (tx._finished) return;
    tx._finished = true;
    if (tx._aborted) {
      if (tx.onabort) tx.onabort({ target: tx });
    } else if (tx.oncomplete) {
      tx.oncomplete({ target: tx });
    }
  };

  const schedule = () => {
    if (tx._finished || tx._scheduled) return;
    tx._scheduled = true;
    queueMicrotask(run);
  };

  const run = () => {
    tx._scheduled = false;
    if (tx._finished) return;
    if (tx._aborted) {
      queueMicrotask(finish);
      return;
    }
    if (tx._queue.length === 0) {
      queueMicrotask(finish);
      return;
    }
    const op = tx._queue.shift();
    try {
      op();
    } catch (error) {
      tx.error = error;
      tx._aborted = true;
    }
    if (tx._finished) return;
    if (tx._aborted) {
      queueMicrotask(finish);
      return;
    }
    if (tx._queue.length > 0) {
      schedule();
    } else {
      queueMicrotask(() => {
        if (tx._finished) return;
        if (tx._queue.length > 0) schedule();
        else finish();
      });
    }
  };

  tx.enqueue = (op) => {
    if (tx._aborted || tx._finished) return;
    tx._queue.push(op);
    schedule();
  };
  tx.fail = (error) => {
    tx.error = error;
    tx._aborted = true;
  };
  tx.abort = () => {
    tx._aborted = true;
    tx.error = tx.error || { name: 'AbortError' };
    if (!tx._scheduled && !tx._finished) {
      tx._scheduled = true;
      queueMicrotask(finish);
    }
  };
  tx.objectStore = (name) => {
    if (!storeNames.includes(name)) {
      throw new Error(`Object store "${name}" is not in this transaction`);
    }
    return createStoreHandle(storeMap.get(name), tx);
  };
  return tx;
}

export function createFakeIndexedDB() {
  const databases = new Map();

  function createDatabaseHandle(getRecord) {
    return {
      get name() {
        return getRecord().name;
      },
      get version() {
        return getRecord().record.version;
      },
      objectStoreNames: {
        contains(name) {
          return getRecord().record.stores.has(name);
        },
      },
      createObjectStore(name, options = {}) {
        const record = getRecord().record;
        if (record.stores.has(name)) {
          throw new Error(`Object store "${name}" already exists`);
        }
        const data = createStoreData(options.keyPath);
        record.stores.set(name, data);
        return createStoreHandle(data, null);
      },
      transaction(storeNames, mode = 'readonly') {
        const names = Array.isArray(storeNames) ? storeNames : [storeNames];
        for (const name of names) {
          if (!getRecord().record.stores.has(name)) {
            throw new Error(`Object store "${name}" not found`);
          }
        }
        return createTransaction(getRecord().record.stores, names, mode);
      },
      close() {},
    };
  }

  const indexedDB = {
    open(name, version) {
      const request = makeRequest();
      request.transaction = null;
      queueMicrotask(() => {
        const existing = databases.get(name);
        const requested = version === undefined ? (existing ? existing.version : 1) : version;
        if (existing && requested < existing.version) {
          request.error = {
            name: 'VersionError',
            message: `Version ${requested} is lower than existing version ${existing.version}`,
          };
          if (request.onerror) request.onerror({ target: request });
          return;
        }

        if (existing && requested === existing.version) {
          request.result = createDatabaseHandle(() => ({ name, record: existing }));
          if (request.onsuccess) request.onsuccess({ target: request });
          return;
        }

        // Upgrade (including creating a brand new database from version 0).
        // Work on a draft so an aborted upgrade leaves existing data untouched.
        let aborted = false;
        const oldVersion = existing ? existing.version : 0;
        const draft = {
          name,
          version: oldVersion,
          stores: new Map(existing ? existing.stores : []),
        };
        const upgradeDb = createDatabaseHandle(() => ({ name, record: draft }));
        const upgradeTx = {
          mode: 'versionchange',
          error: null,
          abort() {
            aborted = true;
            this.error = this.error || { name: 'AbortError' };
          },
          objectStore(storeName) {
            return createStoreHandle(draft.stores.get(storeName), null);
          },
        };
        request.result = upgradeDb;
        request.transaction = upgradeTx;
        try {
          if (request.onupgradeneeded) {
            request.onupgradeneeded({
              oldVersion,
              newVersion: requested,
              target: request,
            });
          }
        } catch (error) {
          request.error = error;
          if (request.onerror) request.onerror({ target: request });
          return;
        }
        if (aborted) {
          request.error = upgradeTx.error;
          if (request.onerror) request.onerror({ target: request });
          return;
        }
        let committed;
        if (existing) {
          existing.version = requested;
          existing.stores = draft.stores;
          committed = existing;
        } else {
          committed = { name, version: requested, stores: draft.stores };
          databases.set(name, committed);
        }
        request.transaction = null;
        request.result = createDatabaseHandle(() => ({ name, record: committed }));
        if (request.onsuccess) request.onsuccess({ target: request });
      });
      return request;
    },
    deleteDatabase(name) {
      const request = makeRequest();
      queueMicrotask(() => {
        databases.delete(name);
        if (request.onsuccess) request.onsuccess({ target: request });
      });
      return request;
    },
  };

  function peek(name) {
    const record = databases.get(name);
    if (!record) return null;
    const stores = {};
    for (const [storeName, data] of record.stores) {
      stores[storeName] = {
        keyPath: data.keyPath,
        indexes: [...data.indexes.values()].map((index) => ({ ...index })),
        count: data.records.size,
      };
    }
    return { version: record.version, stores };
  }

  return { indexedDB, peek };
}
