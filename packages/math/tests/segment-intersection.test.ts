import { describe, expect, test } from 'bun:test';
import {
  segmentIntersection,
  segmentIntersectionInto,
  segmentsIntersect,
} from '../src/intersection.js';

/**
 * The rest of `intersection.ts` answers *whether* things intersect. These cover
 * *where* two segments cross, and the cases where "where" has no answer.
 */

describe('segmentIntersection', () => {
  test('crossing segments meet at the expected point', () => {
    // A vertical and a horizontal segment through (5, 5).
    expect(segmentIntersection(5, 0, 5, 10, 0, 5, 10, 5)).toEqual({ x: 5, y: 5 });
  });

  test('diagonals of a square meet at its centre', () => {
    const hit = segmentIntersection(0, 0, 10, 10, 0, 10, 10, 0);
    expect(hit).not.toBeNull();
    expect(hit!.x).toBeCloseTo(5, 12);
    expect(hit!.y).toBeCloseTo(5, 12);
  });

  test('a crossing off the x = y diagonal keeps its axes apart', () => {
    // (0,0)→(8,4) is y = x/2 and (0,3)→(8,1) is y = 3 - x/4; they meet at
    // x/2 = 3 - x/4 ⇒ x = 4, y = 2, halfway along both.
    expect(segmentIntersection(0, 0, 8, 4, 0, 3, 8, 1)).toEqual({ x: 4, y: 2 });
    expect(segmentIntersectionInto(0, 0, 8, 4, 0, 3, 8, 1, { x: 0, y: 0 })).toEqual({ x: 4, y: 2 });
  });

  test('segments that would cross only if extended do not intersect', () => {
    // The classic false positive from testing infinite lines instead of
    // segments: these lines cross at (5,5), but neither segment reaches it.
    expect(segmentIntersection(0, 0, 2, 2, 10, 0, 8, 2)).toBeNull();
  });

  test('touching at an endpoint counts as an intersection', () => {
    expect(segmentIntersection(0, 0, 5, 5, 5, 5, 10, 0)).toEqual({ x: 5, y: 5 });
  });

  test('a T-junction intersects at the touching point', () => {
    expect(segmentIntersection(0, 5, 10, 5, 5, 5, 5, 15)).toEqual({ x: 5, y: 5 });
  });

  test('parallel segments never intersect', () => {
    expect(segmentIntersection(0, 0, 10, 0, 0, 5, 10, 5)).toBeNull();
  });

  test('collinear overlap returns null — there is no single point', () => {
    // They do overlap, but at infinitely many points, so there is nothing to
    // write into `out`. segmentsIntersect is the function for this question.
    expect(segmentIntersection(0, 0, 10, 0, 5, 0, 15, 0)).toBeNull();
    expect(segmentsIntersect(0, 0, 10, 0, 5, 0, 15, 0)).toBe(true);
  });

  test('collinear but disjoint segments do not intersect either way', () => {
    expect(segmentIntersection(0, 0, 5, 0, 10, 0, 15, 0)).toBeNull();
    expect(segmentsIntersect(0, 0, 5, 0, 10, 0, 15, 0)).toBe(false);
  });
});

describe('segmentIntersectionInto', () => {
  test('writes into the caller buffer and returns it', () => {
    const out = { x: 0, y: 0 };
    const result = segmentIntersectionInto(5, 0, 5, 10, 0, 5, 10, 5, out);
    expect(result).toBe(out);
    expect(out).toEqual({ x: 5, y: 5 });
  });

  test('leaves the buffer untouched when there is no intersection', () => {
    // A caller reusing one buffer across many probes must be able to trust that
    // a null result did not scribble on it.
    const out = { x: -1, y: -2 };
    expect(segmentIntersectionInto(0, 0, 1, 0, 0, 5, 1, 5, out)).toBeNull();
    expect(out).toEqual({ x: -1, y: -2 });
  });

  test('agrees with the allocating twin', () => {
    const out = { x: 0, y: 0 };
    const a = segmentIntersectionInto(0, 0, 10, 10, 0, 10, 10, 0, out);
    const b = segmentIntersection(0, 0, 10, 10, 0, 10, 10, 0);
    expect(a).toEqual(b!);
  });
});

