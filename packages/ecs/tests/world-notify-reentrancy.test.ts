import { describe, expect, it } from 'bun:test';
import type { ComponentDef } from '../src/component.js';
import { defineComponent } from '../src/component.js';
import type { Query } from '../src/query.js';
import { World } from '../src/world.js';

// A query signal handler runs while the World is still walking its queries for
// one add / remove. These tests mutate from inside such a handler and check that
// every query, including the ones the walk had not reached yet, ends up agreeing
// with what the entity holds.

const A = defineComponent<{ v: number }>('ReentrantA');
const B = defineComponent<{ v: number }>('ReentrantB');
const C = defineComponent<{ v: number }>('ReentrantC');

// How many types the World registers before and after A, B and C, which decides
// the archetype words they land in. Word 0 travels through a notify as a number
// and the other words as a live buffer, so the layouts cover both.
const layouts: readonly (readonly [string, number, number])[] = [
  ['one-word World', 0, 0],
  ['wide World, A, B and C in word 0', 0, 40],
  ['wide World, A in word 0 and B, C in word 1', 31, 0],
  ['wide World, A, B and C in word 1', 40, 0],
];

function makeWorld(before: number, after: number): World {
  const world = new World();
  const e = world.spawn();
  for (let i = 0; i < before; i++) world.add(e, defineComponent(`ReentrantBefore${i}`));
  for (const def of [A, B, C]) world.add(e, def);
  for (let i = 0; i < after; i++) world.add(e, defineComponent(`ReentrantAfter${i}`));
  world.destroy(e);
  return world;
}

interface Spec {
  readonly q: Query;
  readonly required: readonly ComponentDef<unknown>[];
  readonly excluded: readonly ComponentDef<unknown>[];
}

function spec(
  world: World,
  required: readonly ComponentDef<unknown>[],
  excluded: readonly ComponentDef<unknown>[] = [],
): Spec {
  const q = world
    .queryBuilder()
    .with(...required)
    .without(...excluded)
    .build();
  return { q, required, excluded };
}

/** Every query holds exactly the given entities that match it by `world.has`, once each. */
function expectSettled(world: World, specs: readonly Spec[], entities: readonly number[]): void {
  for (const { q, required, excluded } of specs) {
    const expected = entities.filter(
      (id) => required.every((d) => world.has(id, d)) && !excluded.some((d) => world.has(id, d)),
    );
    expect([...q.entities].sort((x, y) => x - y)).toEqual(expected);
    for (const id of entities) expect(q.has(id)).toBe(expected.includes(id));
  }
}

function count(signal: Query['onEntityAdded']): () => number {
  let n = 0;
  signal.add(() => {
    n++;
  });
  return () => n;
}

