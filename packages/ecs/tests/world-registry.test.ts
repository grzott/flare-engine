import { describe, expect, it } from 'bun:test';
import type { ComponentDef } from '../src/component.js';
import { defineComponent } from '../src/component.js';
import { World } from '../src/world.js';
import { at, countDeletesOf, registerAll, sorted } from './support/world.js';

// A World keys storage and query matching by the definition object. Hand-built
// definitions stand in for what a second copy of the package would produce:
// objects this copy's `defineComponent` never saw, that can look exactly like
// one it did.
function literal<T>(name: string, create: () => T): ComponentDef<T> {
  return { name, create };
}

function tag(name: string): ComponentDef<undefined> {
  return literal(name, () => undefined);
}

function tags(count: number, prefix: string): ComponentDef<undefined>[] {
  return Array.from({ length: count }, (_, i) => tag(`${prefix}${i}`));
}

const CopyA = defineComponent('RegistryCopyA', () => ({ a: 0 }));
const CopyB = defineComponent('RegistryCopyB', () => ({ b: 0 }));
const CopyC = defineComponent('RegistryCopyC');

describe('World registry: two definitions with the same name', () => {
  it('stores both on one entity and returns each its own data', () => {
    const A = literal('Same', () => ({ a: 1 }));
    const B = literal('Same', () => ({ b: 2 }));
    const world = new World();
    const e = world.spawn();

    world.add(e, A, { a: 10 });
    world.add(e, B, { b: 20 });

    expect(world.get(e, A)).toEqual({ a: 10 });
    expect(world.get(e, B)).toEqual({ b: 20 });
    expect(world.has(e, A)).toBe(true);
    expect(world.has(e, B)).toBe(true);
  });

  it('keeps them apart on different entities', () => {
    const A = literal('Same', () => ({ a: 1 }));
    const B = literal('Same', () => ({ b: 2 }));
    const world = new World();
    const ea = world.spawn();
    const eb = world.spawn();

    world.add(ea, A);
    world.add(eb, B);

    expect(world.get(ea, A)).toEqual({ a: 1 });
    expect(world.get(ea, B)).toBeUndefined();
    expect(world.get(eb, B)).toEqual({ b: 2 });
    expect(world.get(eb, A)).toBeUndefined();
    expect(world.has(ea, B)).toBe(false);
    expect(world.has(eb, A)).toBe(false);
  });

  it('matches query(A) and query(B) independently', () => {
    const A = tag('Same');
    const B = tag('Same');
    const world = new World();
    const ea = world.spawn();
    const eb = world.spawn();
    const both = world.spawn();
    world.add(ea, A);
    world.add(eb, B);
    world.add(both, A);
    world.add(both, B);

    const qa = world.query(A);
    const qb = world.query(B);
    const qab = world.query(A, B);

    expect(sorted(qa)).toEqual([ea, both]);
    expect(sorted(qb)).toEqual([eb, both]);
    expect([...qab.entities]).toEqual([both]);
  });

  it('remove(e, A) leaves B and its data', () => {
    const A = literal('Same', () => ({ a: 1 }));
    const B = literal('Same', () => ({ b: 2 }));
    const world = new World();
    const e = world.spawn();
    world.add(e, A);
    world.add(e, B);
    const qb = world.query(B);

    world.remove(e, A);

    expect(world.has(e, A)).toBe(false);
    expect(world.get(e, A)).toBeUndefined();
    expect(world.has(e, B)).toBe(true);
    expect(world.get(e, B)).toEqual({ b: 2 });
    expect(qb.has(e)).toBe(true);
  });

  it('a query for a definition never added matches nothing until it is added', () => {
    const A = tag('A');
    const Third = tag('Third');
    const ACopy = tag('A');
    const world = new World();
    const e = world.spawn();
    world.add(e, A);
    world.add(e, Third);

    const q = world.query(ACopy);

    expect(q.has(e)).toBe(false);
    expect(world.has(e, ACopy)).toBe(false);

    world.add(e, ACopy);
    expect(q.has(e)).toBe(true);
    expect(world.has(e, ACopy)).toBe(true);
    expect(world.has(e, A)).toBe(true);
  });
});

