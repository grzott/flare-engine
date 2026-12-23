import { describe, expect, it } from 'bun:test';
import type { Query } from '../src/query.js';
import { World } from '../src/world.js';
import { at, countDeletesOf, defs, registerAll, sorted } from './support/world.js';

// A World's archetype masks grow one 32-bit word per 32 registered component
// types. These tests put required and excluded types in different words, and
// cross the 32nd, 64th and 96th registration with entities and queries alive.

/** A 128-type World and one bare entity, for queries that span archetype words. */
function wideWorld(prefix: string) {
  const types = defs(128, prefix);
  const world = new World();
  registerAll(world, types);
  return { types, world, e: world.spawn() };
}

/**
 * A one-word World holding `before` (types 0 and 1) and two queries built on
 * it. `grow()` registers types 3..79 on `before`, taking the World to three words.
 */
function worldAboutToGrow() {
  const types = defs(80, 'Old');
  const world = new World();
  const before = world.spawn();
  world.add(before, at(types, 0));
  world.add(before, at(types, 1));
  const required = world.query(at(types, 0), at(types, 1));
  const excluding = world.queryBuilder().with(at(types, 0)).without(at(types, 2)).build();
  const grow = (): void => {
    for (let t = 3; t < 80; t++) world.add(before, at(types, t));
  };
  return { types, world, before, required, excluding, grow };
}

