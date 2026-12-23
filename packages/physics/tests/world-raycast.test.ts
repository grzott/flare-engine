import { describe, expect, test } from 'bun:test';
import { CollisionWorld } from '../src/collision-world.js';
import { type RaycastTarget, raycast } from '../src/raycast.js';
import { AABB, CircleShape } from '../src/shape.js';
import { CELL_LOOKUP_BUDGET, cellMapOf, rng, withCellLookupBudget } from './support.js';

/**
 * OSS-M11 — the standalone `raycast()` takes a caller-supplied target array, so
 * it sees neither the world's colliders nor the broadphase. `CollisionWorld`
 * now has its own, filtered by the `layer`/`mask` bits colliders already carry.
 */

describe('CollisionWorld.raycast — hits and ordering', () => {
  test('returns the nearest hit along the ray, not the first tested', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 50, 0);
    world.add(2, AABB(10, 10), 20, 0); // nearer
    world.add(3, AABB(10, 10), 80, 0);

    const hit = world.raycast(0, 0, 1, 0, 200);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(2);
    expect(hit!.distance).toBeCloseTo(15, 6); // 20 - half-width 5
  });

  test('misses return null', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 0, 100);
    expect(world.raycast(0, 0, 1, 0, 200)).toBeNull();
  });

  test('respects maxDist', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 100, 0);
    expect(world.raycast(0, 0, 1, 0, 50)).toBeNull();
    expect(world.raycast(0, 0, 1, 0, 200)).not.toBeNull();
  });

  test('reports a hit point and a unit normal', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);
    const hit = world.raycast(0, 0, 1, 0, 100)!;
    expect(hit.point.x).toBeCloseTo(15, 6);
    expect(hit.point.y).toBeCloseTo(0, 6);
    expect(Math.hypot(hit.normal.x, hit.normal.y)).toBeCloseTo(1, 6);
    expect(hit.normal.x).toBeCloseTo(-1, 6); // facing back down the ray
  });

  test('a ray running exactly along a box edge hits it', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 20); // x 15..25, y 15..25
    const hit = world.raycast(15, 0, 0, 1, 100);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(15);
    expect(hit!.point.x).toBe(15);
    expect(hit!.point.y).toBe(15);
    expect(hit!.normal.x).toBe(0);
    expect(hit!.normal.y).toBe(-1);
  });

  test('hits circles as well as boxes', () => {
    const world = new CollisionWorld();
    world.add(1, CircleShape(5), 30, 0);
    const hit = world.raycast(0, 0, 1, 0, 100)!;
    expect(hit.entity).toBe(1);
    expect(hit.distance).toBeCloseTo(25, 6);
  });

  test('finds colliders after they move', () => {
    // The broadphase is only useful if the ray sees current positions.
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);
    expect(world.raycast(0, 0, 1, 0, 100)).not.toBeNull();
    world.setPosition(1, 0, 500);
    expect(world.raycast(0, 0, 1, 0, 100)).toBeNull();
    expect(world.raycast(0, 0, 0, 1, 1000)).not.toBeNull();
  });

  test('a trigger collider is hit like any other', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0, true);
    const hit = world.raycast(0, 0, 1, 0, 100);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(15);
  });
});

describe('CollisionWorld.raycast — every direction', () => {
  // Each target is three or more 64-unit cells from the origin, so the ray's
  // bounding box has to reach back from its origin to find it.
  test('hits along -x', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), -200, 0); // x -205..-195
    const hit = world.raycast(0, 0, -1, 0, 300);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(195);
    expect(hit!.point.x).toBe(-195);
    expect(hit!.point.y).toBe(0);
    expect(hit!.normal.x).toBe(1);
    expect(hit!.normal.y).toBe(0);
  });

  test('hits along -y', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 0, -200); // y -205..-195
    const hit = world.raycast(0, 0, 0, -1, 300);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(195);
    expect(hit!.point.x).toBe(0);
    expect(hit!.point.y).toBe(-195);
    expect(hit!.normal.x).toBe(0);
    expect(hit!.normal.y).toBe(1);
  });

  // A 3-4-5 direction from the origin travels 250 to (±150, ±200). The box is
  // 120 wide and 60 tall, its near horizontal face at |y| = 200 and its near
  // vertical face at |x| = 90: the ray crosses x at 150 and y at 250, so it
  // comes in through the horizontal face.
  // [label, dx, dy, box x, box y, px, py, ny]
  const diagonals: [string, number, number, number, number, number, number, number][] = [
    ['+x +y', 0.6, 0.8, 150, 230, 150, 200, -1],
    ['-x +y', -0.6, 0.8, -150, 230, -150, 200, -1],
    ['+x -y', 0.6, -0.8, 150, -230, 150, -200, 1],
    ['-x -y', -0.6, -0.8, -150, -230, -150, -200, 1],
  ];

  for (const [label, dx, dy, bx, by, px, py, ny] of diagonals) {
    test(`hits along the ${label} diagonal`, () => {
      const world = new CollisionWorld();
      world.add(1, AABB(120, 60), bx, by);
      const hit = world.raycast(0, 0, dx, dy, 400);
      expect(hit).not.toBeNull();
      expect(hit!.entity).toBe(1);
      expect(hit!.distance).toBeCloseTo(250, 9);
      expect(hit!.point.x).toBeCloseTo(px, 9);
      expect(hit!.point.y).toBeCloseTo(py, 9);
      expect(hit!.normal.x).toBe(0);
      expect(hit!.normal.y).toBe(ny);
    });
  }
});

