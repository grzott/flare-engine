import { describe, expect, test } from 'bun:test';
import {
  easeInOutBounce,
  easeInOutSine,
  easeInQuad,
  easeOutBack,
  easeOutElastic,
} from '@flare-engine/math';
// ui-fx does not depend on @flare-engine/animation, so the reference comes from its source. It is
// the same closed form as springStepAt, so the RK4 and textbook tests below are the independent
// check on the formula.
import { spring, updateSpring } from '../../../animation/src/spring';
import {
  compileTiming,
  type EasingName,
  resolveSpring,
  type SpringSpec,
  springSettleTime,
  springStepAt,
  timingAt,
  timingToCssLinear,
} from '../../src/core/timing';
import { rangeErrorMessageOf as messageOf } from '../support/core-helpers';

const PENNER_NAMES: EasingName[] = [
  'linear',
  'easeInQuad',
  'easeOutQuad',
  'easeInOutQuad',
  'easeInCubic',
  'easeOutCubic',
  'easeInOutCubic',
  'easeInQuart',
  'easeOutQuart',
  'easeInOutQuart',
  'easeInQuint',
  'easeOutQuint',
  'easeInOutQuint',
  'easeInSine',
  'easeOutSine',
  'easeInOutSine',
  'easeInExpo',
  'easeOutExpo',
  'easeInOutExpo',
  'easeInCirc',
  'easeOutCirc',
  'easeInOutCirc',
  'easeInBack',
  'easeOutBack',
  'easeInOutBack',
  'easeInElastic',
  'easeOutElastic',
  'easeInOutElastic',
  'easeInBounce',
  'easeOutBounce',
  'easeInOutBounce',
];

/**
 * x(t) of x″ = ω0²(1 − x) − 2ζω0·x′ released from rest at 0, integrated with classic RK4: the
 * equation of motion itself, with none of the closed form's three damping cases.
 */
const integrateStepResponse = (omega0: number, zeta: number, t: number): number => {
  const steps = 4000;
  const h = t / steps;
  const accel = (x: number, v: number): number => omega0 * omega0 * (1 - x) - 2 * zeta * omega0 * v;
  let x = 0;
  let v = 0;
  for (let i = 0; i < steps; i++) {
    const a1 = accel(x, v);
    const v2 = v + (h / 2) * a1;
    const a2 = accel(x + (h / 2) * v, v2);
    const v3 = v + (h / 2) * a2;
    const a3 = accel(x + (h / 2) * v2, v3);
    const v4 = v + h * a3;
    const a4 = accel(x + h * v3, v4);
    x += (h / 6) * (v + 2 * v2 + 2 * v3 + v4);
    v += (h / 6) * (a1 + 2 * a2 + 2 * a3 + a4);
  }
  return x;
};

describe('resolveSpring', () => {
  test('duration + bounce maps to ω0 = 2π/duration and ζ = 1 − bounce, or 1/(1 + bounce) below 0', () => {
    expect(resolveSpring({ duration: 0.5 })).toEqual({ omega0: (2 * Math.PI) / 0.5, zeta: 1 });
    expect(resolveSpring({ duration: 0.5, bounce: 0.3 }).zeta).toBeCloseTo(0.7, 12);
    expect(resolveSpring({ duration: 0.5, bounce: -0.5 }).zeta).toBeCloseTo(2, 12);
  });

  test('rejects a duration that is 0 or NaN, and a bounce of 1 or -1', () => {
    for (const bad of [
      { duration: 0 },
      { duration: 0.5, bounce: 1 },
      { duration: 0.5, bounce: -1 },
      { duration: Number.NaN },
    ])
      expect(() => resolveSpring(bad)).toThrow(RangeError);
  });

  test('the physical form is ω0 = √(stiffness/mass) and ζ = damping/(2·mass·ω0); mass defaults to 1', () => {
    expect(resolveSpring({ stiffness: 100, damping: 10, mass: 1 })).toEqual({
      omega0: 10,
      zeta: 0.5,
    });
    expect(resolveSpring({ stiffness: 100, damping: 10 })).toEqual({ omega0: 10, zeta: 0.5 });
    const heavy = resolveSpring({ stiffness: 100, damping: 10, mass: 4 });
    expect(heavy.omega0).toBeCloseTo(5, 12);
    expect(heavy.zeta).toBeCloseTo(0.25, 12);
  });

  test('rejects a physical spring that never settles or is not finite', () => {
    const bad: SpringSpec[] = [
      { stiffness: 0, damping: 10 },
      { stiffness: -1, damping: 10 },
      { stiffness: 100, damping: 0 },
      { stiffness: 100, damping: -1 },
      { stiffness: 100, damping: 10, mass: 0 },
      { stiffness: Number.POSITIVE_INFINITY, damping: 10 },
      { stiffness: 100, damping: Number.NaN },
      { duration: -1 },
      { duration: Number.POSITIVE_INFINITY },
      { duration: 0.5, bounce: Number.NaN },
    ];
    for (const spec of bad) expect(() => resolveSpring(spec)).toThrow(RangeError);
  });
});

