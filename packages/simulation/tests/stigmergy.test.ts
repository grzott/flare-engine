import { describe, expect, test } from 'bun:test';
import { SeededRNG } from '@flare-engine/math';
import { type AgentField, createScalarField, createStigmergy, decideTurn } from '../src/index.js';

const BASE_CFG = {
  count: 64,
  sensorAngle: 0.5,
  sensorDist: 9,
  rotateAngle: 0.45,
  stepSize: 2,
  depositAmount: 1,
  chaos: 0.05,
};

/** Mean agent position over the whole population. */
function meanPosition(agents: AgentField): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let i = 0; i < agents.count; i++) {
    x += agents.px[i] ?? 0;
    y += agents.py[i] ?? 0;
  }
  return { x: x / agents.count, y: y / agents.count };
}

describe('decideTurn', () => {
  // [left, center, right, rand, turn]: −1 left, 0 straight, +1 right.
  const cases: readonly (readonly [number, number, number, number, -1 | 0 | 1, string])[] = [
    [1, 9, 1, 0, 0, 'center brightest → straight'],
    [1, 5, 9, 0, 1, 'right brightest → right'],
    [9, 5, 1, 0, -1, 'left brightest → left'],
    [9, 1, 9, 0.2, -1, 'symmetric dip, rand < 0.5 → left'],
    [9, 1, 9, 0.5, 1, 'symmetric dip, rand = 0.5 → right'],
    [9, 1, 9, 0.9, 1, 'symmetric dip, rand > 0.5 → right'],
    [9, 1, 5, 0.2, -1, 'uneven dip is still decided by rand, not by the brighter side'],
    [5, 1, 9, 0.9, 1, 'uneven dip, rand ≥ 0.5 → right'],
    [5, 9, 5, 0.9, 0, 'equal sides below center → straight, rand unused'],
    [1, 9, 9, 0.2, 1, 'center ties the brighter right → right'],
    [9, 9, 1, 0.9, -1, 'center ties the brighter left → left'],
    [1, 1, 9, 0.2, 1, 'center ties the dimmer left → right'],
    [9, 1, 1, 0.9, -1, 'center ties the dimmer right → left'],
    [5, 5, 5, 0.9, -1, 'all three equal → left, rand unused'],
  ];

  for (const [left, center, right, rand, turn, label] of cases) {
    test(label, () => {
      expect(decideTurn(left, center, right, rand)).toBe(turn);
    });
  }
});

