import { describe, expect, it } from 'bun:test';
import { Mat3, Transform2D } from '../src/index.js';

function expectMat3Close(a: Float32Array, b: Float32Array) {
  expect(a.length).toBe(9);
  expect(b.length).toBe(9);
  for (let i = 0; i < 9; i++) {
    expect(a[i], `entry ${i} of [${a.join(', ')}]`).toBeCloseTo(b[i]!, 5);
  }
}

/** A buffer no matrix under test produces, so an entry an out form skips stays visible. */
function dirtyMat3(): Float32Array {
  return new Float32Array(9).fill(9);
}

describe('Mat3.create', () => {
  it('creates identity', () => {
    const m = Mat3.create();
    expect(m[0]).toBe(1);
    expect(m[1]).toBe(0);
    expect(m[2]).toBe(0);
    expect(m[3]).toBe(0);
    expect(m[4]).toBe(1);
    expect(m[5]).toBe(0);
    expect(m[6]).toBe(0);
    expect(m[7]).toBe(0);
    expect(m[8]).toBe(1);
  });
});

describe('Mat3.identity', () => {
  it('resets to identity', () => {
    const m = new Float32Array([2, 3, 4, 5, 6, 7, 8, 9, 10]);
    Mat3.identity(m);
    expectMat3Close(m, Mat3.create());
  });
});

describe('Mat3.multiply', () => {
  it('identity * identity = identity', () => {
    const id = Mat3.create();
    expectMat3Close(Mat3.multiply(id, id), id);
  });
  it('identity * M = M', () => {
    const id = Mat3.create();
    const t = Mat3.translate(5, 10);
    expectMat3Close(Mat3.multiply(id, t), t);
  });
  it('translate * rotate keeps the translation column', () => {
    // | 1 0 5 |   | 0 -1 0 |   | 0 -1  5 |
    // | 0 1 10| * | 1  0 0 | = | 1  0 10 |
    const m = Mat3.multiply(Mat3.translate(5, 10), Mat3.rotate(Math.PI / 2));
    expectMat3Close(m, new Float32Array([0, 1, 0, -1, 0, 0, 5, 10, 1]));
  });
  it('rotate * translate rotates the translation column', () => {
    // | 0 -1 0 |   | 1 0 5 |   | 0 -1 -10 |
    // | 1  0 0 | * | 0 1 10| = | 1  0   5 |
    const m = Mat3.multiply(Mat3.rotate(Math.PI / 2), Mat3.translate(5, 10));
    expectMat3Close(m, new Float32Array([0, 1, 0, -1, 0, 0, -10, 5, 1]));
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    // | 1 0 5 |   | 2 0 0 |   | 2 0 5 |
    // | 0 1 10| * | 0 3 0 | = | 0 3 10|
    const out = dirtyMat3();
    const result = Mat3.multiply(Mat3.translate(5, 10), Mat3.scale(2, 3), out);
    expect(result).toBe(out);
    expectMat3Close(out, new Float32Array([2, 0, 0, 0, 3, 0, 5, 10, 1]));
  });
});

describe('Mat3.translate', () => {
  it('creates translation matrix', () => {
    const m = Mat3.translate(5, 10);
    expect(m[6]).toBe(5);
    expect(m[7]).toBe(10);
    expect(m[0]).toBe(1);
    expect(m[4]).toBe(1);
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    const out = dirtyMat3();
    expect(Mat3.translate(5, 10, out)).toBe(out);
    expectMat3Close(out, new Float32Array([1, 0, 0, 0, 1, 0, 5, 10, 1]));
  });
});

describe('Mat3.rotate', () => {
  it('creates rotation matrix', () => {
    const m = Mat3.rotate(Math.PI / 2);
    expect(m[0]).toBeCloseTo(0, 12);
    expect(m[1]).toBeCloseTo(1, 12);
    expect(m[3]).toBeCloseTo(-1, 12);
    expect(m[4]).toBeCloseTo(0, 12);
  });
  it('zero rotation is identity', () => {
    const m = Mat3.rotate(0);
    expectMat3Close(m, Mat3.create());
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    const out = dirtyMat3();
    expect(Mat3.rotate(Math.PI / 2, out)).toBe(out);
    expectMat3Close(out, new Float32Array([0, 1, 0, -1, 0, 0, 0, 0, 1]));
  });
});