describe('World with more than 32 component types', () => {
  it('holds 128 types on one entity, each with its own data', () => {
    const types = defs(128, 'Wide');
    const world = new World();
    const e = world.spawn();

    for (const def of types) world.add(e, def, { i: types.indexOf(def) * 10 });

    for (let i = 0; i < 128; i++) {
      expect(world.has(e, at(types, i))).toBe(true);
      expect(world.get(e, at(types, i))).toEqual({ i: i * 10 });
    }
    expect(world.query(...types).has(e)).toBe(true);
  });

  it('has() is false for a type the entity lacks, in every word', () => {
    const types = defs(128, 'Lack');
    const world = new World();
    registerAll(world, types);
    const e = world.spawn();
    world.add(e, at(types, 40));

    for (const i of [0, 31, 32, 39, 41, 63, 64, 95, 96, 127]) {
      expect(world.has(e, at(types, i))).toBe(false);
    }
    expect(world.has(e, at(types, 40))).toBe(true);
  });

  it('matches a query whose required types sit in different words', () => {
    const types = defs(128, 'Req');
    const world = new World();
    registerAll(world, types);
    const q = world.query(at(types, 3), at(types, 45), at(types, 100));
    const e = world.spawn();

    world.add(e, at(types, 3));
    expect(q.has(e)).toBe(false);
    world.add(e, at(types, 100));
    expect(q.has(e)).toBe(false);
    world.add(e, at(types, 45));
    expect(q.has(e)).toBe(true);

    world.remove(e, at(types, 100));
    expect(q.has(e)).toBe(false);
    world.add(e, at(types, 100));
    expect(q.has(e)).toBe(true);

    world.remove(e, at(types, 3));
    expect(q.has(e)).toBe(false);
  });

  it('with() in the first word and without() in a high word', () => {
    const { types, world, e } = wideWorld('ExcLowHigh');
    const q = world.queryBuilder().with(at(types, 1)).without(at(types, 70)).build();

    world.add(e, at(types, 1));
    expect(q.has(e)).toBe(true);
    world.add(e, at(types, 70));
    expect(q.has(e)).toBe(false);
    world.remove(e, at(types, 1));
    expect(q.has(e)).toBe(false);
  });

  it('with() in a high word and without() in the first word', () => {
    const { types, world, e } = wideWorld('ExcHighLow');
    const q = world.queryBuilder().with(at(types, 70)).without(at(types, 1)).build();

    world.add(e, at(types, 1));
    expect(q.has(e)).toBe(false);
    world.add(e, at(types, 70));
    expect(q.has(e)).toBe(false);
    world.remove(e, at(types, 1));
    expect(q.has(e)).toBe(true);
  });

  it('with() and without() in four different high-word positions', () => {
    const { types, world, e } = wideWorld('ExcHighHigh');
    const q = world
      .queryBuilder()
      .with(at(types, 33), at(types, 127))
      .without(at(types, 64), at(types, 96))
      .build();

    world.add(e, at(types, 33));
    world.add(e, at(types, 127));
    expect(q.has(e)).toBe(true);
    world.add(e, at(types, 96));
    expect(q.has(e)).toBe(false);
    world.remove(e, at(types, 96));
    expect(q.has(e)).toBe(true);
    world.add(e, at(types, 64));
    expect(q.has(e)).toBe(false);
  });

  it('fires onEntityAdded / onEntityRemoved for transitions in a high word', () => {
    const types = defs(40, 'Sig');
    const world = new World();
    registerAll(world, types);
    const q = world.queryBuilder().with(at(types, 35)).without(at(types, 38)).build();
    const added: number[] = [];
    const removed: number[] = [];
    q.onEntityAdded.add((id) => added.push(id));
    q.onEntityRemoved.add((id) => removed.push(id));
    const e = world.spawn();

    world.add(e, at(types, 35));
    world.add(e, at(types, 2));
    world.add(e, at(types, 38));
    world.remove(e, at(types, 38));
    world.destroy(e);

    expect(added).toEqual([e, e]);
    expect(removed).toEqual([e, e]);
  });

  it('destroy empties the stores of every word and drops the entity from every query', () => {
    const types = defs(128, 'Des');
    const world = new World();
    registerAll(world, types);
    const held = [0, 31, 32, 63, 64, 127].map((i) => at(types, i));
    const queries = held.map((def) => world.query(def));
    const e = world.spawn();
    const keep = world.spawn();
    for (const def of held) {
      world.add(e, def, { i: 1 });
      world.add(keep, def, { i: 2 });
    }

    world.destroy(e);

    expect(world.exists(e)).toBe(false);
    for (const def of held) {
      expect(world.get(e, def)).toBeUndefined();
      expect(world.has(e, def)).toBe(false);
      expect(world.get(keep, def)).toEqual({ i: 2 });
    }
    for (const q of queries) expect([...q.entities]).toEqual([keep]);
  });

  it('cost pin, not behaviour: destroy makes one Map delete per store the entity is in', () => {
    const types = defs(100, 'Del');
    const world = new World();
    registerAll(world, types);
    const e = world.spawn();
    world.add(e, at(types, 5));
    world.add(e, at(types, 50));
    world.add(e, at(types, 99));

    const deletesOfEntity = countDeletesOf(e, () => world.destroy(e));

    // Tied to the World's private storage layout, so a storage refactor may
    // change the number: the three stores it was in, its archetype entry and
    // its row entry; no query is registered.
    expect(deletesOfEntity).toBe(5);
  });

  it('a new entity starts empty where a destroyed one held high-word types', () => {
    const types = defs(70, 'Reuse');
    const world = new World();
    registerAll(world, types);
    const q = world.query(at(types, 40));
    const qNot = world.queryBuilder().with(at(types, 0)).without(at(types, 69)).build();

    for (let round = 0; round < 5; round++) {
      const old = world.spawn();
      world.add(old, at(types, 40));
      world.add(old, at(types, 69));
      world.destroy(old);

      const fresh = world.spawn();
      expect(world.has(fresh, at(types, 40))).toBe(false);
      expect(world.has(fresh, at(types, 69))).toBe(false);
      expect(q.has(fresh)).toBe(false);
      world.add(fresh, at(types, 0));
      expect(qNot.has(fresh)).toBe(true);
      world.destroy(fresh);
    }
    expect(q.count).toBe(0);
    expect(qNot.count).toBe(0);
  });

  it('keeps many entities apart', () => {
    const types = defs(96, 'Many');
    const world = new World();
    registerAll(world, types);
    const queries = types.map((def) => world.query(def));
    const ids: number[] = [];

    for (let n = 0; n < 500; n++) {
      const e = world.spawn();
      ids.push(e);
      world.add(e, at(types, n % 96));
      world.add(e, at(types, (n * 7 + 40) % 96));
    }

    for (let n = 0; n < 500; n++) {
      const e = at(ids, n);
      for (let t = 0; t < 96; t++) {
        const expected = t === n % 96 || t === (n * 7 + 40) % 96;
        expect(world.has(e, at(types, t))).toBe(expected);
        expect(at(queries, t).has(e)).toBe(expected);
      }
    }
  });
});

