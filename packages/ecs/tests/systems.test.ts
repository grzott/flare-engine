import { describe, expect, it } from 'bun:test';
import { Follower, Lifetime, Position, Velocity } from '../src/components.js';
import type { Query } from '../src/query.js';
import {
  createBoundsCullSystem,
  createFollowerSystem,
  createLifetimeSystem,
  createMovementSystem,
  createOrphanCullSystem,
} from '../src/systems.js';
import { World } from '../src/world.js';

/** A callback log in id order: which ids were reported is the contract, their order is not. */
function asc(ids: readonly number[]): number[] {
  return [...ids].sort((a, b) => a - b);
}

/** A fresh, mutable box each call: the live-bounds test mutates its own. */
function bounds100() {
  return { minX: 0, minY: 0, maxX: 100, maxY: 100 };
}

/** Step a bounds-cull system once over a single entity at (x, y); returns it and the ids reported. */
function cullAt(x: number, y: number): { e: number; culled: number[] } {
  const world = new World();
  const e = world.spawn();
  world.add(e, Position, { x, y });
  const culled: number[] = [];
  const sys = createBoundsCullSystem(world, bounds100(), (id) => culled.push(id));
  world.addSystem(sys.worldFn);
  world.step(1);
  return { e, culled };
}

// ---------------------------------------------------------------------------
// movementSystem
// ---------------------------------------------------------------------------
describe('createMovementSystem', () => {
  it('integrates position by velocity * dt', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 0, y: 0 });
    world.add(e, Velocity, { x: 3, y: -2 });

    const sys = createMovementSystem(world);
    world.addSystem(sys.worldFn);
    world.step(1);

    const pos = world.get(e, Position)!;
    expect(pos.x).toBe(3);
    expect(pos.y).toBe(-2);
  });

  it('entity with Position but no Velocity is untouched', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 5, y: 7 });

    const sys = createMovementSystem(world);
    world.addSystem(sys.worldFn);
    world.step(1);

    const pos = world.get(e, Position)!;
    expect(pos.x).toBe(5);
    expect(pos.y).toBe(7);
  });

  it('accumulates over multiple steps', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 0, y: 0 });
    world.add(e, Velocity, { x: 2, y: 1 });

    const sys = createMovementSystem(world);
    world.addSystem(sys.worldFn);
    world.step(0.5);
    world.step(0.5);

    const pos = world.get(e, Position)!;
    expect(pos.x).toBeCloseTo(2);
    expect(pos.y).toBeCloseTo(1);
  });
});

