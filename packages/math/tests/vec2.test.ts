import { describe, expect, it } from 'bun:test';
import { Vec2, vec2 } from '../src/index.js';

describe('vec2 factory', () => {
  it('creates with defaults', () => {
    const v = vec2();
    expect(v.x).toBe(0);
    expect(v.y).toBe(0);
  });
  it('creates with values', () => {
    const v = vec2(3, 4);
    expect(v.x).toBe(3);
    expect(v.y).toBe(4);
  });
});

describe('Vec2.zero/one/up/down/left/right', () => {
  it('zero', () => expect(Vec2.zero()).toEqual({ x: 0, y: 0 }));
  it('one', () => expect(Vec2.one()).toEqual({ x: 1, y: 1 }));
  it('up', () => expect(Vec2.up()).toEqual({ x: 0, y: -1 }));
  it('down', () => expect(Vec2.down()).toEqual({ x: 0, y: 1 }));
  it('left', () => expect(Vec2.left()).toEqual({ x: -1, y: 0 }));
  it('right', () => expect(Vec2.right()).toEqual({ x: 1, y: 0 }));
});

describe('Vec2.add', () => {
  it('adds two vectors', () => {
    expect(Vec2.add({ x: 1, y: 2 }, { x: 3, y: 4 })).toEqual({ x: 4, y: 6 });
  });
  it('writes into out param', () => {
    const out = vec2();
    const result = Vec2.add({ x: 1, y: 2 }, { x: 3, y: 4 }, out);
    expect(result).toBe(out);
    expect(out).toEqual({ x: 4, y: 6 });
  });
});

describe('Vec2.sub', () => {
  it('subtracts', () => {
    expect(Vec2.sub({ x: 5, y: 7 }, { x: 2, y: 3 })).toEqual({ x: 3, y: 4 });
  });
  it('writes into out param', () => {
    const out = vec2();
    Vec2.sub({ x: 5, y: 7 }, { x: 2, y: 3 }, out);
    expect(out).toEqual({ x: 3, y: 4 });
  });
});

describe('Vec2.scale', () => {
  it('scales vector', () => {
    expect(Vec2.scale({ x: 2, y: 3 }, 3)).toEqual({ x: 6, y: 9 });
  });
  it('scale by 0', () => {
    expect(Vec2.scale({ x: 5, y: 5 }, 0)).toEqual({ x: 0, y: 0 });
  });
  it('writes into out param', () => {
    const out = vec2();
    Vec2.scale({ x: 2, y: 3 }, 2, out);
    expect(out).toEqual({ x: 4, y: 6 });
  });
});

describe('Vec2.normalize', () => {
  it('normalizes non-zero vector', () => {
    const n = Vec2.normalize({ x: 3, y: 4 });
    expect(Math.abs(Vec2.length(n) - 1)).toBeLessThan(1e-6);
  });
  it('keeps the direction of a non-zero vector', () => {
    const n = Vec2.normalize({ x: 3, y: 4 });
    expect(n.x).toBeCloseTo(0.6, 12);
    expect(n.y).toBeCloseTo(0.8, 12);
  });
  it('returns zero for zero vector', () => {
    expect(Vec2.normalize({ x: 0, y: 0 })).toEqual({ x: 0, y: 0 });
  });
  it('writes into out param', () => {
    const out = vec2();
    Vec2.normalize({ x: 0, y: 5 }, out);
    expect(out).toEqual({ x: 0, y: 1 });
  });
});

