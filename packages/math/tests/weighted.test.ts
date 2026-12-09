import { describe, expect, it } from 'bun:test';
import { SeededRNG, weightedIndex, weightedIndexBy, weightedPick } from '../src/index.js';

// Known-answer band table for weights [10,3,7,1,5] (total 26): each roll maps to
// the half-open cumulative band [prev,cum) it lands in — derived from the weighted
// semantics, independent of the implementation under test.
const BANDS: readonly (readonly [number, number])[] = [
  [0, 0],
  [0.1, 0],
  [0.384, 0],
  [0.385, 1],
  [0.4, 1],
  [0.5, 2],
  [0.75, 2],
  [0.8, 3],
  [0.99, 4],
  [0.999999, 4],
];

// Rolls spanning [0, 1), ending on the largest double below 1.
const ROLLS: readonly number[] = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1 - 2 ** -53];

describe('weightedIndex', () => {
  it('empty array returns 0', () => {
    expect(weightedIndex([], 0.5)).toBe(0);
  });

  it('all-zero weights returns 0', () => {
    expect(weightedIndex([0, 0, 0], 0.5)).toBe(0);
  });

  it('single weight always returns 0', () => {
    expect(weightedIndex([10], 0)).toBe(0);
    expect(weightedIndex([10], 0.99)).toBe(0);
  });

  it('uniform weights distribute evenly', () => {
    const weights = [1, 1, 1, 1];
    const counts = [0, 0, 0, 0];
    const rng = new SeededRNG(0xbeef);
    for (let i = 0; i < 4000; i++) {
      const idx = weightedIndex(weights, rng.next());
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    for (const c of counts) {
      expect(c).toBeGreaterThan(800);
      expect(c).toBeLessThan(1200);
    }
  });

  it('skewed weights favor heavy entry', () => {
    const weights = [1, 99];
    const counts = [0, 0];
    const rng = new SeededRNG(0xcafe);
    for (let i = 0; i < 1000; i++) {
      const idx = weightedIndex(weights, rng.next());
      counts[idx] = (counts[idx] ?? 0) + 1;
    }
    expect(counts[1]).toBeGreaterThan(counts[0]! * 50);
  });

  it('roll=0 always picks first non-zero weight', () => {
    expect(weightedIndex([0, 5, 10], 0)).toBe(1);
    expect(weightedIndex([5, 5, 10], 0)).toBe(0);
  });

  it('lands in the correct cumulative band (known-answer table)', () => {
    const weights = [10, 3, 7, 1, 5];
    for (const [roll, want] of BANDS) {
      expect(weightedIndex(weights, roll)).toBe(want);
    }
  });

  it('a roll of 1, past every band, falls through to the last index', () => {
    // target = 26 is not below the final cumulative weight 26, so no band claims it.
    expect(weightedIndex([10, 3, 7, 1, 5], 1)).toBe(4);
  });
});

describe('weightedIndexBy', () => {
  it('empty array returns 0', () => {
    expect(weightedIndexBy([], (x: number) => x, 0.5)).toBe(0);
  });

  it('all-zero accessor weights return 0', () => {
    expect(weightedIndexBy([{ w: 0 }, { w: 0 }], (x) => x.w, 0.5)).toBe(0);
  });

  it('picks by accessor weight', () => {
    const items = [{ w: 0 }, { w: 10 }, { w: 0 }];
    for (const roll of ROLLS) {
      expect([roll, weightedIndexBy(items, (x) => x.w, roll)]).toEqual([roll, 1]);
    }
  });

  it('a roll of 1, past every band, falls through to the last index', () => {
    expect(weightedIndexBy([{ w: 2 }, { w: 5 }, { w: 3 }], (x) => x.w, 1)).toBe(2);
  });

  it('matches weightedIndex when weights extracted', () => {
    const weights = [2, 5, 3];
    const items = weights.map((w) => ({ w }));
    const rng = new SeededRNG(0x1234);
    for (let i = 0; i < 500; i++) {
      const roll = rng.next();
      expect(weightedIndexBy(items, (x) => x.w, roll)).toBe(weightedIndex(weights, roll));
    }
  });
});

describe('weightedPick', () => {
  it('returns undefined for empty array', () => {
    expect(weightedPick([], (x: number) => x, 0.5)).toBeUndefined();
  });

  it('returns the item at the weighted index', () => {
    const items = [
      { name: 'a', w: 0 },
      { name: 'b', w: 10 },
      { name: 'c', w: 0 },
    ];
    for (const roll of ROLLS) {
      expect([roll, weightedPick(items, (x) => x.w, roll)?.name]).toEqual([roll, 'b']);
    }
  });

  it('returns the last item when the roll falls through every band', () => {
    const items = [
      { name: 'a', w: 1 },
      { name: 'b', w: 1 },
    ];
    expect(weightedPick(items, (x) => x.w, 1)?.name).toBe('b');
  });

  it('single item always returned', () => {
    expect(weightedPick(['only'], () => 1, 0.0)).toBe('only');
    expect(weightedPick(['only'], () => 1, 0.99)).toBe('only');
  });

  it('all items reachable with appropriate rolls', () => {
    const items = [{ v: 'x' }, { v: 'y' }, { v: 'z' }];
    const reached = new Set<string>();
    const rng = new SeededRNG(0xface);
    for (let i = 0; i < 300; i++) {
      const picked = weightedPick(items, () => 1, rng.next());
      if (picked !== undefined) reached.add(picked.v);
    }
    expect(reached.size).toBe(3);
  });
});
