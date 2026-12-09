import { describe, expect, test } from 'bun:test';
import type { StorageAdapter } from '../src/adapter.js';
import { createDocumentStore } from '../src/document-store.js';
import { createMemoryAdapter } from '../src/memory-adapter.js';

interface TestDoc {
  name: string;
  count: number;
  active: boolean;
}

function defaultDoc(): TestDoc {
  return { name: 'default', count: 0, active: false };
}

function parseDoc(raw: unknown): TestDoc {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return defaultDoc();
  const o = raw as Record<string, unknown>;
  return {
    name: typeof o.name === 'string' ? o.name : 'default',
    count: typeof o.count === 'number' && Number.isFinite(o.count) ? o.count : 0,
    active: typeof o.active === 'boolean' ? o.active : false,
  };
}

function makeStore(adapter: StorageAdapter = createMemoryAdapter()) {
  return createDocumentStore<TestDoc>({
    adapter,
    key: 'test:doc',
    version: 1,
    parse: parseDoc,
  });
}

describe('createDocumentStore — validation', () => {
  test('throws on non-positive version', () => {
    expect(() =>
      createDocumentStore({
        adapter: createMemoryAdapter(),
        key: 'k',
        version: 0,
        parse: parseDoc,
      }),
    ).toThrow('version must be a positive integer');
  });

  test('throws on non-integer version', () => {
    expect(() =>
      createDocumentStore({
        adapter: createMemoryAdapter(),
        key: 'k',
        version: 1.5,
        parse: parseDoc,
      }),
    ).toThrow('version must be a positive integer');
  });
});

describe('createDocumentStore — first-run path', () => {
  test('absent key → parse(undefined) result returned and persisted', async () => {
    const store = makeStore();
    const doc = await store.load();
    expect(doc).toEqual(defaultDoc());
    expect(store.get()).toEqual(defaultDoc());
  });

  test('onFirstRun is called with the initial parsed doc', async () => {
    const adapter = createMemoryAdapter();
    const store = createDocumentStore<TestDoc>({
      adapter,
      key: 'doc',
      version: 1,
      parse: parseDoc,
      onFirstRun: (d) => ({ ...d, name: 'seeded', active: true }),
    });
    const doc = await store.load();
    expect(doc.name).toBe('seeded');
    expect(doc.active).toBe(true);
  });

  test('onFirstRun result is persisted so a second load() returns it', async () => {
    const adapter = createMemoryAdapter();
    const store1 = createDocumentStore<TestDoc>({
      adapter,
      key: 'doc',
      version: 1,
      parse: parseDoc,
      onFirstRun: (d) => ({ ...d, count: 42 }),
    });
    await store1.load();

    const store2 = createDocumentStore<TestDoc>({
      adapter,
      key: 'doc',
      version: 1,
      parse: parseDoc,
    });
    const doc = await store2.load();
    expect(doc.count).toBe(42);
  });
});

describe('createDocumentStore — get, save, round-trip', () => {
  test('get() before load() throws', () => {
    expect(() => makeStore().get()).toThrow('called before load()');
  });

  test('save → reload returns same value', async () => {
    const adapter = createMemoryAdapter();

    const store1 = makeStore(adapter);
    await store1.load();
    await store1.save({ name: 'saved', count: 7, active: true });

    const store2 = makeStore(adapter);
    const doc = await store2.load();
    expect(doc).toEqual({ name: 'saved', count: 7, active: true });
  });
});

describe('createDocumentStore — migrations', () => {
  test('migration runs when stored version is older', async () => {
    const adapter = createMemoryAdapter();

    const storeV1 = makeStore(adapter);
    await storeV1.load();
    await storeV1.save({ name: 'v1', count: 0, active: false });

    const storeV2 = createDocumentStore<TestDoc>({
      adapter,
      key: 'test:doc',
      version: 2,
      migrations: [
        {
          version: 2,
          migrate: (old) => {
            const o = old as Record<string, unknown>;
            return { ...o, count: 99 };
          },
        },
      ],
      parse: parseDoc,
    });
    const doc = await storeV2.load();
    expect(doc.count).toBe(99);
    expect(doc.name).toBe('v1');
  });
});

