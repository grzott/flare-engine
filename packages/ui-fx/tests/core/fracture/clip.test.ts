import { describe, expect, test } from 'bun:test';
import { clipPolygonToUnitInto } from '../../../src/core/fracture/clip';

const clip = (points: readonly number[]): number[] => {
  const out = new Float32Array(points.length + 16);
  const n = clipPolygonToUnitInto(Float32Array.from(points), points.length / 2, out);
  return Array.from(out.subarray(0, n * 2));
};

/** Shoelace area with its sign: the same polygon wound the other way gives the negative. */
const area = (points: readonly number[]): number => {
  let twice = 0;
  for (let i = 0; i < points.length; i += 2) {
    const j = (i + 2) % points.length;
    twice += points[i]! * points[j + 1]! - points[j]! * points[i + 1]!;
  }
  return twice / 2;
};

/** The same vertices in the opposite order. */
const reversed = (points: readonly number[]): number[] => {
  const out: number[] = [];
  for (let i = points.length - 2; i >= 0; i -= 2) out.push(points[i]!, points[i + 1]!);
  return out;
};

describe('clipPolygonToUnitInto', () => {
  test('a polygon inside the unit square comes back unchanged', () => {
    const inside = [0.25, 0.25, 0.75, 0.25, 0.75, 0.75, 0.25, 0.75];
    expect(clip(inside)).toEqual(inside);
  });

  test('a polygon covering the square clips to the square', () => {
    const clipped = clip([-1, -1, 2, -1, 2, 2, -1, 2]);
    expect(clipped.length).toBe(8);
    expect(area(clipped)).toBeCloseTo(1, 6);
  });

  test('a polygon outside the square clips to nothing', () => {
    expect(clip([1.5, 0.2, 2, 0.2, 2, 0.8])).toEqual([]);
    expect(clip([0.2, -2, 0.8, -2, 0.5, -1])).toEqual([]);
  });

  test('a polygon across one edge keeps the part inside', () => {
    // Half of a square centred on the right edge.
    const clipped = clip([0.5, 0.25, 1.5, 0.25, 1.5, 0.75, 0.5, 0.75]);
    expect(clipped).toEqual([0.5, 0.25, 1, 0.25, 1, 0.75, 0.5, 0.75]);
  });

  test('a new vertex lies exactly on the edge that cut it, whatever the coordinates', () => {
    // None of these coordinates is a binary fraction, so a cut found by interpolating along the
    // edge would land a rounding error off the boundary.
    for (const [x0, y0] of [
      [-0.3, 0.1],
      [-0.1, 0.3],
      [-0.7, 0.45],
      [-0.9, 0.6],
    ] as const) {
      const acrossLeft = clip([x0, y0, 0.7, 0.2, 0.4, 0.9]);
      expect(acrossLeft.length / 2).toBe(4);
      expect(acrossLeft.filter((value, i) => i % 2 === 0 && Object.is(value, 0))).toHaveLength(2);
      // The same triangle mirrored in the diagonal crosses the top edge instead.
      const acrossTop = clip([y0, x0, 0.9, 0.4, 0.2, 0.7]);
      expect(acrossTop.length / 2).toBe(4);
      expect(acrossTop.filter((value, i) => i % 2 === 1 && Object.is(value, 0))).toHaveLength(2);
    }
  });

  test('a triangle over a corner gains vertices', () => {
    const clipped = clip([0.25, 0.25, 1.5, 0.25, 0.25, 1.5]);
    expect(clipped.length / 2).toBe(5);
    // A 0.75 square, less the corner the hypotenuse x + y = 1.75 cuts off it.
    expect(area(clipped)).toBeCloseTo(0.75 * 0.75 - (0.25 * 0.25) / 2, 6);
  });

  test('the result keeps the winding of the input', () => {
    const forward = [0.5, -0.5, 1.5, 0.5, 0.5, 1.5, -0.5, 0.5];
    const backward = [-0.5, 0.5, 0.5, 1.5, 1.5, 0.5, 0.5, -0.5];
    // The diamond's sides pass through the square's corners, so all of the square is inside it.
    expect(area(clip(forward))).toBeCloseTo(1, 6);
    expect(area(clip(backward))).toBeCloseTo(-1, 6);

    const corner = [0.25, 0.25, 1.5, 0.25, 0.25, 1.5];
    const cornerArea = 0.75 * 0.75 - (0.25 * 0.25) / 2;
    expect(area(clip(corner))).toBeCloseTo(cornerArea, 6);
    expect(area(clip(reversed(corner)))).toBeCloseTo(-cornerArea, 6);
  });

  test('a corner the polygon only touches is kept once, not doubled', () => {
    expect(clip([0.5, -0.5, 1.5, 0.5, 0.5, 1.5, -0.5, 0.5])).toEqual([0, 0, 1, 0, 1, 1, 0, 1]);
    expect(clip([-0.5, 0.5, 0.5, 1.5, 1.5, 0.5, 0.5, -0.5]).length / 2).toBe(4);
  });

  test('reads only the first n vertices of src', () => {
    const src = Float32Array.from([0.1, 0.1, 0.9, 0.1, 0.5, 0.9, 5, 5, 6, 6]);
    const out = new Float32Array(32);
    expect(clipPolygonToUnitInto(src, 3, out)).toBe(3);
    expect(Array.from(out.subarray(0, 6))).toEqual(Array.from(src.subarray(0, 6)));
  });

  test('rejects an out buffer too small for the worst case', () => {
    const src = Float32Array.from([0.1, 0.1, 0.9, 0.1, 0.5, 0.9]);
    expect(() => clipPolygonToUnitInto(src, 3, new Float32Array(6))).toThrow(RangeError);
    // 3 vertices can become 7, which is 14 numbers.
    expect(() => clipPolygonToUnitInto(src, 3, new Float32Array(13))).toThrow(RangeError);
    expect(clipPolygonToUnitInto(src, 3, new Float32Array(14))).toBe(3);
  });
});
