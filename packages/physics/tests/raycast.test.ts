import { describe, expect, it } from 'bun:test';
import { type RaycastHit, type RaycastTarget, raycast, rayVsShapeInto } from '../src/raycast.js';
import { AABB, CircleShape } from '../src/shape.js';

describe('raycast', () => {
  it('hits an AABB dead-on', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 20, y: 0 }];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBeCloseTo(15, 5);
    expect(hit!.normal.x).toBe(-1);
    expect(hit!.normal.y).toBe(0);
  });

  it('hits a circle', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: CircleShape(5), x: 20, y: 0 }];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBeCloseTo(15, 5);
    expect(hit!.normal.x).toBeCloseTo(-1, 3);
    expect(hit!.normal.y).toBeCloseTo(0, 3);
  });

  it('returns null when no hit', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 20, y: 50 }];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit).toBeNull();
  });

  it('returns null when target is beyond maxDist', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 200, y: 0 }];
    const hit = raycast(0, 0, 1, 0, 50, targets);
    expect(hit).toBeNull();
  });

  it('returns closest hit among multiple targets', () => {
    const targets: RaycastTarget[] = [
      { entity: 1, shape: AABB(10, 10), x: 30, y: 0 },
      { entity: 2, shape: AABB(10, 10), x: 15, y: 0 },
    ];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(2);
  });

  it('returns the closest hit whatever the target order', () => {
    const near: RaycastTarget = { entity: 1, shape: CircleShape(5), x: 20, y: 0 };
    const mid: RaycastTarget = { entity: 2, shape: AABB(10, 10), x: 40, y: 0 };
    const far: RaycastTarget = { entity: 3, shape: AABB(10, 10), x: 70, y: 0 };
    const orders: RaycastTarget[][] = [
      [near, mid, far],
      [near, far, mid],
      [mid, near, far],
      [mid, far, near],
      [far, near, mid],
      [far, mid, near],
    ];
    for (const targets of orders) {
      const hit = raycast(0, 0, 1, 0, 100, targets);
      expect(hit!.entity).toBe(1);
      expect(hit!.distance).toBeCloseTo(15, 5);
      expect(hit!.point.x).toBeCloseTo(15, 5);
      expect(hit!.point.y).toBeCloseTo(0, 5);
      expect(hit!.normal.x).toBeCloseTo(-1, 5);
      expect(hit!.normal.y).toBeCloseTo(0, 5);
    }
  });

  it('keeps the first of two equal-distance targets', () => {
    const a: RaycastTarget = { entity: 1, shape: AABB(10, 10), x: 20, y: 0 };
    const b: RaycastTarget = { entity: 2, shape: AABB(10, 10), x: 20, y: 0 };
    expect(raycast(0, 0, 1, 0, 100, [a, b])!.entity).toBe(1);
    expect(raycast(0, 0, 1, 0, 100, [b, a])!.entity).toBe(2);
  });

  it('returns a fresh hit that a later call does not overwrite', () => {
    const box: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 20, y: 0 }];
    const circle: RaycastTarget[] = [{ entity: 2, shape: CircleShape(5), x: 0, y: 40 }];

    const first = raycast(0, 0, 1, 0, 100, box);
    const second = raycast(0, 0, 0, 1, 100, circle);

    expect(first).not.toBeNull();
    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(second!.point).not.toBe(first!.point);
    expect(second!.normal).not.toBe(first!.normal);

    expect(first!.entity).toBe(1);
    expect(first!.distance).toBe(15);
    expect(first!.point).toEqual({ x: 15, y: 0 });
    expect(first!.normal).toEqual({ x: -1, y: 0 });

    expect(second!.entity).toBe(2);
    expect(second!.distance).toBe(35);
  });

  it('a miss tested after the winner does not disturb the returned hit', () => {
    const targets: RaycastTarget[] = [
      { entity: 1, shape: AABB(10, 10), x: 20, y: 0 },
      { entity: 2, shape: AABB(10, 10), x: 60, y: 0 },
      { entity: 3, shape: CircleShape(5), x: 20, y: 50 },
    ];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(15);
    expect(hit!.point).toEqual({ x: 15, y: 0 });
    expect(hit!.normal).toEqual({ x: -1, y: 0 });
  });

  it('returns null for empty targets', () => {
    const hit = raycast(0, 0, 1, 0, 100, []);
    expect(hit).toBeNull();
  });

  it('returns null when ray points away from target', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 20, y: 0 }];
    const hit = raycast(0, 0, -1, 0, 100, targets);
    expect(hit).toBeNull();
  });

  it('hits AABB from top', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(10, 10), x: 0, y: 20 }];
    const hit = raycast(0, 0, 0, 1, 100, targets);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.normal.x).toBe(0);
    expect(hit!.normal.y).toBe(-1);
  });

  it('handles ray starting inside AABB', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: AABB(20, 20), x: 0, y: 0 }];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    // Should hit the exit face
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeCloseTo(10, 5);
  });

  it('handles ray starting inside circle', () => {
    const targets: RaycastTarget[] = [{ entity: 1, shape: CircleShape(10), x: 0, y: 0 }];
    const hit = raycast(0, 0, 1, 0, 100, targets);
    expect(hit).not.toBeNull();
    expect(hit!.distance).toBeCloseTo(10, 5);
    // The outward normal at the exit point.
    expect(hit!.point).toEqual({ x: 10, y: 0 });
    expect(hit!.normal).toEqual({ x: 1, y: 0 });
  });
});