describe('segmentsIntersect — collinear handling', () => {
  test('vertical collinear overlap is detected', () => {
    // Projecting onto the dominant axis is what keeps this exact: projecting
    // onto x would compare zero-width intervals.
    expect(segmentsIntersect(0, 0, 0, 10, 0, 5, 0, 15)).toBe(true);
    expect(segmentsIntersect(0, 0, 0, 5, 0, 10, 0, 15)).toBe(false);
  });

  test('collinear segments touching at exactly one endpoint overlap', () => {
    expect(segmentsIntersect(0, 0, 5, 0, 5, 0, 10, 0)).toBe(true);
  });

  test('parallel but not collinear is false', () => {
    expect(segmentsIntersect(0, 0, 10, 0, 0, 1, 10, 1)).toBe(false);
  });

  test('answers true exactly where segmentIntersection finds a point, on non-collinear pairs', () => {
    type Pair = [number, number, number, number, number, number, number, number];
    const cases: [Pair, boolean][] = [
      [[5, 0, 5, 10, 0, 5, 10, 5], true], // perpendicular cross
      [[0, 0, 10, 10, 0, 10, 10, 0], true], // diagonals of a square
      [[0, 0, 2, 2, 10, 0, 8, 2], false], // would cross only if extended
      [[0, 0, 10, 0, 0, 5, 10, 5], false], // parallel
      [[0, 0, 5, 5, 5, 5, 10, 0], true], // shared endpoint
    ];
    for (const [c, hit] of cases) {
      expect([c, segmentsIntersect(...c)]).toEqual([c, hit]);
      expect([c, segmentIntersection(...c) !== null]).toEqual([c, hit]);
    }
  });

  test('a zero-length segment intersects only when its point lies on the other segment', () => {
    // A point on the other segment, and a point off it.
    expect(segmentsIntersect(5, 5, 5, 5, 0, 5, 10, 5)).toBe(true);
    expect(segmentsIntersect(5, 9, 5, 9, 0, 5, 10, 5)).toBe(false);
  });
});

describe('degenerate (zero-length) segments', () => {
  test('a point ON a segment yields that point, not null', () => {
    // A zero-length segment lying on another does have a unique intersection.
    expect(segmentIntersection(5, 5, 5, 5, 0, 5, 10, 5)).toEqual({ x: 5, y: 5 });
    expect(segmentIntersection(0, 5, 10, 5, 5, 5, 5, 5)).toEqual({ x: 5, y: 5 });
  });

  test('a point OFF a segment misses on both axes, not just one', () => {
    // `denom` and the collinearity test are both trivially 0 for a zero-length
    // segment, so without its own branch it is judged collinear with everything
    // and overlap-tested on x alone — (5,9) would "hit" a segment at y=5.
    expect(segmentsIntersect(5, 9, 5, 9, 0, 5, 10, 5)).toBe(false);
    expect(segmentIntersection(5, 9, 5, 9, 0, 5, 10, 5)).toBeNull();
    // Off the far end of the span, on the right line.
    expect(segmentsIntersect(20, 5, 20, 5, 0, 5, 10, 5)).toBe(false);
  });

  test('two identical points intersect; two different points do not', () => {
    expect(segmentsIntersect(3, 4, 3, 4, 3, 4, 3, 4)).toBe(true);
    expect(segmentIntersection(3, 4, 3, 4, 3, 4, 3, 4)).toEqual({ x: 3, y: 4 });
    expect(segmentsIntersect(3, 4, 3, 4, 3, 5, 3, 5)).toBe(false);
    expect(segmentIntersection(3, 4, 3, 4, 3, 5, 3, 5)).toBeNull();
  });

  test('a point at a segment endpoint counts as on it', () => {
    expect(segmentsIntersect(0, 5, 0, 5, 0, 5, 10, 5)).toBe(true);
    expect(segmentsIntersect(10, 5, 10, 5, 0, 5, 10, 5)).toBe(true);
  });
});