describe('World registry: queries over definitions', () => {
  it('query(A, B) matches an entity holding both, not one holding only A', () => {
    const world = new World();
    const both = world.spawn();
    const onlyA = world.spawn();
    world.add(both, CopyA);
    world.add(both, CopyB);
    world.add(onlyA, CopyA);

    const q = world.query(CopyA, CopyB);

    expect(q.has(both)).toBe(true);
    expect(q.has(onlyA)).toBe(false);
  });

  it('a builder query matches with() and rejects without()', () => {
    const world = new World();
    const ab = world.spawn();
    const ac = world.spawn();
    world.add(ab, CopyA);
    world.add(ab, CopyB);
    world.add(ac, CopyA);
    world.add(ac, CopyC);

    const q = world.queryBuilder().with(CopyA).without(CopyC).build();

    expect(q.has(ab)).toBe(true);
    expect(q.has(ac)).toBe(false);
  });

  it('holds whatever order the definitions are first used in', () => {
    const world = new World();
    const e = world.spawn();
    const other = world.spawn();
    world.add(e, CopyC);
    world.add(e, CopyA);
    world.add(other, CopyA);

    expect(sorted(world.query(CopyA))).toEqual([e, other]);
    expect([...world.query(CopyC).entities]).toEqual([e]);
  });

  it('a definition repeated in one call counts once', () => {
    const world = new World();
    const e = world.spawn();
    const X = tag('X');

    const q = world.query(X, X);
    world.add(e, X);

    expect(q.has(e)).toBe(true);
  });

  it('with() and without() take several definitions and several calls', () => {
    const world = new World();
    const e = world.spawn();
    const X = tag('X');
    const Y = tag('Y');
    const Z = tag('Z');
    const W = tag('W');

    const q = world.queryBuilder().with(X).with(Y).without(Z).without(W).build();
    world.add(e, X);
    expect(q.has(e)).toBe(false);
    world.add(e, Y);
    expect(q.has(e)).toBe(true);
    world.add(e, W);
    expect(q.has(e)).toBe(false);
    world.remove(e, W);
    world.add(e, Z);
    expect(q.has(e)).toBe(false);
    world.remove(e, Z);
    expect(q.has(e)).toBe(true);
  });
});

describe('World registry: read-only probes', () => {
  it('has / get / remove on unknown definitions do not throw', () => {
    const world = new World();
    registerAll(world, tags(32, 'Full'));
    const bare = world.spawn();

    for (let i = 0; i < 8; i++) {
      const unknown = literal(`Unknown${i}`, () => ({ v: i }));
      expect(world.has(bare, unknown)).toBe(false);
      expect(world.get(bare, unknown)).toBeUndefined();
      expect(() => world.remove(bare, unknown)).not.toThrow();
      expect(world.has(bare, unknown)).toBe(false);
    }
  });

  it('remove of an unknown definition leaves a same-named component in place', () => {
    const A = literal('A', () => ({ a: 1 }));
    const world = new World();
    const e = world.spawn();
    world.add(e, A);

    world.remove(e, tag('A'));

    expect(world.has(e, A)).toBe(true);
    expect(world.get(e, A)).toEqual({ a: 1 });
  });
});

