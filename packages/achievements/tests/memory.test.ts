import { describe, expect, test } from 'bun:test';
import {
  type AchievementsStore,
  createMemoryAchievements,
  createStorageAchievements,
} from '../src/memory.js';
import type { AchievementState } from '../src/provider.js';

/** Fake async KV store backed by a Map, recording writes for assertions. */
function makeStore(): AchievementsStore & { map: Map<string, string>; sets: number } {
  const map = new Map<string, string>();
  return {
    map,
    sets: 0,
    async get(key: string): Promise<string | null> {
      return map.get(key) ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      this.sets += 1;
      map.set(key, value);
    },
  };
}

/** Store whose first `get` rejects with `error` and every later one serves `saved`. */
function makeFlakyStore(
  error: Error,
  saved: string,
): AchievementsStore & { gets: number; sets: string[] } {
  const store = {
    gets: 0,
    sets: [] as string[],
    async get(): Promise<string | null> {
      store.gets += 1;
      if (store.gets === 1) throw error;
      return saved;
    },
    async set(_key: string, value: string): Promise<void> {
      store.sets.push(value);
    },
  };
  return store;
}

/** Store whose first `set` rejects with `error` and writes nothing; every later one lands. */
function makeFailingFirstWriteStore(
  error: Error,
): AchievementsStore & { map: Map<string, string>; attempts: number } {
  const map = new Map<string, string>();
  const store = {
    map,
    attempts: 0,
    async get(key: string): Promise<string | null> {
      return map.get(key) ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      store.attempts += 1;
      if (store.attempts === 1) throw error;
      map.set(key, value);
    },
  };
  return store;
}

/**
 * Store whose first `set` stays pending until `releaseFirst()`; later ones land at once.
 * So an unserialized second write would land before the first and be overwritten by it.
 */
function makeSlowFirstWriteStore(): AchievementsStore & {
  map: Map<string, string>;
  started: string[];
  maxInFlight: number;
  releaseFirst(): void;
} {
  const map = new Map<string, string>();
  let inFlight = 0;
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  const store = {
    map,
    started: [] as string[],
    maxInFlight: 0,
    releaseFirst: () => release(),
    async get(key: string): Promise<string | null> {
      return map.get(key) ?? null;
    },
    async set(key: string, value: string): Promise<void> {
      const first = store.started.length === 0;
      store.started.push(value);
      inFlight += 1;
      store.maxInFlight = Math.max(store.maxInFlight, inFlight);
      if (first) await gate;
      map.set(key, value);
      inFlight -= 1;
    },
  };
  return store;
}

const idsOf = (payload: string | undefined): string[] =>
  (JSON.parse(payload ?? '[]') as AchievementState[]).map((s) => s.id);

const SAVED: readonly AchievementState[] = [
  { id: 'a', unlocked: true, progress: 1, unlockedAt: 100 },
  { id: 'b', unlocked: false, progress: 0.2 },
];

