import { describe, expect, test } from 'bun:test';
import { createNBodySystem, type NBodySystem } from '../src/integrate/nbody.js';

// mulberry32 — small deterministic PRNG so the golden system is the same on every run.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a, 64-bit, over the raw bytes; dependency-free and byte-exact. */
function fnv1a64Hex(bytes: Uint8Array): string {
  let h = 0xcbf29ce484222325n;
  const prime = 0x100000001b3n;
  const mask = 0xffffffffffffffffn;
  for (let i = 0; i < bytes.length; i++) {
    h ^= BigInt(bytes[i] ?? 0);
    h = (h * prime) & mask;
  }
  return h.toString(16).padStart(16, '0');
}

/** A unit-mass satellite on a Newtonian circular orbit (G = 1) of radius `r` around a central mass
 *  `Mc`, which carries the counter-momentum so the centre of mass stays put. */
function circularOrbit(Mc: number, r: number): NBodySystem {
  const nb = createNBodySystem(2);
  const vCirc = Math.sqrt(Mc / r);
  nb.add(0, 0, 0, -vCirc / Mc, Mc);
  nb.add(r, 0, 0, vCirc, 1); // satellite, perpendicular velocity
  return nb;
}

describe('NBodySystem', () => {
  test('add respects capacity and reports indices', () => {
    const nb = createNBodySystem(2);
    expect(nb.add(0, 0, 0, 0, 1)).toBe(0);
    expect(nb.add(10, 0, 0, 0, 1)).toBe(1);
    expect(nb.add(20, 0, 0, 0, 1)).toBe(-1); // full
    expect(nb.count).toBe(2);
  });

  test('a circular-ish two-body orbit conserves energy over thousands of steps', () => {
    const G = 1;
    const soft = 2;
    const nb = circularOrbit(1000, 100);

    const e0 = nb.totalEnergy(G, soft);
    for (let i = 0; i < 6000; i++) nb.step(0.01, G, soft);
    const e1 = nb.totalEnergy(G, soft);

    expect(Math.abs(e1 - e0)).toBeLessThan(Math.abs(e0) * 0.02); // bounded — no drift
  });

  test('the orbit stays bound (separation never escapes a band)', () => {
    const G = 1;
    const soft = 2;
    const r = 100;
    const nb = circularOrbit(1000, r);

    const pair: { i: number; j: number; sep: number } = { i: -1, j: -1, sep: 0 };
    let minSep = Number.POSITIVE_INFINITY;
    let maxSep = 0;
    for (let i = 0; i < 4000; i++) {
      nb.step(0.01, G, soft);
      nb.closestPair(pair);
      if (pair.sep < minSep) minSep = pair.sep;
      if (pair.sep > maxSep) maxSep = pair.sep;
    }
    expect(minSep).toBeGreaterThan(r * 0.5); // never plunges in
    expect(maxSep).toBeLessThan(r * 2); // never flies away
  });

  test('center of mass holds (zero net momentum stays framed)', () => {
    const G = 1;
    const nb = circularOrbit(1000, 100);
    const com0 = { x: 0, y: 0 };
    nb.centerOfMass(com0);
    for (let i = 0; i < 3000; i++) nb.step(0.01, G, 2);
    const com1 = { x: 0, y: 0 };
    nb.centerOfMass(com1);
    expect(Math.hypot(com1.x - com0.x, com1.y - com0.y)).toBeLessThan(2);
  });

  test('closestPair finds the nearest two of three bodies', () => {
    const nb = createNBodySystem(3);
    nb.add(0, 0, 0, 0, 1);
    nb.add(5, 0, 0, 0, 1); // closest to body 0
    nb.add(100, 0, 0, 0, 1);
    const pair: { i: number; j: number; sep: number } = { i: -1, j: -1, sep: 0 };
    nb.closestPair(pair);
    expect(pair.i).toBe(0);
    expect(pair.j).toBe(1);
    expect(pair.sep).toBeCloseTo(5, 5);
  });

  test('absorb conserves total mass + momentum and shrinks the count', () => {
    const nb = createNBodySystem(4);
    // Central body at (10, 5), bystander at (-80, 30) — nonzero positions and velocities.
    nb.add(10, 5, 3, -1, 100); // index 0: central
    nb.add(50, 20, 7, 4, 10); // index 1: victim to be absorbed
    nb.add(-80, 30, -2, 2, 20); // index 2: bystander

    // Record pre-absorb total momentum (x and y) and expected merged position.
    const m0 = 100;
    const m1 = 10;
    const m2 = 20;
    const totalMass = m0 + m1 + m2;
    const p0x = (nb.vx[0] ?? 0) * m0 + (nb.vx[1] ?? 0) * m1 + (nb.vx[2] ?? 0) * m2;
    const p0y = (nb.vy[0] ?? 0) * m0 + (nb.vy[1] ?? 0) * m1 + (nb.vy[2] ?? 0) * m2;
    // Mass-weighted merged position of the two absorbed bodies.
    const mergedX = ((nb.px[0] ?? 0) * m0 + (nb.px[1] ?? 0) * m1) / (m0 + m1);
    const mergedY = ((nb.py[0] ?? 0) * m0 + (nb.py[1] ?? 0) * m1) / (m0 + m1);

    nb.absorb(0, 1); // central swallows the victim

    expect(nb.count).toBe(2);

    let mAfter = 0;
    let pxAfter = 0;
    let pyAfter = 0;
    for (let i = 0; i < nb.count; i++) {
      const m = nb.mass[i] ?? 0;
      mAfter += m;
      pxAfter += (nb.vx[i] ?? 0) * m;
      pyAfter += (nb.vy[i] ?? 0) * m;
    }
    expect(mAfter).toBeCloseTo(totalMass, 5);
    expect(pxAfter).toBeCloseTo(p0x, 4);
    expect(pyAfter).toBeCloseTo(p0y, 4);

    // Merged body (index 0) sits at the mass-weighted average of the two absorbed bodies.
    expect(nb.px[0] ?? 0).toBeCloseTo(mergedX, 4);
    expect(nb.py[0] ?? 0).toBeCloseTo(mergedY, 4);
  });

  test('closestPair reports sep = Infinity and no indices with fewer than two bodies', () => {
    const nb = createNBodySystem(3);
    const pair = { i: 4, j: 5, sep: 0 };
    nb.closestPair(pair);
    expect(pair).toEqual({ i: -1, j: -1, sep: Number.POSITIVE_INFINITY });

    nb.add(3, 4, 0, 0, 1);
    pair.i = 4;
    pair.j = 5;
    pair.sep = 0;
    nb.closestPair(pair);
    expect(pair).toEqual({ i: -1, j: -1, sep: Number.POSITIVE_INFINITY });
  });

  test('tag is stored per body, defaults to 0, and follows the body moved by absorb', () => {
    const nb = createNBodySystem(3);
    nb.add(0, 0, 0, 0, 10, 7);
    nb.add(1, 0, 0, 0, 1, 8);
    nb.add(50, 60, 3, -4, 2, 9);
    expect(Array.from(nb.tag)).toEqual([7, 8, 9]);

    nb.absorb(0, 1); // the last body (tag 9) is swapped into the victim's slot
    expect(nb.count).toBe(2);
    expect(nb.tag[0]).toBe(7);
    expect(nb.tag[1]).toBe(9);
    expect([nb.px[1], nb.py[1], nb.vx[1], nb.vy[1], nb.mass[1]]).toEqual([50, 60, 3, -4, 2]);

    // Slot 2 still holds the stale 9; an untagged add must overwrite it with the default.
    expect(nb.add(0, 0, 0, 0, 1)).toBe(2);
    expect(nb.tag[2]).toBe(0);
  });

  test('absorbing the last body removes it without disturbing the others', () => {
    const nb = createNBodySystem(3);
    nb.add(0, 0, 0, 0, 10, 7);
    nb.add(20, 30, 1, 2, 4, 8);
    nb.add(6, 0, 0, 0, 2, 9);

    nb.absorb(0, 2);
    expect(nb.count).toBe(2);
    expect(nb.mass[0]).toBe(12);
    expect(nb.px[0]).toBe(1); // (0·10 + 6·2) / 12
    expect(nb.tag[0]).toBe(7);
    expect([nb.px[1], nb.py[1], nb.vx[1], nb.vy[1], nb.mass[1], nb.tag[1]]).toEqual([
      20, 30, 1, 2, 4, 8,
    ]);
  });

  test('translate shifts every position and leaves velocities alone', () => {
    const nb = createNBodySystem(3);
    nb.add(0, 0, 1, 2, 1);
    nb.add(5, -5, 3, 4, 1);
    nb.add(-20, 8, 5, 6, 1);

    nb.translate(10, -3);

    expect(Array.from(nb.px)).toEqual([10, 15, -10]);
    expect(Array.from(nb.py)).toEqual([-3, -8, 5]);
    expect(Array.from(nb.vx)).toEqual([1, 3, 5]);
    expect(Array.from(nb.vy)).toEqual([2, 4, 6]);
  });

  test('maxMass is the largest live mass, and 0 for an empty system', () => {
    const nb = createNBodySystem(3);
    expect(nb.maxMass()).toBe(0);
    nb.add(0, 0, 0, 0, 3);
    nb.add(10, 0, 0, 0, 12);
    nb.add(20, 0, 0, 0, 7);
    expect(nb.maxMass()).toBe(12);

    nb.absorb(0, 1); // 3 + 12 merge into slot 0, the 7 moves to slot 1
    expect(nb.maxMass()).toBe(15);
    nb.absorb(0, 1);
    expect(nb.maxMass()).toBe(22);
  });

  test('absorb ignores equal, negative and out-of-range indices', () => {
    const nb = createNBodySystem(4);
    nb.add(0, 0, 1, 0, 5, 1);
    nb.add(10, 0, 0, 1, 6, 2);
    nb.add(20, 0, -1, 0, 7, 3);

    for (const [into, victim] of [
      [0, 0],
      [-1, 1],
      [1, -1],
      [0, 3], // one past the live count, still inside capacity
      [3, 0],
      [0, 4],
    ] as const) {
      nb.absorb(into, victim);
    }

    expect(nb.count).toBe(3);
    expect(Array.from(nb.mass.subarray(0, 3))).toEqual([5, 6, 7]);
    expect(Array.from(nb.px.subarray(0, 3))).toEqual([0, 10, 20]);
    expect(Array.from(nb.vx.subarray(0, 3))).toEqual([1, 0, -1]);
    expect(Array.from(nb.tag.subarray(0, 3))).toEqual([1, 2, 3]);
  });

  test('absorb leaves two massless bodies untouched (no divide by zero total mass)', () => {
    const nb = createNBodySystem(2);
    nb.add(1, 2, 3, 4, 0);
    nb.add(5, 6, 7, 8, 0);

    nb.absorb(0, 1);

    expect(nb.count).toBe(2);
    expect(Array.from(nb.px)).toEqual([1, 5]);
    expect(Array.from(nb.py)).toEqual([2, 6]);
    expect(Array.from(nb.vx)).toEqual([3, 7]);
    expect(Array.from(nb.vy)).toEqual([4, 8]);
  });

  test("GR precession (gr>0) keeps a bound orbit's energy bounded over thousands of steps", () => {
    const nb = createNBodySystem(2);
    const G = 1;
    const soft = 4;
    const Mc = 100000; // heavy + ~immobile central ⇒ the one-sided GR pull's potential center is fixed
    const r = 100;
    const gr = 0.3;
    const vCirc = Math.sqrt((G * Mc) / r);
    nb.add(0, 0, 0, 0, Mc);
    nb.add(r, 0, 0, vCirc, 1);

    const e0 = nb.totalEnergy(G, soft, gr, soft);
    for (let i = 0; i < 8000; i++) nb.step(0.002, G, soft, gr, soft);
    const e1 = nb.totalEnergy(G, soft, gr, soft);

    expect(Number.isFinite(e1)).toBe(true);
    expect(Math.abs(e1 - e0)).toBeLessThan(Math.abs(e0) * 0.05); // bounded — the GR PE term is honest
  });

  test('GR precession alters the orbit (rosette) yet stays bound', () => {
    const make = (gr: number) => {
      const nb = createNBodySystem(2);
      const G = 1;
      const Mc = 100000;
      const r = 100;
      const vCirc = Math.sqrt((G * Mc) / r);
      nb.add(0, 0, 0, 0, Mc);
      nb.add(r, 0, 0, vCirc * 0.8, 1); // eccentric so the apsides (and their precession) are visible
      let minR = Number.POSITIVE_INFINITY;
      let maxR = 0;
      // rs=20 (GR length) so the precession is clearly visible at r~100, like the sim's rs~r/3.
      for (let i = 0; i < 4000; i++) {
        nb.step(0.002, G, 4, gr, 20);
        const rad = Math.hypot(
          (nb.px[1] ?? 0) - (nb.px[0] ?? 0),
          (nb.py[1] ?? 0) - (nb.py[0] ?? 0),
        );
        if (rad < minR) minR = rad;
        if (rad > maxR) maxR = rad;
      }
      return {
        x: nb.px[1] ?? 0,
        y: nb.py[1] ?? 0,
        cx: nb.px[0] ?? 0,
        cy: nb.py[0] ?? 0,
        minR,
        maxR,
      };
    };
    const newton = make(0);
    const rel = make(0.5);

    // The extra 1/r⁴ pull measurably changes where the satellite ends up (precession), …
    const drift = Math.hypot(rel.x - newton.x, rel.y - newton.y);
    expect(drift).toBeGreaterThan(1);
    // … while both orbits stay bound (no plunge to the core, no escape).
    expect(rel.minR).toBeGreaterThan(4); // never plunges past the softened core
    expect(rel.maxR).toBeLessThan(100 * 2.5); // never flies away
  });

  test('softening leaves exactly coincident bodies at rest instead of producing NaN', () => {
    const nb = createNBodySystem(2);
    nb.add(7, -3, 0, 0, 100);
    nb.add(7, -3, 0, 0, 100);
    // dx = dy = 0: with the Plummer term the pair force is 0 · G/ε³ = 0, so nothing moves.
    // Without it the same product is 0 · Infinity = NaN.
    for (let i = 0; i < 100; i++) nb.step(0.01, 1, 4);
    expect(Array.from(nb.px)).toEqual([7, 7]);
    expect(Array.from(nb.py)).toEqual([-3, -3]);
    expect(Array.from(nb.vx)).toEqual([0, 0]);
    expect(Array.from(nb.vy)).toEqual([0, 0]);
  });

  test('softening caps the acceleration of a near-miss at G·m·d/(d²+ε²)^1.5', () => {
    const nb = createNBodySystem(2);
    const G = 1;
    const m = 100;
    const soft = 4;
    const dt = 0.01;
    nb.add(0, 0, 0, 0, m);
    nb.add(0.001, 0, 0, 0, m);
    nb.step(dt, G, soft);

    // d = 0.001 ≪ ε = 4, so |a| = 100 · 0.001 / (16 + 1e-6)^1.5 = 0.0015625 to 7 digits, and it
    // stays that over one step (the bodies move ~1e-7 px). Velocity after one Verlet step is a·dt,
    // each body pulled toward the other. Unsoftened, |a| would be 100 / 0.001² = 1e8.
    expect(Math.abs((nb.vx[0] ?? Number.NaN) - 1.5625e-5)).toBeLessThan(1e-8);
    expect(Math.abs((nb.vx[1] ?? Number.NaN) + 1.5625e-5)).toBeLessThan(1e-8);
    expect(nb.vy[0]).toBe(0);
    expect(nb.vy[1]).toBe(0);
    // Whatever the separation, the Plummer force is below G·m/ε² = 6.25, so |v| ≤ 6.25·dt.
    expect(Math.abs(nb.vx[1] ?? Number.NaN)).toBeLessThanOrEqual((G * m * dt) / (soft * soft));
  });

  // Golden: the hash covers px/py/vx/vy of every body after every step, and was recorded while the
  // integrator still matched, bit for bit, the hand-written loop it carried before step() delegated
  // to verletStep. The integrator uses only + − × ÷ and Math.sqrt on Float32 lanes, all of which
  // IEEE 754 rounds exactly, so the bytes are the same on every conforming engine. A change here
  // means the trajectory changed: re-record only for an intended change to the physics.
  for (const { label, gr, rs, hash, end1 } of [
    {
      label: 'Newtonian',
      gr: 0,
      rs: 0,
      hash: 'a194c51dd807d822',
      end1: [96.84044647216797, -134.1060028076172, -10.395410537719727, 14.637557983398438],
    },
    {
      label: 'GR precession',
      gr: 0.3,
      rs: 12,
      hash: '3996fc9074b2a302',
      end1: [96.84315490722656, -134.1072998046875, -10.391039848327637, 14.635462760925293],
    },
  ] as const) {
    test(`golden: seeded 8-body, 200 steps, byte-identical to the recorded run (${label})`, () => {
      const N = 8;
      const STEPS = 200;
      const LANES = 4;
      const G = 1;
      const soft = 3;
      const rand = mulberry32(0x5eed84);
      const nb = createNBodySystem(N);
      for (let i = 0; i < N; i++) {
        const x = (rand() - 0.5) * 400;
        const y = (rand() - 0.5) * 400;
        const vx = (rand() - 0.5) * 30;
        const vy = (rand() - 0.5) * 30;
        const m = i === 0 ? 5000 : 1 + rand() * 50;
        nb.add(x, y, vx, vy, m);
      }

      const x0 = nb.px[1];
      const state = new Float32Array(STEPS * N * LANES);
      for (let s = 0; s < STEPS; s++) {
        // Vary dt so the comparison is not limited to one step size.
        const dt = s % 3 === 0 ? 0.01 : 0.004;
        nb.step(dt, G, soft, gr, rs);
        for (let i = 0; i < N; i++) {
          const o = (s * N + i) * LANES;
          state[o] = nb.px[i] ?? Number.NaN;
          state[o + 1] = nb.py[i] ?? Number.NaN;
          state[o + 2] = nb.vx[i] ?? Number.NaN;
          state[o + 3] = nb.vy[i] ?? Number.NaN;
        }
      }

      // Body 1's end state first: a readable diff when the hash below also moves.
      expect([nb.px[1], nb.py[1], nb.vx[1], nb.vy[1]]).toEqual([...end1]);
      expect(fnv1a64Hex(new Uint8Array(state.buffer, state.byteOffset, state.byteLength))).toBe(
        hash,
      );
      expect(Object.is(nb.px[1], x0)).toBe(false); // the system evolved — not a vacuous match
      expect(Number.isFinite(nb.px[N - 1] ?? Number.NaN)).toBe(true);
    });
  }
});
