import { describe, expect, test } from 'bun:test';
import {
  CHECKPOINT_STEPS,
  CHECKPOINT_STRIDE,
  checkpointedStateLength,
  checkpointSpacing,
  collidePoseInto,
  fragmentStateLength,
  initCollisionInto,
} from '../../../src/core/motion/collide';
import { packPhysicsInto } from '../../../src/core/motion/init';
import {
  A0,
  ADRAG,
  COLLIDE,
  DELAY,
  DRAG,
  FRAG_STRIDE,
  GX,
  GY,
  HX,
  HY,
  LIFE,
  OMEGA,
  PHYS_LEN,
  REVERSE_MODE,
  SIM,
  SIM_HEADER,
  SIM_OMEGA,
  SIM_ROTATION,
  SIM_STEPS,
  SIM_STRIDE,
  SIM_VX,
  SIM_VY,
  SIM_X,
  SIM_Y,
  TOTAL,
  VX,
  VY,
} from '../../../src/core/motion/layout';
import { type FragmentPose, fragmentPoseInto } from '../../../src/core/motion/pose';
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

describe('checkpointedStateLength', () => {
  test('without collision there is nothing to checkpoint', () => {
    expect(checkpointedStateLength(40, 'none', 3)).toBe(40 * FRAG_STRIDE);
  });

  test('a checkpoint block follows the collision block: its size, then a row per piece', () => {
    // 1.125 s is 135 steps, so 8 checkpoints of 16 steps.
    const row = 1 + 8 * CHECKPOINT_STRIDE;
    expect(checkpointedStateLength(40, 'floor', 1.125)).toBe(
      fragmentStateLength(40, 'floor') + 1 + 40 * row,
    );
    expect(checkpointedStateLength(40, 'bounds', 1.125)).toBe(
      fragmentStateLength(40, 'bounds') + 1 + 40 * row,
    );
  });

  test('a life shorter than one checkpoint keeps none', () => {
    expect(checkpointedStateLength(40, 'floor', 0.1)).toBe(fragmentStateLength(40, 'floor') + 41);
  });

  test('up to 64 checkpoints per piece are 16 steps apart', () => {
    // 8 s is 960 steps, so 60 checkpoints. 1,039 steps is the longest life 64 of them cover.
    for (const [seconds, kept] of [
      [8, 60],
      [1039 / 120, 64],
    ] as const) {
      expect(checkpointSpacing(seconds)).toBe(CHECKPOINT_STEPS);
      expect(checkpointedStateLength(40, 'floor', seconds)).toBe(
        fragmentStateLength(40, 'floor') + 1 + 40 * (1 + kept * CHECKPOINT_STRIDE),
      );
    }
  });

  test('a longer life keeps 64 checkpoints per piece, spaced wider to cover it', () => {
    const capped = fragmentStateLength(40, 'floor') + 1 + 40 * (1 + 64 * CHECKPOINT_STRIDE);
    // Steps of each life, and the spacing whose 64th checkpoint is less than a spacing before it.
    for (const [steps, spacing] of [
      [1040, 17],
      [1440, 23],
      [7200, 111],
    ] as const) {
      expect(checkpointedStateLength(40, 'floor', steps / 120)).toBe(capped);
      expect(checkpointSpacing(steps / 120)).toBe(spacing);
      expect(steps - 64 * spacing).toBeLessThan(spacing);
      // One step less would leave the end of the life a whole spacing past the last checkpoint.
      expect(steps - 64 * (spacing - 1)).toBeGreaterThanOrEqual(spacing - 1);
    }
  });

  test('3,000 pieces living 60 seconds stay under 5 MB', () => {
    const bytes = checkpointedStateLength(3000, 'bounds', 60) * Float32Array.BYTES_PER_ELEMENT;
    expect(bytes).toBeLessThan(5_000_000);
  });
});

/**
 * `collidePoseInto` as it was before it kept checkpoints: an earlier `tau` than the last starts
 * again from the release. Its buffer is `fragmentStateLength` floats.
 */
