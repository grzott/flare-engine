import { describe, expect, it } from 'bun:test';
import { createBody } from '../src/body.js';
import { addBody, createWorld, step } from '../src/world.js';
import { addFloor, box, DT, floorWorld, settle } from './support.js';

describe('step', () => {
  it('is inert for a non-positive dt', () => {
    const world = floorWorld();
    const b = addBody(world, box(0, 0));
    step(world, 0);
    step(world, -1);
    expect(b.position.y).toBe(0);
    expect(b.velocity.y).toBe(0);
  });

  it('accelerates a free body under gravity', () => {
    const world = createWorld({ gravity: { x: 0, y: 1800 } });
    const b = addBody(world, box(0, 0));
    step(world, DT);
    expect(b.velocity.y).toBeCloseTo(1800 * DT, 12);
    expect(b.position.y).toBeCloseTo(1800 * DT * DT, 12);
  });

  it('never moves a static body', () => {
    const world = floorWorld();
    const floor = world.bodies[0]!;
    addBody(world, box(0, 0));
    settle(world, 600);
    expect(floor.position.y).toBe(100);
    expect(floor.angle).toBe(0);
  });

  it('stops a falling box on the floor and holds it there', () => {
    const world = floorWorld();
    const b = addBody(world, box(0, 0));
    settle(world, 600);
    const settled = b.position.y;

    // Floor top is y=90; a half-height-5 box rests centered near y=85.
    expect(settled).toBeLessThan(96);
    expect(settled).toBeGreaterThan(78);

    // It has STOPPED, not merely passed through: 600 further steps move it less
    // than a tenth of a unit. This is what catches a solver that lets a box sink
    // or creep along the floor.
    settle(world, 600);
    expect(Math.abs(b.position.y - settled)).toBeLessThan(0.1);

    // The residual contact jitter is BOUNDED, not decaying to zero. A sequential-
    // impulse solver with Baumgarte bias and no sleeping sustains a small limit
    // cycle at the penetration-slop equilibrium. This asserts it does not grow —
    // energy injection would blow past this bound. See the note in world.ts.
    expect(Math.abs(b.velocity.y)).toBeLessThan(5);
  });

  it('does not let a stack sink through the floor', () => {
    const world = floorWorld();
    const boxes = [];
    for (let i = 0; i < 5; i++) {
      boxes.push(addBody(world, box(0, -i * 12)));
    }
    settle(world, 1200);
    for (const b of boxes) expect(b.position.y).toBeLessThan(96);
  });

  it('does not gain energy over a long run', () => {
    const world = floorWorld();
    const b = addBody(
      world,
      createBody({
        position: { x: 0, y: 0 },
        half: { x: 5, y: 5 },
        velocity: { x: 40, y: 0 },
        angularVelocity: 3,
      }),
    );
    // density 1 on a 10 x 10 box: m = 100, I = m * (10² + 10²) / 12.
    const mass = 100;
    const inertia = (100 * 200) / 12;
    const kinetic = (): number =>
      0.5 * mass * (b.velocity.x * b.velocity.x + b.velocity.y * b.velocity.y) +
      0.5 * inertia * b.angularVelocity * b.angularVelocity;
    // y grows downward, so height above the floor top (y = 90) is 90 - y.
    const total = (): number => kinetic() + mass * 1800 * (90 - b.position.y);

    // 80 000 linear + 7 500 angular + 16 200 000 potential.
    const initial = total();
    expect(initial).toBeCloseTo(16_287_500, 6);

    let highest = Number.NEGATIVE_INFINITY;
    let restingKineticPeak = 0;
    for (let s = 1; s <= 2460; s++) {
      step(world, DT);
      highest = Math.max(highest, total());
      // Measured: on the floor from step 37, kinetic energy under 0.01 by step 120.
      if (s > 600) restingKineticPeak = Math.max(restingKineticPeak, kinetic());
    }

    // Semi-implicit Euler loses 0.5 * m * (g * DT)² = 11 250 per free-fall
    // step, so the highest sample is the first one and nothing later tops it.
    expect(highest).toBeLessThan(initial);
    expect(highest).toBeCloseTo(initial - 11_250, 6);

    // At rest the solver's limit cycle (see the note in world.ts) keeps
    // re-exciting the box; measured peak 5 409. The bound is what the box
    // would carry at about 14 px/s, against 14.7 million just before impact.
    expect(restingKineticPeak).toBeLessThan(10_000);
  });

  it('steps a structurally copied world without crashing', () => {
    const world = createWorld({ gravity: { x: 0, y: 1800 } });
    addBody(world, box(0, 0));
    const copy = { ...world };
    expect(() => step(copy, 1 / 60)).not.toThrow();
  });

  it('is deterministic for identical inputs', () => {
    const run = () => {
      const world = floorWorld();
      const bodies = [];
      for (let i = 0; i < 8; i++) {
        bodies.push(
          addBody(
            world,
            createBody({
              position: { x: i * 3 - 12, y: -i * 11 },
              half: { x: 5, y: 5 },
              angle: i * 0.37,
              angularVelocity: i * 0.11,
            }),
          ),
        );
      }
      settle(world, 900);
      return bodies.flatMap((b) => [b.position.x, b.position.y, b.angle]);
    };
    expect(run()).toEqual(run());
  });
});

