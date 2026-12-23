import { describe, expect, it } from 'bun:test';
import { defineComponent } from '../src/component.js';
import { World } from '../src/world.js';

// Components are defined once at module scope.  Each test creates a fresh
// World, so there is no cross-test state even though the ComponentDefs are shared.
const Position = defineComponent('Position', () => ({ x: 0, y: 0 }));
const Velocity = defineComponent('Velocity', () => ({ vx: 0, vy: 0 }));
const Dead = defineComponent('Dead');

describe('World.spawn/destroy', () => {
  it('creates entities with sequential IDs', () => {
    const world = new World();
    expect(world.spawn()).toBe(1);
    expect(world.spawn()).toBe(2);
    expect(world.spawn()).toBe(3);
  });

  it('destroys entities', () => {
    const world = new World();
    const e = world.spawn();
    expect(world.exists(e)).toBe(true);
    world.destroy(e);
    expect(world.exists(e)).toBe(false);
  });

  it('destroy non-existent is no-op', () => {
    const world = new World();
    const keep = world.spawn();
    world.add(keep, Position, { x: 1, y: 2 });
    const q = world.query(Position);
    const removed: number[] = [];
    q.onEntityRemoved.add((id) => removed.push(id));

    world.destroy(999);

    expect(world.entityCount).toBe(1);
    expect(world.exists(keep)).toBe(true);
    expect(world.get(keep, Position)).toEqual({ x: 1, y: 2 });
    expect([...q.entities]).toEqual([keep]);
    expect(removed).toEqual([]);
  });
});

describe('World.add/get/has/remove', () => {
  it('adds and gets component data', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 10, y: 20 });
    expect(world.get(e, Position)).toEqual({ x: 10, y: 20 });
  });

  it('uses defaults when no data provided', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);
    expect(world.get(e, Position)).toEqual({ x: 0, y: 0 });
  });

  for (const falsy of [0, false, '', null]) {
    it(`stores ${JSON.stringify(falsy)} as given instead of the default`, () => {
      const Loose = defineComponent<number | boolean | string | null>('Loose', () => 7);
      const world = new World();
      const e = world.spawn();
      world.add(e, Loose, falsy);
      expect(world.has(e, Loose)).toBe(true);
      expect(world.get(e, Loose)).toBe(falsy);
    });
  }

  it('an explicit undefined falls back to the default', () => {
    const Count = defineComponent<number>('Count', () => 7);
    const world = new World();
    const e = world.spawn();
    world.add(e, Count, undefined);
    expect(world.get(e, Count)).toBe(7);
  });

  it('re-adding a component replaces its data without a second onEntityAdded', () => {
    const world = new World();
    const q = world.query(Position);
    const added: number[] = [];
    const removed: number[] = [];
    q.onEntityAdded.add((id) => added.push(id));
    q.onEntityRemoved.add((id) => removed.push(id));
    const e = world.spawn();
    world.add(e, Position, { x: 1, y: 2 });
    const replacement = { x: 3, y: 4 };

    world.add(e, Position, replacement);

    expect(world.get(e, Position)).toBe(replacement);
    expect(world.has(e, Position)).toBe(true);
    expect(added).toEqual([e]);
    expect(removed).toEqual([]);
    expect([...q.entities]).toEqual([e]);
  });

  it('has returns true for existing components', () => {
    const world = new World();
    const e = world.spawn();
    expect(world.has(e, Position)).toBe(false);
    world.add(e, Position);
    expect(world.has(e, Position)).toBe(true);
  });

  it('removes component', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);
    world.remove(e, Position);
    expect(world.has(e, Position)).toBe(false);
    expect(world.get(e, Position)).toBeUndefined();
  });

  it('get returns undefined for missing component', () => {
    const world = new World();
    const e = world.spawn();
    expect(world.get(e, Position)).toBeUndefined();
  });

  it('add to non-existent entity is no-op', () => {
    const world = new World();
    const q = world.query(Position);
    world.add(999, Position, { x: 1, y: 2 });
    expect(world.exists(999)).toBe(false);
    expect(world.entityCount).toBe(0);
    expect(world.get(999, Position)).toBeUndefined();
    expect(world.has(999, Position)).toBe(false);
    expect(q.count).toBe(0);
  });

  it('add to a destroyed entity is no-op', () => {
    const world = new World();
    const q = world.query(Position);
    const e = world.spawn();
    world.destroy(e);
    world.add(e, Position, { x: 1, y: 2 });
    expect(world.exists(e)).toBe(false);
    expect(world.entityCount).toBe(0);
    expect(world.get(e, Position)).toBeUndefined();
    expect(world.has(e, Position)).toBe(false);
    expect(q.count).toBe(0);
  });

  it('remove on a destroyed entity is no-op', () => {
    const world = new World();
    const q = world.query(Position);
    const keep = world.spawn();
    world.add(keep, Position, { x: 1, y: 2 });
    const e = world.spawn();
    world.add(e, Position);
    world.destroy(e);

    world.remove(e, Position);

    expect(world.exists(e)).toBe(false);
    expect(world.entityCount).toBe(1);
    expect(world.has(e, Position)).toBe(false);
    expect([...q.entities]).toEqual([keep]);
    expect(world.get(keep, Position)).toEqual({ x: 1, y: 2 });
  });

  it('remove on a never-spawned entity is no-op', () => {
    const world = new World();
    const keep = world.spawn();
    // Position must be known to this World, or remove() returns before reaching the entity.
    world.add(keep, Position);

    world.remove(999, Position);

    expect(world.exists(999)).toBe(false);
    expect(world.entityCount).toBe(1);
    const seen: number[] = [];
    world.forEachEntity((id) => seen.push(id));
    expect(seen).toEqual([keep]);
  });
});