describe('springStepAt', () => {
  // Textbook unit step responses at ω0 = 10, worked by hand:
  //   ζ = 1, t = 0.1:     1 − 2/e
  //   ζ = 1, t = 0.3:     1 − 4·e⁻³
  //   ζ = 0.6, t = 0.1:   1 − e⁻⁰·⁶·(cos 0.8 + 0.75·sin 0.8), from σ = 6 and ωd = 8
  //   ζ = 1.25, t = 0.1:  1 − (4/3)·e⁻⁰·⁵ + (1/3)·e⁻², from the roots −5 and −20
  test.each([
    [1, 0.1, 0.2642411177],
    [1, 0.3, 0.8008517265],
    [0.6, 0.1, 0.3223692235],
    [1.25, 0.1, 0.2364042148],
  ])('ω0 = 10, ζ = %d at t = %d is the textbook %d', (zeta, t, expected) => {
    expect(springStepAt(10, zeta, t)).toBeCloseTo(expected, 8);
  });

  test.each([0.3, 1, 2])('ζ = %d follows an RK4 integration of the equation of motion', (zeta) => {
    for (const t of [0.05, 0.2, 0.5, 1]) {
      expect(Math.abs(springStepAt(10, zeta, t) - integrateStepResponse(10, zeta, t))).toBeLessThan(
        1e-8,
      );
    }
  });

  test('agrees with the closed form @flare-engine/animation steps a spring with', () => {
    // ω0 = 5 keeps every case clear of the reference's rest snap (|x| and |v| under 1e-3)
    // for the whole second, which would otherwise jump the reference value to its target.
    const w0 = 5;
    const dt = 0.001;
    for (const zeta of [0.3, 1, 2]) {
      const reference = spring(0, 1, { stiffness: w0 * w0, damping: 2 * zeta * w0, mass: 1 });
      let compared = 0;
      for (let k = 1; k <= 1000; k++) {
        const value = updateSpring(reference, dt);
        if (k % 50 !== 0) continue;
        expect(Math.abs(springStepAt(w0, zeta, k * dt) - value)).toBeLessThan(1e-6);
        compared++;
      }
      expect(compared).toBe(20);
      expect(reference.atRest).toBe(false);
    }
  });

  test('agrees with that reference from a duration + bounce spec too', () => {
    for (const bounce of [0.4, 0, -0.3]) {
      const { omega0, zeta } = resolveSpring({ duration: 2, bounce });
      const reference = spring(0, 1, {
        stiffness: omega0 * omega0,
        damping: 2 * zeta * omega0,
        mass: 1,
      });
      let compared = 0;
      for (let k = 1; k <= 1000; k++) {
        const value = updateSpring(reference, 0.001);
        if (k % 50 !== 0) continue;
        expect(Math.abs(springStepAt(omega0, zeta, k * 0.001) - value)).toBeLessThan(1e-6);
        compared++;
      }
      expect(compared).toBe(20);
      // A reference that snapped to rest would be compared at its target, not along the curve.
      expect(reference.atRest).toBe(false);
    }
  });

  test('starts at 0 and tends to 1', () => {
    for (const zeta of [0.3, 1, 2]) {
      expect(springStepAt(10, zeta, 0)).toBe(0);
      expect(springStepAt(10, zeta, -1)).toBe(0);
      expect(springStepAt(10, zeta, 60)).toBeCloseTo(1, 9);
    }
  });

  test('an underdamped spring overshoots, a critical or overdamped one does not', () => {
    let underPeak = 0;
    let criticalPeak = 0;
    let overPeak = 0;
    for (let k = 0; k <= 2000; k++) {
      const t = k * 0.001;
      underPeak = Math.max(underPeak, springStepAt(10, 0.3, t));
      criticalPeak = Math.max(criticalPeak, springStepAt(10, 1, t));
      overPeak = Math.max(overPeak, springStepAt(10, 2, t));
    }
    expect(underPeak).toBeGreaterThan(1.1);
    expect(criticalPeak).toBeLessThanOrEqual(1);
    expect(overPeak).toBeLessThanOrEqual(1);
  });

  test('is continuous across the critical band', () => {
    for (const t of [0.05, 0.2, 0.7]) {
      const critical = springStepAt(10, 1, t);
      expect(springStepAt(10, 1 - 1e-5, t)).toBeCloseTo(critical, 4);
      expect(springStepAt(10, 1 + 1e-5, t)).toBeCloseTo(critical, 4);
      expect(springStepAt(10, 1 + 5e-7, t)).toBe(critical);
    }
  });
});

