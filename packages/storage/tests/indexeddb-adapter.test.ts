import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { createIndexedDbAdapter } from '../src/indexeddb-adapter.js';
import { describeAdapterContract } from './support/adapter-contract.js';
import type { FakeIndexedDB, FakeOpenRequest } from './support/fake-indexeddb.js';
import { makeFakeIndexedDB } from './support/fake-indexeddb.js';

const g = globalThis as { indexedDB?: unknown };
let prevIndexedDB: unknown;
let fake: FakeIndexedDB;

// Every test starts on a fresh fake; one that needs a different global assigns
// it in the test body and still gets the original back afterwards.
beforeEach(() => {
  prevIndexedDB = g.indexedDB;
  fake = makeFakeIndexedDB();
  g.indexedDB = fake;
});

afterEach(() => {
  g.indexedDB = prevIndexedDB;
});

/** Opens a connection the way code outside the adapter would: it does not close on `versionchange`. */
function openForeign(name: string): Promise<{ close(): void }> {
  return new Promise((resolve, reject) => {
    const req = fake.open(name);
    req.onsuccess = () => resolve(req.result as { close(): void });
    req.onerror = () => reject(req.error);
  });
}

/** Opens a connection the way a tab on 0.5.1 holds one: `open(name, 1)`, kept, with no `versionchange` handler. */
function openStale(name: string): Promise<{ close(): void }> {
  return new Promise((resolve, reject) => {
    const req = fake.open(name, 1);
    req.onupgradeneeded = () => {
      (req.result as { createObjectStore(store: string): void }).createObjectStore('kv');
    };
    req.onsuccess = () => resolve(req.result as { close(): void });
    req.onerror = () => reject(req.error);
  });
}

// A blocked upgrade is remembered by database name for as long as it waits. A
// test that fails before it lets the upgrade through would leave that name
// rejecting in every later test, so each of these tests has its own.
let blockedDbCount = 0;
const blockedDbName = (): string => `blocked-db-${blockedDbCount++}`;

const tick = (ms = 0): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * What `promise` rejects with, or 'resolved'. Handled from the start, so a
 * rejection that arrives before the test looks at it is not an unhandled one.
 */
function rejection(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => 'resolved',
    (err: unknown) => err,
  );
}

/** Changes each connection an open request yields before the adapter sees it. */
function patchConnection(
  req: FakeOpenRequest,
  patch: (connection: { transaction: unknown; createObjectStore: unknown }) => void,
): FakeOpenRequest {
  let connection: unknown;
  Object.defineProperty(req, 'result', {
    get: () => connection,
    set: (value: { transaction: unknown; createObjectStore: unknown }) => {
      patch(value);
      connection = value;
    },
  });
  return req;
}

/**
 * Resolves 'pending' when `promise` has not settled after `ms`: by default, long
 * enough for the fake's queued work to have run.
 */
async function settledOrPending<T>(promise: Promise<T>, ms = 20): Promise<T | 'pending'> {
  const pending = new Promise<'pending'>((resolve) => {
    setTimeout(() => resolve('pending'), ms);
  });
  return Promise.race([promise, pending]);
}

// One database per adapter: two adapters on the same database and store share
// their data by design, so that is not what "independent" means here.
let contractDbCount = 0;
describeAdapterContract('indexeddb-adapter', () =>
  createIndexedDbAdapter(`contract-db-${contractDbCount++}`, 'kv'),
);

describe('indexeddb-adapter', () => {
  test('throws a descriptive error when indexedDB is not available', async () => {
    g.indexedDB = undefined;
    const a = createIndexedDbAdapter();
    await expect(a.get('k')).rejects.toThrow(/indexedDB is not available/);
  });

  test('a failed open is not cached — the next call opens again', async () => {
    let opens = 0;
    g.indexedDB = {
      open: (name: string, version?: number) => {
        opens += 1;
        if (opens > 1) return fake.open(name, version);
        const req: FakeOpenRequest = {
          onsuccess: null,
          onerror: null,
          onupgradeneeded: null,
          onblocked: null,
          result: undefined,
          error: new Error('open failed'),
        };
        queueMicrotask(() => {
          req.onerror?.({});
        });
        return req;
      },
    };
    const a = createIndexedDbAdapter('test-db', 'kv');
    await expect(a.get('k')).rejects.toThrow('open failed');
    await a.set('k', 'v');
    expect(await a.get('k')).toBe('v');
    expect(opens).toBe(2);
  });
});

