import { describe, expect, test } from 'bun:test';
import { createStream, nextUnit, type PrngStream } from '../../src/core/prng';

const draw = (st: PrngStream, n: number): number[] => {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(nextUnit(st));
  return out;
};

const CONCERNS = ['sites', 'velocity', 'timing', 'noise'] as const;

describe('createStream / nextUnit', () => {
  // The literals come from a separate mulberry32 written in BigInt arithmetic, seeded with
  // `seed ^ salt` as a uint32. A change to a salt, the increment, a shift or a multiplier moves
  // them, and with them the look of every seeded effect.
  test('the draws of a seed and concern are the documented mulberry32 sequence', () => {
    const st = createStream(1, 'sites');
    expect(st.s).toBe(-1640531528);
    expect(draw(st, 4)).toEqual([
      0.18967728852294385, 0.31778763560578227, 0.7830808095168322, 0.5346624867524952,
    ]);
    expect(st.s).toBe(1390764428);
  });

  test('each concern has its own salt', () => {
    expect(createStream(1, 'velocity').s).toBe(-2048144790);
    expect(createStream(1, 'timing').s).toBe(-1028477388);
    expect(createStream(1, 'noise').s).toBe(668265262);
    expect(nextUnit(createStream(1, 'velocity'))).toBe(0.6375652139540762);
    expect(nextUnit(createStream(1, 'timing'))).toBe(0.0203582551330328);
    expect(nextUnit(createStream(1, 'noise'))).toBe(0.838685640366748);
  });

  test('the same seed and concern give the same 1,000 values', () => {
    for (const concern of CONCERNS) {
      expect(draw(createStream(7, concern), 1000)).toEqual(draw(createStream(7, concern), 1000));
    }
  });

  test('different concerns of one seed give different sequences', () => {
    for (let a = 0; a < CONCERNS.length; a++) {
      for (let b = a + 1; b < CONCERNS.length; b++) {
        expect(draw(createStream(7, CONCERNS[a]!), 1000)).not.toEqual(
          draw(createStream(7, CONCERNS[b]!), 1000),
        );
      }
    }
  });

  test('different seeds give different sequences', () => {
    expect(draw(createStream(1, 'sites'), 1000)).not.toEqual(draw(createStream(2, 'sites'), 1000));
  });

  test('every value is in [0, 1)', () => {
    for (const seed of [0, 1, 2, 3, 0x7fffffff, 0xffffffff]) {
      for (const concern of CONCERNS) {
        for (const value of draw(createStream(seed, concern), 1000)) {
          expect(value).toBeGreaterThanOrEqual(0);
          expect(value).toBeLessThan(1);
        }
      }
    }
  });

  test('the state is one int32, so a stream can be copied and resumed', () => {
    const st = createStream(3, 'noise');
    draw(st, 10);
    expect(Number.isInteger(st.s)).toBe(true);
    expect(st.s | 0).toBe(st.s);
    const copy: PrngStream = { s: st.s };
    expect(draw(copy, 100)).toEqual(draw(st, 100));
  });

  test('the values spread over the unit interval: each tenth gets its share of 1,000 draws', () => {
    const values = draw(createStream(1, 'sites'), 1000);
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
    expect(Math.abs(mean - 0.5)).toBeLessThan(0.05);
    const tenths = new Array<number>(10).fill(0);
    for (const value of values) tenths[Math.floor(value * 10)]! += 1;
    // 100 expected per tenth with a standard deviation of 9.5, so 60..140 is about 4σ either way.
    for (const count of tenths) {
      expect(count).toBeGreaterThanOrEqual(60);
      expect(count).toBeLessThanOrEqual(140);
    }
  });
});