describe('World.query', () => {
  it('matches entities with required components', () => {
    const world = new World();
    const e1 = world.spawn();
    const e2 = world.spawn();
    const e3 = world.spawn();
    world.add(e1, Position);
    world.add(e1, Velocity);
    world.add(e2, Position); // Missing Vel
    world.add(e3, Position);
    world.add(e3, Velocity);

    const q = world.query(Position, Velocity);
    const ids = [...q];
    expect(ids).toContain(e1);
    expect(ids).toContain(e3);
    expect(ids).not.toContain(e2);
    expect(q.count).toBe(2);
  });

  it('updates when components added', () => {
    const world = new World();
    const e = world.spawn();
    const q = world.query(Position);
    expect(q.count).toBe(0);
    world.add(e, Position);
    expect(q.count).toBe(1);
  });

  it('updates when components removed', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);
    const q = world.query(Position);
    expect(q.count).toBe(1);
    world.remove(e, Position);
    expect(q.count).toBe(0);
  });

  it('updates when entity destroyed', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);
    const q = world.query(Position);
    expect(q.count).toBe(1);
    world.destroy(e);
    expect(q.count).toBe(0);
  });

  it('fires onEntityAdded/onEntityRemoved', () => {
    const world = new World();
    const q = world.query(Position);
    const added: number[] = [];
    const removed: number[] = [];
    q.onEntityAdded.add((id) => {
      added.push(id);
    });
    q.onEntityRemoved.add((id) => {
      removed.push(id);
    });

    const e = world.spawn();
    world.add(e, Position);
    expect(added).toEqual([e]);

    world.remove(e, Position);
    expect(removed).toEqual([e]);
  });

  it('populates from existing entities', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position);
    // Query created AFTER entity
    const q = world.query(Position);
    expect(q.count).toBe(1);
  });
});

describe('World.queryBuilder', () => {
  it('with/without chaining', () => {
    const world = new World();

    const alive = world.spawn();
    world.add(alive, Position);

    const dead = world.spawn();
    world.add(dead, Position);
    world.add(dead, Dead);

    const q = world.queryBuilder().with(Position).without(Dead).build();
    expect(q.count).toBe(1);
    expect(q.has(alive)).toBe(true);
    expect(q.has(dead)).toBe(false);
  });
});

