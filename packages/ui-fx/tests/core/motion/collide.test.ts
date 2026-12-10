import { describe, expect, test } from 'bun:test';
import { fragmentStateLength, initCollisionInto } from '../../../src/core/motion/collide';
import { packPhysicsInto } from '../../../src/core/motion/init';
import {
  COLLIDE,
  DELAY,
  DRAG,
  FRAG_STRIDE,
  GY,
  HX,
  HY,
  PHYS_LEN,
  REVERSE_MODE,
  SIM,
  SIM_HEADER,
  SIM_STEPS,
  SIM_STRIDE,
  SIM_VX,
  SIM_VY,
  SIM_Y,
  TOTAL,
} from '../../../src/core/motion/layout';
import { fragmentPoseInto } from '../../../src/core/motion/pose';
import { type PhysicsSpec, type ShatterPreset, shatter } from '../../../src/core/presets';
import { buildFragments, newPose, physOf, stateOf } from '../../support/motion';

const W = 320;
const H = 200;
const DT = 1 / 120;

interface Built {
  state: Float32Array;
  phys: Float32Array;
  count: number;
}

const built = (p: ShatterPreset): Built => buildFragments(p, { w: W, h: H });

// gx gy drag adrag depth op0 op1 sc0 sc1 fadeStart reverse omega0 zeta total
const PHYS = [0, 1800, 0, 0, 0, 1, 1, 1, 1, 1, 0, 2 * Math.PI, 1, 3];

/** One piece dropped from (`hx`, `hy`) with the launch velocity (`vx`, `vy`), living 3 seconds. */
const dropped = (
  collide: Exclude<PhysicsSpec['collide'], 'none'>,
  hx: number,
  hy: number,
  vx: number,
  vy: number,
  omega = 0,
): Built => {
  const state = new Float32Array(fragmentStateLength(1, collide));
  // hx hy vx vy a0 omega delay life mass vz src cx
  state.set([hx, hy, vx, vy, 0, omega, 0, 3, 1, 0, 0, 0]);
  const phys = physOf(PHYS);
  initCollisionInto(collide, 1, W, H, state, phys);
  return { state, phys, count: 1 };
};

describe('fragmentStateLength', () => {
  test('without collision a piece is its launch row alone', () => {
    expect(fragmentStateLength(40, 'none')).toBe(40 * FRAG_STRIDE);
  });

  test('with collision the walls and a simulation row per piece follow the launch rows', () => {
    const length = 40 * FRAG_STRIDE + SIM_HEADER + 40 * SIM_STRIDE;
    expect(fragmentStateLength(40, 'floor')).toBe(length);
    expect(fragmentStateLength(40, 'bounds')).toBe(length);
  });
});

describe('initCollisionInto', () => {
  test('packPhysicsInto alone leaves the closed form on, whatever the preset asks for', () => {
    const p = shatter({ physics: { collide: 'floor' } });
    expect(packPhysicsInto(p, new Float32Array(PHYS_LEN))[COLLIDE]).toBe(0);
  });

  test('marks the physics block and puts the floor at the bottom edge of the element', () => {
    const { state, phys, count } = built(shatter({ physics: { collide: 'floor' } }));
    expect(phys[COLLIDE]).toBe(1);
    expect(phys[SIM]).toBe(count * FRAG_STRIDE);
    const walls = Array.from(state.subarray(phys[SIM]!, phys[SIM]! + SIM_HEADER));
    expect(walls).toEqual([-Infinity, -Infinity, Infinity, H]);
  });

  test("'bounds' walls are the box of the element", () => {
    const { state, phys } = built(shatter({ physics: { collide: 'bounds' } }));
    expect(phys[COLLIDE]).toBe(2);
    const walls = Array.from(state.subarray(phys[SIM]!, phys[SIM]! + SIM_HEADER));
    expect(walls).toEqual([0, 0, W, H]);
  });

  test('throws when the state buffer has no room for the simulation', () => {
    const phys = new Float32Array(PHYS_LEN);
    const short = new Float32Array(fragmentStateLength(4, 'floor') - 1);
    expect(() => initCollisionInto('floor', 4, W, H, short, phys)).toThrow(RangeError);
    expect(() => initCollisionInto('floor', 4, W, H, new Float32Array(999), phys)).not.toThrow();
  });

  test('throws when the physics block is shorter than PHYS_LEN', () => {
    const state = new Float32Array(fragmentStateLength(4, 'floor'));
    const short = new Float32Array(PHYS_LEN - 1);
    expect(() => initCollisionInto('floor', 4, W, H, state, short)).toThrow(RangeError);
    expect(() => initCollisionInto('floor', 4, W, H, state, short)).toThrow(
      'initCollisionInto: phys needs 16 numbers, got 15',
    );
  });
});

