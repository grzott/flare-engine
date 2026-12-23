import { describe, expect, test } from 'bun:test';
import { countAllocations } from '../src/alloc.js';

describe('countAllocations', () => {
  test('counts a typed array allocated on every call', () => {
    const kept: Float32Array[] = [];
    const allocate = (): void => {
      kept.push(new Float32Array(2));
    };
    for (let i = 0; i < 1_000; i++) allocate();
    kept.length = 0;

    const created = countAllocations(allocate, 200);
    expect(created).toBeGreaterThanOrEqual(200);
    // The heap readings create objects of their own, which must not be in the count.
    expect(created).toBeLessThan(240);
  });

  test('counts a typed array that is dropped as soon as the call returns', () => {
    let sum = 0;
    const scratch = (i: number): Float32Array => {
      const pair = new Float32Array(2);
      pair[0] = i;
      return pair;
    };
    let i = 0;
    const allocate = (): void => {
      sum += scratch(i++).length;
    };
    for (let n = 0; n < 1_000; n++) allocate();

    expect(countAllocations(allocate, 200)).toBeGreaterThanOrEqual(200);
    expect(sum).toBeGreaterThan(0);
  });

  test('a no-op is 0', () => {
    const noop = (): void => {};
    for (let i = 0; i < 1_000; i++) noop();

    expect(countAllocations(noop, 200)).toBe(0);
  });

  test('a call that only writes into a preallocated buffer is 0', () => {
    const out = new Float32Array(64);
    let i = 0;
    const write = (): void => {
      out[i++ % out.length] = i;
    };
    for (let n = 0; n < 1_000; n++) write();

    expect(countAllocations(write, 200)).toBe(0);
  });

  test('defaults to windows of 200 calls', () => {
    let calls = 0;
    countAllocations(() => {
      calls++;
    });
    expect(calls).toBeGreaterThanOrEqual(200);
    expect(calls % 200).toBe(0);
  });

  test('runs at most 20 windows', () => {
    const kept: Float32Array[] = [];
    let calls = 0;
    countAllocations(() => {
      calls++;
      kept.push(new Float32Array(2));
    }, 50);
    expect(calls).toBe(1_000);
  });

  test('does not report a one-off allocation', () => {
    const kept: Float32Array[] = [];
    let calls = 0;
    const allocateOnce = (): void => {
      if (calls++ === 0) for (let i = 0; i < 100; i++) kept.push(new Float32Array(2));
    };

    expect(countAllocations(allocateOnce, 200)).toBe(0);
    expect(kept.length).toBe(100);
  });

  // On Bun 1.4 the cost of a reading varies by more than these windows create, so subtracted as
  // one total it cancelled the real objects and read 0.
  test('counts a window that creates fewer objects than a reading does', () => {
    for (const every of [200, 100, 50, 20]) {
      const kept: Float32Array[] = [];
      let calls = 0;
      const allocateSome = (): void => {
        if (calls++ % every === 0) kept.push(new Float32Array(2));
      };
      for (let i = 0; i < 2_000; i++) allocateSome();

      expect(countAllocations(allocateSome, 200)).toBe(200 / every);
    }
  });

  test('counts object literals, arrays and closures', () => {
    const kept: unknown[] = [];
    let i = 0;
    const makers: (() => unknown)[] = [() => ({ x: i }), () => [i], () => () => i];
    for (const make of makers) {
      const allocate = (): void => {
        i++;
        kept.push(make());
      };
      for (let n = 0; n < 1_000; n++) allocate();
      kept.length = 0;

      expect(countAllocations(allocate, 200)).toBeGreaterThanOrEqual(200);
    }
  });

  test('refuses a window that is not a positive integer', () => {
    const noop = (): void => {};
    expect(() => countAllocations(noop, 0)).toThrow(RangeError);
    expect(() => countAllocations(noop, -1)).toThrow(RangeError);
    expect(() => countAllocations(noop, 1.5)).toThrow(RangeError);
    expect(() => countAllocations(noop, Number.NaN)).toThrow(RangeError);
  });
});
