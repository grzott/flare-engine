import { describe, expect, test } from 'bun:test';
import {
  directionInto,
  type OriginSpec,
  resolveEdge,
  resolveOriginInto,
  type Vec2Out,
} from '../../src/core/conventions';

const out = (): Vec2Out => ({ x: 0, y: 0 });

describe('directionInto', () => {
  test('0° is up, 90° right and 180° down: angles run clockwise', () => {
    expect(directionInto(0, out())).toMatchObject({ x: 0, y: -1 });
    expect(directionInto(90, out()).x).toBeCloseTo(1, 12);
    expect(directionInto(180, out()).y).toBeCloseTo(1, 12);
  });

  test('270° is left, and the vector is unit length at any angle', () => {
    expect(directionInto(270, out()).x).toBeCloseTo(-1, 12);
    expect(directionInto(270, out()).y).toBeCloseTo(0, 12);
    for (const angle of [-45, 33, 135, 400]) {
      const o = directionInto(angle, out());
      expect(Math.hypot(o.x, o.y)).toBeCloseTo(1, 12);
    }
  });

  test('45° points up and to the right', () => {
    const o = directionInto(45, out());
    expect(o.x).toBeCloseTo(Math.SQRT1_2, 12);
    expect(o.y).toBeCloseTo(-Math.SQRT1_2, 12);
  });

  test('writes into and returns the out object', () => {
    const o: Vec2Out = { x: 7, y: 7 };
    expect(directionInto(90, o)).toBe(o);
  });
});

describe('resolveOriginInto', () => {
  test("'center' is the middle of the element, in pixels", () => {
    expect(resolveOriginInto('center', 200, 80, null, out())).toEqual({ x: 100, y: 40 });
  });

  test('a normalised origin scales by the element size', () => {
    expect(resolveOriginInto({ x: 0, y: 1 }, 200, 80, null, out())).toEqual({ x: 0, y: 80 });
    expect(resolveOriginInto({ x: 0.25, y: 0.5 }, 200, 80, null, out())).toEqual({ x: 50, y: 40 });
  });

  test("'press' uses the press point, which is already in element pixels", () => {
    expect(resolveOriginInto('press', 200, 80, { x: 12, y: 34 }, out())).toEqual({ x: 12, y: 34 });
  });

  test("'press' with no press point resolves to the centre", () => {
    expect(resolveOriginInto('press', 200, 80, null, out())).toEqual({ x: 100, y: 40 });
  });

  test('any other word resolves to the centre, as a hand-written preset can carry one', () => {
    const word = 'top-left' as unknown as OriginSpec;
    expect(resolveOriginInto(word, 200, 80, { x: 12, y: 34 }, out())).toEqual({ x: 100, y: 40 });
  });

  test('a press point is ignored unless the origin asks for it', () => {
    expect(resolveOriginInto('center', 200, 80, { x: 12, y: 34 }, out())).toEqual({
      x: 100,
      y: 40,
    });
  });

  test('writes into and returns the out object, and leaves the press point alone', () => {
    const press: Vec2Out = { x: 12, y: 34 };
    const o = out();
    expect(resolveOriginInto('press', 200, 80, press, o)).toBe(o);
    expect(press).toEqual({ x: 12, y: 34 });
  });
});

describe('resolveEdge', () => {
  test('start is the left edge, and the right one under rtl', () => {
    expect(resolveEdge('start', false)).toBe('left');
    expect(resolveEdge('start', true)).toBe('right');
  });

  test('end is the opposite of start', () => {
    expect(resolveEdge('end', false)).toBe('right');
    expect(resolveEdge('end', true)).toBe('left');
  });

  test('physical edges ignore rtl', () => {
    for (const edge of ['left', 'right', 'top', 'bottom'] as const) {
      expect(resolveEdge(edge, false)).toBe(edge);
      expect(resolveEdge(edge, true)).toBe(edge);
    }
  });
});
