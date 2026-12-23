type Handler = ((ev: unknown) => unknown) | null;
type Mode = 'readonly' | 'readwrite';

export interface FakeRequest {
  onsuccess: Handler;
  onerror: Handler;
  result: unknown;
  error: unknown;
}

export interface FakeOpenRequest extends FakeRequest {
  onupgradeneeded: Handler;
  onblocked: Handler;
}

export interface FakeTransaction {
  oncomplete: Handler;
  onabort: Handler;
  error: unknown;
  objectStore(name: string): FakeObjectStore;
}

export interface FakeObjectStore {
  get(key: string): FakeRequest;
  put(value: string, key: string): FakeRequest;
  delete(key: string): FakeRequest;
  getAllKeys(): FakeRequest;
  clear(): FakeRequest;
}

export interface FakeConnection {
  version: number;
  onclose: Handler;
  onversionchange: Handler;
  objectStoreNames: { contains(name: string): boolean };
  transaction(name: string, mode: Mode): FakeTransaction;
  createObjectStore(name: string): void;
  close(): void;
}

interface ConnectionState {
  connection: FakeConnection;
  closePending: boolean;
  closed: boolean;
  activeTransactions: number;
}

interface FakeDatabase {
  version: number;
  stores: Map<string, Map<string, string>>;
  /** True only while `onupgradeneeded` runs: the one window in which a store may be created. */
  upgrading: boolean;
  /** Every connection that is not closed yet, one that is closing behind a transaction included. */
  connections: Set<ConnectionState>;
  /** Open requests are served one at a time, in the order they were made. */
  queue: ((done: () => void) => void)[];
  busy: boolean;
  /** The upgrade that waits for every other connection to close. */
  waitingUpgrade: (() => void) | null;
}

export interface FakeIndexedDB {
  open(name: string, version?: number): FakeOpenRequest;
  /** How many times `open` was called. */
  opens(): number;
  version(name: string): number;
  /** Connections to `name` that are not closed. */
  connectionCount(name: string): number;
  /** The next write request succeeds and its transaction then aborts with `error`. */
  failNextCommit(error: unknown): void;
  /** The next write request fails with `error`, which aborts its transaction. */
  failNextRequest(error: unknown): void;
  /**
   * Transactions stop ending: each stays running after its request until the
   * returned function is called.
   */
  holdTransactions(): () => void;
  /**
   * The browser closes every connection to `name`. With `silent`, no `close`
   * event is delivered: the connection is only found dead on its next use.
   */
  forceClose(name: string, options?: { silent?: boolean }): void;
}

/**
 * Follows the browser where the adapter could otherwise be wrong unnoticed:
 * - a store exists only once `createObjectStore` made it during an upgrade;
 * - `onupgradeneeded` fires only when the requested version is above the stored
 *   one, an open with no version takes the stored one, and one below it fails
 *   with `VersionError`;
 * - an upgrade sends `versionchange` to every other connection, oldest first,
 *   then waits for them all to close. `blocked` fires first when one of them
 *   did not call `close()`; one that did, and is only finishing a transaction,
 *   is waited for without it (as Chromium 159, Firefox 159 and WebKit 27.2 do);
 * - with `blockedEvent: 'firefox'`, `blocked` does not fire at all when a
 *   connection that closes for the upgrade is newer than one that does not, as
 *   measured in Firefox 159 (Chromium 159 and WebKit 27.2 fire it in either
 *   order). The upgrade still runs once every connection has closed;
 * - open requests on one database are served in order, so one behind a blocked
 *   upgrade waits with it;
 * - a closed connection throws `InvalidStateError` from `transaction()`;
 * - a 'readonly' transaction refuses writes;
 * - a write request succeeds before its transaction commits, and a failed
 *   commit fires `abort` on the transaction and undoes the write.
 */