describe('World growing past 32 component types', () => {
  it('entities spawned before the 33rd type keep their components and take new ones', () => {
    const types = defs(70, 'Grow');
    const world = new World();
    const early: number[] = [];
    for (let i = 0; i < 100; i++) {
      const e = world.spawn();
      early.push(e);
      world.add(e, at(types, i % 32), { i });
    }

    // Registrations 32..69: the World goes from one word to three.
    for (let t = 32; t < 70; t++) world.add(at(early, t), at(types, t), { i: -t });

    for (let i = 0; i < 100; i++) {
      const e = at(early, i);
      expect(world.get(e, at(types, i % 32))).toEqual({ i });
      for (let t = 32; t < 70; t++) {
        expect(world.has(e, at(types, t))).toBe(t === i);
      }
    }
    expect(world.get(at(early, 69), at(types, 69))).toEqual({ i: -69 });
  });

  it('a query created before the World grew keeps the entity it already matched', () => {
    const { before, required, excluding, grow } = worldAboutToGrow();
    expect(required.has(before)).toBe(true);
    expect(excluding.has(before)).toBe(true);

    grow();

    expect(required.has(before)).toBe(true);
    expect(excluding.has(before)).toBe(true);
  });

  it('a query created before the World grew matches an entity spawned after', () => {
    const { types, world, required, excluding, grow } = worldAboutToGrow();
    grow();
    const after = world.spawn();

    world.add(after, at(types, 79));
    expect(required.has(after)).toBe(false);
    world.add(after, at(types, 0));
    expect(excluding.has(after)).toBe(true);
    expect(required.has(after)).toBe(false);
    world.add(after, at(types, 1));
    expect(required.has(after)).toBe(true);
    world.add(after, at(types, 2));
    expect(excluding.has(after)).toBe(false);
  });

  it('a query created before the World grew drops entities on remove and destroy', () => {
    const { types, world, before, required, excluding, grow } = worldAboutToGrow();
    grow();
    const after = world.spawn();
    for (const t of [79, 0, 1, 2]) world.add(after, at(types, t));
    expect(sorted(required)).toEqual([before, after]);

    world.remove(before, at(types, 1));
    expect(required.has(before)).toBe(false);
    world.destroy(after);
    expect(required.count).toBe(0);
    expect(sorted(excluding)).toEqual([before]);
  });

  it('a two-word query keeps matching after the World grows to three and four words', () => {
    const types = defs(128, 'Mid');
    const world = new World();
    const e = world.spawn();
    for (let t = 0; t < 40; t++) world.add(e, at(types, t));
    const q = world.queryBuilder().with(at(types, 5), at(types, 35)).without(at(types, 39)).build();
    world.remove(e, at(types, 39));
    expect(q.has(e)).toBe(true);

    for (let t = 40; t < 128; t++) world.add(e, at(types, t));
    expect(q.has(e)).toBe(true);
    for (let t = 0; t < 128; t++) expect(world.has(e, at(types, t))).toBe(t !== 39);

    world.remove(e, at(types, 35));
    expect(q.has(e)).toBe(false);
    world.add(e, at(types, 35));
    expect(q.has(e)).toBe(true);
    world.add(e, at(types, 39));
    expect(q.has(e)).toBe(false);
  });

  it('a query can itself register the 33rd type, with entities alive', () => {
    const types = defs(34, 'ByQuery');
    const world = new World();
    const e = world.spawn();
    for (let t = 0; t < 32; t++) world.add(e, at(types, t));

    const q = world.query(at(types, 0), at(types, 32));
    const qNot = world.queryBuilder().with(at(types, 0)).without(at(types, 33)).build();

    expect(q.has(e)).toBe(false);
    expect(qNot.has(e)).toBe(true);
    world.add(e, at(types, 32));
    expect(q.has(e)).toBe(true);
    world.add(e, at(types, 33));
    expect(qNot.has(e)).toBe(false);
  });

  it('a query built after growth is populated from existing entities', () => {
    const types = defs(66, 'Late');
    const world = new World();
    const a = world.spawn();
    const b = world.spawn();
    const c = world.spawn();
    world.add(a, at(types, 0));
    for (let t = 1; t < 66; t++) world.add(b, at(types, t));
    world.add(a, at(types, 65));
    world.add(c, at(types, 65));
    world.add(c, at(types, 33));

    expect(sorted(world.query(at(types, 65)))).toEqual([a, b, c]);
    expect(sorted(world.query(at(types, 0), at(types, 65)))).toEqual([a]);
    expect(sorted(world.queryBuilder().with(at(types, 65)).without(at(types, 33)).build())).toEqual(
      [a],
    );
  });

  it('grows while a signal handler is mid-notification', () => {
    const types = defs(34, 'Nested');
    const world = new World();
    for (let t = 0; t < 31; t++) world.add(world.spawn(), at(types, t));
    const first = world.query(at(types, 31));
    const second = world.query(at(types, 31));
    const e = world.spawn();
    first.onEntityAdded.add((id) => {
      world.add(id, at(types, 32));
      world.add(id, at(types, 33));
    });

    world.add(e, at(types, 31));

    expect(second.has(e)).toBe(true);
    expect(world.has(e, at(types, 31))).toBe(true);
    expect(world.has(e, at(types, 32))).toBe(true);
    expect(world.has(e, at(types, 33))).toBe(true);
    expect(world.query(at(types, 31), at(types, 33)).has(e)).toBe(true);
  });

  it('grows from two words to three while a wide notify loop is mid-walk', () => {
    const types = defs(65, 'WideNested');
    const world = new World();
    registerAll(world, types.slice(0, 63));
    // `other` takes the row registerAll released (row 0), so `e` sits in row 1: its
    // offset in `high` differs between the two-word and the three-word layout.
    const other = world.spawn();
    const e = world.spawn();
    world.add(other, at(types, 40));
    const first = world.query(at(types, 40));
    const second = world.query(at(types, 40));
    first.onEntityAdded.add((id) => {
      world.add(id, at(types, 63));
      // The 65th type: the World widens while the outer add is still notifying.
      world.add(id, at(types, 64));
    });

    world.add(e, at(types, 40));

    expect(sorted(first)).toEqual([other, e]);
    expect(sorted(second)).toEqual([other, e]);
    for (const t of [40, 63, 64]) expect(world.has(e, at(types, t))).toBe(true);
    expect(world.has(other, at(types, 40))).toBe(true);
    expect(world.has(other, at(types, 63))).toBe(false);
    expect(world.has(other, at(types, 64))).toBe(false);

    expect(sorted(world.query(at(types, 40), at(types, 64)))).toEqual([e]);
    expect(sorted(world.queryBuilder().with(at(types, 40)).without(at(types, 64)).build())).toEqual(
      [other],
    );
  });

  it('a query a handler builds on the 33rd type leaves out an entity that lacks it', () => {
    const types = defs(33, 'LateQuery');
    const world = new World();
    registerAll(world, types.slice(0, 32));
    const first = world.query(at(types, 0));
    let late: Query | undefined;
    let lateAdded = 0;
    first.onEntityAdded.add(() => {
      if (late !== undefined) return;
      // Builds a query, and with it registers the 33rd type, while the add below is
      // still notifying: the walk goes on to reach this query too.
      late = world.query(at(types, 32));
      late.onEntityAdded.add(() => {
        lateAdded++;
      });
    });
    const e = world.spawn();

    world.add(e, at(types, 0));

    expect(world.has(e, at(types, 32))).toBe(false);
    expect(late?.has(e)).toBe(false);
    expect(late?.count).toBe(0);
    expect(lateAdded).toBe(0);

    world.add(e, at(types, 32));
    expect(late?.has(e)).toBe(true);
    expect(lateAdded).toBe(1);
  });

  it('a query a handler builds on the 65th type leaves out an entity that lacks it', () => {
    const types = defs(65, 'LateWideQuery');
    const world = new World();
    registerAll(world, types.slice(0, 64));
    // `e` takes the row registerAll released (row 0) and `neighbour` row 1. In the
    // two-word layout the word after `e`'s word 1 is `neighbour`'s word 1, where the
    // 33rd type holds the bit the 65th type holds in word 2.
    const e = world.spawn();
    const neighbour = world.spawn();
    world.add(neighbour, at(types, 32));
    const first = world.query(at(types, 0));
    let late: Query | undefined;
    let lateNot: Query | undefined;
    let lateAdded = 0;
    first.onEntityAdded.add(() => {
      if (late !== undefined) return;
      late = world.query(at(types, 64));
      late.onEntityAdded.add(() => {
        lateAdded++;
      });
      lateNot = world.queryBuilder().with(at(types, 0)).without(at(types, 64)).build();
    });

    world.add(e, at(types, 0));

    expect(world.has(e, at(types, 64))).toBe(false);
    expect(late?.has(e)).toBe(false);
    expect(late?.count).toBe(0);
    expect(lateAdded).toBe(0);
    expect(lateNot?.has(e)).toBe(true);

    world.add(e, at(types, 64));
    expect(late?.has(e)).toBe(true);
    expect(late?.has(neighbour)).toBe(false);
    expect(lateNot?.has(e)).toBe(false);
    expect(lateAdded).toBe(1);
  });

  it('remove on a destroyed entity is a no-op in a World with more than 32 types', () => {
    const types = defs(40, 'RmDead');
    const world = new World();
    registerAll(world, types);
    const low = world.query(at(types, 3));
    const high = world.query(at(types, 36));
    const e = world.spawn();
    world.add(e, at(types, 3));
    world.add(e, at(types, 36));
    world.destroy(e);
    // `keep` reuses the row `e` released.
    const keep = world.spawn();
    world.add(keep, at(types, 3));
    world.add(keep, at(types, 36));

    world.remove(e, at(types, 3));
    world.remove(e, at(types, 36));

    expect(world.exists(e)).toBe(false);
    expect(world.entityCount).toBe(1);
    expect(world.has(keep, at(types, 3))).toBe(true);
    expect(world.has(keep, at(types, 36))).toBe(true);
    expect([...low.entities]).toEqual([keep]);
    expect([...high.entities]).toEqual([keep]);
  });

  it('removeQuery stops a high-word query updating', () => {
    const types = defs(40, 'Rm');
    const world = new World();
    registerAll(world, types);
    const q = world.query(at(types, 36));
    const e = world.spawn();
    world.add(e, at(types, 36));
    world.removeQuery(q);

    world.remove(e, at(types, 36));

    expect(q.has(e)).toBe(true);
  });

  it('two Worlds register the same definitions in their own order', () => {
    const types = defs(70, 'Two');
    const forward = new World();
    const backward = new World();
    registerAll(forward, types);
    registerAll(backward, [...types].reverse());
    const qf = forward.queryBuilder().with(at(types, 0)).without(at(types, 69)).build();
    const qb = backward.queryBuilder().with(at(types, 0)).without(at(types, 69)).build();
    const ef = forward.spawn();
    const eb = backward.spawn();

    forward.add(ef, at(types, 0));
    backward.add(eb, at(types, 0));
    expect(qf.has(ef)).toBe(true);
    expect(qb.has(eb)).toBe(true);

    forward.add(ef, at(types, 69));
    expect(qf.has(ef)).toBe(false);
    expect(qb.has(eb)).toBe(true);
    backward.add(eb, at(types, 69));
    expect(qb.has(eb)).toBe(false);
  });
});

