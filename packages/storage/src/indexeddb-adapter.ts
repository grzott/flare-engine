import type { StorageAdapter } from './adapter.js';

/**
 * Minimal IDB types used by the adapter. Declared locally so this package does
 * not depend on `lib.dom.d.ts` in its public surface — consumers on the web
 * already have the globals.
 */
interface IDBRequestLike<T> {
  onsuccess: ((this: unknown, ev: unknown) => unknown) | null;
  onerror: ((this: unknown, ev: unknown) => unknown) | null;
  result: T;
  error: unknown;
}

interface IDBOpenRequestLike extends IDBRequestLike<IDBDatabaseLike> {
  onupgradeneeded: ((this: unknown, ev: unknown) => unknown) | null;
  onblocked: ((this: unknown, ev: unknown) => unknown) | null;
}

interface IDBObjectStoreLike {
  get(key: string): IDBRequestLike<unknown>;
  put(value: string, key: string): IDBRequestLike<unknown>;
  delete(key: string): IDBRequestLike<unknown>;
  getAllKeys(): IDBRequestLike<string[]>;
  clear(): IDBRequestLike<unknown>;
}

interface IDBTransactionLike {
  objectStore(name: string): IDBObjectStoreLike;
  oncomplete: ((this: unknown, ev: unknown) => unknown) | null;
  onabort: ((this: unknown, ev: unknown) => unknown) | null;
  error: unknown;
}

interface IDBDatabaseLike {
  version: number;
  onclose: ((this: unknown, ev: unknown) => unknown) | null;
  onversionchange: ((this: unknown, ev: unknown) => unknown) | null;
  transaction(name: string, mode: 'readonly' | 'readwrite'): IDBTransactionLike;
  createObjectStore(name: string): IDBObjectStoreLike;
  objectStoreNames: { contains(name: string): boolean };
  close(): void;
}

interface IDBFactoryLike {
  open(name: string, version?: number): IDBOpenRequestLike;
}

function getIDB(): IDBFactoryLike {
  const g = globalThis as { indexedDB?: IDBFactoryLike };
  if (!g.indexedDB) {
    throw new Error('[@flare-engine/storage] indexedDB is not available in this environment');
  }
  return g.indexedDB;
}

/**
 * How many times one open raises the version to create its store. Each raise
 * creates the store unless another connection took that version first, so
 * only that many adapters opening new stores at the same moment use it up.
 */
const MAX_UPGRADES = 8;

/**
 * How long an open that raises the version waits for the browser's first
 * answer before the upgrade counts as blocked. The `blocked` event alone is
 * not enough: Firefox does not send it when the connection that stays open is
 * older than one that closed for the upgrade.
 */
const UPGRADE_ANSWER_MS = 1000;

interface OpenAttempt {
  reject(error: unknown): void;
  /** Rejected as blocked; the browser still holds its request, whose connection is closed on arrival. */
  abandoned: boolean;
  timer: ReturnType<typeof setTimeout> | null;
}

/**
 * The opens of one database, by every adapter. The browser serves them in
 * order, so each open made before or after an upgrade that waits for a
 * connection that does not close would wait with it.
 */
interface DatabaseOpens {
  /** Opens an adapter is waiting for. */
  inFlight: Set<OpenAttempt>;
  /** Set while the browser still holds a request that was rejected as blocked. */
  blocked: Error | null;
  /** How many such requests it holds. */
  unanswered: number;
}

const opensByDatabase = new Map<string, DatabaseOpens>();

function opensOf(dbName: string): DatabaseOpens {
  let opens = opensByDatabase.get(dbName);
  if (opens === undefined) {
    opens = { inFlight: new Set(), blocked: null, unanswered: 0 };
    opensByDatabase.set(dbName, opens);
  }
  return opens;
}