const releasePoseInto = (
  state: Float32Array,
  i: number,
  tau: number,
  phys: Float32Array,
  out: FragmentPose,
): void => {
  const RESTITUTION = 0.35;
  const FRICTION = 0.8;
  const walls = phys[SIM]!;
  const s = walls + SIM_HEADER + i * SIM_STRIDE;
  const left = state[walls]!;
  const top = state[walls + 1]!;
  const right = state[walls + 2]!;
  const bottom = state[walls + 3]!;
  const target = Math.floor(tau * 120);

  let steps = state[s + SIM_STEPS]!;
  if (steps < 0 || target < steps) {
    const o = i * FRAG_STRIDE;
    state[s + SIM_X] = state[o + HX]!;
    state[s + SIM_Y] = state[o + HY]!;
    state[s + SIM_VX] = state[o + VX]!;
    state[s + SIM_VY] = state[o + VY]!;
    state[s + SIM_ROTATION] = state[o + A0]!;
    state[s + SIM_OMEGA] = state[o + OMEGA]!;
    steps = 0;
  }
  let x = state[s + SIM_X]!;
  let y = state[s + SIM_Y]!;
  let vx = state[s + SIM_VX]!;
  let vy = state[s + SIM_VY]!;
  let rotation = state[s + SIM_ROTATION]!;
  let omega = state[s + SIM_OMEGA]!;

  if (steps < target) {
    const dvx = phys[GX]! * DT;
    const dvy = phys[GY]! * DT;
    const keep = phys[DRAG]! * DT < 1 ? 1 - phys[DRAG]! * DT : 0;
    const keepSpin = phys[ADRAG]! * DT < 1 ? 1 - phys[ADRAG]! * DT : 0;
    const restX = dvx < 0 ? -dvx : dvx;
    const restY = dvy < 0 ? -dvy : dvy;
    for (; steps < target; steps++) {
      vx = Math.fround(vx * keep + dvx);
      vy = Math.fround(vy * keep + dvy);
      omega = Math.fround(omega * keepSpin);
      x = Math.fround(x + vx * DT);
      y = Math.fround(y + vy * DT);
      rotation = Math.fround(rotation + omega * DT);
      if (x < left || x > right) {
        x = x < left ? left : right;
        if (x === left ? vx < 0 : vx > 0) {
          vx = Math.fround(-vx * RESTITUTION);
          if (vx <= restX && vx >= -restX) vx = 0;
          vy = Math.fround(vy * FRICTION);
          omega = Math.fround(omega * FRICTION);
        }
      }
      if (y < top || y > bottom) {
        y = y < top ? top : bottom;
        if (y === top ? vy < 0 : vy > 0) {
          vy = Math.fround(-vy * RESTITUTION);
          if (vy <= restY && vy >= -restY) vy = 0;
          vx = Math.fround(vx * FRICTION);
          omega = Math.fround(omega * FRICTION);
        }
      }
    }
    state[s + SIM_X] = x;
    state[s + SIM_Y] = y;
    state[s + SIM_VX] = vx;
    state[s + SIM_VY] = vy;
    state[s + SIM_ROTATION] = rotation;
    state[s + SIM_OMEGA] = omega;
  }
  state[s + SIM_STEPS] = steps;

  const rest = tau - steps * DT;
  x += vx * rest;
  y += vy * rest;
  out.x = x < left ? left : x > right ? right : x;
  out.y = y < top ? top : y > bottom ? bottom : y;
  out.rotation = rotation + omega * rest;
};