describe('springSettleTime', () => {
  test('underdamped: the decay envelope, e^(−ζω0·t)/√(1−ζ²), reaches epsilon', () => {
    for (const [zeta, epsilon] of [
      [0.5, 1e-3],
      [0.5, 1e-2],
      [0.1, 1e-3],
      [0.98, 1e-3],
      [0.9999, 1e-3],
    ] as const) {
      const settle = springSettleTime({ omega0: 10, zeta }, epsilon);
      const envelope = Math.exp(-zeta * 10 * settle) / Math.sqrt(1 - zeta * zeta);
      expect(envelope / epsilon).toBeCloseTo(1, 9);
    }
  });

  test('underdamped: the response stays within epsilon of 1 from the settle time on', () => {
    for (const bounce of [0.001, 0.02, 0.1, 0.3, 0.7, 0.95]) {
      const { omega0, zeta } = resolveSpring({ duration: 0.4, bounce });
      const settle = springSettleTime({ omega0, zeta });
      let worst = 0;
      for (let k = 0; k <= 4000; k++) {
        worst = Math.max(worst, Math.abs(1 - springStepAt(omega0, zeta, settle + k * 0.00025)));
      }
      expect(worst).toBeLessThanOrEqual(1e-3);
    }
  });

  test('a ζ that springStepAt solves as critical settles as the critical spring does', () => {
    const critical = springSettleTime({ omega0: 10, zeta: 1 });
    expect(springSettleTime({ omega0: 10, zeta: 1 - 5e-7 })).toBe(critical);
    expect(springSettleTime({ omega0: 10, zeta: 1 + 5e-7 })).toBe(critical);
  });

  test('critical and overdamped: within epsilon at the settle time, not one scan step earlier', () => {
    for (const zeta of [1, 2, 5]) {
      const settle = springSettleTime({ omega0: 10, zeta });
      expect(settle).toBeGreaterThan(0);
      expect(Math.abs(1 - springStepAt(10, zeta, settle))).toBeLessThan(1e-3);
      // The scan runs on a 1/240 s grid.
      expect(settle * 240).toBeCloseTo(Math.round(settle * 240), 6);
      const before = settle - 1 / 240;
      const h = 1e-6;
      const velocity =
        (springStepAt(10, zeta, before + h) - springStepAt(10, zeta, before - h)) / (2 * h);
      expect(Math.abs(1 - springStepAt(10, zeta, before)) >= 1e-3 || velocity >= 1e-3).toBe(true);
    }
  });

  test('more damping above critical settles later; a looser epsilon settles sooner', () => {
    expect(springSettleTime({ omega0: 10, zeta: 3 })).toBeGreaterThan(
      springSettleTime({ omega0: 10, zeta: 1 }),
    );
    expect(springSettleTime({ omega0: 10, zeta: 2 }, 1e-2)).toBeLessThan(
      springSettleTime({ omega0: 10, zeta: 2 }, 1e-4),
    );
  });

  test('rejects an epsilon outside (0, 1)', () => {
    for (const epsilon of [0, 1, -1, Number.NaN])
      expect(() => springSettleTime({ omega0: 10, zeta: 1 }, epsilon)).toThrow(RangeError);
  });

  // A critically damped spring with an ω0 of 0 never settles, so the scan for it would not end.
  test('rejects an ω0 or ζ that is not a finite number above 0', () => {
    for (const spring of [
      { omega0: 0, zeta: 1 },
      { omega0: 10, zeta: 0 },
      { omega0: Number.NaN, zeta: 1 },
      { omega0: Number.POSITIVE_INFINITY, zeta: 2 },
      { omega0: 10, zeta: Number.NaN },
      { omega0: 10, zeta: Number.POSITIVE_INFINITY },
      { omega0: -10, zeta: 1 },
    ]) {
      expect(() => springSettleTime(spring)).toThrow(RangeError);
    }
  });
});