describe('Vec2.dot', () => {
  it('perpendicular = 0', () => {
    expect(Vec2.dot({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(0);
  });
  it('parallel = product of lengths', () => {
    expect(Vec2.dot({ x: 3, y: 0 }, { x: 5, y: 0 })).toBe(15);
  });
  it('antiparallel = negative', () => {
    expect(Vec2.dot({ x: 1, y: 0 }, { x: -1, y: 0 })).toBe(-1);
  });
});

describe('Vec2.cross', () => {
  it('parallel = 0', () => {
    expect(Vec2.cross({ x: 1, y: 0 }, { x: 2, y: 0 })).toBe(0);
  });
  it('perpendicular = area', () => {
    expect(Vec2.cross({ x: 1, y: 0 }, { x: 0, y: 1 })).toBe(1);
  });
  it('swapping the operands flips the sign', () => {
    expect(Vec2.cross({ x: 0, y: 1 }, { x: 1, y: 0 })).toBe(-1);
  });
  it('general case: 2*7 - 3*5', () => {
    expect(Vec2.cross({ x: 2, y: 3 }, { x: 5, y: 7 })).toBe(-1);
  });
});

describe('Vec2.lerp', () => {
  it('t=0 returns a', () => {
    expect(Vec2.lerp({ x: 0, y: 0 }, { x: 10, y: 10 }, 0)).toEqual({
      x: 0,
      y: 0,
    });
  });
  it('t=1 returns b', () => {
    expect(Vec2.lerp({ x: 0, y: 0 }, { x: 10, y: 10 }, 1)).toEqual({
      x: 10,
      y: 10,
    });
  });
  it('t=0.5 returns midpoint', () => {
    expect(Vec2.lerp({ x: 0, y: 0 }, { x: 10, y: 10 }, 0.5)).toEqual({
      x: 5,
      y: 5,
    });
  });
});

describe('Vec2.slerp', () => {
  it('t=0 returns a', () => {
    const a = { x: 1, y: 0 };
    const b = { x: 0, y: 1 };
    const r = Vec2.slerp(a, b, 0);
    expect(r.x).toBeCloseTo(1, 12);
    expect(r.y).toBeCloseTo(0, 12);
  });
  it('t=1 returns b', () => {
    const a = { x: 1, y: 0 };
    const b = { x: 0, y: 1 };
    const r = Vec2.slerp(a, b, 1);
    expect(r.x).toBeCloseTo(0, 12);
    expect(r.y).toBeCloseTo(1, 12);
  });
  it('midpoint has unit length for unit inputs', () => {
    const r = Vec2.slerp({ x: 1, y: 0 }, { x: 0, y: 1 }, 0.5);
    expect(Math.abs(Vec2.length(r) - 1)).toBeLessThan(1e-6);
  });
  it('turns at constant angular speed: a third of a quarter turn is 30°', () => {
    const r = Vec2.slerp({ x: 1, y: 0 }, { x: 0, y: 1 }, 1 / 3);
    expect(r.x).toBeCloseTo(Math.sqrt(3) / 2, 12);
    expect(r.y).toBeCloseTo(0.5, 12);
  });
  it('collinear vectors fall back to lerp', () => {
    const a = { x: 1, y: 0 };
    const b = { x: 1, y: 0 };
    const r = Vec2.slerp(a, b, 0.5);
    expect(r).toEqual({ x: 1, y: 0 });
  });
});

describe('Vec2.slerp antiparallel', () => {
  const axes = [
    { x: 1, y: 0 },
    { x: 0, y: 1 },
    { x: -1, y: 0 },
    { x: Math.SQRT1_2, y: Math.SQRT1_2 },
    { x: 0.6, y: -0.8 },
  ];

  it('midpoint of (1,0) → (-1,0) is the unit vector Vec2.perp(a)', () => {
    const a = { x: 1, y: 0 };
    const r = Vec2.slerp(a, { x: -1, y: 0 }, 0.5);
    const p = Vec2.perp(a);
    expect(Vec2.length(r)).toBeCloseTo(1, 12);
    expect(Vec2.dot(r, a)).toBeCloseTo(0, 12);
    expect(r.x).toBeCloseTo(p.x, 12);
    expect(r.y).toBeCloseTo(p.y, 12);
  });

  it('midpoint is Vec2.perp(a) on every axis', () => {
    for (const a of axes) {
      const r = Vec2.slerp(a, { x: -a.x, y: -a.y }, 0.5);
      const p = Vec2.perp(a);
      expect(Vec2.length(r)).toBeCloseTo(1, 12);
      expect(r.x).toBeCloseTo(p.x, 12);
      expect(r.y).toBeCloseTo(p.y, 12);
    }
  });

  it('t=0.25 is a unit vector 45° from a on the Vec2.perp side', () => {
    for (const a of axes) {
      const r = Vec2.slerp(a, { x: -a.x, y: -a.y }, 0.25);
      expect(Vec2.length(r)).toBeCloseTo(1, 12);
      expect(Vec2.dot(r, a)).toBeCloseTo(Math.SQRT1_2, 12);
      expect(Vec2.dot(r, Vec2.perp(a))).toBeCloseTo(Math.SQRT1_2, 12);
    }
  });

  it('t=0.75 stays on the Vec2.perp side', () => {
    const a = { x: 1, y: 0 };
    const r = Vec2.slerp(a, { x: -1, y: 0 }, 0.75);
    expect(Vec2.length(r)).toBeCloseTo(1, 12);
    expect(r.x).toBeCloseTo(-Math.SQRT1_2, 12);
    expect(r.y).toBeCloseTo(Math.SQRT1_2, 12);
  });

  it('t=0 returns a exactly and t=1 returns b exactly', () => {
    for (const a of axes) {
      const b = { x: -a.x, y: -a.y };
      const r0 = Vec2.slerp(a, b, 0);
      const r1 = Vec2.slerp(a, b, 1);
      expect(r0.x).toBe(a.x);
      expect(r0.y).toBe(a.y);
      expect(r1.x).toBe(b.x);
      expect(r1.y).toBe(b.y);
    }
  });

  it('out form matches the allocating form and returns out', () => {
    for (const a of axes) {
      const b = { x: -a.x, y: -a.y };
      for (const t of [0, 0.25, 0.5, 0.75, 1]) {
        const r = Vec2.slerp(a, b, t);
        const out = { x: 99, y: 99 };
        expect(Vec2.slerp(a, b, t, out)).toBe(out);
        expect(out.x).toBe(r.x);
        expect(out.y).toBe(r.y);
        expect(Vec2.length(out)).toBeCloseTo(1, 12);
      }
    }
  });

  it('out may alias a or b', () => {
    const r = Vec2.slerp({ x: 0, y: 1 }, { x: 0, y: -1 }, 0.25);
    expect(Vec2.length(r)).toBeCloseTo(1, 12);
    const a = { x: 0, y: 1 };
    Vec2.slerp(a, { x: 0, y: -1 }, 0.25, a);
    expect(a.x).toBe(r.x);
    expect(a.y).toBe(r.y);
    const b = { x: 0, y: -1 };
    Vec2.slerp({ x: 0, y: 1 }, b, 0.25, b);
    expect(b.x).toBe(r.x);
    expect(b.y).toBe(r.y);
  });

  it('near-antiparallel input inside the 1e-6 band has unit length', () => {
    const a = { x: 1, y: 0 };
    for (const off of [1e-7, -1e-7, 5e-7, -5e-7]) {
      const angle = Math.PI - off;
      const b = { x: Math.cos(angle), y: Math.sin(angle) };
      for (const t of [0.25, 0.5, 0.75]) {
        expect(Vec2.length(Vec2.slerp(a, b, t))).toBeCloseTo(1, 9);
      }
      const r1 = Vec2.slerp(a, b, 1);
      expect(r1.x).toBe(b.x);
      expect(r1.y).toBe(b.y);
    }
  });

  it('just outside the band still takes the weighted path with unit length', () => {
    const a = { x: 1, y: 0 };
    const angle = Math.PI - 1e-3;
    const b = { x: Math.cos(angle), y: Math.sin(angle) };
    const r = Vec2.slerp(a, b, 0.5);
    expect(Vec2.length(r)).toBeCloseTo(1, 6);
    expect(r.y).toBeGreaterThan(0.99);
  });
});

describe('Vec2.distance / distanceSq', () => {
  it('distance between (0,0) and (3,4)', () => {
    expect(Vec2.distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  });
  it('distanceSq', () => {
    expect(Vec2.distanceSq({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(25);
  });
  it('distance to self is 0', () => {
    expect(Vec2.distance({ x: 5, y: 5 }, { x: 5, y: 5 })).toBe(0);
  });
});

describe('Vec2.length / lengthSq', () => {
  it('length of (3,4) is 5', () => {
    expect(Vec2.length({ x: 3, y: 4 })).toBe(5);
  });
  it('lengthSq of (3,4) is 25', () => {
    expect(Vec2.lengthSq({ x: 3, y: 4 })).toBe(25);
  });
  it('zero vector has 0 length', () => {
    expect(Vec2.length({ x: 0, y: 0 })).toBe(0);
  });
});

describe('Vec2.angle', () => {
  it('right is 0', () => {
    expect(Vec2.angle({ x: 1, y: 0 })).toBe(0);
  });
  it('up is -PI/2', () => {
    expect(Vec2.angle({ x: 0, y: -1 })).toBeCloseTo(-Math.PI / 2, 12);
  });
  it('left is PI', () => {
    expect(Vec2.angle({ x: -1, y: 0 })).toBeCloseTo(Math.PI, 12);
  });
});

describe('Vec2.rotate', () => {
  it('rotate right by PI/2 gives up (screen coords)', () => {
    const r = Vec2.rotate({ x: 1, y: 0 }, -Math.PI / 2);
    expect(r.x).toBeCloseTo(0, 12);
    expect(r.y).toBeCloseTo(-1, 12);
  });
  it('rotate by 0 is identity', () => {
    expect(Vec2.rotate({ x: 3, y: 4 }, 0)).toEqual({ x: 3, y: 4 });
  });
  it('rotate by 2PI is identity', () => {
    const r = Vec2.rotate({ x: 3, y: 4 }, Math.PI * 2);
    expect(r.x).toBeCloseTo(3, 12);
    expect(r.y).toBeCloseTo(4, 12);
  });
  it('rotate down by PI/2 gives left', () => {
    const r = Vec2.rotate({ x: 0, y: 1 }, Math.PI / 2);
    expect(r.x).toBeCloseTo(-1, 12);
    expect(r.y).toBeCloseTo(0, 12);
  });
  it('rotate (3,4) by PI/2 gives (-4,3)', () => {
    const r = Vec2.rotate({ x: 3, y: 4 }, Math.PI / 2);
    expect(r.x).toBeCloseTo(-4, 12);
    expect(r.y).toBeCloseTo(3, 12);
  });
});

describe('Vec2.equals', () => {
  it('same vectors equal', () => {
    expect(Vec2.equals({ x: 1, y: 2 }, { x: 1, y: 2 })).toBe(true);
  });
  it('different vectors not equal', () => {
    expect(Vec2.equals({ x: 1, y: 2 }, { x: 1, y: 3 })).toBe(false);
  });
  it('within epsilon', () => {
    expect(Vec2.equals({ x: 1, y: 2 }, { x: 1 + 1e-7, y: 2 - 1e-7 })).toBe(true);
  });
});

describe('Vec2.clone', () => {
  it('creates independent copy', () => {
    const a = { x: 1, y: 2 };
    const b = Vec2.clone(a);
    expect(b).toEqual(a);
    b.x = 99;
    expect(a.x).toBe(1);
  });
});

describe('Vec2.clampLength', () => {
  it('shortens long vector', () => {
    const r = Vec2.clampLength({ x: 6, y: 8 }, 5);
    expect(Math.abs(Vec2.length(r) - 5)).toBeLessThan(1e-6);
  });
  it('keeps the direction of a shortened vector', () => {
    const r = Vec2.clampLength({ x: 6, y: 8 }, 5);
    expect(r.x).toBeCloseTo(3, 12);
    expect(r.y).toBeCloseTo(4, 12);
  });
  it('does not change short vector', () => {
    const r = Vec2.clampLength({ x: 1, y: 0 }, 5);
    expect(r).toEqual({ x: 1, y: 0 });
  });
  it('writes into out param', () => {
    const out = vec2();
    Vec2.clampLength({ x: 6, y: 8 }, 5, out);
    expect(Math.abs(Vec2.length(out) - 5)).toBeLessThan(1e-6);
    expect(out.x).toBeCloseTo(3, 12);
    expect(out.y).toBeCloseTo(4, 12);
  });
});

describe('Vec2.scaleToLengthInto', () => {
  it('axis-aligned vector scaled to length', () => {
    const out = vec2();
    const result = Vec2.scaleToLengthInto(0, 3, 5, out);
    expect(result).toBe(out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(5);
  });
  it('diagonal vector preserves direction with magnitude == length', () => {
    const out = vec2();
    Vec2.scaleToLengthInto(3, 4, 10, out);
    // |(3,4)| = 5, so the factor is exactly 10 / 5 = 2.
    expect(out).toEqual({ x: 6, y: 8 });
  });
  it('zero vector writes zeros', () => {
    const out = vec2(99, 99);
    Vec2.scaleToLengthInto(0, 0, 5, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });
  it('a non-zero vector shorter than 1e-6 writes zeros', () => {
    const out = vec2(99, 99);
    Vec2.scaleToLengthInto(5e-7, 0, 5, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });
  it('a vector just longer than 1e-6 is scaled to full length', () => {
    const out = vec2(99, 99);
    Vec2.scaleToLengthInto(2e-6, 0, 5, out);
    expect(out.x).toBeCloseTo(5, 12);
    expect(out.y).toBe(0);
  });
});

describe('Vec2.turnVelocityTowardInto', () => {
  it('returns the same out object', () => {
    const out = vec2();
    const result = Vec2.turnVelocityTowardInto(1, 0, 0, 1, 0.1, out);
    expect(result).toBe(out);
  });

  it('preserves speed within tight tolerance', () => {
    const out = vec2();
    Vec2.turnVelocityTowardInto(3, 4, 1, 0, 0.5, out);
    const speed = Math.hypot(out.x, out.y);
    expect(Math.abs(speed - 5)).toBeLessThan(1e-10);
  });

  it('with maxStep >= angular distance, velocity points at target direction', () => {
    const out = vec2();
    // velocity pointing right (1,0), target pointing up (0,1), maxStep = PI
    Vec2.turnVelocityTowardInto(1, 0, 0, 1, Math.PI, out);
    const ang = Math.atan2(out.y, out.x);
    expect(Math.abs(ang - Math.PI / 2)).toBeLessThan(1e-10);
  });

  it('with small maxStep, rotates by exactly maxStep', () => {
    const speed = 5;
    const out = vec2();
    // velocity at angle 0, target at angle PI/2
    Vec2.turnVelocityTowardInto(speed, 0, 0, speed, 0.1, out);
    const newAng = Math.atan2(out.y, out.x);
    expect(Math.abs(newAng - 0.1)).toBeLessThan(1e-10);
  });

  it('speed 0 writes (0, 0)', () => {
    const out = vec2();
    Vec2.turnVelocityTowardInto(0, 0, 1, 0, 0.5, out);
    expect(out.x).toBe(0);
    expect(out.y).toBe(0);
  });

  it('overwrites stale out values with the turned velocity', () => {
    // Unit velocity at angle 0, target at angle PI: the turn is clamped to +0.2 rad.
    const out = vec2(99, 99);
    Vec2.turnVelocityTowardInto(1, 0, -1, 0, 0.2, out);
    expect(out.x).toBeCloseTo(Math.cos(0.2), 12);
    expect(out.y).toBeCloseTo(Math.sin(0.2), 12);
  });
});

describe('Vec2.perp', () => {
  it('rotates 90 degrees clockwise in screen space', () => {
    expect(Vec2.perp({ x: 1, y: 0 })).toEqual({ x: -0, y: 1 });
    expect(Vec2.perp({ x: 0, y: 1 })).toEqual({ x: -1, y: 0 });
  });

  it('is orthogonal to its input', () => {
    const v = { x: 3, y: -7 };
    expect(Vec2.dot(v, Vec2.perp(v))).toBe(0);
  });

  it('preserves length', () => {
    const v = { x: 3, y: 4 };
    expect(Vec2.length(Vec2.perp(v))).toBeCloseTo(5, 12);
  });

  it('writes into out and returns it', () => {
    const out = { x: 0, y: 0 };
    const r = Vec2.perp({ x: 2, y: 5 }, out);
    expect(r).toBe(out);
    expect(out).toEqual({ x: -5, y: 2 });
  });

  it('aliases safely when out is the input', () => {
    const v = { x: 2, y: 5 };
    Vec2.perp(v, v);
    expect(v).toEqual({ x: -5, y: 2 });
  });
});

describe('Vec2.crossSV', () => {
  it('computes the scalar-cross-vector product', () => {
    expect(Vec2.crossSV(2, { x: 3, y: 4 })).toEqual({ x: -8, y: 6 });
  });

  it('equals perp scaled by s', () => {
    const v = { x: 3, y: -4 };
    const s = 2.5;
    expect(Vec2.crossSV(s, v)).toEqual(Vec2.scale(Vec2.perp(v), s));
  });

  it('returns zero for a zero scalar', () => {
    expect(Vec2.crossSV(0, { x: 3, y: 4 })).toEqual({ x: -0, y: 0 });
  });

  it('writes into out and returns it', () => {
    const out = { x: 0, y: 0 };
    const r = Vec2.crossSV(3, { x: 1, y: 2 }, out);
    expect(r).toBe(out);
    expect(out).toEqual({ x: -6, y: 3 });
  });

  it('aliases safely when out is the input vector', () => {
    const v = { x: 1, y: 2 };
    Vec2.crossSV(3, v, v);
    expect(v).toEqual({ x: -6, y: 3 });
  });
});
