import { describe, expect, it } from 'bun:test';
import { type Body, createBody, writeBoxNormals, writeBoxVertices } from '../src/body.js';
import { collideInto } from '../src/manifold.js';
import {
  createPool,
  ensureBodyCapacity,
  ensureManifoldCapacity,
  type Manifold,
} from '../src/pool.js';

function setup(a: Body, b: Body) {
  const pool = createPool();
  ensureBodyCapacity(pool, 2);
  ensureManifoldCapacity(pool, 1);
  const bodies = [a, b];
  for (let i = 0; i < bodies.length; i++) {
    const body = bodies[i]!;
    writeBoxVertices(body, pool.verts, i * 8);
    writeBoxNormals(pool.verts, i * 8, body.position.x, body.position.y, pool.normals, i * 8);
  }
  return pool;
}

const unit = (x: number, y: number) => createBody({ position: { x, y }, half: { x: 1, y: 1 } });

function contactPoints(m: Manifold): number[][] {
  return m.points.slice(0, m.pointCount).map((p) => [p.x, p.y]);
}

describe('collideInto', () => {
  it('reports no contact for separated boxes', () => {
    const a = unit(0, 0);
    const b = unit(10, 0);
    const pool = setup(a, b);
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, pool.manifolds[0]!)).toBe(false);
  });

  it('builds a two-point manifold for a face-on overlap', () => {
    const a = unit(0, 0);
    const b = unit(0, 1.5);
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, m)).toBe(true);
    expect(m.pointCount).toBe(2);
    // Normal points from a toward b: +y.
    expect(m.normalX).toBeCloseTo(0, 12);
    expect(m.normalY).toBeCloseTo(1, 12);
    for (let i = 0; i < m.pointCount; i++) {
      expect(m.points[i]!.penetration).toBeCloseTo(0.5, 12);
    }
    // Both faces overlap by the same 0.5, and that tie makes the second
    // argument the reference box. The contacts are the ends of the incident
    // face, a's lower face (y = 1), which spans the same x range as b.
    expect(contactPoints(m)).toEqual([
      [1, 1],
      [-1, 1],
    ]);
  });

  it('orients the normal from a toward b regardless of argument order', () => {
    const a = unit(0, 0);
    const b = unit(0, 1.5);
    const pool = setup(b, a);
    const m = pool.manifolds[0]!;
    expect(collideInto(b, a, pool.verts, pool.normals, 0, 1, m)).toBe(true);
    expect(m.normalY).toBeCloseTo(-1, 12);
    // Swapped, the incident face is the upper face (y = 0.5) of the box at y = 1.5.
    expect(m.pointCount).toBe(2);
    expect(contactPoints(m)).toEqual([
      [-1, 0.5],
      [1, 0.5],
    ]);
  });

  it('builds a one-point manifold for a corner pressed into a face', () => {
    // b is turned 45°, so its corners sit sqrt(2) from its centre; the one
    // pointing at a reaches y = 0.8, which is 0.2 inside a's lower face
    // (y = 1). b's incident edge runs from that corner up and away to
    // y = 0.8 + sqrt(2), so its other end is clipped off outside the face.
    const a = unit(0, 0);
    const b = createBody({
      position: { x: 0.25, y: 0.8 + Math.SQRT2 },
      half: { x: 1, y: 1 },
      angle: Math.PI / 4,
    });
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, m)).toBe(true);
    expect(m.pointCount).toBe(1);
    expect(m.normalX).toBeCloseTo(0, 12);
    expect(m.normalY).toBeCloseTo(1, 12);
    expect(m.points[0]!.x).toBeCloseTo(0.25, 12);
    expect(m.points[0]!.y).toBeCloseTo(0.8, 12);
    expect(m.points[0]!.penetration).toBeCloseTo(0.2, 12);
  });

  it('reuses the same point objects across calls', () => {
    const a = unit(0, 0);
    const b = unit(0, 1.5);
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    collideInto(a, b, pool.verts, pool.normals, 0, 1, m);
    const first = m.points[0]!;
    collideInto(a, b, pool.verts, pool.normals, 0, 1, m);
    expect(m.points[0]!).toBe(first);
  });

  it('resets accumulated impulses on each rebuild', () => {
    const a = unit(0, 0);
    const b = unit(0, 1.5);
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    collideInto(a, b, pool.verts, pool.normals, 0, 1, m);
    m.points[0]!.normalImpulse = 123;
    collideInto(a, b, pool.verts, pool.normals, 0, 1, m);
    expect(m.points[0]!.normalImpulse).toBe(0);
  });

  it('sets a tangent perpendicular to the normal', () => {
    const a = unit(0, 0);
    const b = unit(0, 1.5);
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    collideInto(a, b, pool.verts, pool.normals, 0, 1, m);
    expect(m.normalX * m.tangentX + m.normalY * m.tangentY).toBeCloseTo(0, 12);
  });
});