// ---------------------------------------------------------------------------
// all five systems, nothing matching
// ---------------------------------------------------------------------------
describe('built-in systems with no matching entity', () => {
  it('call no callback and leave a non-matching entity as it was', () => {
    const world = new World();
    // Velocity alone matches none of the five systems' queries.
    const bystander = world.spawn();
    world.add(bystander, Velocity, { x: 3, y: 4 });
    const calls: string[] = [];

    world.addSystem(createMovementSystem(world).worldFn);
    world.addSystem(createLifetimeSystem(world, () => calls.push('expire')).worldFn);
    world.addSystem(createBoundsCullSystem(world, bounds100(), () => calls.push('cull')).worldFn);
    world.addSystem(createFollowerSystem(world).worldFn);
    world.addSystem(createOrphanCullSystem(world, () => calls.push('orphan')).worldFn);
    world.step(1);

    expect(calls).toEqual([]);
    expect(world.entityCount).toBe(1);
    expect(world.get(bystander, Velocity)).toEqual({ x: 3, y: 4 });
    expect(world.has(bystander, Position)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// lifetimeSystem
// ---------------------------------------------------------------------------
describe('createLifetimeSystem', () => {
  it('decrements remaining', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Lifetime, { remaining: 2 });

    const sys = createLifetimeSystem(world, () => {});
    world.addSystem(sys.worldFn);
    world.step(0.5);

    expect(world.get(e, Lifetime)!.remaining).toBeCloseTo(1.5);
  });

  it('calls onExpire when remaining reaches 0', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Lifetime, { remaining: 1 });

    const expired: number[] = [];
    const sys = createLifetimeSystem(world, (id, w) => {
      expired.push(id);
      w.destroy(id);
    });
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(expired).toEqual([e]);
    expect(world.exists(e)).toBe(false);
  });

  it('reports only the entity whose remaining reached 0, and the other one a step later', () => {
    const world = new World();
    const long = world.spawn();
    world.add(long, Lifetime, { remaining: 2 });
    const short = world.spawn();
    world.add(short, Lifetime, { remaining: 1 });

    const expired: number[] = [];
    const sys = createLifetimeSystem(world, (id, w) => {
      expired.push(id);
      w.destroy(id);
    });
    world.addSystem(sys.worldFn);

    world.step(1);
    expect(expired).toEqual([short]);
    expect(world.exists(long)).toBe(true);
    expect(world.get(long, Lifetime)!.remaining).toBe(1);

    world.step(1);
    expect(expired).toEqual([short, long]);
  });

  it('each step reports only what is expired in that step', () => {
    const world = new World();
    const rearmed = world.spawn();
    world.add(rearmed, Lifetime, { remaining: 1 });
    const left = world.spawn();
    world.add(left, Lifetime, { remaining: 1 });

    const expired: number[] = [];
    const sys = createLifetimeSystem(world, (id, w) => {
      expired.push(id);
      if (id === rearmed) w.get(id, Lifetime)!.remaining = 10;
    });
    world.addSystem(sys.worldFn);

    world.step(1);
    expect(asc(expired)).toEqual([rearmed, left]);

    // The re-armed entity is not carried over from the previous step. The one
    // left at remaining <= 0 and not destroyed is reported again, once.
    expired.length = 0;
    world.step(1);
    expect(expired).toEqual([left]);
  });

  it('BATCH-CULL GUARD: all 5 entities expiring the same step are all destroyed', () => {
    const world = new World();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const e = world.spawn();
      world.add(e, Lifetime, { remaining: 1 });
      ids.push(e);
    }

    const destroyed: number[] = [];
    const sys = createLifetimeSystem(world, (id, w) => {
      destroyed.push(id);
      w.destroy(id);
    });
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(asc(destroyed)).toEqual(ids);
    for (const id of ids) {
      expect(world.exists(id)).toBe(false);
    }
  });

  it('onExpire receives (id, world)', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Lifetime, { remaining: 0.1 });

    let receivedId = -1;
    let receivedWorld: World | null = null;
    const sys = createLifetimeSystem(world, (id, w) => {
      receivedId = id;
      receivedWorld = w;
    });
    world.addSystem(sys.worldFn);
    world.step(0.2);

    expect(receivedId).toBe(e);
    expect(receivedWorld === world).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// boundsCullSystem
// ---------------------------------------------------------------------------
describe('createBoundsCullSystem', () => {
  // Bounds are (0, 0) to (100, 100), edges included.
  const placements: [name: string, x: number, y: number, isCulled: boolean][] = [
    ['inside bounds', 50, 50, false],
    ['past the minX edge', -1, 50, true],
    ['past the maxX edge', 101, 50, true],
    ['past the minY edge', 50, -1, true],
    ['past the maxY edge', 50, 101, true],
    ['exactly on minX', 0, 50, false],
    ['exactly on maxX', 100, 50, false],
    ['exactly on minY', 50, 0, false],
    ['exactly on maxY', 50, 100, false],
  ];

  for (const [name, x, y, isCulled] of placements) {
    it(`entity ${name} is ${isCulled ? 'culled' : 'NOT culled'}`, () => {
      const { e, culled } = cullAt(x, y);
      expect(culled).toEqual(isCulled ? [e] : []);
    });
  }

  it('live-bounds mutation: entity becomes outside on next step after mutation', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: 50, y: 50 });

    const bounds = bounds100();
    const culled: number[] = [];
    const sys = createBoundsCullSystem(world, bounds, (id) => culled.push(id));
    world.addSystem(sys.worldFn);

    world.step(1);
    expect(culled).toEqual([]);

    // Shrink bounds so entity is now outside
    bounds.maxX = 10;
    world.step(1);
    expect(culled).toEqual([e]);
  });

  it('each step reports only what is outside in that step', () => {
    const world = new World();
    const wrapped = world.spawn();
    world.add(wrapped, Position, { x: -1, y: 50 });
    const left = world.spawn();
    world.add(left, Position, { x: 101, y: 50 });

    const culled: number[] = [];
    const sys = createBoundsCullSystem(world, bounds100(), (id, w) => {
      culled.push(id);
      if (id === wrapped) w.get(id, Position)!.x = 50;
    });
    world.addSystem(sys.worldFn);

    world.step(1);
    expect(asc(culled)).toEqual([wrapped, left]);

    // The entity moved back inside is not carried over from the previous step.
    // The one left outside and not destroyed is reported again, once.
    culled.length = 0;
    world.step(1);
    expect(culled).toEqual([left]);
  });

  it('BATCH-CULL GUARD: all 5 entities outside bounds are culled in one step', () => {
    const world = new World();
    const ids: number[] = [];
    for (let i = 0; i < 5; i++) {
      const e = world.spawn();
      world.add(e, Position, { x: -1 - i, y: 50 });
      ids.push(e);
    }

    const culled: number[] = [];
    const sys = createBoundsCullSystem(world, bounds100(), (id, w) => {
      culled.push(id);
      w.destroy(id);
    });
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(asc(culled)).toEqual(ids);
    for (const id of ids) {
      expect(world.exists(id)).toBe(false);
    }
  });
});