describe('a query with no required component', () => {
  it.each([
    ['world.query()', (world: World) => world.query()],
    ['without() alone', (world: World) => world.queryBuilder().without(Dead).build()],
  ])('%s holds entities spawned before and after it was built', (_label, build) => {
    const world = new World();
    const before = world.spawn();
    const q = build(world);
    const added: number[] = [];
    q.onEntityAdded.add((id) => {
      added.push(id);
    });
    const after = world.spawn();
    expect(q.has(before)).toBe(true);
    expect(q.has(after)).toBe(true);
    expect(q.count).toBe(world.entityCount);
    expect(added).toEqual([after]);

    world.add(after, Position);
    expect(q.has(after)).toBe(true);
    expect(added).toEqual([after]);
    world.destroy(after);
    expect([...q.entities]).toEqual([before]);
  });

  it('drops a spawned entity once it gains an excluded component', () => {
    const world = new World();
    const alive = world.queryBuilder().without(Dead).build();
    const e = world.spawn();
    expect(alive.has(e)).toBe(true);
    world.add(e, Dead);
    expect(alive.has(e)).toBe(false);
    world.remove(e, Dead);
    expect(alive.has(e)).toBe(true);
  });

  it('leaves a query with a required component empty on spawn', () => {
    const world = new World();
    const all = world.query();
    const positioned = world.query(Position);
    const e = world.spawn();
    expect(all.has(e)).toBe(true);
    expect(positioned.count).toBe(0);
  });

  it('stops updating once removed, also when removed from its own handler', () => {
    const world = new World();
    const removed = world.query();
    const selfRemoving = world.query();
    const kept = world.query();
    selfRemoving.onEntityAdded.add(() => world.removeQuery(selfRemoving));
    world.removeQuery(removed);

    const first = world.spawn();
    const second = world.spawn();
    expect(removed.count).toBe(0);
    expect([...selfRemoving.entities]).toEqual([first]);
    expect([...kept.entities]).toEqual([first, second]);

    world.removeQuery(kept);
    world.spawn();
    expect(kept.count).toBe(2);
  });
});

describe('World.removeQuery', () => {
  it('stops a removed query from updating', () => {
    const world = new World();
    const q = world.query(Position);
    const e1 = world.spawn();
    world.add(e1, Position);
    expect(q.count).toBe(1);

    world.removeQuery(q);

    // A matching entity added AFTER removal must not update the query...
    const e2 = world.spawn();
    world.add(e2, Position);
    expect(q.count).toBe(1);
    // ...and destroying a tracked entity no longer touches it either.
    world.destroy(e1);
    expect(q.count).toBe(1);
  });

  it('removes a queryBuilder-created query too', () => {
    const world = new World();
    const q = world.queryBuilder().with(Position).without(Dead).build();
    const e = world.spawn();
    world.add(e, Position);
    expect(q.count).toBe(1);

    world.removeQuery(q);
    const e2 = world.spawn();
    world.add(e2, Position);
    expect(q.count).toBe(1);
  });

  it('is a no-op for a query not registered on this world', () => {
    const world = new World();
    const other = new World();
    const first = world.query(Position);
    const last = world.query(Position);
    const foreign = other.query(Position);

    world.removeQuery(foreign);

    // Both of this World's queries still update, the last-registered one included.
    const e = world.spawn();
    world.add(e, Position);
    expect([...first.entities]).toEqual([e]);
    expect([...last.entities]).toEqual([e]);

    // The foreign query is still registered on its own World.
    const o = other.spawn();
    other.add(o, Position);
    expect([...foreign.entities]).toEqual([o]);
  });

  it('is safe when a query removes itself from inside a signal handler', () => {
    const world = new World();
    const qA = world.query(Position); // registered first
    const qB = world.query(Position); // both match Position
    qA.onEntityAdded.add(() => world.removeQuery(qA)); // one-shot self-dispose

    const e = world.spawn();
    world.add(e, Position);
    // qB must still update despite qA splicing itself mid-iteration — the removal
    // is deferred until the add() notify-loop unwinds.
    expect(qB.count).toBe(1);
    expect(qB.has(e)).toBe(true);

    // qA disposed itself; a later matching entity updates qB but not qA.
    const e2 = world.spawn();
    world.add(e2, Position);
    expect(qA.count).toBe(1);
    expect(qB.count).toBe(2);
  });
});