export function makeFakeIndexedDB(options?: { blockedEvent?: 'firefox' }): FakeIndexedDB {
  const firefox = options?.blockedEvent === 'firefox';
  const databases = new Map<string, FakeDatabase>();
  let openCalls = 0;
  let commitFailure: unknown = null;
  let requestFailure: unknown = null;
  let held: (() => void)[] | null = null;

  const databaseOf = (name: string): FakeDatabase => {
    let database = databases.get(name);
    if (database === undefined) {
      database = {
        version: 0,
        stores: new Map(),
        upgrading: false,
        connections: new Set(),
        queue: [],
        busy: false,
        waitingUpgrade: null,
      };
      databases.set(name, database);
    }
    return database;
  };

  const runWaitingUpgrade = (database: FakeDatabase): void => {
    if (database.connections.size > 0 || database.waitingUpgrade === null) return;
    const upgrade = database.waitingUpgrade;
    database.waitingUpgrade = null;
    upgrade();
  };

  const finishClose = (database: FakeDatabase, state: ConnectionState): void => {
    if (!state.closePending || state.closed || state.activeTransactions > 0) return;
    state.closed = true;
    database.connections.delete(state);
    runWaitingUpgrade(database);
  };

  const makeTransaction = (
    database: FakeDatabase,
    state: ConnectionState,
    data: Map<string, string>,
    name: string,
    mode: Mode,
  ): FakeTransaction => {
    const before = mode === 'readwrite' ? new Map(data) : null;
    let requestFailed = false;
    state.activeTransactions += 1;

    const undo = (): void => {
      if (before === null) return;
      data.clear();
      for (const [k, v] of before) data.set(k, v);
    };

    const tx: FakeTransaction = {
      oncomplete: null,
      onabort: null,
      error: null,
      objectStore: (n) => {
        if (n !== name)
          throw new DOMException(`object store "${n}" is not in scope`, 'NotFoundError');
        return store;
      },
    };

    const finish = (): void => {
      const end = (run: () => void): void => {
        if (held === null) queueMicrotask(run);
        else held.push(run);
      };
      end(() => {
        state.activeTransactions -= 1;
        if (!requestFailed && mode === 'readwrite' && commitFailure !== null) {
          tx.error = commitFailure;
          commitFailure = null;
        }
        if (tx.error !== null) {
          undo();
          tx.onabort?.({});
        } else {
          tx.oncomplete?.({});
        }
        finishClose(database, state);
      });
    };

    const request = (run: () => unknown, write: boolean): FakeRequest => {
      if (write && mode !== 'readwrite')
        throw new DOMException(`write in a '${mode}' transaction`, 'ReadOnlyError');
      const req: FakeRequest = { onsuccess: null, onerror: null, result: undefined, error: null };
      const failure = write ? requestFailure : null;
      if (write) requestFailure = null;
      if (failure === null) req.result = run();
      queueMicrotask(() => {
        if (failure !== null) {
          requestFailed = true;
          req.error = failure;
          tx.error = failure;
          req.onerror?.({});
        } else {
          req.onsuccess?.({});
        }
        finish();
      });
      return req;
    };

    const store: FakeObjectStore = {
      get: (k) => request(() => data.get(k), false),
      put: (v, k) => request(() => void data.set(k, v), true),
      delete: (k) => request(() => void data.delete(k), true),
      getAllKeys: () => request(() => [...data.keys()], false),
      clear: () => request(() => data.clear(), true),
    };
    return tx;
  };

  const connect = (database: FakeDatabase): ConnectionState => {
    const existing = (name: string): Map<string, string> => {
      const data = database.stores.get(name);
      if (data === undefined)
        throw new DOMException(`object store "${name}" not found`, 'NotFoundError');
      return data;
    };
    const state: ConnectionState = {
      closePending: false,
      closed: false,
      activeTransactions: 0,
      connection: {
        version: database.version,
        onclose: null,
        onversionchange: null,
        objectStoreNames: { contains: (name) => database.stores.has(name) },
        transaction: (name, mode) => {
          if (state.closePending)
            throw new DOMException('The database connection is closing.', 'InvalidStateError');
          return makeTransaction(database, state, existing(name), name, mode);
        },
        createObjectStore: (name) => {
          if (!database.upgrading)
            throw new DOMException('createObjectStore outside an upgrade', 'InvalidStateError');
          if (database.stores.has(name))
            throw new DOMException(`object store "${name}" already exists`, 'ConstraintError');
          database.stores.set(name, new Map());
        },
        close: () => {
          state.closePending = true;
          finishClose(database, state);
        },
      },
    };
    return state;
  };

  const pump = (database: FakeDatabase): void => {
    if (database.busy) return;
    const job = database.queue.shift();
    if (job === undefined) return;
    database.busy = true;
    queueMicrotask(() => {
      job(() => {
        database.busy = false;
        pump(database);
      });
    });
  };

  const serve = (
    database: FakeDatabase,
    req: FakeOpenRequest,
    requested: number | undefined,
    done: () => void,
  ): void => {
    const target = requested ?? (database.version === 0 ? 1 : database.version);
    if (target < database.version) {
      req.error = new DOMException(
        `requested version (${target}) is less than the existing version (${database.version})`,
        'VersionError',
      );
      req.onerror?.({});
      done();
      return;
    }
    const state = connect(database);
    req.result = state.connection;
    const succeed = (): void => {
      state.connection.version = database.version;
      database.connections.add(state);
      req.onsuccess?.({});
      done();
    };
    if (target === database.version) {
      succeed();
      return;
    }
    let staysOpen = false;
    let closedAfterOneThatStays = false;
    for (const other of [...database.connections]) {
      if (other.closePending) continue;
      other.connection.onversionchange?.({});
      if (!other.closePending) staysOpen = true;
      else if (staysOpen) closedAfterOneThatStays = true;
    }
    const upgrade = (): void => {
      database.version = target;
      state.connection.version = target;
      database.upgrading = true;
      try {
        req.onupgradeneeded?.({});
      } finally {
        database.upgrading = false;
      }
      queueMicrotask(succeed);
    };
    if (database.connections.size === 0) {
      upgrade();
      return;
    }
    database.waitingUpgrade = upgrade;
    if (staysOpen && !(firefox && closedAfterOneThatStays)) req.onblocked?.({});
  };

  return {
    open: (name, version) => {
      openCalls += 1;
      const database = databaseOf(name);
      const req: FakeOpenRequest = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        onblocked: null,
        result: undefined,
        error: null,
      };
      database.queue.push((done) => serve(database, req, version, done));
      pump(database);
      return req;
    },
    opens: () => openCalls,
    version: (name) => databaseOf(name).version,
    connectionCount: (name) => databaseOf(name).connections.size,
    failNextCommit: (error) => {
      commitFailure = error;
    },
    failNextRequest: (error) => {
      requestFailure = error;
    },
    holdTransactions: () => {
      const waiting: (() => void)[] = [];
      held = waiting;
      return () => {
        if (held === waiting) held = null;
        for (const run of waiting) run();
      };
    },
    forceClose: (name, options) => {
      const database = databaseOf(name);
      for (const state of [...database.connections]) {
        state.closePending = true;
        state.closed = true;
        database.connections.delete(state);
        if (options?.silent !== true) state.connection.onclose?.({});
      }
      runWaitingUpgrade(database);
    },
  };
}
