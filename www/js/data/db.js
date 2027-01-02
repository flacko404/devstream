export const DB_NAME = 'devstream_db';
export const DB_VERSION = 1;

export const REQUIRED_STORES = [
  'articles',
  'saved_articles',
  'bookmarks',
  'images',
  'reading_history',
  'settings',
];

export class DatabaseVersionError extends Error {
  constructor(
    message = 'Your DevStream data was created by a newer version of the app. Please update DevStream to keep using it.'
  ) {
    super(message);
    this.name = 'DatabaseVersionError';
  }
}

/**
 * Schema migrations, keyed by the version they upgrade TO. Later versions must
 * add a new entry here and must never delete or rewrite bookmark data.
 */
export const MIGRATIONS = {
  1(db) {
    const articles = db.createObjectStore('articles', { keyPath: 'id' });
    articles.createIndex('by_last_accessed', 'lastAccessedAt', { unique: false });
    articles.createIndex('by_published', 'publishedAt', { unique: false });
    articles.createIndex('by_tag', 'tags', { unique: false, multiEntry: true });

    // Reserved stores for later phases; created at launch so the schema is stable.
    db.createObjectStore('saved_articles', { keyPath: 'id' });
    db.createObjectStore('bookmarks', { keyPath: 'articleId' });
    db.createObjectStore('images', { keyPath: 'url' });
    db.createObjectStore('reading_history', { keyPath: 'articleId' });
    db.createObjectStore('settings', { keyPath: 'key' });
  },
};

/** Runs every migration from oldVersion + 1 through newVersion, in order. */
export function applyMigrations(db, transaction, oldVersion, newVersion, migrations = MIGRATIONS) {
  for (let version = oldVersion + 1; version <= newVersion; version += 1) {
    const migrate = migrations[version];
    if (typeof migrate !== 'function') {
      throw new Error(`Missing IndexedDB migration for version ${version}`);
    }
    migrate(db, transaction);
  }
}

/**
 * Opens the DevStream IndexedDB database.
 *
 * If the stored database has a higher version than this app knows about,
 * IndexedDB rejects with VersionError; the database is left untouched and a
 * DatabaseVersionError is thrown so the UI can ask the user to update the app.
 */
export function openDatabase({
  indexedDB = globalThis.indexedDB,
  name = DB_NAME,
  version = DB_VERSION,
  migrations = MIGRATIONS,
} = {}) {
  return new Promise((resolve, reject) => {
    if (!indexedDB || typeof indexedDB.open !== 'function') {
      reject(new Error('IndexedDB is not available'));
      return;
    }

    let request;
    try {
      request = indexedDB.open(name, version);
    } catch (error) {
      reject(error);
      return;
    }

    let settled = false;
    function fail(error) {
      if (settled) {
        return;
      }
      settled = true;
      if (error && error.name === 'VersionError') {
        reject(new DatabaseVersionError());
      } else {
        reject(error || new Error('Failed to open the database'));
      }
    }

    request.onupgradeneeded = (event) => {
      try {
        const oldVersion = event && Number.isInteger(event.oldVersion) ? event.oldVersion : 0;
        const newVersion = event && Number.isInteger(event.newVersion) ? event.newVersion : version;
        applyMigrations(request.result, request.transaction, oldVersion, newVersion, migrations);
      } catch (error) {
        try {
          if (request.transaction && typeof request.transaction.abort === 'function') {
            request.transaction.abort();
          }
        } catch (abortError) {
          // Ignore: the transaction may already be inactive.
        }
        fail(error);
      }
    };

    request.onsuccess = () => {
      const db = request.result;
      if (settled) {
        try {
          db.close();
        } catch (error) {
          // Ignore close failures on an already-failed open.
        }
        return;
      }
      settled = true;
      try {
        db.onversionchange = () => {
          try {
            db.close();
          } catch (error) {
            // Ignore.
          }
        };
      } catch (error) {
        // Some test doubles do not allow assigning onversionchange.
      }
      resolve(db);
    };

    request.onerror = () => fail(request.error);
    // onblocked: another connection is holding an older version open. We wait
    // for onsuccess or onerror instead of failing immediately.
  });
}