describe('createMemoryAchievements', () => {
  test('unlock with no progress arg fully unlocks and stamps unlockedAt', async () => {
    const a = createMemoryAchievements({ now: () => 1000 });
    await a.unlock('first_blood');
    expect(await a.getState('first_blood')).toEqual({
      id: 'first_blood',
      unlocked: true,
      progress: 1,
      unlockedAt: 1000,
    });
  });

  test('progress is monotonic — a lower value is ignored', async () => {
    const a = createMemoryAchievements();
    await a.unlock('marathon', 0.5);
    await a.unlock('marathon', 0.2);
    expect(await a.getState('marathon')).toEqual({
      id: 'marathon',
      unlocked: false,
      progress: 0.5,
    });
  });

  test('reaching progress 1 latches unlocked and sets unlockedAt', async () => {
    const a = createMemoryAchievements({ now: () => 4242 });
    await a.unlock('done', 1);
    const s = await a.getState('done');
    expect(s.unlocked).toBe(true);
    expect(s.progress).toBe(1);
    expect(s.unlockedAt).toBe(4242);
  });

  test('re-unlock is a no-op — original unlockedAt is preserved', async () => {
    let t = 1000;
    const a = createMemoryAchievements({
      now: () => {
        const v = t;
        t = 2000;
        return v;
      },
    });
    await a.unlock('winner');
    await a.unlock('winner');
    const s = await a.getState('winner');
    expect(s.unlockedAt).toBe(1000);
    expect(s.progress).toBe(1);
    expect(s.unlocked).toBe(true);
  });

  test('progress above 1 clamps to 1 and unlocks', async () => {
    const a = createMemoryAchievements({ now: () => 7 });

    await a.unlock('over', 2);
    expect(await a.getState('over')).toEqual({
      id: 'over',
      unlocked: true,
      progress: 1,
      unlockedAt: 7,
    });
  });

  test('progress below 0 clamps to 0', async () => {
    const a = createMemoryAchievements({ now: () => 7 });

    await a.unlock('under', -1);
    expect(await a.getState('under')).toEqual({ id: 'under', unlocked: false, progress: 0 });
  });

  test('NaN progress is treated as 0', async () => {
    const a = createMemoryAchievements({ now: () => 7 });

    await a.unlock('nan', Number.NaN);
    expect(await a.getState('nan')).toEqual({ id: 'nan', unlocked: false, progress: 0 });
  });

  test('infinite progress is treated as 0, not clamped to 1', async () => {
    const a = createMemoryAchievements({ now: () => 7 });

    await a.unlock('inf', Number.POSITIVE_INFINITY);
    expect(await a.getState('inf')).toEqual({ id: 'inf', unlocked: false, progress: 0 });

    await a.unlock('neg_inf', Number.NEGATIVE_INFINITY);
    expect(await a.getState('neg_inf')).toEqual({ id: 'neg_inf', unlocked: false, progress: 0 });
  });

  test('getState returns the default for an untracked id', async () => {
    const a = createMemoryAchievements();
    expect(await a.getState('ghost')).toEqual({ id: 'ghost', unlocked: false, progress: 0 });
  });

  test('getAll reflects all tracked achievements', async () => {
    const a = createMemoryAchievements({ now: () => 100 });
    await a.unlock('a', 1);
    await a.unlock('b', 0.3);
    const all = await a.getAll();
    expect(all).toEqual([
      { id: 'a', unlocked: true, progress: 1, unlockedAt: 100 },
      { id: 'b', unlocked: false, progress: 0.3 },
    ]);
  });

  test('mutating a state from getState or getAll leaves the provider unchanged', async () => {
    const a = createMemoryAchievements();
    await a.unlock('x', 0.2);

    const one = await a.getState('x');
    one.unlocked = true;
    one.progress = 1;
    for (const state of await a.getAll()) {
      state.unlocked = true;
      state.progress = 1;
    }

    expect(await a.getState('x')).toEqual({ id: 'x', unlocked: false, progress: 0.2 });
    expect(await a.getAll()).toEqual([{ id: 'x', unlocked: false, progress: 0.2 }]);
  });
});

