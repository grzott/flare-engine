import { describe, expect, mock, test } from 'bun:test';

// Restore real @flare-engine/ecs before loading scene-snapshot.ts.
// The react/game-view.test.ts mock strips World to a class with no spawn().
type RealEcsModule = typeof import('@flare-engine/ecs');
type ComponentDef<T> = import('@flare-engine/ecs').ComponentDef<T>;
const _realEcs = (await import('../../ecs/src/index.js')) as unknown as RealEcsModule;
mock.module('@flare-engine/ecs', () => ({ ..._realEcs }));

const { serializeScene, snapshotsEqual } = await import('../src/scene-snapshot.js');
// Do NOT destructure from `await import('@flare-engine/ecs')` — Bun's ESM
// live-binding cache keeps the export shape of the originally-cached mock
// (only { World, Position }) and silently drops exports absent from it.
const World = _realEcs.World;
const defineComponent = _realEcs.defineComponent;

// Components are defined once at module scope.  Each test creates a fresh World,
// so the WeakMap-based query memoization in serializeScene starts empty per test.
const Pos = defineComponent<{ x: number; y: number }>('Pos', () => ({ x: 0, y: 0 }));
const Vel = defineComponent<{ dx: number; dy: number }>('Vel', () => ({ dx: 0, dy: 0 }));
const Tag = defineComponent<undefined>('Tag');

describe('serializeScene', () => {
  test('entities are sorted by id and include only present components', () => {
    const w = new World();
    const b = w.spawn();
    const a = w.spawn();
    w.add(a, Pos, { x: 1, y: 2 });
    w.add(b, Pos, { x: 3, y: 4 });
    w.add(b, Vel, { dx: 5, dy: 6 });

    const snap = serializeScene(w, [Pos, Vel]);
    expect(snap.entities.map((e) => e.id)).toEqual([b, a].sort((x, y) => x - y));
    const byId = new Map(snap.entities.map((e) => [e.id, e]));
    expect(byId.get(a)?.components).toEqual({ Pos: { x: 1, y: 2 } });
    expect(byId.get(b)?.components).toEqual({ Pos: { x: 3, y: 4 }, Vel: { dx: 5, dy: 6 } });
  });

  test('skips entities with none of the requested components', () => {
    const w = new World();
    const e = w.spawn();
    w.add(e, Tag);

    const snap = serializeScene(w, [Pos]);
    expect(snap.entities).toEqual([]);
  });

  test('is JSON-serializable', () => {
    const w = new World();
    const id = w.spawn();
    w.add(id, Pos, { x: 1, y: 2 });
    const snap = serializeScene(w, [Pos]);
    expect(() => JSON.stringify(snap)).not.toThrow();
    // Strict, so a value JSON drops or flattens (undefined, a Map, a class instance) fails.
    expect(JSON.parse(JSON.stringify(snap))).toStrictEqual({
      entities: [{ id, components: { Pos: { x: 1, y: 2 } } }],
    });
    expect(JSON.parse(JSON.stringify(snap))).toStrictEqual(snap);
  });

  test('component keys follow the order the components are passed', () => {
    const w = new World();
    const id = w.spawn();
    w.add(id, Vel, { dx: 3, dy: 4 });
    w.add(id, Pos, { x: 1, y: 2 });

    const snap = serializeScene(w, [Pos, Vel]);
    expect(snap.entities.length).toBe(1);
    expect(Object.keys(snap.entities[0]!.components)).toEqual(['Pos', 'Vel']);
  });

  test('memoizes queries — repeat serializeScene registers no new queries', () => {
    const w = new World();
    const e = w.spawn();
    w.add(e, Pos, { x: 1, y: 2 });

    // Count how many queries serializeScene registers on this world.
    const realQuery = w.query.bind(w);
    let queryCalls = 0;
    w.query = ((...args: Parameters<typeof realQuery>) => {
      queryCalls++;
      return realQuery(...args);
    }) as typeof w.query;

    serializeScene(w, [Pos, Vel]);
    const afterFirst = queryCalls;
    serializeScene(w, [Pos, Vel]);
    serializeScene(w, [Pos, Vel]);

    // One singleton query per component on the first call, then all cache hits.
    // The old code registered 3 permanent queries per call (an ALL query + one
    // per component), so queryCalls would climb to 9.
    expect(afterFirst).toBe(2);
    expect(queryCalls).toBe(afterFirst);
  });

  test('keeps two hand-built definitions apart', () => {
    // What a second copy of @flare-engine/ecs hands over: objects this copy never defined.
    const Health: ComponentDef<{ hp: number }> = {
      name: 'Health',
      create: () => ({ hp: 0 }),
    };
    const Mana: ComponentDef<{ mp: number }> = {
      name: 'Mana',
      create: () => ({ mp: 0 }),
    };
    const w = new World();
    const a = w.spawn();
    const b = w.spawn();
    w.add(a, Health, { hp: 7 });
    w.add(b, Mana, { mp: 9 });

    const snap = serializeScene(w, [Health, Mana]);
    expect(snap.entities).toEqual([
      { id: a, components: { Health: { hp: 7 } } },
      { id: b, components: { Mana: { mp: 9 } } },
    ]);
  });
});

