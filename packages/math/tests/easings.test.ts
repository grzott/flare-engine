import { describe, expect, it } from 'bun:test';
import type { EasingFn } from '../src/index.js';
import * as math from '../src/index.js';
import {
  easeInBack,
  easeInBounce,
  easeInCirc,
  easeInCubic,
  easeInElastic,
  easeInExpo,
  easeInOutBack,
  easeInOutBounce,
  easeInOutCirc,
  easeInOutCubic,
  easeInOutElastic,
  easeInOutExpo,
  easeInOutQuad,
  easeInOutQuart,
  easeInOutQuint,
  easeInOutSine,
  easeInQuad,
  easeInQuart,
  easeInQuint,
  easeInSine,
  easeOutBack,
  easeOutBounce,
  easeOutCirc,
  easeOutCubic,
  easeOutElastic,
  easeOutExpo,
  easeOutQuad,
  easeOutQuart,
  easeOutQuint,
  easeOutSine,
  linear,
  step,
} from '../src/index.js';

const allEasings: [string, EasingFn][] = [
  ['linear', linear],
  ['step', step],
  ['easeInQuad', easeInQuad],
  ['easeOutQuad', easeOutQuad],
  ['easeInOutQuad', easeInOutQuad],
  ['easeInCubic', easeInCubic],
  ['easeOutCubic', easeOutCubic],
  ['easeInOutCubic', easeInOutCubic],
  ['easeInQuart', easeInQuart],
  ['easeOutQuart', easeOutQuart],
  ['easeInOutQuart', easeInOutQuart],
  ['easeInQuint', easeInQuint],
  ['easeOutQuint', easeOutQuint],
  ['easeInOutQuint', easeInOutQuint],
  ['easeInSine', easeInSine],
  ['easeOutSine', easeOutSine],
  ['easeInOutSine', easeInOutSine],
  ['easeInExpo', easeInExpo],
  ['easeOutExpo', easeOutExpo],
  ['easeInOutExpo', easeInOutExpo],
  ['easeInCirc', easeInCirc],
  ['easeOutCirc', easeOutCirc],
  ['easeInOutCirc', easeInOutCirc],
  ['easeInBack', easeInBack],
  ['easeOutBack', easeOutBack],
  ['easeInOutBack', easeInOutBack],
  ['easeInElastic', easeInElastic],
  ['easeOutElastic', easeOutElastic],
  ['easeInOutElastic', easeInOutElastic],
  ['easeInBounce', easeInBounce],
  ['easeOutBounce', easeOutBounce],
  ['easeInOutBounce', easeInOutBounce],
];

describe('easings — boundary tests', () => {
  for (const [name, fn] of allEasings) {
    if (name === 'step') {
      // step is special: f(0) = 0, f(1) = 1, but f(<1) = 0
      it(`${name}(0) ≈ 0`, () => expect(fn(0)).toBeCloseTo(0, 4));
      it(`${name}(1) = 1`, () => expect(fn(1)).toBeCloseTo(1, 4));
      continue;
    }
    it(`${name}(0) ≈ 0`, () => expect(fn(0)).toBeCloseTo(0, 4));
    it(`${name}(1) ≈ 1`, () => expect(fn(1)).toBeCloseTo(1, 4));
  }
});

describe('easings — monotonicity for standard curves', () => {
  const monotonic: EasingFn[] = [
    linear,
    easeInQuad,
    easeOutQuad,
    easeInOutQuad,
    easeInCubic,
    easeOutCubic,
    easeInOutCubic,
    easeInQuart,
    easeOutQuart,
    easeInOutQuart,
    easeInQuint,
    easeOutQuint,
    easeInOutQuint,
    easeInSine,
    easeOutSine,
    easeInOutSine,
    easeInExpo,
    easeOutExpo,
    easeInOutExpo,
    easeInCirc,
    easeOutCirc,
    easeInOutCirc,
  ];
  for (const fn of monotonic) {
    it(`${fn.name} is monotonically non-decreasing`, () => {
      let prev = fn(0);
      for (let i = 1; i <= 100; i++) {
        const curr = fn(i / 100);
        expect(curr).toBeGreaterThanOrEqual(prev - 1e-10);
        prev = curr;
      }
    });
  }
});

describe('easings — midpoint tests', () => {
  it('linear(0.5) = 0.5', () => expect(linear(0.5)).toBeCloseTo(0.5));
  it('easeInOutQuad(0.5) = 0.5', () => expect(easeInOutQuad(0.5)).toBeCloseTo(0.5));
  it('easeInOutCubic(0.5) = 0.5', () => expect(easeInOutCubic(0.5)).toBeCloseTo(0.5));
  it('easeInOutSine(0.5) = 0.5', () => expect(easeInOutSine(0.5)).toBeCloseTo(0.5));
});