// ---------------------------------------------------------------------------
// followerSystem
// ---------------------------------------------------------------------------
describe('createFollowerSystem', () => {
  it('pins follower to target + offset', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 10, y: 20 });

    const follower = world.spawn();
    world.add(follower, Position, { x: 0, y: 0 });
    world.add(follower, Follower, { target, offsetX: 5, offsetY: -3 });

    const sys = createFollowerSystem(world);
    world.addSystem(sys.worldFn);
    world.step(1);

    const pos = world.get(follower, Position)!;
    expect(pos.x).toBe(15);
    expect(pos.y).toBe(17);
  });

  it('tracks target after it moves (movement then follower order)', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 0, y: 0 });
    world.add(target, Velocity, { x: 10, y: 0 });

    const follower = world.spawn();
    world.add(follower, Position, { x: 0, y: 0 });
    world.add(follower, Follower, { target, offsetX: 0, offsetY: 0 });

    const moveSys = createMovementSystem(world);
    const followSys = createFollowerSystem(world);
    world.addSystem(moveSys.worldFn, 0);
    world.addSystem(followSys.worldFn, 1);
    world.step(1);

    const pos = world.get(follower, Position)!;
    expect(pos.x).toBe(10);
    expect(pos.y).toBe(0);
  });

  it('follower whose target was destroyed is not moved and does not crash', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 100, y: 100 });

    const follower = world.spawn();
    world.add(follower, Position, { x: 0, y: 0 });
    world.add(follower, Follower, { target, offsetX: 0, offsetY: 0 });

    world.destroy(target);

    const sys = createFollowerSystem(world);
    world.addSystem(sys.worldFn);
    expect(() => world.step(1)).not.toThrow();

    const pos = world.get(follower, Position)!;
    expect(pos.x).toBe(0);
    expect(pos.y).toBe(0);
  });

  it('follower whose live target has no Position is not moved and does not crash', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Velocity, { x: 9, y: 9 });

    const follower = world.spawn();
    world.add(follower, Position, { x: 3, y: 4 });
    world.add(follower, Follower, { target, offsetX: 5, offsetY: -3 });

    const sys = createFollowerSystem(world);
    world.addSystem(sys.worldFn);
    expect(() => world.step(1)).not.toThrow();

    expect(world.exists(target)).toBe(true);
    const pos = world.get(follower, Position)!;
    expect(pos.x).toBe(3);
    expect(pos.y).toBe(4);
  });
});