/** Rejects every open in flight on the database: none is served before the blocked upgrade. */
function rejectAsBlocked(opens: DatabaseOpens, error: Error): void {
  opens.blocked = error;
  for (const attempt of opens.inFlight) {
    attempt.abandoned = true;
    if (attempt.timer !== null) clearTimeout(attempt.timer);
    attempt.timer = null;
    opens.unanswered += 1;
    attempt.reject(error);
  }
  opens.inFlight.clear();
}

/**
 * Opens the database at the version it has and, when the store is not in it,
 * again one version higher to create it: a store can be created only in an
 * upgrade, and an upgrade runs only when the version rises.
 */
function openDb(dbName: string, storeName: string, lost: () => void): Promise<IDBDatabaseLike> {
  const opens = opensOf(dbName);
  if (opens.blocked !== null) return Promise.reject(opens.blocked);
  return new Promise((resolve, reject) => {
    const idb = getIDB();
    const attempt: OpenAttempt = { reject, abandoned: false, timer: null };
    const heard = (): void => {
      if (attempt.timer !== null) clearTimeout(attempt.timer);
      attempt.timer = null;
    };
    const fail = (error: unknown): void => {
      opens.inFlight.delete(attempt);
      reject(error);
    };
    const block = (): void => {
      // Only an open still waited for: a late event or timer must not block the database again.
      if (!opens.inFlight.has(attempt)) return;
      rejectAsBlocked(
        opens,
        new Error(
          `[@flare-engine/storage] creating the "${storeName}" store in IndexedDB database "${dbName}" is blocked by another open connection to it; it is created once that connection closes`,
        ),
      );
    };
    // The browser answered a request whose attempt was rejected as blocked.
    const answered = (): void => {
      opens.unanswered -= 1;
      if (opens.unanswered === 0) opens.blocked = null;
    };
    const open = (version: number | undefined, upgradesLeft: number): void => {
      let req: IDBOpenRequestLike;
      try {
        // No version on the first open: a fixed one fails with VersionError once it has been raised.
        req = version === undefined ? idb.open(dbName) : idb.open(dbName, version);
      } catch (error) {
        fail(error);
        return;
      }
      if (version !== undefined) attempt.timer = setTimeout(block, UPGRADE_ANSWER_MS);
      req.onupgradeneeded = () => {
        heard();
        const db = req.result;
        if (!db.objectStoreNames.contains(storeName)) db.createObjectStore(storeName);
      };
      req.onblocked = () => {
        heard();
        block();
      };
      req.onerror = () => {
        heard();
        if (attempt.abandoned) answered();
        else fail(req.error);
      };
      req.onsuccess = () => {
        heard();
        const db = req.result;
        if (attempt.abandoned) {
          // The call has already rejected; the next one opens for itself.
          db.close();
          answered();
          return;
        }
        if (db.objectStoreNames.contains(storeName)) {
          opens.inFlight.delete(attempt);
          // Closed by the browser.
          db.onclose = lost;
          db.onversionchange = () => {
            // Without this, another connection could never create its store or delete the database.
            db.close();
            lost();
          };
          resolve(db);
          return;
        }
        const next = db.version + 1;
        db.close();
        if (upgradesLeft === 0) {
          fail(
            new Error(
              `[@flare-engine/storage] could not create the "${storeName}" store in IndexedDB database "${dbName}"`,
            ),
          );
          return;
        }
        open(next, upgradesLeft - 1);
      };
    };
    opens.inFlight.add(attempt);
    open(undefined, MAX_UPGRADES);
  });
}

