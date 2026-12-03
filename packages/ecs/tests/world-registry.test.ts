import { describe, expect, it } from 'bun:test';
import type { ComponentDef } from '../src/component.js';
import { defineComponent } from '../src/component.js';
import { World } from '../src/world.js';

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

    expect([...qa.entities].sort()).toEqual([ea, both]);
    expect([...qb.entities].sort()).toEqual([eb, both]);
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

    expect([...world.query(CopyA).entities].sort()).toEqual([e, other]);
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
    const holder = world.spawn();
    for (const def of tags(32, 'Full')) world.add(holder, def);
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
    for (const def of tags(5, 'Pad')) second.add(second.spawn(), def);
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
  it('deletes only from the stores the entity has', () => {
    const world = new World();
    const defs = tags(10, 'Store');
    for (const def of defs) world.add(world.spawn(), def);
    const e = world.spawn();
    const own = defs[4] as ComponentDef<undefined>;
    world.add(e, own);

    const original = Map.prototype.delete;
    let deletesOfEntity = 0;
    try {
      Map.prototype.delete = function (this: Map<unknown, unknown>, key: unknown): boolean {
        if (key === e) deletesOfEntity++;
        return original.call(this, key);
      };
      world.destroy(e);
    } finally {
      Map.prototype.delete = original;
    }

    // One for the archetype entry, one for the single store it was in.
    expect(deletesOfEntity).toBe(2);
    expect(world.exists(e)).toBe(false);
    expect(world.get(e, own)).toBeUndefined();
  });

  it('removes every component the entity had', () => {
    const world = new World();
    const all = Array.from({ length: 32 }, (_, i) => literal(`Held${i}`, () => ({ i })));
    for (const def of all) world.add(world.spawn(), def);
    const held = [0, 5, 31];
    const e = world.spawn();
    const keep = world.spawn();
    for (const i of held) {
      world.add(e, all[i] as ComponentDef<{ i: number }>);
      world.add(keep, all[i] as ComponentDef<{ i: number }>);
    }

    world.destroy(e);

    for (const i of held) {
      const def = all[i] as ComponentDef<{ i: number }>;
      expect(world.get(e, def)).toBeUndefined();
      expect(world.get(keep, def)).toEqual({ i });
    }
  });
});

describe('World registry: the 32nd definition', () => {
  it('adds, queries, removes and destroys', () => {
    const world = new World();
    const Low = literal('Low', () => ({ l: 1 }));
    const e = world.spawn();
    world.add(e, Low);
    for (const def of tags(30, 'Fill')) world.add(world.spawn(), def);
    const Top = literal('Top', () => ({ t: 1 }));
    const q = world.query(Top);
    const qWithout = world.queryBuilder().with(Low).without(Top).build();

    expect(qWithout.has(e)).toBe(true);
    world.add(e, Top, { t: 7 });

    expect(world.has(e, Top)).toBe(true);
    expect(world.get(e, Top)).toEqual({ t: 7 });
    expect(q.has(e)).toBe(true);
    expect(qWithout.has(e)).toBe(false);

    world.remove(e, Top);
    expect(world.has(e, Top)).toBe(false);
    expect(world.get(e, Top)).toBeUndefined();
    expect(world.has(e, Low)).toBe(true);
    expect(q.has(e)).toBe(false);

    world.add(e, Top);
    world.destroy(e);
    expect(world.get(e, Top)).toBeUndefined();
    expect(world.get(e, Low)).toBeUndefined();
    expect(q.count).toBe(0);
  });
});