describe('indexeddb-adapter — more than one store in a database', () => {
  test('a second store name is created, and each store keeps its own data', async () => {
    const saves = createIndexedDbAdapter('my-game', 'saves');
    const settings = createIndexedDbAdapter('my-game', 'settings');
    await saves.set('slot:1', 'x');
    await settings.set('settings', '{}');
    await saves.set('slot:2', 'y');

    expect(await settings.get('settings')).toBe('{}');
    expect(await settings.keys()).toEqual(['settings']);
    expect((await saves.keys()).sort()).toEqual(['slot:1', 'slot:2']);
    expect(await saves.get('slot:1')).toBe('x');
  });

  test('a store name added to an existing database is created without touching the old store', async () => {
    await createIndexedDbAdapter('my-game', 'kv').set('slot:auto', 'old save');
    expect(fake.version('my-game')).toBe(1);
    // A new page load: the old adapter and its connection are gone.
    fake.forceClose('my-game', { silent: true });

    const renamed = createIndexedDbAdapter('my-game', 'saves');
    expect(await renamed.get('slot:auto')).toBeNull();
    await renamed.set('slot:auto', 'new save');
    expect(fake.version('my-game')).toBe(2);
    expect(await createIndexedDbAdapter('my-game', 'kv').get('slot:auto')).toBe('old save');
  });

  test('a database whose version was raised opens again on a later load', async () => {
    await createIndexedDbAdapter('my-game', 'kv').set('a', '1');
    await createIndexedDbAdapter('my-game', 'saves').set('b', '2');
    expect(fake.version('my-game')).toBe(2);
    fake.forceClose('my-game', { silent: true });

    expect(await createIndexedDbAdapter('my-game', 'kv').get('a')).toBe('1');
    expect(await createIndexedDbAdapter('my-game', 'saves').get('b')).toBe('2');
    expect(fake.version('my-game')).toBe(2);
  });

  test('several new store names opened at the same moment are all created', async () => {
    await createIndexedDbAdapter('my-game', 'kv').set('a', '1');
    const names = ['saves', 'settings', 'stats'];
    const adapters = names.map((name) => createIndexedDbAdapter('my-game', name));
    await Promise.all(adapters.map((adapter, i) => adapter.set('who', names[i]!)));
    expect(await Promise.all(adapters.map((adapter) => adapter.get('who')))).toEqual(names);
    expect(await createIndexedDbAdapter('my-game', 'kv').get('a')).toBe('1');
  });

  test('an adapter gives up its connection so that another can create its store, then reopens', async () => {
    const saves = createIndexedDbAdapter('my-game', 'saves');
    await saves.set('slot:1', 'x');
    expect(fake.connectionCount('my-game')).toBe(1);

    const settings = createIndexedDbAdapter('my-game', 'settings');
    await settings.set('settings', '{}');
    // Only the connection that upgraded is open: `saves` closed its own for it.
    expect(fake.connectionCount('my-game')).toBe(1);

    expect(await saves.get('slot:1')).toBe('x');
    expect(fake.connectionCount('my-game')).toBe(2);
  });

  test('a store is created while another adapter still has a write running', async () => {
    const saves = createIndexedDbAdapter('my-game', 'saves');
    await saves.set('slot:1', 'x');
    const settings = createIndexedDbAdapter('my-game', 'settings');
    const release = fake.holdTransactions();
    const running = saves.set('slot:2', 'y');
    const created = settings.set('settings', '{}');
    // The upgrade waits for the write: it neither fails nor goes ahead of it.
    expect(await settledOrPending(created)).toBe('pending');
    expect(fake.version('my-game')).toBe(1);

    release();
    await Promise.all([created, running]);
    expect(fake.version('my-game')).toBe(2);
    expect(await settings.get('settings')).toBe('{}');
    expect((await saves.keys()).sort()).toEqual(['slot:1', 'slot:2']);
  });

  test('creating a store while another connection stays open rejects, and works once it closes', async () => {
    const name = blockedDbName();
    const kv = createIndexedDbAdapter(name, 'kv');
    await kv.set('a', '1');
    const foreign = await openForeign(name);

    const saves = createIndexedDbAdapter(name, 'saves');
    const blocked = `creating the "saves" store in IndexedDB database "${name}" is blocked`;
    await expect(saves.set('slot:1', 'x')).rejects.toThrow(blocked);

    // The next open would wait behind the blocked upgrade: it rejects instead of hanging.
    const opensWhileBlocked = fake.opens();
    await expect(settledOrPending(saves.get('slot:1'))).rejects.toThrow(blocked);
    // So does an adapter of another store, which gave up its connection for the upgrade.
    await expect(settledOrPending(kv.get('a'))).rejects.toThrow(blocked);
    expect(fake.opens()).toBe(opensWhileBlocked);

    foreign.close();
    await new Promise((resolve) => setTimeout(resolve, 0));
    // The connection the blocked upgrade ended with was closed, not leaked.
    expect(fake.connectionCount(name)).toBe(0);
    await saves.set('slot:1', 'x');
    expect(await saves.get('slot:1')).toBe('x');
    expect(await kv.get('a')).toBe('1');
  });

  test('a call made after the upgrade is asked for and before it is known to be blocked rejects with it', async () => {
    const name = blockedDbName();
    const kv = createIndexedDbAdapter(name, 'kv');
    await kv.set('a', '1');
    const foreign = await openForeign(name);
    const other = createIndexedDbAdapter(name, 'kv');
    let inWindow: Promise<unknown> | null = null;
    g.indexedDB = {
      open: (name: string, version?: number) => {
        const req = fake.open(name, version);
        // The same turn as the open that raises the version: its `blocked` event has not arrived.
        if (version === 2 && inWindow === null) inWindow = rejection(other.get('a'));
        return req;
      },
    };
    const saves = createIndexedDbAdapter(name, 'saves');
    const blocked = `creating the "saves" store in IndexedDB database "${name}" is blocked`;
    await expect(saves.set('slot:1', 'x')).rejects.toThrow(blocked);
    if (inWindow === null) throw new Error('the version was never raised');
    expect(String(await settledOrPending(inWindow))).toMatch(blocked);
    // Its adapter is not left holding the open that waits behind the upgrade.
    await expect(settledOrPending(other.get('a'))).rejects.toThrow(blocked);
    await expect(settledOrPending(kv.get('a'))).rejects.toThrow(blocked);

    foreign.close();
    await tick();
    // Both abandoned opens were served and their connections closed.
    expect(fake.connectionCount(name)).toBe(0);
    expect(fake.version(name)).toBe(2);
    expect(await other.get('a')).toBe('1');
    await saves.set('slot:1', 'x');
    expect(await saves.get('slot:1')).toBe('x');
    expect(fake.version(name)).toBe(2);
  });

  test('a blocked upgrade rejects when the browser sends no blocked event (Firefox, the older connection stays open)', async () => {
    const name = blockedDbName();
    fake = makeFakeIndexedDB({ blockedEvent: 'firefox' });
    g.indexedDB = fake;
    // The stale tab opened the database before this page did.
    const stale = await openStale(name);
    const kv = createIndexedDbAdapter(name, 'kv');
    await kv.set('a', '1');

    const saves = createIndexedDbAdapter(name, 'saves');
    const blocked = `creating the "saves" store in IndexedDB database "${name}" is blocked`;
    const creating = rejection(saves.set('slot:1', 'x'));
    await tick(10);
    // `kv` gave up its connection; this open waits behind the upgrade.
    const queued = rejection(kv.get('a'));
    expect(await settledOrPending(creating)).toBe('pending');
    // Not a bare await: a call that never settles would stop the runner, not fail the test.
    expect(String(await settledOrPending(creating, 3000))).toMatch(blocked);
    expect(String(await settledOrPending(queued))).toMatch(blocked);
    const opensWhileBlocked = fake.opens();
    await expect(settledOrPending(kv.get('a'))).rejects.toThrow(blocked);
    await expect(settledOrPending(saves.get('slot:1'))).rejects.toThrow(blocked);
    expect(fake.opens()).toBe(opensWhileBlocked);

    stale.close();
    await tick();
    expect(fake.connectionCount(name)).toBe(0);
    expect(await kv.get('a')).toBe('1');
    await saves.set('slot:1', 'x');
    expect(await saves.get('slot:1')).toBe('x');
    expect(fake.version(name)).toBe(2);
  });

  test('an upgrade that is not blocked is not rejected later', async () => {
    const kv = createIndexedDbAdapter('my-game', 'kv');
    await kv.set('a', '1');
    const saves = createIndexedDbAdapter('my-game', 'saves');
    await saves.set('slot:1', 'x');
    await tick(1100);
    expect(await kv.get('a')).toBe('1');
    expect(await saves.get('slot:1')).toBe('x');
    await createIndexedDbAdapter('my-game', 'settings').set('settings', '{}');
    expect(fake.version('my-game')).toBe(3);
  });

  test('gives up with a clear error when the store never appears', async () => {
    let opens = 0;
    g.indexedDB = {
      open: (name: string, version?: number) => {
        opens += 1;
        return patchConnection(fake.open(name, version), (connection) => {
          connection.createObjectStore = () => {};
        });
      },
    };
    const a = createIndexedDbAdapter('my-game', 'kv');
    await expect(a.get('k')).rejects.toThrow(
      'could not create the "kv" store in IndexedDB database "my-game"',
    );
    expect(opens).toBeLessThan(20);
    expect(fake.connectionCount('my-game')).toBe(0);
  });
});

