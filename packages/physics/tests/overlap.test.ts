import { describe, expect, test } from 'bun:test';
import {
  AABB,
  CircleShape,
  createOverlap,
  overlap,
  overlapInto,
  shapeOverlap,
} from '../src/shape.js';

/**
 * OSS-M11 — `shapeOverlap` answers only *whether* two shapes collide, which
 * leaves a detection-only consumer unable to separate them. These cover the
 * minimum translation vector: known-answer depths and axes, worked by hand.
 */

describe('overlapInto — AABB vs AABB', () => {
  test('separates along the least-penetrated axis', () => {
    // 10x10 boxes (half-extent 5), centres 8 apart on x and 2 apart on y.
    // Overlap is 10-8=2 on x but 10-2=8 on y, so x is the shallower axis.
    const out = createOverlap();
    const hit = overlapInto(AABB(10, 10), 0, 0, AABB(10, 10), 8, 2, out);
    expect(hit).toBe(out);
    expect(out.x).toBe(1);
    expect(out.y).toBe(0);
    expect(out.depth).toBeCloseTo(2, 12); // 5 + 5 - 8
  });

  test('separates along y when y is the shallower axis', () => {
    const out = createOverlap();
    // Overlap is 10-1=9 on x but 10-9=1 on y, so now y wins.
    overlapInto(AABB(10, 10), 0, 0, AABB(10, 10), 1, 9, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(1);
    expect(out.depth).toBeCloseTo(1, 12); // 5 + 5 - 9
  });

  test('the axis points from a toward b', () => {
    const out = createOverlap();
    overlapInto(AABB(10, 10), 0, 0, AABB(10, 10), -9, 0, out);
    expect(out.x).toBe(-1);
    expect(out.depth).toBeCloseTo(1, 12);
  });

  test('non-overlapping boxes return null and leave the buffer untouched', () => {
    const out = createOverlap();
    out.x = 42;
    out.y = 43;
    out.depth = 44;
    expect(overlapInto(AABB(10, 10), 0, 0, AABB(10, 10), 50, 0, out)).toBeNull();
    expect(out).toEqual({ x: 42, y: 43, depth: 44 });
  });

  test('exactly touching is not an overlap', () => {
    // Centres 10 apart, half-widths 5 + 5 — depth would be 0.
    expect(overlap(AABB(10, 10), 0, 0, AABB(10, 10), 10, 0)).toBeNull();
  });
});

describe('overlapInto — circle vs circle', () => {
  test('depth is the radius sum minus centre distance', () => {
    const out = createOverlap();
    overlapInto(CircleShape(5), 0, 0, CircleShape(5), 6, 0, out);
    expect(out.x).toBeCloseTo(1, 12);
    expect(out.y).toBeCloseTo(0, 12);
    expect(out.depth).toBeCloseTo(4, 12);
  });

  test('the axis is unit length on a diagonal', () => {
    const out = createOverlap();
    overlapInto(CircleShape(5), 0, 0, CircleShape(5), 3, 4, out);
    expect(Math.hypot(out.x, out.y)).toBeCloseTo(1, 12);
    expect(out.x).toBeCloseTo(0.6, 12);
    expect(out.y).toBeCloseTo(0.8, 12);
    expect(out.depth).toBeCloseTo(5, 12); // 10 - 5
  });

  test('the axis points from a toward b on both axes', () => {
    const out = createOverlap();
    // b is right of and above a (y down): 3-4-5 again.
    overlapInto(CircleShape(5), 0, 0, CircleShape(5), 3, -4, out);
    expect(out.x).toBeCloseTo(0.6, 12);
    expect(out.y).toBeCloseTo(-0.8, 12);
    expect(out.depth).toBeCloseTo(5, 12);
    overlapInto(CircleShape(5), 0, 0, CircleShape(5), -3, 4, out);
    expect(out.x).toBeCloseTo(-0.6, 12);
    expect(out.y).toBeCloseTo(0.8, 12);
    expect(out.depth).toBeCloseTo(5, 12);
  });

  test('concentric circles get a usable axis instead of NaN', () => {
    // Normalising a zero vector would produce NaN and silently corrupt whatever
    // the caller does next.
    // The documented choice is (1, 0).
    const out = createOverlap();
    expect(overlapInto(CircleShape(3), 7, 7, CircleShape(4), 7, 7, out)).toBe(out);
    expect(out.x).toBe(1);
    expect(out.y).toBe(0);
    expect(out.depth).toBeCloseTo(7, 12);
  });

  test('touching circles do not overlap', () => {
    expect(overlap(CircleShape(5), 0, 0, CircleShape(5), 10, 0)).toBeNull();
  });
});

describe('overlapInto — mixed AABB and circle', () => {
  test('circle outside the box separates along the closest-point normal', () => {
    const out = createOverlap();
    overlapInto(AABB(10, 10), 0, 0, CircleShape(3), 7, 0, out);
    expect(out.x).toBeCloseTo(1, 12);
    expect(out.y).toBeCloseTo(0, 12);
    expect(out.depth).toBeCloseTo(1, 12); // radius 3, centre 2 beyond the face
  });

  test('circle centre inside the box pushes out through the nearest face', () => {
    const out = createOverlap();
    // Box half-width 5; centre at x=4 is 1 from the right face, 9 from the left.
    overlapInto(AABB(10, 10), 0, 0, CircleShape(2), 4, 0, out);
    expect(out.x).toBe(1);
    expect(out.y).toBe(0);
    expect(out.depth).toBeCloseTo(3, 12); // 1 to the face + radius 2
  });

  test('argument order is symmetric — the axis still points from a to b', () => {
    const ab = createOverlap();
    const ba = createOverlap();
    overlapInto(AABB(10, 10), 0, 0, CircleShape(3), 7, 0, ab);
    overlapInto(CircleShape(3), 7, 0, AABB(10, 10), 0, 0, ba);
    expect(ba.x).toBeCloseTo(-ab.x, 12);
    expect(ba.y).toBeCloseTo(-ab.y, 12);
    expect(ba.depth).toBeCloseTo(ab.depth, 12);
  });

  // Box half extents 5 at the origin; a radius-2 circle whose centre is inside
  // the box, 1 from one face: depth is 1 to the face + radius 2, and the axis
  // (box to circle) is that face's outward normal.
  // [face, circle x, circle y, axis x, axis y]
  const insideFaces: [string, number, number, number, number][] = [
    ['left', -4, 0, -1, 0],
    ['right', 4, 0, 1, 0],
    ['top', 0, -4, 0, -1],
    ['bottom', 0, 4, 0, 1],
  ];

  for (const [face, cx, cy, nx, ny] of insideFaces) {
    test(`circle centre inside the box near the ${face} face: axis from box to circle`, () => {
      const out = createOverlap();
      expect(overlapInto(AABB(10, 10), 0, 0, CircleShape(2), cx, cy, out)).toBe(out);
      expect(out.x).toBeCloseTo(nx, 12);
      expect(out.y).toBeCloseTo(ny, 12);
      expect(out.depth).toBeCloseTo(3, 12);
    });

    test(`circle first, centre inside the box near the ${face} face: axis from circle to box`, () => {
      const out = createOverlap();
      expect(overlapInto(CircleShape(2), cx, cy, AABB(10, 10), 0, 0, out)).toBe(out);
      expect(out.x).toBeCloseTo(-nx, 12);
      expect(out.y).toBeCloseTo(-ny, 12);
      expect(out.depth).toBeCloseTo(3, 12);
    });
  }

  // Box half extents 5 at the origin; a radius-10 circle whose centre is 3 and
  // 4 beyond a corner: 5 from the corner, so depth 10 - 5, along the 3-4-5 normal.
  // [corner, circle x, circle y, axis x, axis y]
  const corners: [string, number, number, number, number][] = [
    ['bottom-right', 8, 9, 0.6, 0.8],
    ['top-right', 8, -9, 0.6, -0.8],
    ['bottom-left', -8, 9, -0.6, 0.8],
    ['top-left', -9, -8, -0.8, -0.6],
  ];

  for (const [corner, cx, cy, nx, ny] of corners) {
    test(`circle in the ${corner} corner region separates along the diagonal normal`, () => {
      const out = createOverlap();
      expect(overlapInto(AABB(10, 10), 0, 0, CircleShape(10), cx, cy, out)).toBe(out);
      expect(out.x).toBeCloseTo(nx, 12);
      expect(out.y).toBeCloseTo(ny, 12);
      expect(out.depth).toBeCloseTo(5, 12);
    });

    test(`circle first, in the ${corner} corner region: the diagonal normal is negated`, () => {
      const out = createOverlap();
      expect(overlapInto(CircleShape(10), cx, cy, AABB(10, 10), 0, 0, out)).toBe(out);
      expect(out.x).toBeCloseTo(-nx, 12);
      expect(out.y).toBeCloseTo(-ny, 12);
      expect(out.depth).toBeCloseTo(5, 12);
    });
  }

  test('a circle clear of the box returns null', () => {
    expect(overlap(AABB(10, 10), 0, 0, CircleShape(2), 20, 0)).toBeNull();
  });
});

// Identical centres leave every axis equally good, so each pair's tie-break
// decides. These pin the axes the `Overlap` JSDoc documents for each pairing;
// the circle pair's (1, 0) is tested above.
describe('overlapInto — identical centres, box pairs', () => {
  test('two equal boxes separate along +y by a full side', () => {
    const out = createOverlap();
    expect(overlapInto(AABB(10, 10), 7, 7, AABB(10, 10), 7, 7, out)).toBe(out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(1);
    expect(out.depth).toBeCloseTo(10, 12); // 5 + 5 - 0
  });

  test('a box and a circle separate along -x, out through the left face', () => {
    const out = createOverlap();
    expect(overlapInto(AABB(10, 10), 7, 7, CircleShape(2), 7, 7, out)).toBe(out);
    expect(out.x).toBe(-1);
    expect(out.y).toBe(0);
    expect(out.depth).toBeCloseTo(7, 12); // 5 to the face + radius 2
  });

  test('circle first: the box-and-circle axis is negated', () => {
    const out = createOverlap();
    expect(overlapInto(CircleShape(2), 7, 7, AABB(10, 10), 7, 7, out)).toBe(out);
    expect(out.x).toBe(1);
    // Negating a zero gives -0, which toBe(0) tells apart from 0.
    expect(out.y).toBeCloseTo(0, 12);
    expect(out.depth).toBeCloseTo(7, 12);
  });

  test('two boxes narrower than tall in total separate along +x', () => {
    const out = createOverlap();
    // Combined width 2 + 3 = 5 is less than combined height 5 + 10 = 15.
    expect(overlapInto(AABB(4, 10), 7, 7, AABB(6, 20), 7, 7, out)).toBe(out);
    expect(out.x).toBe(1);
    expect(out.y).toBe(0);
    expect(out.depth).toBeCloseTo(5, 12); // 2 + 3 - 0
  });

  test('a box wider than tall and a circle separate along -y, out through the top face', () => {
    const out = createOverlap();
    expect(overlapInto(AABB(20, 4), 7, 7, CircleShape(5), 7, 7, out)).toBe(out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(-1);
    expect(out.depth).toBeCloseTo(7, 12); // 2 to the face + radius 5
  });

  test('circle first: the wide-box-and-circle axis is negated', () => {
    const out = createOverlap();
    expect(overlapInto(CircleShape(5), 7, 7, AABB(20, 4), 7, 7, out)).toBe(out);
    // Negating a zero gives -0, which toBe(0) tells apart from 0.
    expect(out.x).toBeCloseTo(0, 12);
    expect(out.y).toBe(1);
    expect(out.depth).toBeCloseTo(7, 12);
  });
});

describe('overlap agrees with shapeOverlap', () => {
  // [a, ax, ay, b, bx, by, overlapping]
  const cases = [
    [AABB(10, 10), 0, 0, AABB(10, 10), 8, 2, true],
    [CircleShape(5), 0, 0, CircleShape(5), 6, 0, true],
    [AABB(10, 10), 0, 0, CircleShape(3), 7, 0, true],
    [CircleShape(3), 7, 0, AABB(10, 10), 0, 0, true],
    [AABB(10, 10), 0, 0, AABB(10, 10), 50, 0, false],
    [CircleShape(5), 0, 0, CircleShape(5), 40, 0, false],
    [AABB(10, 10), 0, 0, CircleShape(3), 30, 0, false],
    [CircleShape(3), 30, 0, AABB(10, 10), 0, 0, false],
  ] as const;

  test('overlap is non-null exactly when shapeOverlap is true', () => {
    for (const [a, ax, ay, b, bx, by, overlapping] of cases) {
      expect(shapeOverlap(a, ax, ay, b, bx, by)).toBe(overlapping);
      expect(overlap(a, ax, ay, b, bx, by) !== null).toBe(overlapping);
    }
  });

  test('the allocating twin matches the Into form', () => {
    const out = createOverlap();
    const into = overlapInto(AABB(10, 10), 0, 0, AABB(10, 10), 8, 2, out);
    const alloc = overlap(AABB(10, 10), 0, 0, AABB(10, 10), 8, 2);
    expect(alloc).toEqual(into!);
    expect(alloc).not.toBe(into);
  });

  test('one buffer serves many pairs, each call overwriting the last', () => {
    const out = createOverlap();
    // Radii 5 + 5, centres 0 to 4.9 apart: every pair overlaps.
    for (let i = 0; i < 50; i++) {
      const r = overlapInto(CircleShape(5), 0, 0, CircleShape(5), i * 0.1, 0, out);
      expect(r).toBe(out);
      expect(out.depth).toBeCloseTo(10 - i * 0.1, 12);
    }
  });
});

/**
 * OSS-M11 boundary semantics: every shape pair is strict — exactly-touching
 * shapes do not collide. aabbVsCircle used `<=` while the other two used `<`, so
 * a circle resting on a box face collided and a box resting on a box did not.
 */
describe('boundary semantics — exactly touching never collides', () => {
  // Box half-width 5 at the origin; a radius-3 circle at x=8 touches the right face.
  const touching = [
    ['circle touching a box face', AABB(10, 10), 0, 0, CircleShape(3), 8, 0],
    ['box touching a circle (reversed)', CircleShape(3), 8, 0, AABB(10, 10), 0, 0],
    ['circle touching a box corner', AABB(10, 10), 0, 0, CircleShape(5), 8, 9],
    ['zero-radius circle on a box edge', AABB(10, 10), 0, 0, CircleShape(0), 5, 0],
    ['box touching a box', AABB(10, 10), 0, 0, AABB(10, 10), 10, 0],
    ['circle touching a circle', CircleShape(5), 0, 0, CircleShape(5), 10, 0],
  ] as const;

  for (const [label, a, ax, ay, b, bx, by] of touching) {
    test(`${label}: shapeOverlap is false and overlap is null`, () => {
      expect(shapeOverlap(a, ax, ay, b, bx, by)).toBe(false);
      expect(overlap(a, ax, ay, b, bx, by)).toBeNull();
    });
  }

  test('a zero-radius circle strictly inside a box still collides, like a zero-size box', () => {
    expect(shapeOverlap(AABB(10, 10), 0, 0, CircleShape(0), 2, 1)).toBe(true);
    expect(shapeOverlap(AABB(10, 10), 0, 0, AABB(0, 0), 2, 1)).toBe(true);
    expect(overlap(AABB(10, 10), 0, 0, CircleShape(0), 2, 1)).not.toBeNull();
  });

  test('just inside the touching distance collides', () => {
    expect(shapeOverlap(AABB(10, 10), 0, 0, CircleShape(3), 7.999, 0)).toBe(true);
    expect(overlap(AABB(10, 10), 0, 0, CircleShape(3), 7.999, 0)).not.toBeNull();
  });

  test('shapeOverlap and overlap agree in both directions across a sweep', () => {
    const box = AABB(10, 10);
    for (const r of [0, 0.5, 3]) {
      for (let x = -9; x <= 9; x += 0.5) {
        for (let y = -9; y <= 9; y += 0.5) {
          const hit = shapeOverlap(box, 0, 0, CircleShape(r), x, y);
          expect(overlap(box, 0, 0, CircleShape(r), x, y) !== null).toBe(hit);
        }
      }
    }
  });
});