describe('diagonal ray', () => {
  // Every ray is a 3-4-5 direction that travels 10 to its hit: 6 along x and
  // 8 along y. The box is placed so that one slab is entered at distance 5 and
  // the other at 10; the later one is the face the ray comes in through.
  // [label, ox, oy, dx, dy, box x, box y, box w, box h, px, py, nx, ny]
  const boxes: [
    string,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ][] = [
    // x 3..9, y 8..16: crosses x = 3 at 5, y = 8 at 10.
    ['down-right into the top face', 0, 0, 0.6, 0.8, 6, 12, 6, 8, 6, 8, 0, -1],
    // x 6..12, y 4..12: crosses y = 4 at 5, x = 6 at 10.
    ['down-right into the left face', 0, 0, 0.6, 0.8, 9, 8, 6, 8, 6, 8, -1, 0],
    // x 3..9, y 8..16 from (12, 24): crosses x = 9 at 5, y = 16 at 10.
    ['up-left into the bottom face', 12, 24, -0.6, -0.8, 6, 12, 6, 8, 6, 16, 0, 1],
    // x 0..6, y 4..12 from (12, 16): crosses y = 12 at 5, x = 6 at 10.
    ['up-left into the right face', 12, 16, -0.6, -0.8, 3, 8, 6, 8, 6, 8, 1, 0],
  ];

  for (const [label, ox, oy, dx, dy, bx, by, bw, bh, px, py, nx, ny] of boxes) {
    it(`hits a box ${label}`, () => {
      const hit = raycast(ox, oy, dx, dy, 100, [{ entity: 7, shape: AABB(bw, bh), x: bx, y: by }]);
      expect(hit).not.toBeNull();
      expect(hit!.entity).toBe(7);
      expect(hit!.distance).toBeCloseTo(10, 9);
      expect(hit!.point.x).toBeCloseTo(px, 9);
      expect(hit!.point.y).toBeCloseTo(py, 9);
      expect(hit!.normal).toEqual({ x: nx, y: ny });
    });
  }

  it('misses a box whose slabs it crosses at different times', () => {
    // x 3..9, y 14..20: the ray is inside the x slab from 5 to 15 and inside
    // the y slab from 17.5 to 25.
    const targets: RaycastTarget[] = [{ entity: 7, shape: AABB(6, 6), x: 6, y: 17 }];
    expect(raycast(0, 0, 0.6, 0.8, 100, targets)).toBeNull();
  });

  it('hits a circle on its centre line with the normal facing back down the ray', () => {
    // Centre (9, 12) is 15 along the ray; radius 5 puts the rim at 10.
    const hit = raycast(0, 0, 0.6, 0.8, 100, [{ entity: 7, shape: CircleShape(5), x: 9, y: 12 }]);
    expect(hit!.distance).toBeCloseTo(10, 9);
    expect(hit!.point.x).toBeCloseTo(6, 9);
    expect(hit!.point.y).toBeCloseTo(8, 9);
    expect(hit!.normal.x).toBeCloseTo(-0.6, 9);
    expect(hit!.normal.y).toBeCloseTo(-0.8, 9);
  });

  it('hits a circle off its centre line with a normal on neither axis nor the ray', () => {
    // Radius 25 about (-1, 32). The hit point (6, 8) is on the rim: 7 and 24
    // from the centre (7-24-25), so the normal there is (7, -24) / 25.
    const hit = raycast(0, 0, 0.6, 0.8, 100, [{ entity: 7, shape: CircleShape(25), x: -1, y: 32 }]);
    expect(hit!.distance).toBeCloseTo(10, 9);
    expect(hit!.point.x).toBeCloseTo(6, 9);
    expect(hit!.point.y).toBeCloseTo(8, 9);
    expect(hit!.normal.x).toBeCloseTo(0.28, 9);
    expect(hit!.normal.y).toBeCloseTo(-0.96, 9);
  });

  it('an axis-aligned ray hits a circle off its centre line with a non-axis normal', () => {
    // Radius 5 about (10, 3): the ray along y = 0 meets the rim at x = 6, 4
    // and 3 from the centre (3-4-5).
    const hit = raycast(0, 0, 1, 0, 100, [{ entity: 7, shape: CircleShape(5), x: 10, y: 3 }]);
    expect(hit!.distance).toBeCloseTo(6, 9);
    expect(hit!.point.x).toBeCloseTo(6, 9);
    expect(hit!.point.y).toBeCloseTo(0, 9);
    expect(hit!.normal.x).toBeCloseTo(-0.8, 9);
    expect(hit!.normal.y).toBeCloseTo(-0.6, 9);
  });
});

