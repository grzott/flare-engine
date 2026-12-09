import { describe, expect, it } from 'bun:test';
import { Circle } from '../src/index.js';

describe('Circle.contains', () => {
  const c = { x: 0, y: 0, radius: 5 };
  it('contains its centre', () => expect(Circle.contains(c, { x: 0, y: 0 })).toBe(true));
  it('contains a point inside', () => expect(Circle.contains(c, { x: 3, y: 3 })).toBe(true));
  it('contains a point on the circumference', () =>
    expect(Circle.contains(c, { x: 5, y: 0 })).toBe(true));
  it('does not contain a point outside', () =>
    expect(Circle.contains(c, { x: 6, y: 0 })).toBe(false));
  it('a zero-radius circle contains its own centre', () => {
    expect(Circle.contains({ x: 0, y: 0, radius: 0 }, { x: 0, y: 0 })).toBe(true);
  });
  it('a zero-radius circle contains no other point', () => {
    expect(Circle.contains({ x: 0, y: 0, radius: 0 }, { x: 1, y: 0 })).toBe(false);
  });
});

describe('Circle.intersects', () => {
  it('overlapping circles intersect', () => {
    expect(Circle.intersects({ x: 0, y: 0, radius: 5 }, { x: 8, y: 0, radius: 5 })).toBe(true);
  });
  it('disjoint circles do not intersect', () => {
    expect(Circle.intersects({ x: 0, y: 0, radius: 3 }, { x: 10, y: 0, radius: 3 })).toBe(false);
  });
  it('touching circles (exact radii sum) do not intersect', () => {
    expect(Circle.intersects({ x: 0, y: 0, radius: 5 }, { x: 10, y: 0, radius: 5 })).toBe(false);
  });
  it('concentric circles intersect', () => {
    expect(Circle.intersects({ x: 0, y: 0, radius: 5 }, { x: 0, y: 0, radius: 3 })).toBe(true);
  });
  it('a circle intersects an identical circle', () => {
    expect(Circle.intersects({ x: 0, y: 0, radius: 5 }, { x: 0, y: 0, radius: 5 })).toBe(true);
  });
});

describe('Circle.intersectsRect', () => {
  it('circle overlapping a rect corner region intersects', () => {
    expect(
      Circle.intersectsRect({ x: 0, y: 0, radius: 5 }, { x: 3, y: 3, width: 10, height: 10 }),
    ).toBe(true);
  });
  it('circle inside the rect intersects', () => {
    expect(
      Circle.intersectsRect({ x: 5, y: 5, radius: 2 }, { x: 0, y: 0, width: 10, height: 10 }),
    ).toBe(true);
  });
  it('circle clear of the rect does not intersect', () => {
    expect(
      Circle.intersectsRect({ x: 20, y: 20, radius: 2 }, { x: 0, y: 0, width: 10, height: 10 }),
    ).toBe(false);
  });
  it('circle tangent to a rect corner intersects', () => {
    // 3-4-5 triangle from the corner (10,10): the squared distance is exactly radius² = 25.
    expect(
      Circle.intersectsRect({ x: 13, y: 14, radius: 5 }, { x: 0, y: 0, width: 10, height: 10 }),
    ).toBe(true);
  });
  it('circle just past tangency to a rect corner does not intersect', () => {
    // Squared distance 4² + 4² = 32 > 25.
    expect(
      Circle.intersectsRect({ x: 14, y: 14, radius: 5 }, { x: 0, y: 0, width: 10, height: 10 }),
    ).toBe(false);
  });
  it('circle that swallows the whole rect intersects', () => {
    expect(
      Circle.intersectsRect({ x: 5, y: 5, radius: 100 }, { x: 0, y: 0, width: 10, height: 10 }),
    ).toBe(true);
  });
});