function assertFiniteManifold(pool: ReturnType<typeof setup>) {
  const m = pool.manifolds[0]!;
  expect(Number.isFinite(m.normalX)).toBe(true);
  expect(Number.isFinite(m.normalY)).toBe(true);
  expect(Number.isFinite(m.tangentX)).toBe(true);
  expect(Number.isFinite(m.tangentY)).toBe(true);
  for (let i = 0; i < m.pointCount; i++) {
    const p = m.points[i]!;
    expect(Number.isFinite(p.x)).toBe(true);
    expect(Number.isFinite(p.y)).toBe(true);
    expect(Number.isFinite(p.penetration)).toBe(true);
  }
}

describe('degenerate geometry', () => {
  it('reports no contact for a zero-extent body', () => {
    const a = createBody({ position: { x: 0, y: 0 }, half: { x: 0, y: 0 } });
    const b = createBody({ position: { x: 0, y: 0 }, half: { x: 1, y: 1 } });
    const pool = setup(a, b);
    // A zero-extent body has no real faces (every edge normal collapses to
    // (0,0) in writeBoxNormals), so the SAT axis test rejects it before any
    // contact is built.
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, pool.manifolds[0]!)).toBe(false);
  });

  it('reports no contact when a sub-denormal reference edge clips to one point', () => {
    // a's short edges are 2e-170 long: the squared length underflows to 0, so
    // writeBoxNormals leaves their normals unnormalized (2e-170 long) and one
    // of them wins the SAT as the reference face. b's incident edge spans
    // y = -1..1, far outside that edge's slab, so the clip keeps one point.
    const a = createBody({ position: { x: 0, y: 0 }, half: { x: 5, y: 1e-170 } });
    const b = createBody({ position: { x: 0, y: 0 }, half: { x: 1, y: 1 } });
    const pool = setup(a, b);
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, pool.manifolds[0]!)).toBe(false);
  });

  it('builds a finite manifold on a reference edge whose squared length underflows', () => {
    // Same reference face as above (a's +x edge, normal left at (2e-170, 0)),
    // but b is only 2e-160 tall, so its incident edge (x = -1, y = ±1e-160)
    // lies inside the slab: 2e-170 * 1e-160 underflows to 0 against both side
    // planes and the clip keeps both points. Dividing the side vector by its
    // underflowed length would make it NaN and drop the contact instead.
    const a = createBody({ position: { x: 0, y: 0 }, half: { x: 5, y: 1e-170 } });
    const b = createBody({ position: { x: 0, y: 0 }, half: { x: 1, y: 1e-160 } });
    const pool = setup(a, b);
    const m = pool.manifolds[0]!;
    expect(collideInto(a, b, pool.verts, pool.normals, 0, 1, m)).toBe(true);
    assertFiniteManifold(pool);
    expect(m.pointCount).toBe(2);
    expect(m.normalX).toBe(2e-170);
    expect(Math.abs(m.normalY)).toBe(0);
    expect(m.points[0]!.x).toBe(-1);
    expect(m.points[0]!.y).toBe(1e-160);
    expect(m.points[1]!.x).toBe(-1);
    expect(m.points[1]!.y).toBe(-1e-160);
    // Depth along the unnormalized normal: 2e-170 * (5 - -1) = 1.2e-169.
    for (let i = 0; i < 2; i++) {
      expect(m.points[i]!.penetration / 1.2e-169).toBeCloseTo(1, 9);
    }
  });
});