// The box spans x 15..25 and y 15..25.
const BOX: RaycastTarget = { entity: 1, shape: AABB(10, 10), x: 20, y: 20 };
// The circle's rim crosses the axes through its centre at 15 and 25.
const CIRCLE: RaycastTarget = { entity: 2, shape: CircleShape(5), x: 20, y: 20 };

function newHit(): RaycastHit {
  return { entity: -1, distance: -1, point: { x: -1, y: -1 }, normal: { x: -1, y: -1 } };
}

function castInto(ox: number, oy: number, dx: number, dy: number, maxDist = 100) {
  return rayVsShapeInto(ox, oy, dx, dy, maxDist, BOX.entity, BOX.shape, BOX.x, BOX.y, newHit());
}

describe('ray starting exactly on the edge, pointing in', () => {
  // [label, ox, oy, dx, dy, nx, ny]
  const starts: [string, number, number, number, number, number, number][] = [
    ['the left edge', 15, 20, 1, 0, -1, 0],
    ['the right edge', 25, 20, -1, 0, 1, 0],
    ['the top edge', 20, 15, 0, 1, 0, -1],
    ['the bottom edge', 20, 25, 0, -1, 0, 1],
  ];

  for (const [label, ox, oy, dx, dy, nx, ny] of starts) {
    it(`hits a box at distance 0 from ${label}`, () => {
      const hit = raycast(ox, oy, dx, dy, 100, [BOX]);
      expect(hit).not.toBeNull();
      expect(hit!.entity).toBe(1);
      // Not toBe(0): against a negative direction the slab product is -0.
      expect(hit!.distance).toBeCloseTo(0, 12);
      expect(hit!.point).toEqual({ x: ox, y: oy });
      expect(hit!.normal).toEqual({ x: nx, y: ny });
    });

    it(`hits a circle at distance 0 from the rim point on ${label}`, () => {
      const hit = raycast(ox, oy, dx, dy, 100, [CIRCLE]);
      expect(hit).not.toBeNull();
      expect(hit!.entity).toBe(2);
      expect(hit!.distance).toBe(0);
      expect(hit!.point).toEqual({ x: ox, y: oy });
      expect(hit!.normal).toEqual({ x: nx, y: ny });
    });
  }
});