// ---------------------------------------------------------------------------
// orphanCullSystem
// ---------------------------------------------------------------------------
describe('createOrphanCullSystem', () => {
  it('fires onOrphan exactly once when target is destroyed', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 0, y: 0 });

    const follower = world.spawn();
    world.add(follower, Follower, { target, offsetX: 0, offsetY: 0 });

    world.destroy(target);

    const orphaned: number[] = [];
    const sys = createOrphanCullSystem(world, (id, w) => {
      orphaned.push(id);
      w.destroy(id);
    });
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(orphaned).toEqual([follower]);
    expect(world.exists(follower)).toBe(false);
  });

  it('does NOT fire onOrphan when target is alive', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 0, y: 0 });

    const follower = world.spawn();
    world.add(follower, Follower, { target, offsetX: 0, offsetY: 0 });

    const orphaned: number[] = [];
    const sys = createOrphanCullSystem(world, (id) => orphaned.push(id));
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(orphaned).toEqual([]);
  });

  it('CROSS-STEP re-fire: onOrphan fires each step while orphan persists', () => {
    const world = new World();
    const target = world.spawn();
    world.add(target, Position, { x: 0, y: 0 });

    const follower = world.spawn();
    world.add(follower, Follower, { target, offsetX: 0, offsetY: 0 });

    world.destroy(target);

    const orphaned: number[] = [];
    const sys = createOrphanCullSystem(world, (id) => orphaned.push(id));
    world.addSystem(sys.worldFn);
    world.step(1);
    world.step(1);

    expect(orphaned).toEqual([follower, follower]);
    expect(world.exists(follower)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// caller-supplied query (CW7-3)
// ---------------------------------------------------------------------------
describe('createLifetimeSystem — caller-supplied query', () => {
  it('default (no query arg) still expires all Lifetime entities', () => {
    const world = new World();
    const a = world.spawn();
    world.add(a, Lifetime, { remaining: 0.1 });

    const expired: number[] = [];
    const sys = createLifetimeSystem(world, (id) => expired.push(id));
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(expired).toEqual([a]);
  });

  it('injected narrower query limits entities visited', () => {
    const world = new World();

    const wideOnly = world.spawn();
    world.add(wideOnly, Lifetime, { remaining: 0.1 });

    const narrow = world.spawn();
    world.add(narrow, Lifetime, { remaining: 0.1 });
    world.add(narrow, Velocity, { x: 0, y: 0 });

    const narrowQuery: Query = world.query(Lifetime, Velocity);

    const expired: number[] = [];
    const sys = createLifetimeSystem(world, (id) => expired.push(id), narrowQuery);
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(expired).toEqual([narrow]);
    expect(world.get(wideOnly, Lifetime)).toEqual({ remaining: 0.1 });
  });

  it('exposes the injected query as sys.query', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Lifetime, { remaining: 0.1 });
    world.add(e, Velocity, { x: 0, y: 0 });

    const narrowQuery: Query = world.query(Lifetime, Velocity);
    const sys = createLifetimeSystem(world, () => {}, narrowQuery);

    expect(sys.query).toBe(narrowQuery);
  });
});

describe('createBoundsCullSystem — caller-supplied query', () => {
  it('default (no query arg) still culls all out-of-bounds Position entities', () => {
    const world = new World();
    const e = world.spawn();
    world.add(e, Position, { x: -999, y: 0 });

    const culled: number[] = [];
    const sys = createBoundsCullSystem(world, bounds100(), (id) => culled.push(id));
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(culled).toEqual([e]);
  });

  it('injected narrower query limits entities culled', () => {
    const world = new World();

    const wideOnly = world.spawn();
    world.add(wideOnly, Position, { x: -999, y: 0 });

    const narrow = world.spawn();
    world.add(narrow, Position, { x: -999, y: 0 });
    world.add(narrow, Velocity, { x: 0, y: 0 });

    const narrowQuery: Query = world.query(Position, Velocity);

    const culled: number[] = [];
    const sys = createBoundsCullSystem(world, bounds100(), (id) => culled.push(id), narrowQuery);
    world.addSystem(sys.worldFn);
    world.step(1);

    expect(culled).toEqual([narrow]);
  });

  it('exposes the injected query as sys.query', () => {
    const world = new World();
    const narrowQuery: Query = world.query(Position, Velocity);
    const sys = createBoundsCullSystem(world, bounds100(), () => {}, narrowQuery);

    expect(sys.query).toBe(narrowQuery);
  });
});