describe('indexeddb-adapter — a lost connection', () => {
  test('a connection the browser closed is replaced on the next call', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'v');
    expect(fake.opens()).toBe(1);

    fake.forceClose('my-game');
    expect(await a.get('k')).toBe('v');
    await a.set('k', 'w');
    expect(await a.get('k')).toBe('w');
    expect(fake.opens()).toBe(2);
  });

  test('a connection found closed with no event is replaced and the call retried', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'v');

    fake.forceClose('my-game', { silent: true });
    expect(await a.get('k')).toBe('v');
    fake.forceClose('my-game', { silent: true });
    await a.set('k', 'w');
    fake.forceClose('my-game', { silent: true });
    expect(await a.keys()).toEqual(['k']);
    fake.forceClose('my-game', { silent: true });
    await a.delete('k');
    fake.forceClose('my-game', { silent: true });
    await a.clear();
    expect(await a.get('k')).toBeNull();
    expect(fake.opens()).toBe(6);
  });

  test('a call is retried once only', async () => {
    const dead = new DOMException('The database connection is closing.', 'InvalidStateError');
    let opens = 0;
    g.indexedDB = {
      open: (name: string, version?: number) => {
        opens += 1;
        return patchConnection(fake.open(name, version), (connection) => {
          connection.transaction = () => {
            throw dead;
          };
        });
      },
    };
    const a = createIndexedDbAdapter('my-game', 'kv');
    await expect(a.get('k')).rejects.toBe(dead);
    expect(opens).toBe(2);
    // The first connection was closed; the second is the one the adapter now holds.
    expect(fake.connectionCount('my-game')).toBe(1);
  });
});