describe('createDocumentStore — corrupt-data fallback', () => {
  test('unparseable JSON falls back silently to parse(undefined)', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', 'not-valid-json{{{');

    const store = makeStore(adapter);
    const doc = await store.load();
    expect(doc).toEqual(defaultDoc());
  });

  test('valid JSON that is not an envelope falls back silently', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', JSON.stringify({ wrong: 'shape' }));

    const store = makeStore(adapter);
    const doc = await store.load();
    expect(doc).toEqual(defaultDoc());
  });
});

describe('createDocumentStore — F059: never persist over an unmigratable document', () => {
  test('stored version newer than the app: load() returns defaults but leaves the stored bytes byte-identical', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 99,
      data: { name: 'precious', count: 12345, active: true },
    });
    await adapter.set('test:doc', originalRaw);

    const store = makeStore(adapter); // version: 1 — stored version 99 is "backwards"
    const doc = await store.load();

    expect(doc).toEqual(defaultDoc());
    // The load-bearing assertion: the adapter's bytes must be untouched, not
    // merely "some document survives" — byte-identical to what was stored.
    expect(await adapter.get('test:doc')).toBe(originalRaw);
  });

  test('a throwing consumer migration: load() returns defaults but leaves the stored bytes byte-identical', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 1,
      data: { name: 'precious', count: 7, active: false },
    });
    await adapter.set('test:doc', originalRaw);

    const store = createDocumentStore<TestDoc>({
      adapter,
      key: 'test:doc',
      version: 2,
      migrations: [
        {
          version: 2,
          migrate: () => {
            throw new Error('migration bug');
          },
        },
      ],
      parse: parseDoc,
    });
    const doc = await store.load();

    expect(doc).toEqual(defaultDoc());
    expect(await adapter.get('test:doc')).toBe(originalRaw);
  });

  test('unmigratable fallback is not cached as if it were persisted — a later store that can read it recovers the original', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 99,
      data: { name: 'precious', count: 12345, active: true },
    });
    await adapter.set('test:doc', originalRaw);

    const rollback = makeStore(adapter); // version 1, can't read version 99
    await rollback.load();

    // A later run with a store that CAN read version 99 (e.g. reinstalling the
    // newer build) recovers the original data untouched.
    const recovered = createDocumentStore<TestDoc>({
      adapter,
      key: 'test:doc',
      version: 99,
      parse: parseDoc,
    });
    const doc = await recovered.load();
    expect(doc).toEqual({ name: 'precious', count: 12345, active: true });
  });

  test('malformed (non-envelope) data is still persisted over, unlike an unmigratable envelope', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', 'not-valid-json{{{');

    const store = makeStore(adapter);
    await store.load();

    // Unlike the unmigratable case, malformed data was never readable to begin
    // with, so the existing behavior (persist the defaults) is unchanged.
    expect(await adapter.get('test:doc')).not.toBe('not-valid-json{{{');
  });
});

describe('createDocumentStore — load() never throws on an adapter failure', () => {
  function failingAdapter(fail: { get?: boolean; set?: boolean }): {
    adapter: StorageAdapter;
    inner: StorageAdapter;
    setKeys: string[];
  } {
    const inner = createMemoryAdapter();
    const setKeys: string[] = [];
    const adapter: StorageAdapter = {
      ...inner,
      get(key) {
        return fail.get ? Promise.reject(new Error('get failed')) : inner.get(key);
      },
      set(key, value) {
        setKeys.push(key);
        return fail.set ? Promise.reject(new Error('set failed')) : inner.set(key, value);
      },
    };
    return { adapter, inner, setKeys };
  }

  function seededStore(adapter: StorageAdapter) {
    return createDocumentStore<TestDoc>({
      adapter,
      key: 'test:doc',
      version: 1,
      parse: parseDoc,
      onFirstRun: (doc) => ({ ...doc, name: 'seeded' }),
    });
  }

  const seeded: TestDoc = { name: 'seeded', count: 0, active: false };

  test('adapter.get rejects: returns parse(undefined) → onFirstRun and writes nothing', async () => {
    const { adapter, inner, setKeys } = failingAdapter({ get: true });
    const stored = JSON.stringify({
      version: 1,
      data: { name: 'precious', count: 9, active: true },
    });
    await inner.set('test:doc', stored);

    const store = seededStore(adapter);
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(setKeys).toEqual([]);
    expect(await inner.get('test:doc')).toBe(stored);
  });

  test('adapter.get throws synchronously: same fallback', async () => {
    const adapter: StorageAdapter = {
      ...createMemoryAdapter(),
      get() {
        throw new Error('get threw');
      },
    };
    expect(await seededStore(adapter).load()).toEqual(seeded);
  });

  test('adapter.set rejects on first run: returns the seeded document', async () => {
    const { adapter, inner, setKeys } = failingAdapter({ set: true });

    const store = seededStore(adapter);
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(setKeys).toEqual(['test:doc']);
    expect(await inner.get('test:doc')).toBeNull();
  });

  test('adapter.set rejects over a malformed document: returns the seeded document', async () => {
    const { adapter, inner } = failingAdapter({ set: true });
    await inner.set('test:doc', 'not-valid-json{{{');

    const store = seededStore(adapter);
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(await inner.get('test:doc')).toBe('not-valid-json{{{');
  });

  test('save() and importJSON() still reject when adapter.set rejects', async () => {
    const { adapter } = failingAdapter({ set: true });
    const store = seededStore(adapter);
    await store.load();
    await expect(store.save(defaultDoc())).rejects.toThrow('set failed');
    await expect(store.importJSON(store.exportJSON())).rejects.toThrow('set failed');
  });
});