describe('CollisionWorld.raycast — layer mask', () => {
  test('a mask selects which layers the ray can hit', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0, false, 0b001);
    world.add(2, AABB(10, 10), 40, 0, false, 0b010);

    // Layer 1 only — the nearer collider.
    expect(world.raycast(0, 0, 1, 0, 200, 0b001)!.entity).toBe(1);
    // Layer 2 only — skips the nearer one entirely.
    expect(world.raycast(0, 0, 1, 0, 200, 0b010)!.entity).toBe(2);
    // Both.
    expect(world.raycast(0, 0, 1, 0, 200, 0b011)!.entity).toBe(1);
    // Neither.
    expect(world.raycast(0, 0, 1, 0, 200, 0b100)).toBeNull();
  });

  test('the mask defaults to every layer', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0, false, 0b1000);
    expect(world.raycast(0, 0, 1, 0, 200)).not.toBeNull();
  });
});

describe('CollisionWorld.raycast — unbounded maxDist (F036)', () => {
  // `maxDist = Number.POSITIVE_INFINITY` is the natural "unbounded ray" call —
  // it hangs the JS thread forever pre-fix, so it cannot be called directly.
  // Patch the broadphase's private cell map with an iteration-counter budget:
  // pre-fix this throws fast (proving the walk never bounds itself); post-fix
  // the input guard returns before the broadphase is ever touched (0 calls).
  //
  // A diagonal ray (dx=1, dy=1) is used rather than the finding's literal
  // axis-aligned example (dx=1, dy=0). Measured directly against pre-fix
  // source: an axis-aligned ray with maxDist=Infinity makes the *other* axis's
  // bound `0 * Infinity = NaN`, which collapses that axis's cell range to zero
  // width — but the ray's own axis is still a real (non-NaN) Infinity, so that
  // loop still spins forever with an empty inner body. No call inside that
  // empty body ever runs, so no counter can observe it short of a wall-clock
  // kill — confirmed by running it under an external 10s timeout, which had to
  // terminate the process. The diagonal ray makes *both* axes a real Infinity,
  // so the walk is unbounded on an axis whose loop body does run, which the
  // counter below catches safely. The fix (an unconditional `Number.isFinite`
  // guard before dx/dy are ever used) covers the axis-aligned case identically
  // — it never reaches either loop — so this test still exercises the fix.
  test('an infinite maxDist returns null instead of hanging the broadphase walk', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);

    const { result, calls } = withCellLookupBudget(cellMapOf(world), () =>
      world.raycast(0, 0, 1, 1, Number.POSITIVE_INFINITY),
    );

    expect(calls).toBe(0); // the guard rejects before the broadphase runs at all
    expect(result).toBeNull();
  });

  test('a NaN maxDist also returns null rather than reaching the broadphase', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);

    const { result, calls } = withCellLookupBudget(cellMapOf(world), () =>
      world.raycast(0, 0, 1, 0, Number.NaN),
    );

    expect(calls).toBe(0);
    expect(result).toBeNull();
  });

  test("the finding's own literal repro — an axis-aligned ray, dx=1, dy=0 — returns null, not a hang", () => {
    // Provably hang-free post-fix: the guard returns before dx/dy are read at
    // all, so the axis-aligned "NaN inner range, infinite outer range" case
    // documented above (the one that could not be safely instrumented) is not
    // reachable. A plain assertion is enough here; no budget needed.
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);

    expect(world.raycast(0, 0, 1, 0, Number.POSITIVE_INFINITY)).toBeNull();
  });

  test("a large-but-finite maxDist (Number.isFinite alone is not enough) still finds the correct hit, bounded by the collision grid's clamp", () => {
    // Number.isFinite(1e20) is true, so raycast's own guard does not fire —
    // this pins the *other* half of the fix: collision-grid.ts clamps the
    // derived cell range to its packed-key extent (±32768 cells), so the walk
    // here is bounded even though maxDist is not. Without that clamp,
    // `cellMax(0, 1e20)` alone would ask for on the order of 1.5e18 cell
    // lookups on this axis.
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);

    const { result, calls } = withCellLookupBudget(cellMapOf(world), () =>
      world.raycast(0, 0, 1, 0, 1e20),
    );

    expect(calls).toBeLessThan(CELL_LOOKUP_BUDGET);
    expect(result).not.toBeNull();
    expect(result!.entity).toBe(1);
    expect(result!.distance).toBeCloseTo(15, 6); // 20 - half-width 5
  });
});

