import { describe, expect, test } from 'bun:test';
import type { StorageAdapter } from '../src/adapter.js';
import type { DocumentStoreOptions } from '../src/document-store.js';
import { createDocumentStore } from '../src/document-store.js';
import { createMemoryAdapter } from '../src/memory-adapter.js';
import { recordingAdapter } from './support/recording-adapter.js';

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

function makeStore(overrides: Partial<DocumentStoreOptions<TestDoc>> = {}) {
  return createDocumentStore<TestDoc>({
    adapter: createMemoryAdapter(),
    key: 'test:doc',
    version: 1,
    parse: parseDoc,
    ...overrides,
  });
}

const seeded: TestDoc = { name: 'seeded', count: 0, active: false };

function seededStore(adapter: StorageAdapter) {
  return makeStore({ adapter, onFirstRun: (doc) => ({ ...doc, name: 'seeded' }) });
}

describe('createDocumentStore — validation', () => {
  test('throws on non-positive version', () => {
    expect(() => makeStore({ version: 0 })).toThrow('version must be a positive integer');
  });

  test('throws on non-integer version', () => {
    expect(() => makeStore({ version: 1.5 })).toThrow('version must be a positive integer');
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
    const store = makeStore({ onFirstRun: (d) => ({ ...d, name: 'seeded', active: true }) });
    const doc = await store.load();
    expect(doc.name).toBe('seeded');
    expect(doc.active).toBe(true);
  });

  test('onFirstRun result is persisted so a second load() returns it', async () => {
    const adapter = createMemoryAdapter();
    const store1 = makeStore({ adapter, onFirstRun: (d) => ({ ...d, count: 42 }) });
    await store1.load();

    const store2 = makeStore({ adapter });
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

    const store1 = makeStore({ adapter });
    await store1.load();
    await store1.save({ name: 'saved', count: 7, active: true });

    const store2 = makeStore({ adapter });
    const doc = await store2.load();
    expect(doc).toEqual({ name: 'saved', count: 7, active: true });
  });
});

describe('createDocumentStore — migrations', () => {
  test('migration runs when stored version is older', async () => {
    const adapter = createMemoryAdapter();

    const storeV1 = makeStore({ adapter });
    await storeV1.load();
    await storeV1.save({ name: 'v1', count: 0, active: false });

    const storeV2 = makeStore({
      adapter,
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

    const store = makeStore({ adapter });
    const doc = await store.load();
    expect(doc).toEqual(defaultDoc());
  });

  test('valid JSON that is not an envelope falls back silently', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', JSON.stringify({ wrong: 'shape' }));

    const store = makeStore({ adapter });
    const doc = await store.load();
    expect(doc).toEqual(defaultDoc());
  });

  test.each([
    ['unparseable JSON', 'not-valid-json{{{'],
    ['valid JSON that is not an envelope', JSON.stringify({ wrong: 'shape' })],
  ])('%s: onFirstRun seeds the fallback, which is persisted', async (_kind, raw) => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', raw);

    const store = seededStore(adapter);
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(await adapter.get('test:doc')).toBe(JSON.stringify({ version: 1, data: seeded }));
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

    const store = makeStore({ adapter }); // version: 1 — stored version 99 is "backwards"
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

    const store = makeStore({
      adapter,
      version: 2,
      migrations: [
        {
          version: 2,
          migrate: () => {
            throw new Error('migration bug');
          },
        },
      ],
    });
    const doc = await store.load();

    expect(doc).toEqual(defaultDoc());
    expect(await adapter.get('test:doc')).toBe(originalRaw);
  });

  test('stored version newer than the app: onFirstRun seeds the fallback, which is not persisted', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 99,
      data: { name: 'precious', count: 12345, active: true },
    });
    await adapter.set('test:doc', originalRaw);

    const store = seededStore(adapter);
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(await adapter.get('test:doc')).toBe(originalRaw);
  });

  test('a throwing consumer migration: onFirstRun seeds the fallback, which is not persisted', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 1,
      data: { name: 'precious', count: 7, active: false },
    });
    await adapter.set('test:doc', originalRaw);

    const store = makeStore({
      adapter,
      version: 2,
      migrations: [
        {
          version: 2,
          migrate: () => {
            throw new Error('migration bug');
          },
        },
      ],
      onFirstRun: (d) => ({ ...d, name: 'seeded' }),
    });
    const doc = await store.load();

    expect(doc).toEqual(seeded);
    expect(store.get()).toEqual(seeded);
    expect(await adapter.get('test:doc')).toBe(originalRaw);
  });

  test('after an unmigratable load(), a later store that can read the stored version recovers the original', async () => {
    const adapter = createMemoryAdapter();
    const originalRaw = JSON.stringify({
      version: 99,
      data: { name: 'precious', count: 12345, active: true },
    });
    await adapter.set('test:doc', originalRaw);

    const rollback = makeStore({ adapter }); // version 1, can't read version 99
    await rollback.load();

    // A later run with a store that CAN read version 99 (e.g. reinstalling the
    // newer build) recovers the original data untouched.
    const recovered = makeStore({ adapter, version: 99 });
    const doc = await recovered.load();
    expect(doc).toEqual({ name: 'precious', count: 12345, active: true });
  });

  test('malformed (non-envelope) data is still persisted over, unlike an unmigratable envelope', async () => {
    const adapter = createMemoryAdapter();
    await adapter.set('test:doc', 'not-valid-json{{{');

    const store = makeStore({ adapter });
    await store.load();

    // Unlike the unmigratable case, malformed data was never readable to begin
    // with, so the existing behavior (persist the defaults) is unchanged.
    expect(await adapter.get('test:doc')).toBe(JSON.stringify({ version: 1, data: defaultDoc() }));
  });
});