describe('World with 128 types against a reference model', () => {
  it('agrees with a brute-force model through random spawn / add / remove / destroy', () => {
    const types = defs(128, 'Model');
    const world = new World();
    const model = new Map<number, Set<number>>();
    const specs: { q: Query; required: number[]; excluded: number[] }[] = [];

    // Deterministic LCG, so a failure reproduces.
    let seed = 0x2f6e2b1;
    const rand = (n: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
      return (seed >>> 8) % n;
    };
    // Types are drawn from a growing range, so the World widens mid-run, with
    // entities and queries alive at each step.
    const pick = (step: number): number => rand(Math.min(128, 8 + Math.floor(step / 12)));

    const addQuery = (step: number): void => {
      const required = [pick(step)];
      if (rand(2) === 0) required.push(pick(step));
      const excluded: number[] = [];
      for (let k = rand(3); k > 0; k--) {
        const t = pick(step);
        if (!required.includes(t)) excluded.push(t);
      }
      const q = world
        .queryBuilder()
        .with(...required.map((t) => at(types, t)))
        .without(...excluded.map((t) => at(types, t)))
        .build();
      specs.push({ q, required, excluded });
    };

    const verify = (): void => {
      for (const { q, required, excluded } of specs) {
        const expected: number[] = [];
        for (const [id, held] of model) {
          if (required.every((t) => held.has(t)) && !excluded.some((t) => held.has(t))) {
            expected.push(id);
          }
        }
        expect(sorted(q)).toEqual(expected.sort((a, b) => a - b));
      }
    };

    for (let step = 0; step < 3000; step++) {
      const live = [...model.keys()];
      const op = rand(10);
      if (op < 2 || live.length === 0) {
        model.set(world.spawn(), new Set());
      } else if (op < 7) {
        const id = at(live, rand(live.length));
        const t = pick(step);
        world.add(id, at(types, t));
        model.get(id)?.add(t);
      } else if (op < 9) {
        const id = at(live, rand(live.length));
        const held = [...(model.get(id) ?? [])];
        const t = held.length > 0 ? at(held, rand(held.length)) : pick(step);
        world.remove(id, at(types, t));
        model.get(id)?.delete(t);
      } else {
        const id = at(live, rand(live.length));
        world.destroy(id);
        model.delete(id);
      }
      if (step % 60 === 0) addQuery(step);
      if (step % 100 === 99) verify();
    }

    verify();
    for (const [id, held] of model) {
      for (let t = 0; t < 128; t++) {
        expect(world.has(id, at(types, t))).toBe(held.has(t));
      }
    }
  });
});

describe('a query with no required component in a wide World', () => {
  it('holds a spawned entity when it only excludes a type of a later word', () => {
    const { types, world } = wideWorld('BareWide');
    const excluding = world.queryBuilder().without(at(types, 100)).build();
    const requiringHigh = world.query(at(types, 100));
    const e = world.spawn();
    expect(excluding.has(e)).toBe(true);
    expect(requiringHigh.has(e)).toBe(false);

    world.add(e, at(types, 100));
    expect(excluding.has(e)).toBe(false);
    expect(requiringHigh.has(e)).toBe(true);
  });
});