describe('rayVsShapeInto out contract', () => {
  it('a box hit is written into out and out is returned', () => {
    const out = newHit();
    const result = rayVsShapeInto(0, 20, 1, 0, 100, 1, BOX.shape, BOX.x, BOX.y, out);
    expect(result).toBe(out);
    expect(out).toEqual({
      entity: 1,
      distance: 15,
      point: { x: 15, y: 20 },
      normal: { x: -1, y: 0 },
    });
  });

  it('a circle hit is written into out and out is returned', () => {
    const out = newHit();
    const result = rayVsShapeInto(0, 20, 1, 0, 100, 2, CIRCLE.shape, CIRCLE.x, CIRCLE.y, out);
    expect(result).toBe(out);
    expect(out).toEqual({
      entity: 2,
      distance: 15,
      point: { x: 15, y: 20 },
      normal: { x: -1, y: 0 },
    });
  });

  // [label, ox, oy, dx, dy, maxDist]
  const misses: [string, number, number, number, number, number][] = [
    ['left of the x slab', 14.999, 0, 0, 1, 100],
    ['right of the x slab', 25.001, 0, 0, 1, 100],
    ['above the y slab', 0, 14.999, 1, 0, 100],
    ['below the y slab', 0, 25.001, 1, 0, 100],
    ['short of the shape by maxDist', 0, 20, 1, 0, 14],
    ['pointing away from the shape', 0, 20, -1, 0, 100],
    ['a diagonal that passes the shape', 0, 0, 0.6, -0.8, 100],
    ['a zero-length direction', 20, 20, 0, 0, 100],
  ];

  for (const [label, ox, oy, dx, dy, maxDist] of misses) {
    it(`a box miss returns null and leaves out untouched: ${label}`, () => {
      const out = newHit();
      const result = rayVsShapeInto(ox, oy, dx, dy, maxDist, 1, BOX.shape, BOX.x, BOX.y, out);
      expect(result).toBeNull();
      expect(out).toEqual(newHit());
    });

    it(`a circle miss returns null and leaves out untouched: ${label}`, () => {
      const out = newHit();
      const result = rayVsShapeInto(
        ox,
        oy,
        dx,
        dy,
        maxDist,
        2,
        CIRCLE.shape,
        CIRCLE.x,
        CIRCLE.y,
        out,
      );
      expect(result).toBeNull();
      expect(out).toEqual(newHit());
    });
  }
});

describe('axis-parallel ray with its origin exactly on a slab edge', () => {
  type Vec = { x: number; y: number };
  type GrazingRow = {
    label: string;
    origin: Vec;
    dir: Vec;
    distance: number;
    point: Vec;
    normal: Vec;
  };

  const grazing: GrazingRow[] = [
    {
      label: 'down the left edge',
      origin: { x: 15, y: 0 },
      dir: { x: 0, y: 1 },
      distance: 15,
      point: { x: 15, y: 15 },
      normal: { x: 0, y: -1 },
    },
    {
      label: 'down the right edge',
      origin: { x: 25, y: 0 },
      dir: { x: 0, y: 1 },
      distance: 15,
      point: { x: 25, y: 15 },
      normal: { x: 0, y: -1 },
    },
    {
      label: 'up the left edge',
      origin: { x: 15, y: 40 },
      dir: { x: 0, y: -1 },
      distance: 15,
      point: { x: 15, y: 25 },
      normal: { x: 0, y: 1 },
    },
    {
      label: 'along the top edge',
      origin: { x: 0, y: 15 },
      dir: { x: 1, y: 0 },
      distance: 15,
      point: { x: 15, y: 15 },
      normal: { x: -1, y: 0 },
    },
    {
      label: 'along the bottom edge',
      origin: { x: 0, y: 25 },
      dir: { x: 1, y: 0 },
      distance: 15,
      point: { x: 15, y: 25 },
      normal: { x: -1, y: 0 },
    },
    {
      label: 'back along the top edge',
      origin: { x: 40, y: 15 },
      dir: { x: -1, y: 0 },
      distance: 15,
      point: { x: 25, y: 15 },
      normal: { x: 1, y: 0 },
    },
  ];

  function expectHit(hit: RaycastHit | null, row: GrazingRow): void {
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(row.distance);
    expect(hit!.point).toEqual(row.point);
    expect(hit!.normal).toEqual(row.normal);
  }

  for (const row of grazing) {
    const { origin, dir } = row;

    it(`raycast: ${row.label} is a finite hit`, () => {
      expectHit(raycast(origin.x, origin.y, dir.x, dir.y, 100, [BOX]), row);
    });

    it(`rayVsShapeInto: ${row.label} is a finite hit`, () => {
      expectHit(castInto(origin.x, origin.y, dir.x, dir.y), row);
    });
  }

  it('misses when the origin is just outside the slab', () => {
    expect(raycast(14.999, 0, 0, 1, 100, [BOX])).toBeNull();
    expect(raycast(25.001, 0, 0, 1, 100, [BOX])).toBeNull();
    expect(raycast(0, 14.999, 1, 0, 100, [BOX])).toBeNull();
    expect(raycast(0, 25.001, 1, 0, 100, [BOX])).toBeNull();
    expect(castInto(14.999, 0, 0, 1)).toBeNull();
    expect(castInto(25.001, 0, 0, 1)).toBeNull();
    expect(castInto(0, 14.999, 1, 0)).toBeNull();
    expect(castInto(0, 25.001, 1, 0)).toBeNull();
  });

  it('exits through the far face when the origin is on an edge inside the other slab', () => {
    const hit = raycast(15, 20, 0, 1, 100, [BOX]);
    expect(hit!.distance).toBe(5);
    expect(hit!.point).toEqual({ x: 15, y: 25 });
    expect(hit!.normal).toEqual({ x: 0, y: -1 });
    const into = castInto(15, 20, 0, 1);
    expect(into!.distance).toBe(5);
    expect(into!.point).toEqual({ x: 15, y: 25 });
    expect(into!.normal).toEqual({ x: 0, y: -1 });
  });

  it('a grazing target listed first does not shadow a nearer hit', () => {
    const nearer: RaycastTarget = { entity: 2, shape: AABB(10, 10), x: 15, y: 8 };
    const hit = raycast(15, 0, 0, 1, 100, [BOX, nearer]);
    expect(hit!.entity).toBe(2);
    expect(hit!.distance).toBe(3);
  });

  it('a grazing target listed later still wins when it is nearer', () => {
    const farther: RaycastTarget = { entity: 2, shape: AABB(10, 10), x: 15, y: 50 };
    const hit = raycast(15, 0, 0, 1, 100, [farther, BOX]);
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(15);
  });
});