describe('createDocumentStore — exportJSON / importJSON', () => {
  test('exportJSON before load() throws', () => {
    expect(() => makeStore().exportJSON()).toThrow('called before load()');
  });

  test('export → import round-trip restores value on a fresh store', async () => {
    const store = makeStore();
    await store.load();
    await store.save({ name: 'exported', count: 3, active: true });

    const json = store.exportJSON();

    const adapter2 = createMemoryAdapter();
    const store2 = createDocumentStore<TestDoc>({
      adapter: adapter2,
      key: 'test:doc',
      version: 1,
      parse: parseDoc,
    });
    const imported = await store2.importJSON(json);
    expect(imported).toEqual({ name: 'exported', count: 3, active: true });
    expect(store2.get()).toEqual(imported);
  });

  test('importJSON persists so a subsequent load() sees the value', async () => {
    const store = makeStore();
    await store.load();
    await store.save({ name: 'orig', count: 5, active: false });
    const json = store.exportJSON();

    const adapter2 = createMemoryAdapter();
    const storeA = createDocumentStore<TestDoc>({
      adapter: adapter2,
      key: 'test:doc',
      version: 1,
      parse: parseDoc,
    });
    await storeA.importJSON(json);

    const storeB = createDocumentStore<TestDoc>({
      adapter: adapter2,
      key: 'test:doc',
      version: 1,
      parse: parseDoc,
    });
    const loaded = await storeB.load();
    expect(loaded).toEqual({ name: 'orig', count: 5, active: false });
  });

  test('importJSON with corrupt JSON falls back to parse(undefined) and persists', async () => {
    const adapter = createMemoryAdapter();
    const store = makeStore(adapter);
    const imported = await store.importJSON('not-valid-json{{{');
    expect(imported).toEqual(defaultDoc());
    expect(store.get()).toEqual(defaultDoc());

    const store2 = makeStore(adapter);
    expect(await store2.load()).toEqual(defaultDoc());
  });
});

describe('createDocumentStore — writes only the document key', () => {
  function recordingAdapter(): { adapter: StorageAdapter; setKeys: string[] } {
    const inner = createMemoryAdapter();
    const setKeys: string[] = [];
    const adapter: StorageAdapter = {
      ...inner,
      set(key, value) {
        setKeys.push(key);
        return inner.set(key, value);
      },
    };
    return { adapter, setKeys };
  }

  test('first-run load() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    await makeStore(adapter).load();
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('load() over a malformed envelope sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    await adapter.set('test:doc', 'not-valid-json{{{');
    setKeys.length = 0;

    await makeStore(adapter).load();
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('save() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const store = makeStore(adapter);
    await store.load();
    setKeys.length = 0;

    await store.save({ name: 'saved', count: 7, active: true });
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('importJSON() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const json = JSON.stringify({ version: 1, data: { name: 'in', count: 1, active: true } });

    await makeStore(adapter).importJSON(json);
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });
});