describe('World registry: one registry per World', () => {
  it('two Worlds each hold their own 32 definitions', () => {
    const defs = tags(32, 'Shared');
    const first = new World();
    const e1 = first.spawn();
    for (const def of defs) first.add(e1, def);

    const second = new World();
    const e2 = second.spawn();
    const other = tags(32, 'Other');
    for (const def of other) second.add(e2, def);

    expect(second.query(...other).has(e2)).toBe(true);
    expect(first.query(...defs).has(e1)).toBe(true);
  });

  it('one definition used in two Worlds is tracked by each on its own', () => {
    const Shared = tag('Shared');
    const first = new World();
    const second = new World();
    registerAll(second, tags(5, 'Pad'));
    const e1 = first.spawn();
    const e2 = second.spawn();

    first.add(e1, Shared);

    expect(first.has(e1, Shared)).toBe(true);
    expect(second.has(e2, Shared)).toBe(false);
    expect(second.query(Shared).count).toBe(0);
    expect(first.query(Shared).count).toBe(1);
  });
});

describe('World registry: destroy', () => {
  it('cost pin, not behaviour: destroy makes one Map delete per store the entity is in', () => {
    const world = new World();
    const defs = tags(10, 'Store');
    registerAll(world, defs);
    const e = world.spawn();
    const own = at(defs, 4);
    world.add(e, own);

    const deletesOfEntity = countDeletesOf(e, () => world.destroy(e));

    // Tied to the World's private storage layout, so a storage refactor may
    // change the number: one for the archetype entry, one for the single
    // store it was in.
    expect(deletesOfEntity).toBe(2);
    expect(world.exists(e)).toBe(false);
    expect(world.get(e, own)).toBeUndefined();
  });

  it('removes every component the entity had', () => {
    const world = new World();
    const all = Array.from({ length: 32 }, (_, i) => literal(`Held${i}`, () => ({ i })));
    registerAll(world, all);
    const held = [0, 5, 31];
    const e = world.spawn();
    const keep = world.spawn();
    for (const i of held) {
      world.add(e, at(all, i));
      world.add(keep, at(all, i));
    }

    world.destroy(e);

    for (const i of held) {
      const def = at(all, i);
      expect(world.get(e, def)).toBeUndefined();
      expect(world.get(keep, def)).toEqual({ i });
    }
  });
});

describe('World registry: the 32nd definition', () => {
  /** `Top` is the World's 32nd type (the int32 sign bit); `e` holds only `Low`, the 1st. */
  function signBitWorld() {
    const world = new World();
    const Low = literal('Low', () => ({ l: 1 }));
    const e = world.spawn();
    world.add(e, Low);
    registerAll(world, tags(30, 'Fill'));
    const Top = literal('Top', () => ({ t: 1 }));
    const q = world.query(Top);
    return { world, e, Low, Top, q };
  }

  it('add stores its data and matches a query on it', () => {
    const { world, e, Top, q } = signBitWorld();
    expect(world.has(e, Top)).toBe(false);
    expect(q.has(e)).toBe(false);

    world.add(e, Top, { t: 7 });

    expect(world.has(e, Top)).toBe(true);
    expect(world.get(e, Top)).toEqual({ t: 7 });
    expect(q.has(e)).toBe(true);
  });

  it('a without() query on it drops the entity once it is added', () => {
    const { world, e, Low, Top } = signBitWorld();
    const qWithout = world.queryBuilder().with(Low).without(Top).build();
    expect(qWithout.has(e)).toBe(true);

    world.add(e, Top, { t: 7 });

    expect(qWithout.has(e)).toBe(false);
  });

  it('remove clears it and leaves a lower type in place', () => {
    const { world, e, Low, Top, q } = signBitWorld();
    world.add(e, Top, { t: 7 });

    world.remove(e, Top);

    expect(world.has(e, Top)).toBe(false);
    expect(world.get(e, Top)).toBeUndefined();
    expect(world.has(e, Low)).toBe(true);
    expect(q.has(e)).toBe(false);
  });

  it('destroy empties its store along with the lower ones', () => {
    const { world, e, Low, Top, q } = signBitWorld();
    world.add(e, Top);

    world.destroy(e);

    expect(world.get(e, Top)).toBeUndefined();
    expect(world.get(e, Low)).toBeUndefined();
    expect(q.count).toBe(0);
  });
});
