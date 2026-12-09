import { type Body, createBody } from '../src/body.js';
import type { SleepOptions } from '../src/pool.js';
import { addBody, createWorld, step, type World } from '../src/world.js';

export const DT = 1 / 120;

/** Adds the static floor: top face at y = 90, so a half-5 box rests centred near y = 85. */
export function addFloor(world: World): Body {
  return addBody(
    world,
    createBody({ position: { x: 0, y: 100 }, half: { x: 500, y: 10 }, static: true }),
  );
}

/** A world with gravity 1800 down and the static floor as body 0. Sleeping is off unless given. */
export function floorWorld(sleep?: SleepOptions): World {
  const world = createWorld({ gravity: { x: 0, y: 1800 }, sleep });
  addFloor(world);
  return world;
}

export function box(x: number, y: number): Body {
  return createBody({ position: { x, y }, half: { x: 5, y: 5 } });
}

/** Adds three boxes resting on the floor and on each other, bottom first. */
export function addStack(world: World): Body[] {
  const stack = [];
  for (let i = 0; i < 3; i++) stack.push(addBody(world, box(0, 85 - i * 11)));
  return stack;
}

/** Floor + a resting stack of three boxes. */
export function stackWorld(sleep?: SleepOptions): { world: World; stack: Body[] } {
  const world = floorWorld(sleep);
  return { world, stack: addStack(world) };
}

/** The box that lands on the stack, off-centre so the impact spins it. */
export function addDroppedBox(world: World): Body {
  return addBody(world, box(3, -40));
}

export function settle(world: World, steps: number, dt = DT): void {
  for (let i = 0; i < steps; i++) step(world, dt);
}

/** Packs position, angle and both velocities of every body, every step. */
export function recordStates(world: World, steps: number, dt = DT): Float64Array {
  const n = world.bodies.length;
  const out = new Float64Array(steps * n * 6);
  for (let s = 0; s < steps; s++) {
    step(world, dt);
    for (let i = 0; i < n; i++) {
      const b = world.bodies[i]!;
      const o = (s * n + i) * 6;
      out[o] = b.position.x;
      out[o + 1] = b.position.y;
      out[o + 2] = b.angle;
      out[o + 3] = b.velocity.x;
      out[o + 4] = b.velocity.y;
      out[o + 5] = b.angularVelocity;
    }
  }
  return out;
}