for (const [label, before, after] of layouts) {
  describe(`mutating the notified entity from a query handler: ${label}`, () => {
    it('a handler that adds a component settles the queries after it', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const both = spec(world, [A, B]);
      const notB = spec(world, [A], [B]);
      const onlyB = spec(world, [B]);
      const notBAdded = count(notB.q.onEntityAdded);
      const bothAdded = count(both.q.onEntityAdded);
      const e = world.spawn();
      first.q.onEntityAdded.add((id) => world.add(id, B, { v: 2 }));

      world.add(e, A, { v: 1 });

      expect(world.has(e, B)).toBe(true);
      expect(both.q.has(e)).toBe(true);
      expect(notB.q.has(e)).toBe(false);
      expectSettled(world, [first, both, notB, onlyB], [e]);
      expect(bothAdded()).toBe(1);
      expect(notBAdded()).toBe(0);
    });

    it('a handler that removes a component settles the queries after it', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const both = spec(world, [A, B]);
      const notB = spec(world, [A], [B]);
      const onlyB = spec(world, [B]);
      const bothAdded = count(both.q.onEntityAdded);
      const notBRemoved = count(notB.q.onEntityRemoved);
      const e = world.spawn();
      world.add(e, B, { v: 2 });
      first.q.onEntityAdded.add((id) => world.remove(id, B));

      world.add(e, A, { v: 1 });

      expect(world.has(e, B)).toBe(false);
      expect(both.q.has(e)).toBe(false);
      expect(notB.q.has(e)).toBe(true);
      expect(onlyB.q.has(e)).toBe(false);
      expectSettled(world, [first, both, notB, onlyB], [e]);
      expect(bothAdded()).toBe(0);
      expect(notBRemoved()).toBe(0);
    });

    it('an onEntityRemoved handler that adds a component settles the queries after it', () => {
      const world = makeWorld(before, after);
      const both = spec(world, [A, B]);
      const withC = spec(world, [A, C]);
      const notC = spec(world, [A], [C]);
      const e = world.spawn();
      world.add(e, A, { v: 1 });
      world.add(e, B, { v: 2 });
      both.q.onEntityRemoved.add((id) => world.add(id, C, { v: 3 }));

      world.remove(e, B);

      expect(world.has(e, C)).toBe(true);
      expect(withC.q.has(e)).toBe(true);
      expect(notC.q.has(e)).toBe(false);
      expectSettled(world, [both, withC, notC], [e]);
    });

    it('an onEntityRemoved handler that removes a component settles the queries after it', () => {
      const world = makeWorld(before, after);
      const both = spec(world, [A, B]);
      const withC = spec(world, [A, C]);
      const notC = spec(world, [A], [C]);
      const e = world.spawn();
      for (const def of [A, B, C]) world.add(e, def, { v: 1 });
      both.q.onEntityRemoved.add((id) => world.remove(id, C));

      world.remove(e, B);

      expect(world.has(e, C)).toBe(false);
      expect(withC.q.has(e)).toBe(false);
      expect(notC.q.has(e)).toBe(true);
      expectSettled(world, [both, withC, notC], [e]);
    });

    it('handlers nested two deep leave every query settled', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const withB = spec(world, [B]);
      const all = spec(world, [A, B, C]);
      const notC = spec(world, [A], [C]);
      const notB = spec(world, [A], [B]);
      const withC = spec(world, [C]);
      const notBAdded = count(notB.q.onEntityAdded);
      const notCAdded = count(notC.q.onEntityAdded);
      const e = world.spawn();
      first.q.onEntityAdded.add((id) => world.add(id, B, { v: 2 }));
      withB.q.onEntityAdded.add((id) => world.add(id, C, { v: 3 }));

      world.add(e, A, { v: 1 });

      expect(all.q.has(e)).toBe(true);
      expectSettled(world, [first, withB, all, notC, notB, withC], [e]);
      expect(notBAdded()).toBe(0);
      expect(notCAdded()).toBe(0);
    });

    it('a handler that adds then removes a component leaves the entity as the add left it', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const both = spec(world, [A, B]);
      const notB = spec(world, [A], [B]);
      const bothAdded = count(both.q.onEntityAdded);
      const bothRemoved = count(both.q.onEntityRemoved);
      const notBAdded = count(notB.q.onEntityAdded);
      const e = world.spawn();
      first.q.onEntityAdded.add((id) => {
        world.add(id, B, { v: 2 });
        world.remove(id, B);
      });

      world.add(e, A, { v: 1 });

      expectSettled(world, [first, both, notB], [e]);
      expect(bothAdded()).toBe(1);
      expect(bothRemoved()).toBe(1);
      expect(notBAdded()).toBe(1);
    });

    it('a handler that destroys the entity keeps it out of the queries after it', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const second = spec(world, [A]);
      const both = spec(world, [A, B]);
      const notB = spec(world, [A], [B]);
      const secondAdded = count(second.q.onEntityAdded);
      const e = world.spawn();
      let replacement = 0;
      first.q.onEntityAdded.add((id) => {
        if (id !== e) return;
        world.destroy(id);
        // In a wide World the replacement takes over the archetype row `e` released.
        replacement = world.spawn();
        world.add(replacement, A, { v: 9 });
      });

      world.add(e, A, { v: 1 });

      expect(world.exists(e)).toBe(false);
      for (const { q } of [first, second, both, notB]) expect(q.has(e)).toBe(false);
      expectSettled(world, [first, second, both, notB], [e, replacement]);
      expect(secondAdded()).toBe(1);
    });

    it('a handler that mutates another entity does not cut the notify short', () => {
      const world = makeWorld(before, after);
      const first = spec(world, [A]);
      const second = spec(world, [A]);
      const both = spec(world, [A, B]);
      const notB = spec(world, [A], [B]);
      const other = world.spawn();
      const doomed = world.spawn();
      const e = world.spawn();
      world.add(doomed, A, { v: 0 });
      first.q.onEntityAdded.add((id) => {
        if (id !== e) return;
        world.add(other, A, { v: 5 });
        world.add(other, B, { v: 6 });
        world.destroy(doomed);
      });

      world.add(e, A, { v: 1 });

      expect(second.q.has(e)).toBe(true);
      expect(notB.q.has(e)).toBe(true);
      expect(both.q.has(other)).toBe(true);
      expectSettled(world, [first, second, both, notB], [other, doomed, e]);
    });
  });
}