describe("collide: 'none'", () => {
  test('a shatter has no collision block, and posing it steps nothing', () => {
    const { state, phys, count } = built(shatter());
    expect(phys[COLLIDE]).toBe(0);
    expect(state).toHaveLength(count * FRAG_STRIDE);
    // A stepped run keeps each piece's last step in the state buffer; the closed form writes
    // nothing there.
    const launched = Float32Array.from(state);
    const out = newPose();
    for (const t of [0, 0.1, 0.33, 0.7, 1.2]) {
      for (let i = 0; i < count; i++) fragmentPoseInto(state, i, t, phys, out);
    }
    expect(state).toEqual(launched);
  });

  test('a piece follows the closed form, through where the floor would be', () => {
    // The piece of `dropped`, with no collision turned on.
    // hx hy vx vy a0 omega delay life mass vz src cx
    const state = stateOf([100, 50, 120, 0, 0, 0, 0, 3, 1, 0, 0, 0]);
    const out = fragmentPoseInto(state, 0, 0.5, physOf(PHYS), newPose());
    // x: 100 + 120 × 0.5. y: 50 + 1800 × 0.25 / 2, which is 75 px below the bottom edge.
    expect(out.x).toBe(160);
    expect(out.y).toBe(275);
  });
});

describe("collide: 'floor'", () => {
  test('no piece of a shatter goes below the floor', () => {
    // The default lifetime ends before most pieces land.
    const { state, phys, count } = built(
      shatter({ physics: { collide: 'floor' }, life: { lifetime: 3 } }),
    );
    const total = phys[TOTAL]!;
    const out = newPose();
    let landed = 0;
    for (let i = 0; i < count; i++) {
      let lowest = -Infinity;
      for (let t = 0; t <= total; t += 1 / 97) {
        fragmentPoseInto(state, i, t, phys, out);
        lowest = Math.max(lowest, out.y);
      }
      expect(lowest).toBeLessThanOrEqual(H);
      if (lowest === H) landed++;
    }
    expect(landed).toBeGreaterThan(count / 2);
  });

  test('the same shatter without a floor does go below it', () => {
    const { state, phys, count } = built(shatter({ life: { lifetime: 3 } }));
    const out = newPose();
    let below = 0;
    for (let i = 0; i < count; i++) {
      if (fragmentPoseInto(state, i, phys[TOTAL]!, phys, out).y > H) below++;
    }
    expect(below).toBeGreaterThan(count / 2);
  });

  // The bounce tests drop one piece from 150 px above the floor, moving right at 120 px/s.
  // Gravity 1800 adds 15 px/s on each 1/120 s step, so after n steps the piece has fallen
  // n(n + 1) / 16 px: 147 px after 48 steps and 153.1 px after 49. Step 49 is the first contact,
  // at 735 px/s. It leaves at 735 × 0.35 = 257.25 px/s, which gravity brings back to the floor
  // 34 steps later, and the bounce after that takes 11 steps.
  const CONTACT_STEPS = [49, 83, 94] as const;

  /** The simulation row of the one piece of `drop` as of `steps` whole steps after its release. */
  const rowAfter = (
    drop: Built,
    steps: number,
  ): { y: number; vx: number; vy: number; energy: number } => {
    const sim = drop.phys[SIM]! + SIM_HEADER;
    // Half a step past the boundary, so rounding cannot land a step short.
    fragmentPoseInto(drop.state, 0, (steps + 0.5) * DT, drop.phys, newPose());
    expect(drop.state[sim + SIM_STEPS]).toBe(steps);
    const vx = drop.state[sim + SIM_VX]!;
    const vy = drop.state[sim + SIM_VY]!;
    return { y: drop.state[sim + SIM_Y]!, vx, vy, energy: (vx ** 2 + vy ** 2) / 2 };
  };

  test('kinetic energy decreases on each bounce', () => {
    const drop = dropped('floor', 100, 50, 120, 0);
    const into = CONTACT_STEPS.map((step) => rowAfter(drop, step - 1));
    const out = CONTACT_STEPS.map((step) => rowAfter(drop, step));
    // Each of the three steps is a bounce: falling before it, on the floor and rising after it.
    expect(into.map((row) => row.vy > 0)).toEqual([true, true, true]);
    expect(out.map((row) => row.vy < 0)).toEqual([true, true, true]);
    expect(out.map((row) => row.y)).toEqual([H, H, H]);

    expect(out[0]!.energy).toBeLessThan(into[0]!.energy);
    expect(out[1]!.energy).toBeLessThan(into[1]!.energy);
    expect(out[2]!.energy).toBeLessThan(into[2]!.energy);
    expect(into[1]!.energy).toBeLessThan(into[0]!.energy);
    expect(into[2]!.energy).toBeLessThan(into[1]!.energy);
  });

  test('a piece ends at rest on the floor', () => {
    const { state, phys } = dropped('floor', 100, 50, 120, 0, 4);
    const sim = phys[SIM]! + SIM_HEADER;
    const out = newPose();
    const restX = fragmentPoseInto(state, 0, 2.9, phys, out).x;
    expect(out.y).toBe(H);
    // Between steps as well as on them.
    for (const t of [2.9037, 2.95, 3]) {
      fragmentPoseInto(state, 0, t, phys, out);
      expect(out.y).toBe(H);
      expect(out.x).toBe(restX);
      expect(state[sim + SIM_VX]).toBeCloseTo(0, 9);
      expect(state[sim + SIM_VY]).toBe(0);
    }
  });

  test('a bounce keeps 0.35 of the speed into the floor and 0.8 of the speed along it', () => {
    const drop = dropped('floor', 100, 50, 120, 0);
    const before = rowAfter(drop, CONTACT_STEPS[0] - 1);
    expect(before.vx).toBeCloseTo(120, 3);
    expect(before.vy).toBeCloseTo(720, 3);
    const after = rowAfter(drop, CONTACT_STEPS[0]);
    expect(after.y).toBe(H);
    // The step adds its 15 px/s before the contact: 735 × 0.35 and 120 × 0.8.
    expect(after.vy).toBeCloseTo(-257.25, 3);
    expect(after.vx).toBeCloseTo(96, 3);
  });

  test('before the first contact the steps follow the closed form', () => {
    const p = shatter({ physics: { collide: 'floor' } });
    const stepped = built(p);
    const closed = built(shatter());
    const a = newPose();
    const b = newPose();
    for (let i = 0; i < stepped.count; i++) {
      const t = stepped.state[i * FRAG_STRIDE + DELAY]! + 0.1;
      fragmentPoseInto(closed.state, i, t, closed.phys, b);
      if (b.y > H - 20) continue;
      fragmentPoseInto(stepped.state, i, t, stepped.phys, a);
      // Semi-implicit Euler at 1/120 s is first order: a few pixels after 0.1 s.
      expect(Math.abs(a.x - b.x)).toBeLessThan(4);
      expect(Math.abs(a.y - b.y)).toBeLessThan(4);
      expect(Math.abs(a.rotation - b.rotation)).toBeLessThan(0.05);
      expect(a.alpha).toBe(b.alpha);
      expect(a.scale).toBe(b.scale);
    }
  });

  test('at t = 0 every piece is exactly home', () => {
    const { state, phys, count } = built(shatter({ physics: { collide: 'floor' } }));
    const out = newPose();
    for (let i = 0; i < count; i++) {
      fragmentPoseInto(state, i, 0, phys, out);
      expect(out.x).toBe(state[i * FRAG_STRIDE + HX]!);
      expect(out.y).toBe(state[i * FRAG_STRIDE + HY]!);
      expect(out.rotation).toBe(0);
    }
  });

  test('a pose depends on t alone, not on the times asked for before it', () => {
    const p = shatter({ physics: { collide: 'floor' }, life: { lifetime: 3 } });
    const fresh = built(p);
    const scrubbed = built(p);
    const a = newPose();
    const b = newPose();
    for (let i = 0; i < fresh.count; i++) {
      // Forward in uneven frames, past the time, back before it, then to it.
      for (const t of [0.013, 0.2, 0.2, 0.71, 2.9, 0.05, 1.37]) {
        fragmentPoseInto(scrubbed.state, i, t, scrubbed.phys, a);
      }
      fragmentPoseInto(fresh.state, i, 1.37, fresh.phys, b);
      expect(a).toEqual(b);
    }
  });

  test('the motion is continuous between steps', () => {
    const { state, phys } = dropped('floor', 100, 50, 120, 0, 3);
    const out = newPose();
    let last = { ...fragmentPoseInto(state, 0, 0, phys, out) };
    for (let t = 0.001; t < 2; t += 0.001) {
      fragmentPoseInto(state, 0, t, phys, out);
      // The fastest the piece ever moves is under 800 px/s.
      expect(Math.hypot(out.x - last.x, out.y - last.y)).toBeLessThan(1);
      expect(Math.abs(out.rotation - last.rotation)).toBeLessThan(0.01);
      last = { ...out };
    }
  });

  test('a rewind plays the stepped run backwards and ends at home', () => {
    const p = shatter({ physics: { collide: 'floor' }, life: { lifetime: 3 } });
    const forward = built(p);
    const rewind = built(p);
    rewind.phys[REVERSE_MODE] = 1;
    const total = forward.phys[TOTAL]!;
    const a = newPose();
    const b = newPose();
    for (let i = 0; i < forward.count; i++) {
      for (const t of [0.3, 1.1, 2.5]) {
        fragmentPoseInto(forward.state, i, total - t, forward.phys, a);
        fragmentPoseInto(rewind.state, i, t, rewind.phys, b);
        expect(b).toEqual(a);
      }
      fragmentPoseInto(rewind.state, i, total, rewind.phys, b);
      expect(b.x).toBe(rewind.state[i * FRAG_STRIDE + HX]!);
      expect(b.y).toBe(rewind.state[i * FRAG_STRIDE + HY]!);
    }
  });

  test('a floor has no side walls', () => {
    const { state, phys } = dropped('floor', 300, 50, 400, 0);
    expect(fragmentPoseInto(state, 0, 0.3, phys, newPose()).x).toBeGreaterThan(W);
  });
});

