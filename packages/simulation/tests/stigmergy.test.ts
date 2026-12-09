import { describe, expect, test } from 'bun:test';
import { SeededRNG } from '@flare-engine/math';
import { createScalarField, createStigmergy } from '../src/index.js';

const BASE_CFG = {
  count: 64,
  sensorAngle: 0.5,
  sensorDist: 9,
  rotateAngle: 0.45,
  stepSize: 2,
  depositAmount: 1,
  chaos: 0.05,
};

describe('AgentField (stigmergy)', () => {
  test('determinism — identical seeds produce bit-exact px/py/heading', () => {
    const steps = 20;

    const f1 = createScalarField(200, 200, 4);
    const a1 = createStigmergy(f1, BASE_CFG, new SeededRNG(42));

    const f2 = createScalarField(200, 200, 4);
    const a2 = createStigmergy(f2, BASE_CFG, new SeededRNG(42));

    for (let i = 0; i < steps; i++) {
      f1.step(0.4, 0.95, Number.POSITIVE_INFINITY);
      a1.update();
      f2.step(0.4, 0.95, Number.POSITIVE_INFINITY);
      a2.update();
    }

    for (let i = 0; i < BASE_CFG.count; i++) {
      expect(Object.is(a1.px[i] ?? 0, a2.px[i] ?? 0)).toBe(true);
      expect(Object.is(a1.py[i] ?? 0, a2.py[i] ?? 0)).toBe(true);
      expect(Object.is(a1.heading[i] ?? 0, a2.heading[i] ?? 0)).toBe(true);
    }
  });

  test('deposit raises field mass above zero after several updates', () => {
    const f = createScalarField(200, 200, 4);
    const agents = createStigmergy(f, BASE_CFG, new SeededRNG(7));

    // Confirm the field starts empty.
    expect(f.meanValue(1)).toBe(0);

    for (let i = 0; i < 10; i++) agents.update();

    // forEachAgent visits every agent at the default stride.
    let visited = 0;
    agents.forEachAgent(() => visited++);
    expect(visited).toBe(BASE_CFG.count);

    // Field mass must be strictly positive after agents deposited.
    expect(f.meanValue(1)).toBeGreaterThan(0);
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
    let ctrlMeanX = 0;
    let ctrlMeanY = 0;
    for (let i = 0; i < BASE_CFG.count; i++) {
      ctrlMeanX += aCtrl.px[i] ?? 0;
      ctrlMeanY += aCtrl.py[i] ?? 0;
    }
    ctrlMeanX /= BASE_CFG.count;
    ctrlMeanY /= BASE_CFG.count;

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
    let expMeanX = 0;
    let expMeanY = 0;
    for (let i = 0; i < BASE_CFG.count; i++) {
      expMeanX += aExp.px[i] ?? 0;
      expMeanY += aExp.py[i] ?? 0;
    }
    expMeanX /= BASE_CFG.count;
    expMeanY /= BASE_CFG.count;

    // The hooked run must end measurably closer to the target.
    const distCtrl = Math.hypot(ctrlMeanX - targetX, ctrlMeanY - targetY);
    const distExp = Math.hypot(expMeanX - targetX, expMeanY - targetY);
    expect(distExp).toBeLessThan(distCtrl);
  });
});