describe('AgentField (stigmergy)', () => {
  test('determinism — identical seeds produce bit-exact px/py/heading', () => {
    const steps = 20;
    const run = (seed: number): AgentField => {
      const f = createScalarField(200, 200, 4);
      const agents = createStigmergy(f, BASE_CFG, new SeededRNG(seed));
      for (let i = 0; i < steps; i++) {
        f.step(0.4, 0.95, Number.POSITIVE_INFINITY);
        agents.update();
      }
      return agents;
    };

    const a1 = run(42);
    const a2 = run(42);

    for (let i = 0; i < BASE_CFG.count; i++) {
      expect(Object.is(a1.px[i] ?? 0, a2.px[i] ?? 0)).toBe(true);
      expect(Object.is(a1.py[i] ?? 0, a2.py[i] ?? 0)).toBe(true);
      expect(Object.is(a1.heading[i] ?? 0, a2.heading[i] ?? 0)).toBe(true);
    }

    // Not a vacuous match: the run moved every agent off its seeded start...
    const start = createStigmergy(createScalarField(200, 200, 4), BASE_CFG, new SeededRNG(42));
    for (let i = 0; i < BASE_CFG.count; i++) {
      expect([i, a1.px[i] === start.px[i] && a1.py[i] === start.py[i]]).toEqual([i, false]);
    }
    // ...and the seed decides where they end up.
    const other = run(43);
    expect(Array.from(other.px)).not.toEqual(Array.from(a1.px));
    expect(Array.from(other.py)).not.toEqual(Array.from(a1.py));
    expect(Array.from(other.heading)).not.toEqual(Array.from(a1.heading));
  });

  test('deposit raises field mass above zero after several updates', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, BASE_CFG, new SeededRNG(7));

    // Confirm the field starts empty.
    expect(f.meanValue(1)).toBe(0);

    for (let i = 0; i < 10; i++) agents.update();

    // Field mass must be strictly positive after agents deposited.
    expect(f.meanValue(1)).toBeGreaterThan(0);
  });

  test('forEachAgent visits every agent at the default stride', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, BASE_CFG, new SeededRNG(7));
    for (let i = 0; i < 10; i++) agents.update();

    let visited = 0;
    agents.forEachAgent(() => visited++);
    expect(visited).toBe(BASE_CFG.count);
  });

  test('trail-following — maxValue climbs well above meanValue after sustained diffuse+decay', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, { ...BASE_CFG, count: 200 }, new SeededRNG(13));

    // Run enough steps for emergent veins to form (coagulation is visible within ~200 steps).
    for (let i = 0; i < 300; i++) {
      f.step(0.4, 0.97, Number.POSITIVE_INFINITY);
      agents.update();
    }

    const mean = f.meanValue(1);
    const max = f.maxValue(1);

    // In a vein-forming system max >> mean; require at least 3× ratio.
    expect(mean).toBeGreaterThan(0);
    expect(max / mean).toBeGreaterThan(3);
  });

  test('onMove fires once per agent per update with the post-move position and heading', () => {
    const count = 8;
    const f = createScalarField(200, 200, 4);
    const calls: { index: number; x: number; y: number; heading: number }[] = [];
    const agents = createStigmergy(
      f,
      {
        ...BASE_CFG,
        count,
        onMove: (index, x, y, heading) => {
          calls.push({ index, x, y, heading });
        },
      },
      new SeededRNG(5),
    );
    const beforeX = Array.from(agents.px);
    const beforeY = Array.from(agents.py);
    // Shortest separation on the 200 px torus, so an agent that wrapped still reads as one step.
    const torus = (a: number, b: number): number =>
      Math.min(Math.abs(a - b), 200 - Math.abs(a - b));

    agents.update();

    expect(calls.map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (const c of calls) {
      // The hook gets the doubles that were just stored into the Float32 arrays.
      expect(Math.fround(c.x)).toBe(agents.px[c.index] ?? Number.NaN);
      expect(Math.fround(c.y)).toBe(agents.py[c.index] ?? Number.NaN);
      expect(Math.fround(c.heading)).toBe(agents.heading[c.index] ?? Number.NaN);
      // ...and that position is one stepSize (2 px) away from where the agent started.
      const moved = Math.hypot(
        torus(c.x, beforeX[c.index] ?? Number.NaN),
        torus(c.y, beforeY[c.index] ?? Number.NaN),
      );
      expect(moved).toBeCloseTo(2, 3);
    }

    agents.update();
    expect(calls.length).toBe(16);
    expect(calls.slice(8).map((c) => c.index)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  test('clamp edge mode pins agents that overshoot to 0 and size − 1', () => {
    const count = 16;
    const f = createScalarField(40, 30, 4, 'clamp');
    let target = 0;
    const agents = createStigmergy(
      f,
      {
        ...BASE_CFG,
        count,
        chaos: 0,
        stepSize: 50, // longer than the field, so every agent overshoots the edge it faces
        onSense: (_i, _x, _y, heading) => target - heading, // force the heading to `target`
      },
      new SeededRNG(11),
    );
    const startY = Array.from(agents.py);
    const all = (v: number): number[] => new Array<number>(count).fill(v);

    agents.update(); // heading 0: +x
    expect(Array.from(agents.px)).toEqual(all(39));
    expect(Array.from(agents.py)).toEqual(startY);

    target = Math.PI; // −x
    agents.update();
    expect(Array.from(agents.px)).toEqual(all(0));

    target = Math.PI / 2; // +y
    agents.update();
    expect(Array.from(agents.py)).toEqual(all(29));

    target = -Math.PI / 2; // −y
    agents.update();
    expect(Array.from(agents.py)).toEqual(all(0));
  });

  test('forEachAgent with a stride visits every stride-th agent', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, { ...BASE_CFG, count: 7 }, new SeededRNG(3));
    for (let i = 0; i < 7; i++) {
      agents.px[i] = i * 10;
      agents.py[i] = i * 10 + 1;
    }
    const visit = (stride: number): number[][] => {
      const seen: number[][] = [];
      agents.forEachAgent((x, y) => seen.push([x, y]), stride);
      return seen;
    };

    expect(visit(2)).toEqual([
      [0, 1],
      [20, 21],
      [40, 41],
      [60, 61],
    ]);
    expect(visit(3)).toEqual([
      [0, 1],
      [30, 31],
      [60, 61],
    ]);
  });

  test('resize wraps positions into the new bounds on a toroidal field', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, { ...BASE_CFG, count: 3 }, new SeededRNG(3));
    agents.px.set([125, 10, 50]);
    agents.py.set([95, 7, 30]);

    agents.resize(50, 30);

    expect(Array.from(agents.px)).toEqual([25, 10, 0]); // 125 mod 50, inside, exactly on the bound
    expect(Array.from(agents.py)).toEqual([5, 7, 0]); // 95 mod 30
  });

  test('resize clamps positions into the new bounds on a clamp field', () => {
    const f = createScalarField(200, 200, 4, 'clamp');
    const agents = createStigmergy(f, { ...BASE_CFG, count: 3 }, new SeededRNG(3));
    agents.px.set([125, 10, 50]);
    agents.py.set([95, 7, 30]);

    agents.resize(50, 30);

    expect(Array.from(agents.px)).toEqual([49, 10, 49]);
    expect(Array.from(agents.py)).toEqual([29, 7, 29]);
  });

  test('onSense hook pulls mean agent position measurably toward target vs no-hook control', () => {
    const targetX = 170;
    const targetY = 30;
    const steps = 80;

    // Control — no hook.
    const fCtrl = createScalarField(200, 200, 4);
    const aCtrl = createStigmergy(fCtrl, BASE_CFG, new SeededRNG(99));
    for (let i = 0; i < steps; i++) {
      fCtrl.step(0.4, 0.95, Number.POSITIVE_INFINITY);
      aCtrl.update();
    }
    const ctrlMean = meanPosition(aCtrl);

    // Experimental — onSense steers toward (targetX, targetY).
    const fExp = createScalarField(200, 200, 4);
    const hookCfg = {
      ...BASE_CFG,
      onSense: (_i: number, x: number, y: number, _hd: number): number => {
        const dx = targetX - x;
        const dy = targetY - y;
        const ang = Math.atan2(dy, dx);
        // Bounded delta: clamp to ±0.3 rad/step toward target.
        const delta = ang - _hd;
        // Wrap delta to [-pi, pi].
        const wrapped =
          ((((delta + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) - Math.PI;
        return Math.max(-0.3, Math.min(0.3, wrapped));
      },
    };
    const aExp = createStigmergy(fExp, hookCfg, new SeededRNG(99));
    for (let i = 0; i < steps; i++) {
      fExp.step(0.4, 0.95, Number.POSITIVE_INFINITY);
      aExp.update();
    }
    const expMean = meanPosition(aExp);

    // The hooked run must end measurably closer to the target.
    const distCtrl = Math.hypot(ctrlMean.x - targetX, ctrlMean.y - targetY);
    const distExp = Math.hypot(expMean.x - targetX, expMean.y - targetY);
    expect(distExp).toBeLessThan(distCtrl);
  });
});