describe('Mat3.scale', () => {
  it('creates scale matrix', () => {
    const m = Mat3.scale(2, 3);
    expect(m[0]).toBe(2);
    expect(m[4]).toBe(3);
    expect(m[8]).toBe(1);
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    const out = dirtyMat3();
    expect(Mat3.scale(2, 3, out)).toBe(out);
    expectMat3Close(out, new Float32Array([2, 0, 0, 0, 3, 0, 0, 0, 1]));
  });
});

describe('Mat3.invert', () => {
  it('inverts identity', () => {
    const id = Mat3.create();
    const inv = Mat3.invert(id);
    expect(inv).not.toBeNull();
    expectMat3Close(inv!, id);
  });
  it('inverts translation', () => {
    const m = Mat3.translate(5, 10);
    const inv = Mat3.invert(m)!;
    expect(inv).not.toBeNull();
    expectMat3Close(Mat3.multiply(m, inv), Mat3.create());
  });
  it('inverts rotation', () => {
    const m = Mat3.rotate(1.2);
    const inv = Mat3.invert(m)!;
    expectMat3Close(Mat3.multiply(m, inv), Mat3.create());
  });
  it('returns null for singular matrix', () => {
    const m = new Float32Array(9); // all zeros
    expect(Mat3.invert(m)).toBeNull();
  });
  it('inverts a scale by the reciprocal of each axis (determinant 8)', () => {
    const inv = Mat3.invert(Mat3.scale(2, 4));
    expect(inv).not.toBeNull();
    expectMat3Close(inv!, new Float32Array([0.5, 0, 0, 0, 0.25, 0, 0, 0, 1]));
  });
  it('inverts a translate-rotate-scale matrix', () => {
    const m = Mat3.fromTransform(Transform2D.create(10, 20, 0.5, 2, 3));
    const inv = Mat3.invert(m)!;
    expectMat3Close(Mat3.multiply(m, inv), Mat3.create());
    expectMat3Close(Mat3.multiply(inv, m), Mat3.create());
  });
  it('returns null for a singular matrix with non-zero entries', () => {
    expect(Mat3.invert(Mat3.scale(0, 1))).toBeNull();
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    const out = dirtyMat3();
    const result = Mat3.invert(Mat3.scale(2, 4), out);
    expect(result).toBe(out);
    expectMat3Close(out, new Float32Array([0.5, 0, 0, 0, 0.25, 0, 0, 0, 1]));
  });
});

describe('Mat3.fromTransform', () => {
  it('identity transform yields identity matrix', () => {
    const t = Transform2D.identity();
    expectMat3Close(Mat3.fromTransform(t), Mat3.create());
  });
  it('translation only', () => {
    const t = Transform2D.create(5, 10);
    const m = Mat3.fromTransform(t);
    expect(m[6]).toBe(5);
    expect(m[7]).toBe(10);
  });
  it('round-trip with localToWorld', () => {
    const t = Transform2D.create(10, 20, 0.5, 2, 3);
    const m = Mat3.fromTransform(t);
    // Transform point (1,1) with the matrix
    const x = 1,
      y = 1;
    const wx = m[0]! * x + m[3]! * y + m[6]!;
    const wy = m[1]! * x + m[4]! * y + m[7]!;
    const expected = Transform2D.localToWorld(t, { x: 1, y: 1 });
    // The matrix holds float32 entries, so it matches the float64 point to about 1e-6.
    expect(wx).toBeCloseTo(expected.x, 5);
    expect(wy).toBeCloseTo(expected.y, 5);
  });
  it('quarter turn with non-uniform scale: scales first, then rotates, then translates', () => {
    // cos = 0, sin = 1, scale (2, 3): columns are (0, 2) and (-3, 0), then the position.
    // | 0 -3 10 |
    // | 2  0 20 |
    const m = Mat3.fromTransform(Transform2D.create(10, 20, Math.PI / 2, 2, 3));
    expectMat3Close(m, new Float32Array([0, 2, 0, -3, 0, 0, 10, 20, 1]));
    // Local (1, 1) → (0·1 - 3·1 + 10, 2·1 + 0·1 + 20) = (7, 22).
    expect(m[0]! + m[3]! + m[6]!).toBeCloseTo(7, 5);
    expect(m[1]! + m[4]! + m[7]!).toBeCloseTo(22, 5);
  });
  it('overwrites all nine entries of a dirty out buffer and returns it', () => {
    const t = Transform2D.create(10, 20, Math.PI / 2, 2, 3);
    const out = dirtyMat3();
    expect(Mat3.fromTransform(t, out)).toBe(out);
    expectMat3Close(out, new Float32Array([0, 2, 0, -3, 0, 0, 10, 20, 1]));
  });
});
