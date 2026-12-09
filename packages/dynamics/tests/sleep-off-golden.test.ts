import { describe, expect, it } from 'bun:test';
import { createWorld } from '../src/world.js';
import { addDroppedBox, addFloor, addStack, recordStates } from './support.js';

const DT = 1 / 60;
const STEPS = 600;

/** Golden captured on the unmodified sleep-off solver before sleeping was
 *  added. The default `createWorld()` has sleeping off, so this scenario
 *  must stay bit-identical for every consumer that never opts in. */
const GOLDEN_FNV1A64 = 'b0e5e12b1d9569a6';

/** FNV-1a, 64-bit, over the raw bytes; dependency-free and byte-exact. */
function fnv1a64Hex(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i]!);
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, '0');
}

/** Static floor, a resting stack of three boxes, and one box dropped onto the
 *  stack from above, off-centre so the impact spins it. */
function scenario() {
  const world = createWorld();
  addFloor(world);
  addStack(world);
  addDroppedBox(world);
  return world;
}

describe('sleep-off golden', () => {
  it('keeps every step of the default (no sleep) path bit-identical', () => {
    const world = scenario();
    const state = recordStates(world, STEPS, DT);

    // Readable end state, checked before the hash so a divergence names a
    // body and a quantity. Observed on the run the golden hash was taken
    // from: the dropped box tumbled off the stack to the right, came to lie
    // on the floor (centre near y = 85) and ended half a turn round.
    const dropped = world.bodies[4]!;
    expect(dropped.position.x).toBeCloseTo(30.074535465, 8);
    expect(dropped.position.y).toBeCloseTo(85.048194934, 8);
    expect(dropped.angle).toBeCloseTo(3.13256289, 8);
    // The bottom of the stack was pushed about 3 px sideways and still rests on the floor.
    const bottom = world.bodies[1]!;
    expect(bottom.position.x).toBeCloseTo(3.084210489, 8);
    expect(bottom.position.y).toBeCloseTo(85.04555644, 8);

    const hash = fnv1a64Hex(new Uint8Array(state.buffer, state.byteOffset, state.byteLength));
    expect(hash).toBe(GOLDEN_FNV1A64);
  });
});