describe('World.forEachEntity', () => {
  it('visits every live entity across archetype moves and destroys', () => {
    const world = new World();
    const e1 = world.spawn();
    const e2 = world.spawn();
    const e3 = world.spawn();
    world.add(e1, Position); // archetype move — entity key unchanged
    world.add(e2, Position);
    world.add(e2, Velocity);
    world.remove(e2, Position); // another archetype move
    world.destroy(e3);

    const seen: number[] = [];
    world.forEachEntity((id) => seen.push(id));
    expect(seen.sort((a, b) => a - b)).toEqual([e1, e2]);
  });

  it('visits nothing for an empty world', () => {
    const world = new World();
    const seen: number[] = [];
    world.forEachEntity((id) => seen.push(id));
    expect(seen).toEqual([]);
  });

  it('visits every entity when the callback destroys the one it is given', () => {
    const world = new World();
    const ids = [world.spawn(), world.spawn(), world.spawn(), world.spawn(), world.spawn()];

    const seen: number[] = [];
    world.forEachEntity((id) => {
      seen.push(id);
      world.destroy(id);
    });

    expect(seen.sort((a, b) => a - b)).toEqual(ids);
    expect(world.entityCount).toBe(0);
    for (const id of ids) expect(world.exists(id)).toBe(false);
  });

  it('visits an entity spawned inside the callback in the same pass', () => {
    const world = new World();
    const first = world.spawn();
    const second = world.spawn();

    const seen: number[] = [];
    let spawned = -1;
    world.forEachEntity((id) => {
      seen.push(id);
      if (id === first) spawned = world.spawn();
    });

    expect(spawned).toBe(3);
    expect(seen.sort((a, b) => a - b)).toEqual([first, second, spawned]);
  });
});

describe('World.entityCount', () => {
  it('tracks the live entity count', () => {
    const world = new World();
    expect(world.entityCount).toBe(0);
    const e1 = world.spawn();
    world.spawn();
    expect(world.entityCount).toBe(2);
    world.destroy(e1);
    expect(world.entityCount).toBe(1);
  });
});