describe('indexeddb-adapter — a write is done when its transaction commits', () => {
  const quota = new DOMException('quota exceeded', 'QuotaExceededError');

  test('set rejects when the commit fails after the request succeeded', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'old');
    fake.failNextCommit(quota);
    await expect(a.set('k', 'new')).rejects.toBe(quota);
    expect(await a.get('k')).toBe('old');
    await a.set('k', 'new');
    expect(await a.get('k')).toBe('new');
  });

  test('delete rejects when the commit fails after the request succeeded', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'old');
    fake.failNextCommit(quota);
    await expect(a.delete('k')).rejects.toBe(quota);
    expect(await a.get('k')).toBe('old');
  });

  test('clear rejects when the commit fails after the request succeeded', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'old');
    fake.failNextCommit(quota);
    await expect(a.clear()).rejects.toBe(quota);
    expect(await a.keys()).toEqual(['k']);
  });

  test('a write whose request fails rejects with the request error', async () => {
    const a = createIndexedDbAdapter('my-game', 'kv');
    await a.set('k', 'old');
    const failure = new DOMException('bad value', 'DataError');
    fake.failNextRequest(failure);
    await expect(a.set('k', 'new')).rejects.toBe(failure);
    expect(await a.get('k')).toBe('old');
  });

  test('a transaction that has no commit events settles on its request', async () => {
    // The shape of a hand-written test double: requests fire, transactions never do.
    const data = new Map<string, string>();
    const request = (result: unknown) => {
      const req: { onsuccess: (() => void) | null; onerror: null; result: unknown; error: null } = {
        onsuccess: null,
        onerror: null,
        result,
        error: null,
      };
      queueMicrotask(() => req.onsuccess?.());
      return req;
    };
    const connection = {
      version: 1,
      objectStoreNames: { contains: () => true },
      createObjectStore: () => {},
      close: () => {},
      transaction: () => ({
        objectStore: () => ({
          get: (k: string) => request(data.get(k)),
          put: (v: string, k: string) => request(void data.set(k, v)),
          delete: (k: string) => request(void data.delete(k)),
          getAllKeys: () => request([...data.keys()]),
          clear: () => request(data.clear()),
        }),
      }),
    };
    g.indexedDB = { open: () => request(connection) };

    const a = createIndexedDbAdapter('my-game', 'kv');
    expect(await settledOrPending(a.set('k', 'v'))).toBeUndefined();
    expect(await a.get('k')).toBe('v');
    expect(await settledOrPending(a.delete('k'))).toBeUndefined();
    expect(await settledOrPending(a.clear())).toBeUndefined();
    expect(await a.keys()).toEqual([]);
  });
});