describe('restitution', () => {
  /** Drops a half-5 box from y = 0 onto the floor (top at y = 90) and returns
   *  its fastest upward velocity (most negative `velocity.y`) within a second. */
  function reboundVelocity(boxRestitution: number, floorRestitution: number): number {
    const world = createWorld({ gravity: { x: 0, y: 1800 } });
    addBody(
      world,
      createBody({
        position: { x: 0, y: 100 },
        half: { x: 500, y: 10 },
        static: true,
        restitution: floorRestitution,
      }),
    );
    const b = addBody(
      world,
      createBody({ position: { x: 0, y: 0 }, half: { x: 5, y: 5 }, restitution: boxRestitution }),
    );
    let rebound = 0;
    for (let i = 0; i < 120; i++) {
      step(world, DT);
      rebound = Math.min(rebound, b.velocity.y);
    }
    return rebound;
  }

  // The box falls 85 px, so it lands at sqrt(2 * 1800 * 85) = 553 px/s (555
  // on the 15 px/s step grid). Baumgarte alone pushes back at most
  // (0.2 / DT) * (555 * DT - 0.5) = 99 px/s, with no restitution at all.

  it('bounces a 0.8 box off a 0.8 floor at about 0.8 of the impact speed', () => {
    const rebound = reboundVelocity(0.8, 0.8);
    expect(rebound).toBeLessThan(-430);
    expect(rebound).toBeGreaterThan(-555);
  });

  it('does not bounce when either body of the pair has restitution 0', () => {
    expect(reboundVelocity(0, 0.8)).toBeGreaterThan(-100);
    expect(reboundVelocity(0.8, 0)).toBeGreaterThan(-100);
    expect(reboundVelocity(0, 0)).toBeGreaterThan(-100);
  });
});

describe('friction', () => {
  /** Starts a wide box resting on the floor with `vx` and steps 2 s. */
  function slide(boxFriction: number, floorFriction: number, vx: number) {
    const world = createWorld({ gravity: { x: 0, y: 1800 } });
    addBody(
      world,
      createBody({
        position: { x: 0, y: 100 },
        half: { x: 500, y: 10 },
        static: true,
        friction: floorFriction,
      }),
    );
    const b = addBody(
      world,
      createBody({
        position: { x: 0, y: 85 },
        half: { x: 20, y: 5 },
        velocity: { x: vx, y: 0 },
        friction: boxFriction,
      }),
    );
    settle(world, 240);
    return b;
  }

  it('lets a friction 0 box keep its speed, even on a friction 1 floor', () => {
    const b = slide(0, 1, 40);
    expect(b.velocity.x).toBeCloseTo(40, 1);
    // 40 px/s for 2 s.
    expect(b.position.x).toBeCloseTo(80, 1);
  });

  it('stops a friction 1 box on a friction 1 floor', () => {
    const b = slide(1, 1, 40);
    expect(Math.abs(b.velocity.x)).toBeLessThan(0.01);
    // Coulomb stopping distance v² / (2 * mu * g) = 1600 / 3600 = 0.44 px.
    expect(b.position.x).toBeGreaterThan(0);
    expect(b.position.x).toBeLessThan(1);
  });

  it('mixes the pair as the geometric mean: 0.25 against 1 brakes like 0.5', () => {
    // v² / (2 * mu * g) at 300 px/s: 50 px for mu = 0.5 (less up to
    // v * DT / 2 = 1.25 px of step error). The other mixing rules land far
    // outside the band: 40 for the arithmetic mean, 100 for min, 25 for max.
    for (const b of [slide(0.25, 1, 300), slide(1, 0.25, 300), slide(0.5, 0.5, 300)]) {
      expect(Math.abs(b.velocity.x)).toBeLessThan(0.01);
      expect(b.position.x).toBeGreaterThan(47.5);
      expect(b.position.x).toBeLessThan(50.5);
    }
  });
});

describe('iterations', () => {
  it('defaults to 10 and takes the option', () => {
    expect(createWorld().iterations).toBe(10);
    expect(createWorld({ iterations: 4 }).iterations).toBe(4);
  });

  it('solves no contacts with 0 iterations: a box falls through the floor', () => {
    const world = createWorld({ gravity: { x: 0, y: 1800 }, iterations: 0 });
    addFloor(world);
    const b = addBody(world, box(0, 0));
    settle(world, 240);
    // Free fall on the step grid: v = 1800 * DT * n, y = 1800 * DT² * n(n+1)/2.
    expect(b.velocity.y).toBeCloseTo(3600, 6);
    expect(b.position.y).toBeCloseTo(3615, 6);
  });

  it('holds a stack more stiffly with more iterations', () => {
    /** Settled y of the top box of five stacked face to face (ideal: 45). */
    const topOfStack = (iterations: number): number => {
      const world = createWorld({ gravity: { x: 0, y: 1800 }, iterations });
      let top = addFloor(world);
      for (let i = 0; i < 5; i++) top = addBody(world, box(0, 85 - i * 10));
      settle(world, 600);
      return top.position.y;
    };
    const sag1 = topOfStack(1) - 45;
    const sag10 = topOfStack(10) - 45;
    const sag40 = topOfStack(40) - 45;
    expect(sag1).toBeGreaterThan(sag10);
    expect(sag10).toBeGreaterThan(sag40);
    // Five contacts at the 0.5 px penetration slop allow 2.5 px; the bound
    // leaves room for the resting jitter.
    expect(sag40).toBeGreaterThan(0);
    expect(sag40).toBeLessThan(3);
  });
});