describe('World.addSystem/step', () => {
  it('runs systems on step', () => {
    const world = new World();
    const log: string[] = [];
    world.addSystem(() => {
      log.push('a');
    });
    world.step(1 / 60);
    expect(log).toEqual(['a']);
  });

  it('runs systems in priority order', () => {
    const world = new World();
    const log: string[] = [];
    world.addSystem(() => {
      log.push('b');
    }, 10);
    world.addSystem(() => {
      log.push('a');
    }, 1);
    world.addSystem(() => {
      log.push('c');
    }, 20);
    world.step(1 / 60);
    expect(log).toEqual(['a', 'b', 'c']);
  });

  it('a system added after a step still runs in priority order', () => {
    const world = new World();
    const log: string[] = [];
    world.addSystem(() => {
      log.push('b');
    }, 10);
    world.step(1 / 60);
    expect(log).toEqual(['b']);

    world.addSystem(() => {
      log.push('a');
    }, 1);
    log.length = 0;
    world.step(1 / 60);
    expect(log).toEqual(['a', 'b']);
  });

  it('passes world and dt to systems', () => {
    const world = new World();
    let receivedDt = 0;
    let receivedWorld: World | null = null;
    world.addSystem((w, dt) => {
      receivedWorld = w;
      receivedDt = dt;
    });
    world.step(0.016);
    expect(receivedWorld === world).toBe(true);
    expect(receivedDt).toBeCloseTo(0.016);
  });

  it('a system that removes itself during a step does not make the next one skip the step', () => {
    const world = new World();
    const log: string[] = [];
    const once = (): void => {
      log.push('once');
      world.removeSystem(once);
    };
    world.addSystem(once, 0);
    world.addSystem(() => {
      log.push('move');
    }, 1);
    world.addSystem(() => {
      log.push('render');
    }, 2);
    world.step(0);
    expect(log).toEqual(['once', 'move', 'render']);
    log.length = 0;
    world.step(0);
    expect(log).toEqual(['move', 'render']);
  });

  it('a system that removes an earlier or a later one during a step skips no other', () => {
    const world = new World();
    const log: string[] = [];
    const first = (): void => {
      log.push('first');
    };
    const last = (): void => {
      log.push('last');
    };
    world.addSystem(first, 0);
    world.addSystem(() => {
      log.push('remover');
      world.removeSystem(first);
      world.removeSystem(last);
    }, 1);
    world.addSystem(() => {
      log.push('middle');
    }, 2);
    world.addSystem(last, 3);
    world.step(0);
    expect(log).toEqual(['first', 'remover', 'middle']);
    log.length = 0;
    world.step(0);
    expect(log).toEqual(['remover', 'middle']);
  });

  it('a system removed and added again during a step is registered once', () => {
    const world = new World();
    const log: string[] = [];
    const target = (): void => {
      log.push('target');
    };
    let swapped = false;
    world.addSystem(() => {
      log.push('swapper');
      if (swapped) return;
      swapped = true;
      world.removeSystem(target);
      world.addSystem(target, 5);
    }, 0);
    world.addSystem(target, 5);
    world.step(0);
    expect(log).toEqual(['swapper', 'target']);
    log.length = 0;
    world.step(0);
    expect(log).toEqual(['swapper', 'target']);
    world.removeSystem(target);
    log.length = 0;
    world.step(0);
    expect(log).toEqual(['swapper']);
  });

  it('a removal inside a nested step skips no system of the outer step', () => {
    const world = new World();
    const log: string[] = [];
    let nested = false;
    world.addSystem(() => {
      if (nested) return;
      nested = true;
      world.step(0);
    }, 0);
    const once = (): void => {
      log.push('once');
      world.removeSystem(once);
    };
    world.addSystem(once, 1);
    world.addSystem(() => {
      log.push('render');
    }, 2);
    world.step(0);
    expect(log).toEqual(['once', 'render', 'render']);
  });

  it('a system that throws leaves removeSystem working after the step', () => {
    const world = new World();
    const log: string[] = [];
    const failing = (): void => {
      throw new Error('boom');
    };
    const other = (): void => {
      log.push('other');
    };
    world.addSystem(failing, 0);
    world.addSystem(other, 1);
    expect(() => world.step(0)).toThrow('boom');
    world.removeSystem(failing);
    world.addSystem(failing, 2);
    world.removeSystem(failing);
    world.step(0);
    expect(log).toEqual(['other']);
  });

  it('removeSystem works', () => {
    const world = new World();
    let count = 0;
    const sys = () => {
      count++;
    };
    world.addSystem(sys);
    world.step(0);
    expect(count).toBe(1);
    world.removeSystem(sys);
    world.step(0);
    expect(count).toBe(1);
  });
});

describe('component data mutation', () => {
  it('allows direct mutation of component data', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 0, y: 0 });
    const data = world.get(e, Position)!;
    data.x = 42;
    expect(world.get(e, Position)!.x).toBe(42);
  });
});