describe('compileTiming and timingAt', () => {
  test('cubicBezier ease at x=0.5', () => {
    const tbl = compileTiming({ duration: 1, easing: { cubicBezier: [0.25, 0.1, 0.25, 1] } }, 1);
    expect(timingAt(tbl.samples, 0, 1, 0.5)).toBeCloseTo(0.8024, 3);
  });

  test('delay and end clamp', () => {
    const tbl = compileTiming({ duration: 0.3, easing: 'easeOutCubic', delay: 0.1 }, 0.3);
    expect(timingAt(tbl.samples, tbl.delay, tbl.duration, 0.05)).toBe(0);
    expect(timingAt(tbl.samples, tbl.delay, tbl.duration, 9)).toBe(1);
  });

  test('spring + duration is rejected', () => {
    expect(() => compileTiming({ duration: 1, spring: { duration: 0.4 } }, 1)).toThrow(RangeError);
  });

  test('spring + easing is rejected', () => {
    expect(() => compileTiming({ easing: 'easeInQuad', spring: { duration: 0.4 } }, 1)).toThrow(
      RangeError,
    );
  });

  test('defaults: the default duration, no delay, linear easing, 120 samples per second', () => {
    const tbl = compileTiming({}, 0.5);
    expect(tbl.delay).toBe(0);
    expect(tbl.duration).toBe(0.5);
    expect(tbl.samples).toBeInstanceOf(Float32Array);
    expect(tbl.samples.length).toBe(61);
    expect(tbl.samples[0]).toBe(0);
    expect(tbl.samples[60]).toBe(1);
    expect(timingAt(tbl.samples, 0, 0.5, 0.125)).toBeCloseTo(0.25, 6);
  });

  test('samplesPerSecond sets the table density', () => {
    expect(compileTiming({ duration: 1 }, 1, 10).samples.length).toBe(11);
    expect(compileTiming({ duration: 0.004 }, 1).samples.length).toBe(2);
  });

  test('every Penner name compiles to a curve from 0 to 1', () => {
    expect(PENNER_NAMES.length).toBe(31);
    for (const name of PENNER_NAMES) {
      const tbl = compileTiming({ duration: 1, easing: name }, 1);
      expect(tbl.samples[0]).toBeCloseTo(0, 6);
      expect(tbl.samples[tbl.samples.length - 1]).toBeCloseTo(1, 6);
    }
  });

  test('a named easing is the @flare-engine/math curve of that name', () => {
    const references = [
      ['easeInQuad', easeInQuad],
      ['easeInOutSine', easeInOutSine],
      ['easeOutBack', easeOutBack],
      ['easeOutElastic', easeOutElastic],
      ['easeInOutBounce', easeInOutBounce],
    ] as const;
    for (const [name, reference] of references) {
      const tbl = compileTiming({ duration: 1, easing: name }, 1);
      for (const x of [0, 0.25, 0.5, 0.75, 1]) {
        expect(timingAt(tbl.samples, 0, 1, x)).toBeCloseTo(reference(x), 5);
      }
    }
  });

  test('the misnamed spring easings and unknown names are rejected', () => {
    for (const name of ['springIn', 'springOut', 'springInOut', 'step', 'nope', 'toString']) {
      expect(() => compileTiming({ easing: name as EasingName }, 1)).toThrow(RangeError);
    }
  });

  test('timingAt interpolates linearly between samples', () => {
    const samples = new Float32Array([0, 0.5, 0.25, 1]);
    expect(timingAt(samples, 0, 3, 0)).toBe(0);
    expect(timingAt(samples, 0, 3, 0.5)).toBe(0.25);
    expect(timingAt(samples, 0, 3, 1.5)).toBe(0.375);
    expect(timingAt(samples, 0, 3, 3)).toBe(1);
    expect(timingAt(samples, 1, 3, 2.5)).toBe(0.375);
  });

  test('a zero duration jumps to the end once the delay has passed', () => {
    const tbl = compileTiming({ duration: 0, delay: 0.2 }, 1);
    expect(tbl.duration).toBe(0);
    expect(timingAt(tbl.samples, tbl.delay, tbl.duration, 0.1)).toBe(0);
    expect(timingAt(tbl.samples, tbl.delay, tbl.duration, 0.2)).toBe(1);
  });

  test('cubicBezier: linear control points, endpoints and a steep curve', () => {
    const linear = compileTiming({ duration: 1, easing: { cubicBezier: [0, 0, 1, 1] } }, 1);
    for (const x of [0, 0.1, 0.5, 0.9, 1]) {
      expect(timingAt(linear.samples, 0, 1, x)).toBeCloseTo(x, 5);
    }
    // x'(u) vanishes at u = 0.5 here, which is where Newton has to hand over to bisection.
    const steep = compileTiming({ duration: 1, easing: { cubicBezier: [1, 0, 0, 1] } }, 1);
    expect(steep.samples[0]).toBe(0);
    expect(steep.samples[steep.samples.length - 1]).toBe(1);
    expect(timingAt(steep.samples, 0, 1, 0.5)).toBeCloseTo(0.5, 3);
    for (let i = 1; i < steep.samples.length; i++) {
      expect(steep.samples[i]!).toBeGreaterThanOrEqual(steep.samples[i - 1]!);
    }
  });

  test('cubicBezier: y may leave 0..1, x may not', () => {
    const overshoot = compileTiming(
      { duration: 1, easing: { cubicBezier: [0.34, 1.56, 0.64, 1] } },
      1,
    );
    expect(Math.max(...overshoot.samples)).toBeGreaterThan(1);
    for (const curve of [
      [-0.1, 0, 1, 1],
      [0, 0, 1.1, 1],
      [0, Number.NaN, 1, 1],
    ] as const) {
      expect(() => compileTiming({ easing: { cubicBezier: curve } }, 1)).toThrow(RangeError);
    }
  });

  test('a spring table lasts its settle time and ends exactly on 1', () => {
    const spec = { duration: 0.4, bounce: 0.3 };
    const tbl = compileTiming({ spring: spec, delay: 0.05 }, 9);
    const resolved = resolveSpring(spec);
    expect(tbl.delay).toBe(0.05);
    expect(tbl.duration).toBe(springSettleTime(resolved));
    expect(tbl.samples[0]).toBe(0);
    expect(tbl.samples[tbl.samples.length - 1]).toBe(1);
    expect(Math.max(...tbl.samples)).toBeGreaterThan(1);
    for (const t of [0.05, 0.1, 0.2, 0.33]) {
      expect(timingAt(tbl.samples, tbl.delay, tbl.duration, tbl.delay + t)).toBeCloseTo(
        springStepAt(resolved.omega0, resolved.zeta, t),
        2,
      );
    }
  });

  test('a barely underdamped spring table reaches its last sample without a jump', () => {
    for (const bounce of [0.001, 0.02, 0.3]) {
      const spec = { duration: 0.4, bounce };
      const { omega0, zeta } = resolveSpring(spec);
      const { samples, duration } = compileTiming({ spring: spec }, 9);
      const last = samples.length - 1;
      // The sample before the last is one interval short of the settle time, where the envelope
      // is that much wider than epsilon.
      const envelope = 1e-3 * Math.exp((zeta * omega0 * duration) / last);
      expect(Math.abs(samples[last]! - samples[last - 1]!)).toBeLessThanOrEqual(envelope);
      expect(envelope).toBeLessThan(1.2e-3);
    }
  });

  test('an easing that is neither a name nor a cubic bezier is a RangeError', () => {
    const shape = (got: string) =>
      `compileTiming: easing must be an easing name or { cubicBezier: [x1, y1, x2, y2] }, got ${got}`;
    const compile = (easing: unknown) => () =>
      compileTiming({ easing } as Parameters<typeof compileTiming>[0], 1);
    expect(messageOf(compile({}))).toBe(shape('an object'));
    expect(messageOf(compile(5))).toBe(shape('5'));
    expect(messageOf(compile({ cubicBezier: null }))).toBe(shape('an object'));
    expect(messageOf(compile('bogus'))).toBe('compileTiming: unknown easing "bogus"');
    expect(messageOf(compile({ cubicBezier: [0, 0, 2, 1] }))).toBe(
      'compileTiming: cubicBezier needs x1 and x2 in 0..1 and finite y1 and y2, got [0, 0, 2, 1]',
    );
  });

  test('rejects a negative or non-finite duration, delay or sample rate', () => {
    expect(() => compileTiming({ duration: -1 }, 1)).toThrow(RangeError);
    expect(() => compileTiming({}, Number.NaN)).toThrow(RangeError);
    expect(() => compileTiming({ delay: -0.1 }, 1)).toThrow(RangeError);
    expect(() => compileTiming({ delay: Number.POSITIVE_INFINITY }, 1)).toThrow(RangeError);
    expect(() => compileTiming({}, 1, 0)).toThrow(RangeError);
  });
});