// Known answers at t = 0.25 and t = 0.75, worked from the published Penner /
// easings.net closed forms rather than read back from this package. The
// polynomial and bounce rows are exact dyadic fractions.
const knownAnswers: [string, EasingFn, number, number][] = [
  ['linear', linear, 0.25, 0.75],
  ['easeInQuad', easeInQuad, 0.0625, 0.5625],
  ['easeOutQuad', easeOutQuad, 0.4375, 0.9375],
  ['easeInOutQuad', easeInOutQuad, 0.125, 0.875],
  ['easeInCubic', easeInCubic, 0.015625, 0.421875],
  ['easeOutCubic', easeOutCubic, 0.578125, 0.984375],
  ['easeInOutCubic', easeInOutCubic, 0.0625, 0.9375],
  ['easeInQuart', easeInQuart, 0.00390625, 0.31640625],
  ['easeOutQuart', easeOutQuart, 0.68359375, 0.99609375],
  ['easeInOutQuart', easeInOutQuart, 0.03125, 0.96875],
  ['easeInQuint', easeInQuint, 0.0009765625, 0.2373046875],
  ['easeOutQuint', easeOutQuint, 0.7626953125, 0.9990234375],
  ['easeInOutQuint', easeInOutQuint, 0.015625, 0.984375],
  ['easeInSine', easeInSine, 0.0761204675, 0.6173165676],
  ['easeOutSine', easeOutSine, 0.3826834324, 0.9238795325],
  ['easeInOutSine', easeInOutSine, 0.1464466094, 0.8535533906],
  ['easeInExpo', easeInExpo, 0.0055242717, 0.1767766953],
  ['easeOutExpo', easeOutExpo, 0.8232233047, 0.9944757283],
  ['easeInOutExpo', easeInOutExpo, 0.015625, 0.984375],
  ['easeInCirc', easeInCirc, 0.0317541634, 0.3385621722],
  ['easeOutCirc', easeOutCirc, 0.6614378278, 0.9682458366],
  ['easeInOutCirc', easeInOutCirc, 0.0669872981, 0.9330127019],
  ['easeInBack', easeInBack, -0.0641365625, 0.1825903125],
  ['easeOutBack', easeOutBack, 0.8174096875, 1.0641365625],
  ['easeInOutBack', easeInOutBack, -0.0996818437, 1.0996818437],
  ['easeInElastic', easeInElastic, -0.0055242717, 0.0883883476],
  ['easeOutElastic', easeOutElastic, 0.9116116524, 1.0055242717],
  ['easeInOutElastic', easeInOutElastic, 0.0119694444, 0.9880305556],
  ['easeInBounce', easeInBounce, 0.02734375, 0.52734375],
  ['easeOutBounce', easeOutBounce, 0.47265625, 0.97265625],
  ['easeInOutBounce', easeInOutBounce, 0.1171875, 0.8828125],
];

describe('easings — known answers', () => {
  for (const [name, fn, atQuarter, atThreeQuarters] of knownAnswers) {
    it(`${name}(0.25) = ${atQuarter}`, () => expect(fn(0.25)).toBeCloseTo(atQuarter, 9));
    it(`${name}(0.75) = ${atThreeQuarters}`, () =>
      expect(fn(0.75)).toBeCloseTo(atThreeQuarters, 9));
  }

  it('easeOutBounce(0.5) = 0.765625', () => expect(easeOutBounce(0.5)).toBeCloseTo(0.765625, 9));
  it('easeInBack(0.5) undershoots to -0.0876975', () =>
    expect(easeInBack(0.5)).toBeCloseTo(-0.0876975, 9));

  it('step holds 0 for every t below 1', () => {
    expect(step(0.25)).toBe(0);
    expect(step(0.5)).toBe(0);
    expect(step(0.75)).toBe(0);
    expect(step(0.999)).toBe(0);
  });
});

describe('easings — the misnamed spring aliases are removed', () => {
  for (const name of ['springIn', 'springOut', 'springInOut']) {
    it(`${name} is not exported`, () => expect(name in math).toBe(false));
  }
});

describe('easings count', () => {
  it('the package exports exactly the 32 named easing functions', () => {
    const exported = Object.keys(math)
      .filter((name) => /^(ease|linear$|step$)/.test(name))
      .sort();
    expect(exported).toEqual(allEasings.map(([name]) => name).sort());
    expect(exported.length).toBe(32);
  });
});