describe('checkpoints', () => {
  type Walls = Exclude<PhysicsSpec['collide'], 'none'>;

  /**
   * The run of `from` in a buffer with `extra` more floats than `fragmentStateLength`, which
   * `initCollisionInto` turns into checkpoints `spacing` steps apart.
   */
  const withRoom = (
    from: Built,
    collide: Walls,
    extra: number,
    spacing = CHECKPOINT_STEPS,
  ): Built => {
    const rows = from.count * FRAG_STRIDE;
    const state = new Float32Array(fragmentStateLength(from.count, collide) + extra);
    state.set(from.state.subarray(0, rows));
    const phys = Float32Array.from(from.phys);
    initCollisionInto(collide, from.count, W, H, state, phys, spacing);
    return { state, phys, count: from.count };
  };

  /** `from` with the checkpoints a run keeps for a life of `seconds`. */
  const checkpointed = (from: Built, collide: Walls, seconds: number): Built =>
    withRoom(
      from,
      collide,
      checkpointedStateLength(from.count, collide, seconds) -
        fragmentStateLength(from.count, collide),
      checkpointSpacing(seconds),
    );

  /** Steps between two checkpoints of `run`, 0 when it keeps none. */
  const spacingOf = (run: Built): number =>
    run.state[run.phys[SIM]! + SIM_HEADER + run.count * SIM_STRIDE] ?? 0;

  /** Checkpoints per piece that `run` has room for. */
  const keptBy = (run: Built): number => {
    if (spacingOf(run) === 0) return 0;
    const block = run.state.length - fragmentStateLength(run.count, 'floor');
    return Math.floor(((block - 1) / run.count - 1) / CHECKPOINT_STRIDE);
  };

  test('initCollisionInto keeps as many checkpoints per piece as the buffer has room for', () => {
    const plain = dropped('floor', 100, 50, 120, 0);
    expect(keptBy(plain)).toBe(0);
    // 3 s is 360 steps.
    expect(keptBy(checkpointed(plain, 'floor', 3))).toBe(22);
    // One float short of a third checkpoint.
    expect(keptBy(withRoom(plain, 'floor', 2 + 3 * CHECKPOINT_STRIDE - 1))).toBe(2);
    expect(keptBy(withRoom(plain, 'floor', 2 + 3 * CHECKPOINT_STRIDE))).toBe(3);
    expect(keptBy(withRoom(plain, 'floor', 1))).toBe(0);
  });

  test('initCollisionInto spaces the checkpoints 16 steps apart unless told otherwise', () => {
    const plain = dropped('floor', 100, 50, 120, 0);
    expect(spacingOf(plain)).toBe(0);
    expect(spacingOf(withRoom(plain, 'floor', 1))).toBe(0);
    expect(spacingOf(withRoom(plain, 'floor', 2 + CHECKPOINT_STRIDE))).toBe(16);
    expect(spacingOf(withRoom(plain, 'floor', 2 + CHECKPOINT_STRIDE, 40))).toBe(40);
    expect(spacingOf(checkpointed(plain, 'floor', 3))).toBe(16);
    // 12 s is 1,440 steps, more than 64 checkpoints of 16 cover.
    const long = checkpointed(plain, 'floor', 12);
    expect(keptBy(long)).toBe(64);
    expect(spacingOf(long)).toBe(23);
  });

  test('a buffer used before starts its next run with no checkpoint taken', () => {
    const run = checkpointed(dropped('floor', 100, 50, 120, 0), 'floor', 3);
    const fresh = checkpointed(dropped('floor', 200, 50, 120, 0), 'floor', 3);
    const out = newPose();
    fragmentPoseInto(run.state, 0, 2.9, run.phys, out);
    // The same buffer, for a piece dropped from somewhere else.
    run.state[HX] = 200;
    initCollisionInto('floor', 1, W, H, run.state, run.phys);
    fragmentPoseInto(run.state, 0, 2.9, run.phys, out);
    expect(fragmentPoseInto(run.state, 0, 1.37, run.phys, out)).toEqual(
      fragmentPoseInto(fresh.state, 0, 1.37, fresh.phys, newPose()),
    );
  });

  // Each step rounds with Math.fround six times, and three more times on a contact. This piece
  // slides sideways with no gravity and a floor has no side walls, so it never makes one.
  const sliding = (life: number): Built => {
    const run = dropped('floor', 100, 50, 120, 0, 2);
    run.state[LIFE] = life;
    run.phys[GY] = 0;
    run.phys[TOTAL] = life;
    run.phys[REVERSE_MODE] = 1;
    return run;
  };

  /** The steps each frame of the rewind `run` takes for its one piece, at 90 frames a second. */
  const stepsPerFrame = (run: Built): number[] => {
    const round = Math.fround;
    const out = newPose();
    const steps: number[] = [];
    let calls = 0;
    Math.fround = (value: number): number => {
      calls++;
      return round(value);
    };
    try {
      const frames = Math.round(run.phys[TOTAL]! * 90);
      for (let frame = 0; frame <= frames; frame++) {
        calls = 0;
        fragmentPoseInto(run.state, 0, frame / 90, run.phys, out);
        steps.push(calls / 6);
      }
    } finally {
      Math.fround = round;
    }
    return steps;
  };

  test("a frame of a rewind steps less than the run's checkpoint spacing, however long the run", () => {
    // Lives that 64 checkpoints of 16 steps cover, and two that they do not.
    for (const [life, spacing] of [
      [3, 16],
      [12, 23],
      [60, 111],
    ] as const) {
      const run = checkpointed(sliding(life), 'floor', life);
      expect(spacingOf(run)).toBe(spacing);
      const steps = stepsPerFrame(run);
      // The first frame is the end of the run: every step of it, which takes the checkpoints.
      expect(steps[0]).toBe(life * 120);
      const later = steps.slice(1);
      expect(Math.max(...later)).toBeLessThan(spacing);
      // Not because nothing is stepped at all.
      expect(Math.max(...later)).toBeGreaterThan(0);
    }
  });

  test('a later time after a rewind steps from the checkpoint before it, not from the row', () => {
    const run = checkpointed(sliding(3), 'floor', 3);
    const round = Math.fround;
    const out = newPose();
    let calls = 0;
    /** The steps `collidePoseInto` takes for the pose `at` steps after the release. */
    const stepsTo = (at: number): number => {
      calls = 0;
      collidePoseInto(run.state, 0, at / 120, run.phys, out);
      return calls / 6;
    };
    Math.fround = (value: number): number => {
      calls++;
      return round(value);
    };
    try {
      expect(stepsTo(359.5)).toBe(359);
      // Back to just after the first checkpoint, which leaves the row at 20 steps.
      expect(stepsTo(20.5)).toBe(4);
      // The checkpoint at 288 steps is nearer than the row.
      expect(stepsTo(300.5)).toBe(12);
      // The row is now past that checkpoint, so it is stepped on from.
      expect(stepsTo(303.5)).toBe(3);
    } finally {
      Math.fround = round;
    }
  });

  test('without room for checkpoints each frame of a rewind steps from the release', () => {
    const steps = stepsPerFrame(sliding(3));
    expect(steps[0]).toBe(360);
    // 3 − 1/90 s is 358.67 steps.
    expect(steps[1]).toBe(358);
    expect(steps[135]).toBe(180);
  });

  test('past the last checkpoint a frame steps on from it', () => {
    // Checkpoints for the first second of three: the last is at 112 steps.
    const steps = stepsPerFrame(checkpointed(sliding(3), 'floor', 1));
    expect(steps[1]).toBe(358 - 112);
    // The last third of the rewind is the first second of the run.
    expect(Math.max(...steps.slice(181))).toBeLessThan(CHECKPOINT_STEPS);
  });

  /** Times from 0 to `life`: forward in uneven frames, backward, then in no order. */
  const timesWithin = (life: number): number[] => {
    const times: number[] = [];
    for (let t = 0; t <= life; t += 0.0137) times.push(t);
    for (let t = life; t >= 0; t -= 0.0111) times.push(t);
    let seed = 7;
    for (let n = 0; n < 400; n++) {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      times.push((seed / 2147483648) * life);
    }
    // On a step, and on a checkpoint of either spacing.
    for (const steps of [0, 1, 15, 16, 17, 22, 23, 24, 32, 46, 160, 352, 359, 360, 1426, 1440]) {
      if (steps <= life * 120) times.push(steps / 120);
    }
    return times;
  };

  /**
   * Times from `life` to 0, as a rewind asks for them: the first is the end of the life, so a
   * fresh run takes every checkpoint in that one call.
   */
  const timesBackFrom = (life: number): number[] => {
    const times: number[] = [];
    for (let t = life; t >= 0; t -= 0.0111) times.push(t);
    times.push(0);
    return times;
  };

  /**
   * The poses of the first `count` pieces of `run` at `times`, in that order, that are not those
   * of `reference` stepped from the release, and how many of the poses compared are on the floor.
   */
  const comparedWith = (
    reference: Built,
    run: Built,
    count: number,
    times: readonly number[],
  ): { different: string[]; onFloor: number } => {
    const want = newPose();
    const got = newPose();
    const different: string[] = [];
    let onFloor = 0;
    for (let i = 0; i < count; i++) {
      for (const tau of times) {
        releasePoseInto(reference.state, i, tau, reference.phys, want);
        collidePoseInto(run.state, i, tau, run.phys, got);
        if (
          !Object.is(got.x, want.x) ||
          !Object.is(got.y, want.y) ||
          !Object.is(got.rotation, want.rotation)
        ) {
          different.push(`piece ${i} at ${tau} with ${keptBy(run)} checkpoints`);
        }
        if (want.y === H) onFloor++;
      }
    }
    return { different, onFloor };
  };

  // A life that 64 checkpoints of 16 steps cover, and one that they do not.
  const lives = [
    { life: 3, kept: [22, 7, 0], spacing: [16, 16, 0] },
    { life: 12, kept: [64, 7, 0], spacing: [23, 16, 0] },
  ];
  const orders = [
    { order: 'at any time in any order', timesOf: timesWithin },
    { order: 'backward from the end of the life on a fresh run', timesOf: timesBackFrom },
  ];
  const cases = (['floor', 'bounds'] as const).flatMap((collide) =>
    lives.flatMap((each) => orders.map((asked) => ({ collide, ...each, ...asked }))),
  );

  for (const { collide, life, kept, spacing, order, timesOf } of cases) {
    test(`'${collide}' poses of a ${life} s life equal those stepped from the release, ${order}`, () => {
      const p = shatter({ physics: { collide }, life: { lifetime: life, lifetimeVariance: 0 } });
      const reference = built(p);
      const count = Math.min(reference.count, 12);
      const times = timesOf(life);
      // Checkpoints for the whole life, for the first third of it, and none.
      const runs = [
        checkpointed(reference, collide, life),
        checkpointed(reference, collide, 1),
        withRoom(reference, collide, 0),
      ];
      expect(runs.map(keptBy)).toEqual(kept);
      expect(runs.map(spacingOf)).toEqual(spacing);

      const different: string[] = [];
      let onFloor = 0;
      for (const run of runs) {
        const compared = comparedWith(reference, run, count, times);
        different.push(...compared.different);
        onFloor += compared.onFloor;
      }
      expect(different).toEqual([]);
      // The pieces do land, so the steps compared include contacts.
      expect(onFloor).toBeGreaterThan(times.length);
    });
  }

  // `initCollisionInto` takes a buffer of any length from a direct caller, so one may end a few
  // floats past its last checkpoint. Those floats are no checkpoint, for the pose either.
  test.each([1, 2, 3, 4, 5])(
    'a run with %i floats per piece more than its checkpoints need gives the same poses',
    (spare) => {
      const p = shatter({
        physics: { collide: 'floor' },
        life: { lifetime: 3, lifetimeVariance: 0 },
      });
      const reference = built(p);
      const count = Math.min(reference.count, 12);
      // Checkpoints for the first second of three, so the run is stepped past the last of them.
      const exact =
        checkpointedStateLength(reference.count, 'floor', 1) -
        fragmentStateLength(reference.count, 'floor');
      // A single piece with the spare floats, and every piece with as many each.
      const one = dropped('floor', 100, 50, 120, 0, 2);
      const runs = [
        { from: one, run: withRoom(one, 'floor', 2 + 7 * CHECKPOINT_STRIDE + spare), pieces: 1 },
        {
          from: reference,
          run: withRoom(reference, 'floor', exact + spare * reference.count),
          pieces: count,
        },
      ];
      for (const { from, run, pieces } of runs) {
        expect(keptBy(run)).toBe(7);
        expect(spacingOf(run)).toBe(16);
        expect(comparedWith(from, run, pieces, timesBackFrom(3)).different).toEqual([]);
        expect(comparedWith(from, run, pieces, timesWithin(3)).different).toEqual([]);
      }
    },
  );
});