describe("collide: 'bounds'", () => {
  test('no piece of a shatter leaves the box of the element', () => {
    const { state, phys, count } = built(
      shatter({ physics: { collide: 'bounds' }, life: { lifetime: 3 } }),
    );
    const total = phys[TOTAL]!;
    const out = newPose();
    for (let i = 0; i < count; i++) {
      for (let t = 0; t <= total; t += 1 / 97) {
        fragmentPoseInto(state, i, t, phys, out);
        expect(out.x).toBeGreaterThanOrEqual(0);
        expect(out.x).toBeLessThanOrEqual(W);
        expect(out.y).toBeGreaterThanOrEqual(0);
        expect(out.y).toBeLessThanOrEqual(H);
      }
    }
  });

  test('a piece thrown at a side wall comes back off it, slower', () => {
    const { state, phys } = dropped('bounds', 300, 50, 400, 0);
    const sim = phys[SIM]! + SIM_HEADER;
    fragmentPoseInto(state, 0, 0.1, phys, newPose());
    expect(state[sim + SIM_VX]!).toBeCloseTo(-400 * 0.35, 3);
  });

  test('a piece thrown at the left wall comes back off it, slower', () => {
    const { state, phys } = dropped('bounds', 20, 50, -400, 0);
    const sim = phys[SIM]! + SIM_HEADER;
    // 20 px to the wall at 400 px/s is 0.05 s, so by 0.1 s it has bounced once.
    fragmentPoseInto(state, 0, 0.1, phys, newPose());
    expect(state[sim + SIM_VX]!).toBeCloseTo(140, 3);
  });

  test('a piece thrown up at the top wall comes back off it, slower', () => {
    const { state, phys } = dropped('bounds', 100, 20, 0, -400);
    phys[GY] = 0;
    const sim = phys[SIM]! + SIM_HEADER;
    fragmentPoseInto(state, 0, 0.1, phys, newPose());
    expect(state[sim + SIM_VY]!).toBeCloseTo(140, 3);
  });

  test('a contact slows the spin by the friction', () => {
    const { state, phys } = dropped('bounds', 300, 50, 400, 0, 5);
    phys[GY] = 0;
    expect(fragmentPoseInto(state, 0, 0.04, phys, newPose()).rotation).toBeCloseTo(0.2, 2);
    // 20 px to the wall at 400 px/s is 0.05 s at 5 rad/s; the spin is 4 rad/s from then on.
    const turned = fragmentPoseInto(state, 0, 0.5, phys, newPose()).rotation;
    expect(Math.abs(turned - (0.05 * 5 + 0.45 * 4))).toBeLessThan(0.02);
  });

  test('a drag far above the step rate stops a piece instead of throwing it', () => {
    const { state, phys } = dropped('bounds', 100, 50, 300, -200);
    phys[GY] = 0;
    phys[DRAG] = 1000;
    const out = fragmentPoseInto(state, 0, 2, phys, newPose());
    expect(out.x).toBe(100);
    expect(out.y).toBe(50);
  });
});
