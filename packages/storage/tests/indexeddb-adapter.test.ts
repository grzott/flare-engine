import { describe, expect, test } from 'bun:test';
import { createIndexedDbAdapter } from '../src/indexeddb-adapter.js';

describe('indexeddb-adapter', () => {
  test('throws a descriptive error when indexedDB is not available', async () => {
    const g = globalThis as { indexedDB?: unknown };
    const prev = g.indexedDB;
    g.indexedDB = undefined;
    try {
      const a = createIndexedDbAdapter();
      await expect(a.get('k')).rejects.toThrow(/indexedDB is not available/);
    } finally {
      if (prev === undefined) g.indexedDB = undefined;
      else g.indexedDB = prev;
    }
  });

  test('end-to-end roundtrip against a fake indexedDB', async () => {
    const g = globalThis as { indexedDB?: unknown };
    const prev = g.indexedDB;
    g.indexedDB = makeFakeIndexedDB();
    try {
      const a = createIndexedDbAdapter('test-db', 'kv');
      await a.set('a', '1');
      await a.set('b', '2');
      expect(await a.get('a')).toBe('1');
      expect(await a.get('missing')).toBeNull();
      expect((await a.keys()).sort()).toEqual(['a', 'b']);
      await a.delete('a');
      expect(await a.get('a')).toBeNull();
      await a.clear();
      expect(await a.keys()).toEqual([]);
    } finally {
      if (prev === undefined) g.indexedDB = undefined;
      else g.indexedDB = prev;
    }
  });

  test('a failed open is not cached — the next call opens again', async () => {
    const g = globalThis as { indexedDB?: unknown };
    const prev = g.indexedDB;
    const fake = makeFakeIndexedDB();
    let opens = 0;
    g.indexedDB = {
      open: (name: string, version?: number) => {
        opens += 1;
        if (opens > 1) return fake.open(name, version);
        const req: ReqLike = {
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          result: undefined,
          error: new Error('open failed'),
        };
        queueMicrotask(() => {
          req.onerror?.({});
        });
        return req;
      },
    };
    try {
      const a = createIndexedDbAdapter('test-db', 'kv');
      await expect(a.get('k')).rejects.toThrow('open failed');
      await a.set('k', 'v');
      expect(await a.get('k')).toBe('v');
      expect(opens).toBe(2);
    } finally {
      if (prev === undefined) g.indexedDB = undefined;
      else g.indexedDB = prev;
    }
  });
});

// ——— minimal fake IndexedDB shim for tests ———

type ReqLike = {
  onsuccess: ((ev: unknown) => unknown) | null;
  onerror: ((ev: unknown) => unknown) | null;
  onupgradeneeded?: ((ev: unknown) => unknown) | null;
  result: unknown;
  error: unknown;
};

function makeRequest(result: unknown): ReqLike {
  const req: ReqLike = { onsuccess: null, onerror: null, result, error: null };
  queueMicrotask(() => {
    req.onsuccess?.({});
  });
  return req;
}

type Mode = 'readonly' | 'readwrite';

interface FakeDatabase {
  version: number;
  stores: Map<string, Map<string, string>>;
  /** True only while `onupgradeneeded` runs: the one window in which a store may be created. */
  upgrading: boolean;
}

/**
 * Follows the browser where the adapter could otherwise be wrong unnoticed: a
 * store exists only once `createObjectStore` made it during an upgrade,
 * `onupgradeneeded` fires only when the requested version is above the stored
 * one, and a 'readonly' transaction refuses writes.
 */
function makeFakeIndexedDB() {
  const databases = new Map<string, FakeDatabase>();

  const makeStore = (data: Map<string, string>, mode: Mode) => {
    const assertWritable = (op: string): void => {
      if (mode !== 'readwrite')
        throw new DOMException(`${op} in a '${mode}' transaction`, 'ReadOnlyError');
    };
    return {
      get: (k: string) => makeRequest(data.get(k)),
      put: (v: string, k: string) => {
        assertWritable('put');
        data.set(k, v);
        return makeRequest(undefined);
      },
      delete: (k: string) => {
        assertWritable('delete');
        data.delete(k);
        return makeRequest(undefined);
      },
      getAllKeys: () => makeRequest([...data.keys()]),
      clear: () => {
        assertWritable('clear');
        data.clear();
        return makeRequest(undefined);
      },
    };
  };

  const connect = (database: FakeDatabase) => {
    const existing = (name: string): Map<string, string> => {
      const data = database.stores.get(name);
      if (data === undefined)
        throw new DOMException(`object store "${name}" not found`, 'NotFoundError');
      return data;
    };
    return {
      transaction: (name: string, mode: Mode) => {
        existing(name);
        return {
          objectStore: (n: string) => {
            if (n !== name)
              throw new DOMException(`object store "${n}" is not in scope`, 'NotFoundError');
            return makeStore(existing(n), mode);
          },
        };
      },
      createObjectStore: (name: string) => {
        if (!database.upgrading)
          throw new DOMException('createObjectStore outside an upgrade', 'InvalidStateError');
        if (database.stores.has(name))
          throw new DOMException(`object store "${name}" already exists`, 'ConstraintError');
        const data = new Map<string, string>();
        database.stores.set(name, data);
        return makeStore(data, 'readwrite');
      },
      objectStoreNames: { contains: (name: string) => database.stores.has(name) },
      close: () => {},
    };
  };

  return {
    open: (name: string, version = 1) => {
      let database = databases.get(name);
      if (database === undefined) {
        database = { version: 0, stores: new Map(), upgrading: false };
        databases.set(name, database);
      }
      const opened = database;
      const req: ReqLike = {
        onsuccess: null,
        onerror: null,
        onupgradeneeded: null,
        result: connect(opened),
        error: null,
      };
      queueMicrotask(() => {
        if (version > opened.version) {
          opened.version = version;
          opened.upgrading = true;
          try {
            req.onupgradeneeded?.({});
          } finally {
            opened.upgrading = false;
          }
        }
        req.onsuccess?.({});
      });
      return req;
    },
  };
}
