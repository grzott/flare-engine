import {
  addBody,
  type Body,
  createBody,
  createWorld,
  isStatic,
  step,
  type World,
} from '@flare-engine/dynamics';
import { createBenchSession } from '@flare-engine/testing';
import { type BenchOverrides, type BenchStats, runBench } from './harness.js';
import {
  DYNAMICS_CELL,
  DYNAMICS_HALF_MAX,
  DYNAMICS_HALF_MIN,
  DYNAMICS_SCENARIOS,
  DYNAMICS_SETTLE_STEPS,
  DYNAMICS_SPAWN_JITTER,
  DYNAMICS_SPAWN_ROWS,
} from './scenarios/dynamics.js';

export type DynamicsState = {
  world: World;
  /** Inner width of the trough; the walls stand at x = 0 and x = width. */
  width: number;
  /** Height of the spawn grid; the floor's top face is at y = height. */
  height: number;
};

const DT = 1 / 60;
const WALL_HALF = 20;

/**
 * Drops `boxes` boxes into a walled trough and steps the world until they have
 * piled up. Each box has its own half-extents, angle and offset inside its
 * spawn cell, so the pile is irregular.
 *
 * The world has no `sleep` option, so no box is ever skipped: every measured
 * step integrates every box, tests every pair and solves every contact of the
 * pile. Without sleeping the solver never brings a pile fully to rest, so its
 * boxes keep creeping by a fraction of a pixel per step. The pile's depth and
 * its count of touching pairs hold all the same, which the smoke suite checks.
 */
export function buildDynamicsWorld(boxes: number): DynamicsState {
  const session = createBenchSession({ seed: 0xd1a5 });
  try {
    const world = createWorld();
    const cols = Math.ceil(boxes / DYNAMICS_SPAWN_ROWS);
    const width = cols * DYNAMICS_CELL;
    const height = DYNAMICS_SPAWN_ROWS * DYNAMICS_CELL;

    addBody(
      world,
      createBody({
        position: { x: width / 2, y: height + WALL_HALF },
        half: { x: width / 2 + 2 * WALL_HALF, y: WALL_HALF },
        static: true,
      }),
    );
    // Twice the spawn height, so no box tips over a wall while the pile settles.
    for (const x of [-WALL_HALF, width + WALL_HALF]) {
      addBody(
        world,
        createBody({
          position: { x, y: 0 },
          half: { x: WALL_HALF, y: height },
          static: true,
        }),
      );
    }

    for (let i = 0; i < boxes; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      addBody(
        world,
        createBody({
          position: {
            x:
              (col + 0.5) * DYNAMICS_CELL +
              session.rng.float(-DYNAMICS_SPAWN_JITTER, DYNAMICS_SPAWN_JITTER),
            y:
              (row + 0.5) * DYNAMICS_CELL +
              session.rng.float(-DYNAMICS_SPAWN_JITTER, DYNAMICS_SPAWN_JITTER),
          },
          half: {
            x: session.rng.float(DYNAMICS_HALF_MIN, DYNAMICS_HALF_MAX),
            y: session.rng.float(DYNAMICS_HALF_MIN, DYNAMICS_HALF_MAX),
          },
          angle: session.rng.float(0, Math.PI),
        }),
      );
    }

    for (let i = 0; i < DYNAMICS_SETTLE_STEPS; i++) step(world, DT);
    return { world, width, height };
  } finally {
    session.end();
  }
}

export function dynamicsStep(state: DynamicsState): void {
  step(state.world, DT);
}

/**
 * Machine-checked stationarity: boxes whose centre is outside the trough or
 * above the lower half of the spawn grid, where a settled pile never reaches.
 */
export function dynamicsOutOfPileCount(state: DynamicsState): number {
  let escaped = 0;
  for (const body of state.world.bodies) {
    if (isStatic(body)) continue;
    const { x, y } = body.position;
    if (x < 0 || x > state.width || y < state.height / 2 || y > state.height) escaped++;
  }
  return escaped;
}

/**
 * Pairs of bodies, at least one of them a box, whose bounding circles overlap.
 * A proxy for the pairs that reach the narrowphase, which the world does not
 * expose; a pile that thinned out or compacted while measured would move it.
 */
export function dynamicsNearPairCount(state: DynamicsState): number {
  const { bodies } = state.world;
  let pairs = 0;
  for (let i = 0; i < bodies.length; i++) {
    const a = bodies[i] as Body;
    if (isStatic(a)) continue;
    const ra = Math.hypot(a.half.x, a.half.y);
    for (let j = i + 1; j < bodies.length; j++) {
      const b = bodies[j] as Body;
      if (isStatic(b)) continue;
      const reach = ra + Math.hypot(b.half.x, b.half.y);
      const dx = b.position.x - a.position.x;
      const dy = b.position.y - a.position.y;
      if (dx * dx + dy * dy < reach * reach) pairs++;
    }
  }
  return pairs;
}

export function dynamicsBenches(overrides?: BenchOverrides): BenchStats[] {
  return DYNAMICS_SCENARIOS.map(({ name, n, innerIters }) =>
    runBench(
      {
        name,
        setup: () => buildDynamicsWorld(n),
        run: dynamicsStep,
        innerIters,
      },
      overrides,
    ),
  );
}