function promisify<T>(req: IDBRequestLike<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

/**
 * Settles a write on its transaction: the request succeeds before the commit,
 * and a commit that fails is reported only as the transaction's `abort`.
 */
function committed(tx: IDBTransactionLike, req: IDBRequestLike<unknown>): Promise<void> {
  // Every browser's transaction has the handler property; a test double without
  // transaction events would never fire it, so it settles on the request.
  if (!('oncomplete' in tx)) return promisify(req).then(() => undefined);
  return new Promise((resolve, reject) => {
    req.onerror = () => reject(req.error);
    tx.oncomplete = () => resolve();
    tx.onabort = () =>
      reject(
        tx.error ??
          req.error ??
          new Error('[@flare-engine/storage] the IndexedDB transaction was aborted'),
      );
  });
}

/**
 * IndexedDB-backed adapter for the web. Lazily opens the database on first use;
 * each call opens a fresh transaction and the connection is kept open until it
 * is lost. A failed open is not cached; the next call opens again.
 *
 * The adapter owns the version of `dbName`: it opens the database at whatever
 * version it has and, when `storeName` is not in it, raises the version by one
 * to create the store. Several adapters with different store names can
 * therefore share one database, and a store name can be added to a database
 * that already exists. Do not open the same database elsewhere with a fixed
 * version.
 *
 * - Adding a store to a database that already exists cannot be undone by going
 *   back to an earlier build: it leaves the database at version 2 or higher,
 *   and `@flare-engine/storage` 0.5.1 and earlier open at version 1, which then
 *   fails with `VersionError` on every call. A database with one store stays at
 *   version 1.
 * - Creating a store needs every other connection to the database closed. An
 *   adapter closes its own when asked and opens again on its next call. While
 *   a connection that does not close is open (another tab running a build
 *   without this behaviour, or a connection other code opened), the calls of
 *   every adapter on that database that has no connection reject with an error
 *   that says so, and work again once it has closed and the store has been
 *   created. They reject when the browser reports the upgrade as blocked, or
 *   when it has not answered the upgrade for a second: Firefox does not always
 *   report it. A connection that is closing but takes longer than that to
 *   finish a write is rejected for in the same way.
 * - `set`, `delete` and `clear` resolve when their transaction completes and
 *   reject when it aborts.
 * - A connection the browser closed is replaced on the next call, and a call
 *   that finds its connection closed opens a new one and runs once more.
 */
export function createIndexedDbAdapter(dbName = 'flare-engine', storeName = 'kv'): StorageAdapter {
  let dbPromise: Promise<IDBDatabaseLike> | null = null;
  const db = (): Promise<IDBDatabaseLike> => {
    if (dbPromise === null) {
      // Compare-and-clear: drop only OUR attempt, so the next call opens again.
      const drop = (): void => {
        if (dbPromise === attempt) dbPromise = null;
      };
      const attempt: Promise<IDBDatabaseLike> = openDb(dbName, storeName, drop).catch(
        (err: unknown) => {
          drop();
          throw err;
        },
      );
      dbPromise = attempt;
    }
    return dbPromise;
  };

  // `use` runs in the same turn as `transaction()`: a transaction left idle commits.
  const withTransaction = async <T>(
    mode: 'readonly' | 'readwrite',
    use: (tx: IDBTransactionLike) => Promise<T>,
  ): Promise<T> => {
    const attempt = db();
    const conn = await attempt;
    let tx: IDBTransactionLike;
    try {
      tx = conn.transaction(storeName, mode);
    } catch {
      // A connection can be closed without any event having reached the adapter.
      if (dbPromise === attempt) dbPromise = null;
      conn.close();
      tx = (await db()).transaction(storeName, mode);
    }
    return use(tx);
  };

  return {
    async get(key) {
      const raw = await withTransaction('readonly', (tx) =>
        promisify(tx.objectStore(storeName).get(key)),
      );
      return raw === undefined ? null : (raw as string);
    },
    set(key, value) {
      return withTransaction('readwrite', (tx) =>
        committed(tx, tx.objectStore(storeName).put(value, key)),
      );
    },
    delete(key) {
      return withTransaction('readwrite', (tx) =>
        committed(tx, tx.objectStore(storeName).delete(key)),
      );
    },
    keys() {
      return withTransaction('readonly', (tx) => promisify(tx.objectStore(storeName).getAllKeys()));
    },
    clear() {
      return withTransaction('readwrite', (tx) => committed(tx, tx.objectStore(storeName).clear()));
    },
  };
}