// One notify loop serves add, remove and destroy. Each contract is pinned once
// per mutation so a path cannot drift from the other two.
describe('World query notification (add / remove / destroy)', () => {
  type Mutation = 'add' | 'remove' | 'destroy';
  const mutations: Mutation[] = ['add', 'remove', 'destroy'];

  /** Bring `e` to the state just before `mutation` changes query membership. */
  function arrange(world: World, mutation: Mutation): number {
    const e = world.spawn();
    if (mutation !== 'add') world.add(e, Position);
    return e;
  }

  function act(world: World, mutation: Mutation, e: number): void {
    if (mutation === 'add') world.add(e, Position);
    else if (mutation === 'remove') world.remove(e, Position);
    else world.destroy(e);
  }

  function membershipSignal(q: ReturnType<World['query']>, mutation: Mutation) {
    return mutation === 'add' ? q.onEntityAdded : q.onEntityRemoved;
  }

  for (const mutation of mutations) {
    it(`${mutation}: notifies queries in registration order with the entity id`, () => {
      const world = new World();
      const e = arrange(world, mutation);
      const log: string[] = [];
      const names = ['first', 'second', 'third'];
      for (const name of names) {
        const q = world.query(Position);
        membershipSignal(q, mutation).add((id) => log.push(`${name}:${id}`));
      }

      act(world, mutation, e);

      expect(log).toEqual([`first:${e}`, `second:${e}`, `third:${e}`]);
    });

    it(`${mutation}: a removeQuery issued inside a notification is deferred to the end of the loop`, () => {
      const world = new World();
      const e = arrange(world, mutation);
      const other = arrange(world, mutation);
      const qA = world.query(Position);
      const qB = world.query(Position);
      const qC = world.query(Position);
      const notified: string[] = [];
      membershipSignal(qA, mutation).add(() => {
        notified.push('A');
        world.removeQuery(qA);
        world.removeQuery(qB);
      });
      membershipSignal(qB, mutation).add(() => notified.push('B'));
      membershipSignal(qC, mutation).add(() => notified.push('C'));

      act(world, mutation, e);

      // qB was removed by qA's handler, yet it is still notified in this loop,
      // and qC is not skipped by a mid-loop splice.
      expect(notified).toEqual(['A', 'B', 'C']);

      // Once the loop has unwound both removals have taken effect.
      act(world, mutation, other);
      expect(notified).toEqual(['A', 'B', 'C', 'C']);
    });

    it(`${mutation}: a throwing listener propagates and still unwinds the loop`, () => {
      const world = new World();
      const e = arrange(world, mutation);
      const second = arrange(world, mutation);
      const third = arrange(world, mutation);
      const qA = world.query(Position);
      const qB = world.query(Position);
      let throwing = true;
      let notifiedA = 0;
      let notifiedB = 0;
      membershipSignal(qA, mutation).add(() => {
        notifiedA++;
        if (throwing) {
          world.removeQuery(qA);
          throw new Error('listener failed');
        }
      });
      membershipSignal(qB, mutation).add(() => {
        notifiedB++;
      });

      expect(() => act(world, mutation, e)).toThrow('listener failed');
      throwing = false;
      // The throw aborts the loop before qB is reached.
      expect(notifiedB).toBe(0);

      // The removal deferred before the throw was flushed on the way out.
      act(world, mutation, second);
      expect(notifiedA).toBe(1);
      expect(notifiedB).toBe(1);

      // The depth counter was restored, so a top-level removeQuery is immediate.
      world.removeQuery(qB);
      act(world, mutation, third);
      expect(notifiedB).toBe(1);
    });
  }

  it('a nested mutation defers removeQuery until the outermost loop unwinds', () => {
    const world = new World();
    const outer = world.spawn();
    const inner = world.spawn();
    const qA = world.query(Position);
    const qB = world.query(Position);
    const seenByB: number[] = [];
    qA.onEntityAdded.add((id) => {
      if (id !== outer) return;
      world.removeQuery(qB);
      world.add(inner, Position); // nested notify loop ends first
    });
    qB.onEntityAdded.add((id) => seenByB.push(id));

    world.add(outer, Position);

    // qB sees the nested add and then the outer one: the inner loop ending did
    // not flush the removal while the outer loop was still walking.
    expect(seenByB).toEqual([inner, outer]);

    const later = world.spawn();
    world.add(later, Position);
    expect(seenByB).toEqual([inner, outer]);
  });
});