describe('CollisionWorld.raycast: a long ray over a sparse world', () => {
  test('a long diagonal ray costs the cells in use, not every cell under its bounding box', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 60, 80);
    world.add(2, AABB(10, 10), 6000, 8000);
    world.add(3, AABB(10, 10), -60, -80);
    const cells = cellMapOf(world);

    // The bounding box of this ray covers 9377 x 12502 cells.
    const { result, calls } = withCellLookupBudget(cells, () => world.raycast(0, 0, 0.6, 0.8, 1e6));

    expect(calls).toBeLessThanOrEqual(cells.size);
    expect(result).not.toBeNull();
    expect(result!.entity).toBe(1);
    expect(result!.distance).toBeCloseTo(93.75, 6);
  });

  test('long rays in every diagonal direction agree with the standalone raycast over the same colliders', () => {
    const next = rng(0xd1a60);
    const world = new CollisionWorld();
    const targets: RaycastTarget[] = [];
    for (let entity = 1; entity <= 60; entity++) {
      const shape =
        next() < 0.5 ? AABB(20 + next() * 200, 20 + next() * 200) : CircleShape(10 + next() * 90);
      const x = (next() - 0.5) * 20000;
      const y = (next() - 0.5) * 20000;
      world.add(entity, shape, x, y);
      targets.push({ entity, shape, x, y });
    }

    let hits = 0;
    for (let i = 0; i < 400; i++) {
      const ox = (next() - 0.5) * 20000;
      const oy = (next() - 0.5) * 20000;
      const angle = next() * Math.PI * 2;
      const dx = Math.cos(angle);
      const dy = Math.sin(angle);
      const expected = raycast(ox, oy, dx, dy, 5e5, targets);
      const actual = world.raycast(ox, oy, dx, dy, 5e5);
      if (expected === null) {
        expect(actual).toBeNull();
        continue;
      }
      hits++;
      expect(actual).not.toBeNull();
      expect(actual!.entity).toBe(expected.entity);
      expect(actual!.distance).toBe(expected.distance);
    }
    expect(hits).toBeGreaterThan(20);
  });
});

describe('CollisionWorld.raycast — allocation contract', () => {
  test('the hit record is reused between calls', () => {
    // Documented explicitly because it is a footgun if unnoticed: holding the
    // record across two casts gives you the second result in the first variable.
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);
    world.add(2, AABB(10, 10), 60, 0);

    const first = world.raycast(0, 0, 1, 0, 200);
    const second = world.raycast(0, 0, 1, 0, 30);
    expect(second).toBe(first);
  });

  test('a null result does not disturb the previous record', () => {
    const world = new CollisionWorld();
    world.add(1, AABB(10, 10), 20, 0);
    const hit = world.raycast(0, 0, 1, 0, 200)!;
    const entity = hit.entity;
    const distance = hit.distance;

    expect(world.raycast(0, 0, 0, -1, 5)).toBeNull();
    expect(hit.entity).toBe(entity);
    expect(hit.distance).toBe(distance);
  });

  test('repeated casts do not grow the candidate buffer without bound', () => {
    const world = new CollisionWorld();
    for (let i = 0; i < 20; i++) world.add(i, AABB(4, 4), i * 10, 0);
    const candidates = (world as unknown as { raycastCandidates: unknown[] }).raycastCandidates;

    expect(world.raycast(-50, 0, 1, 0, 500)).not.toBeNull();
    const afterFirst = candidates.length;
    expect(afterFirst).toBeGreaterThan(0);

    for (let i = 0; i < 200; i++) {
      const hit = world.raycast(-50, 0, 1, 0, 500);
      expect(hit).not.toBeNull();
    }
    expect(candidates.length).toBe(afterFirst);
    // Nearest collider is entity 0 at x = 0.
    expect(world.raycast(-50, 0, 1, 0, 500)!.entity).toBe(0);
  });
});