describe('createDocumentStore — adapter failures in load()', () => {
  const stored = JSON.stringify({
    version: 1,
    data: { name: 'precious', count: 9, active: true },
  });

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

  test('adapter.get rejects: load() rejects with that error, caches nothing, writes nothing', async () => {
    const fail = { get: true };
    const { adapter, inner, setKeys } = failingAdapter(fail);
    await inner.set('test:doc', stored);

    const store = seededStore(adapter);

    await expect(store.load()).rejects.toThrow('get failed');
    expect(() => store.get()).toThrow('called before load()');
    expect(setKeys).toEqual([]);
    expect(await inner.get('test:doc')).toBe(stored);

    fail.get = false;
    expect(await store.load()).toEqual({ name: 'precious', count: 9, active: true });
    expect(store.get()).toEqual({ name: 'precious', count: 9, active: true });
  });

  test('adapter.get throws synchronously: load() returns a promise that rejects with that error', async () => {
    const inner = createMemoryAdapter();
    await inner.set('test:doc', stored);
    const error = new Error('get threw');
    let failing = true;
    const setKeys: string[] = [];
    const adapter: StorageAdapter = {
      ...inner,
      get(key) {
        if (failing) throw error;
        return inner.get(key);
      },
      set(key, value) {
        setKeys.push(key);
        return inner.set(key, value);
      },
    };

    const store = seededStore(adapter);
    // Called outside expect(): a synchronous throw from load() would fail the
    // test here, before the rejection assertion runs.
    const pending = store.load();

    await expect(pending).rejects.toBe(error);
    expect(() => store.get()).toThrow('called before load()');
    expect(setKeys).toEqual([]);
    expect(await inner.get('test:doc')).toBe(stored);

    failing = false;
    expect(await store.load()).toEqual({ name: 'precious', count: 9, active: true });
    expect(store.get()).toEqual({ name: 'precious', count: 9, active: true });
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

    const store2 = makeStore();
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
    const storeA = makeStore({ adapter: adapter2 });
    await storeA.importJSON(json);

    const storeB = makeStore({ adapter: adapter2 });
    const loaded = await storeB.load();
    expect(loaded).toEqual({ name: 'orig', count: 5, active: false });
  });

  test('importJSON with corrupt JSON falls back to parse(undefined) and persists', async () => {
    const adapter = createMemoryAdapter();
    const store = makeStore({ adapter });
    const imported = await store.importJSON('not-valid-json{{{');
    expect(imported).toEqual(defaultDoc());
    expect(store.get()).toEqual(defaultDoc());

    const store2 = makeStore({ adapter });
    expect(await store2.load()).toEqual(defaultDoc());
  });

  test('importJSON of an envelope newer than the store falls back to parse(undefined) and persists it over the stored document', async () => {
    const adapter = createMemoryAdapter();
    const store = makeStore({ adapter });
    await store.load();
    await store.save({ name: 'before', count: 1, active: true });

    const imported = await store.importJSON(
      JSON.stringify({ version: 99, data: { name: 'future', count: 5, active: true } }),
    );

    expect(imported).toEqual(defaultDoc());
    expect(store.get()).toEqual(defaultDoc());
    expect(await adapter.get('test:doc')).toBe(JSON.stringify({ version: 1, data: defaultDoc() }));
  });
});

describe('createDocumentStore — writes only the document key', () => {
  test('first-run load() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    await makeStore({ adapter }).load();
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('load() over a malformed envelope sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    await adapter.set('test:doc', 'not-valid-json{{{');
    setKeys.length = 0;

    await makeStore({ adapter }).load();
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('save() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const store = makeStore({ adapter });
    await store.load();
    setKeys.length = 0;

    await store.save({ name: 'saved', count: 7, active: true });
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });

  test('importJSON() sets only the document key', async () => {
    const { adapter, setKeys } = recordingAdapter();
    const json = JSON.stringify({ version: 1, data: { name: 'in', count: 1, active: true } });

    await makeStore({ adapter }).importJSON(json);
    expect(setKeys).toEqual(['test:doc']);
    expect(await adapter.keys()).toEqual(['test:doc']);
  });
});