describe('createStorageAchievements', () => {
  test('mutating a state from getState or getAll is not persisted by a later unlock', async () => {
    const store = makeStore();
    const a = createStorageAchievements(store, { now: () => 1000 });
    await a.unlock('x', 0.2);

    const one = await a.getState('x');
    one.unlocked = true;
    one.progress = 1;
    for (const state of await a.getAll()) {
      state.unlocked = true;
      state.progress = 1;
    }
    await a.unlock('y');

    expect(await a.getState('x')).toEqual({ id: 'x', unlocked: false, progress: 0.2 });
    expect(JSON.parse(store.map.get('flare.achievements') ?? '[]')).toEqual([
      { id: 'x', unlocked: false, progress: 0.2 },
      { id: 'y', unlocked: true, progress: 1, unlockedAt: 1000 },
    ]);
  });

  test('round-trips through the store and rehydrates in a new provider', async () => {
    const store = makeStore();

    const a = createStorageAchievements(store, { now: () => 1000 });
    await a.unlock('persisted');
    expect(store.sets).toBe(1);

    const b = createStorageAchievements(store, { now: () => 9999 });
    expect(await b.getState('persisted')).toEqual({
      id: 'persisted',
      unlocked: true,
      progress: 1,
      unlockedAt: 1000,
    });
  });

  test('monotonic progress survives a reload', async () => {
    const store = makeStore();

    const a = createStorageAchievements(store);
    await a.unlock('climb', 0.6);

    const b = createStorageAchievements(store);
    await b.unlock('climb', 0.3);
    expect(await b.getState('climb')).toEqual({
      id: 'climb',
      unlocked: false,
      progress: 0.6,
    });
  });

  test('a corrupt payload hydrates empty', async () => {
    const store = makeStore();
    store.map.set('flare.achievements', '{not json');

    const a = createStorageAchievements(store);
    expect(await a.getAll()).toEqual([]);
  });

  test('concurrent unlocks serialize their writes, so a slow first write cannot clobber later ones', async () => {
    const store = makeSlowFirstWriteStore();
    const a = createStorageAchievements(store, { now: () => 1 });

    const pending = Promise.all([a.unlock('x', 1), a.unlock('y', 1), a.unlock('z', 0.4)]);

    // A macrotask later every unlock has run as far as it can: only the first write may be out.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(store.started.map(idsOf)).toEqual([['x']]);

    store.releaseFirst();
    await pending;

    expect(store.maxInFlight).toBe(1);
    expect(store.started.map(idsOf)).toEqual([['x'], ['x', 'y'], ['x', 'y', 'z']]);
    expect(idsOf(store.map.get('flare.achievements'))).toEqual(['x', 'y', 'z']);

    const all = await a.getAll();
    expect(all).toHaveLength(3);
    expect(all.map((s) => s.id).sort()).toEqual(['x', 'y', 'z']);
    expect(await a.getState('x')).toEqual({ id: 'x', unlocked: true, progress: 1, unlockedAt: 1 });
    expect(await a.getState('z')).toEqual({ id: 'z', unlocked: false, progress: 0.4 });
  });

  test('uses a custom persistence key', async () => {
    const store = makeStore();
    const a = createStorageAchievements(store, { key: 'custom.key', now: () => 5 });
    await a.unlock('k', 1);
    expect(store.map.has('custom.key')).toBe(true);
    expect(store.map.has('flare.achievements')).toBe(false);
  });

  test('a rejected store.get rejects that call; the next call retries and hydrates', async () => {
    const store = makeFlakyStore(new Error('io'), JSON.stringify(SAVED));
    const a = createStorageAchievements(store);

    await expect(a.getAll()).rejects.toThrow('io');
    expect(await a.getAll()).toEqual(SAVED);
    expect(store.sets).toEqual([]);
    expect(store.gets).toBe(2);
  });

  test('a rejected hydration writes nothing; the retried unlock merges into the saved array', async () => {
    const store = makeFlakyStore(new Error('io'), JSON.stringify(SAVED));
    const a = createStorageAchievements(store, { now: () => 5 });

    await expect(a.unlock('b', 0.3)).rejects.toThrow('io');
    expect(store.sets).toEqual([]);

    await a.unlock('b', 0.3);
    expect(store.sets).toHaveLength(1);
    expect(JSON.parse(store.sets[0] ?? '')).toEqual([
      { id: 'a', unlocked: true, progress: 1, unlockedAt: 100 },
      { id: 'b', unlocked: false, progress: 0.3 },
    ]);
  });

  test('a rejected store.set rejects that unlock; a later unlock still runs and persists', async () => {
    const store = makeFailingFirstWriteStore(new Error('disk full'));
    const a = createStorageAchievements(store, { now: () => 5 });

    await expect(a.unlock('x')).rejects.toThrow('disk full');
    expect(store.attempts).toBe(1);
    expect(store.map.has('flare.achievements')).toBe(false);

    await a.unlock('y');
    expect(store.attempts).toBe(2);
    expect(idsOf(store.map.get('flare.achievements'))).toContain('y');
    expect(await a.getState('y')).toEqual({ id: 'y', unlocked: true, progress: 1, unlockedAt: 5 });
  });

  test('concurrent callers share one failed hydration; the next call reads exactly once more', async () => {
    const store = makeFlakyStore(new Error('io'), '[]');
    const a = createStorageAchievements(store);

    const settled = await Promise.allSettled([a.getAll(), a.getState('x')]);
    expect(settled.map((r) => r.status)).toEqual(['rejected', 'rejected']);
    expect(store.gets).toBe(1);

    expect(await a.getAll()).toEqual([]);
    expect(store.gets).toBe(2);
  });
});