describe('snapshotsEqual', () => {
  test('deep equality matches identical snapshots', () => {
    const w1 = new World();
    const w2 = new World();
    for (const w of [w1, w2]) {
      const id = w.spawn();
      w.add(id, Pos, { x: 1, y: 2 });
    }
    expect(snapshotsEqual(serializeScene(w1, [Pos]), serializeScene(w2, [Pos]))).toBe(true);
  });

  test('detects value differences', () => {
    const w1 = new World();
    const w2 = new World();
    const a = w1.spawn();
    const b = w2.spawn();
    w1.add(a, Pos, { x: 1, y: 2 });
    w2.add(b, Pos, { x: 9, y: 2 });
    expect(snapshotsEqual(serializeScene(w1, [Pos]), serializeScene(w2, [Pos]))).toBe(false);
  });

  test('detects length differences', () => {
    const w1 = new World();
    const w2 = new World();
    w1.add(w1.spawn(), Pos, { x: 1, y: 2 });
    expect(snapshotsEqual(serializeScene(w1, [Pos]), serializeScene(w2, [Pos]))).toBe(false);
  });

  const one = (components: Record<string, unknown>) => ({ entities: [{ id: 1, components }] });

  const unequal: [string, Record<string, unknown>, Record<string, unknown>][] = [
    ['different key names', { Pos: { x: 1 } }, { Vel: { x: 1 } }],
    ['different key names holding undefined', { Tag: undefined }, { Flag: undefined }],
    ['a shorter nested array', { Path: { pts: [1, 2] } }, { Path: { pts: [1, 2, 3] } }],
    ['a different nested array element', { Path: { pts: [1, 2] } }, { Path: { pts: [1, 9] } }],
    ['null against an object', { Pos: null }, { Pos: {} }],
    ['null against a number', { Pos: null }, { Pos: 0 }],
  ];

  test.each(unequal)('rejects %s in either argument order', (_label, left, right) => {
    expect(snapshotsEqual(one(left), one(right))).toBe(false);
    expect(snapshotsEqual(one(right), one(left))).toBe(false);
  });

  test('rejects an array on the left against an index-keyed object', () => {
    expect(snapshotsEqual(one({ Path: [1, 2] }), one({ Path: { 0: 1, 1: 2 } }))).toBe(false);
    expect(snapshotsEqual(one({ Path: [1, 2] }), one({ Path: { 0: 1, 1: 2, length: 2 } }))).toBe(
      false,
    );
  });

  test('rejects an index-keyed object on the left against an array', () => {
    expect(snapshotsEqual(one({ Path: { 0: 1, 1: 2 } }), one({ Path: [1, 2] }))).toBe(false);
  });

  test('compares primitives with Object.is: NaN equals NaN, 0 does not equal -0', () => {
    expect(snapshotsEqual(one({ Pos: { x: Number.NaN } }), one({ Pos: { x: Number.NaN } }))).toBe(
      true,
    );
    expect(snapshotsEqual(one({ Pos: { x: 0 } }), one({ Pos: { x: -0 } }))).toBe(false);
  });

  test('accepts hand-built snapshots that match, null and nested arrays included', () => {
    const build = () => one({ Pos: null, Path: { pts: [1, [2, 3]] }, Tag: undefined });
    expect(snapshotsEqual(build(), build())).toBe(true);
  });
});