describe('timingToCssLinear', () => {
  test('emits a linear() with 0 first and 1 last', () => {
    expect(timingToCssLinear(compileTiming({ duration: 0.2 }, 0.2))).toMatch(
      /^linear\(0(, [\d.]+)+, 1\)$/,
    );
  });

  test('emits every sample when the table fits', () => {
    const css = timingToCssLinear(compileTiming({ duration: 0.1 }, 0.1, 40));
    expect(css).toBe('linear(0, 0.25, 0.5, 0.75, 1)');
  });

  test('maxPoints caps the stop count by resampling evenly', () => {
    const tbl = compileTiming({ duration: 2, easing: 'easeInQuad' }, 2);
    expect(tbl.samples.length).toBe(241);
    expect(timingToCssLinear(tbl).split(', ').length).toBe(64);
    expect(timingToCssLinear(tbl, 5)).toBe('linear(0, 0.0625, 0.25, 0.5625, 1)');
    expect(timingToCssLinear(tbl, 2)).toBe('linear(0, 1)');
  });

  test('keeps overshoot, which linear() allows', () => {
    const css = timingToCssLinear(compileTiming({ spring: { duration: 0.4, bounce: 0.4 } }, 1));
    const stops = css.slice('linear('.length, -1).split(', ').map(Number);
    expect(stops[0]).toBe(0);
    expect(stops[stops.length - 1]).toBe(1);
    expect(Math.max(...stops)).toBeGreaterThan(1);
    expect(css).not.toMatch(/\de/);
  });

  test('rejects fewer than two points', () => {
    expect(() => timingToCssLinear(compileTiming({}, 1), 1)).toThrow(RangeError);
  });
});
