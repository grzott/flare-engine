import { describe, expect, test } from 'bun:test';
import type { ComponentDef } from '@flare-engine/ecs';
import { defineComponent, World } from '@flare-engine/ecs';
import { serializeScene, snapshotsEqual } from '../src/scene-snapshot.js';
import { createTestWorld } from '../src/test-world.js';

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
    // b is spawned first, so it holds the lower id.
    expect(b).toBeLessThan(a);
    expect(snap.entities.map((e) => e.id)).toEqual([b, a]);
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

describe('snapshotsEqual on values that refer to themselves', () => {
  type Node = { value: number; self?: Node | null; kids: Node[] };
  const Tree = defineComponent<Node>('Tree');

  function cyclicWorld() {
    const w = new World();
    const e = w.spawn();
    const live: Node = { value: 1, kids: [] };
    live.self = live;
    live.kids.push(live);
    w.add(e, Tree, live);
    return { w, live };
  }

  test('two snapshots of an unchanged world are equal', () => {
    const { w } = cyclicWorld();
    expect(snapshotsEqual(serializeScene(w, [Tree]), serializeScene(w, [Tree]))).toBe(true);
  });

  test('a change inside the cycle is still detected', () => {
    const { w, live } = cyclicWorld();
    const before = serializeScene(w, [Tree]);
    live.value = 2;
    expect(snapshotsEqual(before, serializeScene(w, [Tree]))).toBe(false);
  });

  test('a cycle does not equal a value that ends', () => {
    const { w, live } = cyclicWorld();
    const before = serializeScene(w, [Tree]);
    live.self = { value: 1, self: null, kids: [] };
    live.kids[0] = live.self;
    const after = serializeScene(w, [Tree]);

    expect(snapshotsEqual(before, after)).toBe(false);
    expect(snapshotsEqual(after, before)).toBe(false);
  });

  test('a shared value on one side equals two equal values on the other', () => {
    const shared = { n: 1 };
    const one = (twins: unknown[]) => ({ entities: [{ id: 0, components: { Twins: twins } }] });
    expect(snapshotsEqual(one([shared, shared]), one([{ n: 1 }, { n: 1 }]))).toBe(true);
    expect(snapshotsEqual(one([shared, shared]), one([{ n: 1 }, { n: 2 }]))).toBe(false);
  });
});

describe('serializeScene copies component data', () => {
  test('a snapshot keeps its values when the same world mutates a component in place', () => {
    const { world, loop, stepFrames } = createTestWorld();
    const e = world.spawn();
    world.add(e, Pos, { x: 0, y: 0 });
    loop.onUpdate.add((dt) => {
      const p = world.get(e, Pos);
      if (p) p.x += 60 * dt;
    });

    const before = serializeScene(world, [Pos]);
    stepFrames(60, 1 / 60);
    const after = serializeScene(world, [Pos]);

    expect(before.entities[0]?.components.Pos).toEqual({ x: 0, y: 0 });
    expect(before.entities[0]?.components.Pos).not.toBe(world.get(e, Pos));
    const moved = after.entities[0]?.components.Pos as { x: number } | undefined;
    expect(moved?.x).toBeCloseTo(60, 6);
    expect(snapshotsEqual(before, after)).toBe(false);
  });

  test('nested objects, arrays and typed arrays are copied', () => {
    const Path = defineComponent<{ pts: { x: number }[]; weights: Float32Array }>('Path');
    const w = new World();
    const e = w.spawn();
    const live = { pts: [{ x: 1 }, { x: 2 }], weights: new Float32Array([0.5, 0.25]) };
    w.add(e, Path, live);

    const before = serializeScene(w, [Path]);
    live.pts[1]!.x = 9;
    live.pts.push({ x: 3 });
    live.weights[0] = 7;
    const after = serializeScene(w, [Path]);

    const kept = before.entities[0]?.components.Path as typeof live;
    expect(kept.pts).toEqual([{ x: 1 }, { x: 2 }]);
    expect(kept.weights).toBeInstanceOf(Float32Array);
    expect(Array.from(kept.weights)).toEqual([0.5, 0.25]);
    expect(snapshotsEqual(before, after)).toBe(false);
  });

  test('a typed array that is the whole component is copied', () => {
    const Cells = defineComponent<Uint8Array>('Cells');
    const w = new World();
    const e = w.spawn();
    const live = new Uint8Array([1, 2, 3]);
    w.add(e, Cells, live);

    const before = serializeScene(w, [Cells]);
    live[2] = 9;

    expect(Array.from(before.entities[0]?.components.Cells as Uint8Array)).toEqual([1, 2, 3]);
    expect(snapshotsEqual(before, serializeScene(w, [Cells]))).toBe(false);
  });

  test('functions and class instances are kept by reference', () => {
    class Rng {
      seed = 1;
    }
    const Brain = defineComponent<{ think: () => number; rng: Rng; at: Date }>('Brain');
    const w = new World();
    const e = w.spawn();
    const live = { think: () => 1, rng: new Rng(), at: new Date(0) };
    w.add(e, Brain, live);

    const kept = serializeScene(w, [Brain]).entities[0]?.components.Brain as typeof live;
    expect(kept).not.toBe(live);
    expect(kept.think).toBe(live.think);
    expect(kept.rng).toBe(live.rng);
    expect(kept.at).toBe(live.at);
  });

  test('a component that refers to itself is copied once and keeps its shape', () => {
    type Node = { value: number; self?: Node; twins: { n: number }[] };
    const Tree = defineComponent<Node>('Tree');
    const w = new World();
    const e = w.spawn();
    const shared = { n: 1 };
    const live: Node = { value: 1, twins: [shared, shared] };
    live.self = live;
    w.add(e, Tree, live);

    const kept = serializeScene(w, [Tree]).entities[0]?.components.Tree as Node;
    expect(kept).not.toBe(live);
    expect(kept.self).toBe(kept);
    expect(kept.twins[0]).not.toBe(shared);
    expect(kept.twins[0]).toBe(kept.twins[1]);
  });

  test('a Buffer is copied, not viewed', () => {
    const Blob = defineComponent<{ bytes: Uint8Array }>('Blob');
    const w = new World();
    const e = w.spawn();
    const live = { bytes: Buffer.from([1, 2, 3]) };
    w.add(e, Blob, live);

    const before = serializeScene(w, [Blob]);
    live.bytes[0] = 99;

    const kept = before.entities[0]?.components.Blob as typeof live;
    expect(Array.from(kept.bytes)).toEqual([1, 2, 3]);
    expect(snapshotsEqual(before, serializeScene(w, [Blob]))).toBe(false);
  });

  test('a null-prototype component stays null-prototype', () => {
    const Bag = defineComponent<Record<string, number>>('Bag');
    const w = new World();
    const e = w.spawn();
    const live: Record<string, number> = Object.create(null);
    live.gold = 3;
    w.add(e, Bag, live);

    const kept = serializeScene(w, [Bag]).entities[0]?.components.Bag as Record<string, number>;
    expect(kept).not.toBe(live);
    expect(Object.getPrototypeOf(kept)).toBeNull();
    expect(kept.gold).toBe(3);
  });
});