describe('zero-length direction against an AABB', () => {
  // [label, ox, oy]
  const origins: [string, number, number][] = [
    ['inside the box', 20, 20],
    ['on an edge', 15, 20],
    ['on a corner', 15, 15],
    ['outside the box', 0, 0],
  ];

  for (const [label, ox, oy] of origins) {
    it(`returns null with the origin ${label}`, () => {
      expect(raycast(ox, oy, 0, 0, 100, [BOX])).toBeNull();
      expect(raycast(ox, oy, 0, 0, Number.POSITIVE_INFINITY, [BOX])).toBeNull();
      expect(castInto(ox, oy, 0, 0)).toBeNull();
      expect(castInto(ox, oy, 0, 0, Number.POSITIVE_INFINITY)).toBeNull();
    });
  }
});

describe('zero-length direction against a circle', () => {
  function castIntoCircle(ox: number, oy: number, maxDist: number) {
    const c = CIRCLE;
    return rayVsShapeInto(ox, oy, 0, 0, maxDist, c.entity, c.shape, c.x, c.y, newHit());
  }

  // [label, ox, oy]
  const origins: [string, number, number][] = [
    ['at the centre', 20, 20],
    ['inside the circle', 22, 21],
    ['on the rim', 15, 20],
    ['outside the circle', 0, 0],
  ];

  for (const [label, ox, oy] of origins) {
    it(`returns null with the origin ${label}`, () => {
      expect(raycast(ox, oy, 0, 0, 100, [CIRCLE])).toBeNull();
      expect(raycast(ox, oy, 0, 0, Number.POSITIVE_INFINITY, [CIRCLE])).toBeNull();
      expect(castIntoCircle(ox, oy, 100)).toBeNull();
      expect(castIntoCircle(ox, oy, Number.POSITIVE_INFINITY)).toBeNull();
    });
  }
});

describe('a hit at exactly maxDist', () => {
  // From (0, 20) along +x, the box face and the circle rim are both at x = 15.
  it('is a hit on a box, and a miss just short of it', () => {
    const hit = raycast(0, 20, 1, 0, 15, [BOX]);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(1);
    expect(hit!.distance).toBe(15);
    expect(hit!.point).toEqual({ x: 15, y: 20 });
    expect(raycast(0, 20, 1, 0, 14.999, [BOX])).toBeNull();
  });

  it('is a hit on a circle, and a miss just short of it', () => {
    const hit = raycast(0, 20, 1, 0, 15, [CIRCLE]);
    expect(hit).not.toBeNull();
    expect(hit!.entity).toBe(2);
    expect(hit!.distance).toBe(15);
    expect(hit!.point).toEqual({ x: 15, y: 20 });
    expect(raycast(0, 20, 1, 0, 14.999, [CIRCLE])).toBeNull();
  });
});
