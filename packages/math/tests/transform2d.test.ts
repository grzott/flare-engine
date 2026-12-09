import { describe, expect, it } from 'bun:test';
import { Transform2D } from '../src/index.js';

describe('Transform2D.identity', () => {
  it('creates identity', () => {
    const t = Transform2D.identity();
    expect(t.position).toEqual({ x: 0, y: 0 });
    expect(t.rotation).toBe(0);
    expect(t.scale).toEqual({ x: 1, y: 1 });
  });
});

describe('Transform2D.create', () => {
  it('creates with defaults', () => {
    const t = Transform2D.create();
    expect(t.position).toEqual({ x: 0, y: 0 });
    expect(t.rotation).toBe(0);
    expect(t.scale).toEqual({ x: 1, y: 1 });
  });
  it('creates with values', () => {
    const t = Transform2D.create(10, 20, Math.PI, 2, 3);
    expect(t.position).toEqual({ x: 10, y: 20 });
    expect(t.rotation).toBe(Math.PI);
    expect(t.scale).toEqual({ x: 2, y: 3 });
  });
});

describe('Transform2D.localToWorld', () => {
  it('identity does nothing', () => {
    const t = Transform2D.identity();
    const p = Transform2D.localToWorld(t, { x: 5, y: 3 });
    expect(p).toEqual({ x: 5, y: 3 });
  });
  it('translation only', () => {
    const t = Transform2D.create(10, 20);
    const p = Transform2D.localToWorld(t, { x: 1, y: 2 });
    expect(p).toEqual({ x: 11, y: 22 });
  });
  it('scale only', () => {
    const t = Transform2D.create(0, 0, 0, 2, 3);
    const p = Transform2D.localToWorld(t, { x: 4, y: 5 });
    expect(p).toEqual({ x: 8, y: 15 });
  });
  it('rotation only (90 deg)', () => {
    const t = Transform2D.create(0, 0, Math.PI / 2);
    const p = Transform2D.localToWorld(t, { x: 1, y: 0 });
    expect(p.x).toBeCloseTo(0, 12);
    expect(p.y).toBeCloseTo(1, 12);
  });
  it('combined transform', () => {
    const t = Transform2D.create(10, 10, Math.PI / 2, 2, 2);
    const p = Transform2D.localToWorld(t, { x: 1, y: 0 });
    expect(p.x).toBeCloseTo(10, 12);
    expect(p.y).toBeCloseTo(12, 12);
  });
  it('scales each axis by its own factor before rotating, then translates', () => {
    // Scale (1,1) by (2,3) → (2,3); a quarter turn takes (x,y) to (-y,x) → (-3,2); add (10,20).
    const t = Transform2D.create(10, 20, Math.PI / 2, 2, 3);
    const p = Transform2D.localToWorld(t, { x: 1, y: 1 });
    expect(p.x).toBeCloseTo(7, 12);
    expect(p.y).toBeCloseTo(22, 12);
  });
});

describe('Transform2D.worldToLocal', () => {
  it('identity does nothing', () => {
    const t = Transform2D.identity();
    const p = Transform2D.worldToLocal(t, { x: 5, y: 3 });
    expect(p).toEqual({ x: 5, y: 3 });
  });
  it('inverse of localToWorld', () => {
    const t = Transform2D.create(10, 20, 0.5, 2, 3);
    const local = { x: 3, y: 4 };
    const world = Transform2D.localToWorld(t, local);
    const back = Transform2D.worldToLocal(t, world);
    expect(back.x).toBeCloseTo(local.x, 12);
    expect(back.y).toBeCloseTo(local.y, 12);
  });
  it('undoes the translation, then the rotation, then each axis scale', () => {
    // (7,22) - (10,20) = (-3,2); a quarter turn back takes (x,y) to (y,-x) → (2,3); ÷ (2,3).
    const t = Transform2D.create(10, 20, Math.PI / 2, 2, 3);
    const p = Transform2D.worldToLocal(t, { x: 7, y: 22 });
    expect(p.x).toBeCloseTo(1, 12);
    expect(p.y).toBeCloseTo(1, 12);
  });
  it('handles zero scale', () => {
    const t = Transform2D.create(0, 0, 0, 0, 0);
    const p = Transform2D.worldToLocal(t, { x: 5, y: 5 });
    expect(p).toEqual({ x: 0, y: 0 });
  });
  it('zeroes only the axis whose scale is zero', () => {
    expect(Transform2D.worldToLocal(Transform2D.create(0, 0, 0, 0, 2), { x: 5, y: 6 })).toEqual({
      x: 0,
      y: 3,
    });
    expect(Transform2D.worldToLocal(Transform2D.create(0, 0, 0, 2, 0), { x: 5, y: 6 })).toEqual({
      x: 2.5,
      y: 0,
    });
  });
});

describe('Transform2D.clone', () => {
  it('creates independent copy', () => {
    const t = Transform2D.create(1, 2, 0.5, 3, 4);
    const c = Transform2D.clone(t);
    expect(c.position).toEqual(t.position);
    expect(c.rotation).toBe(t.rotation);
    expect(c.scale).toEqual(t.scale);
    c.position.x = 99;
    c.scale.x = 77;
    expect(t.position).toEqual({ x: 1, y: 2 });
    expect(t.scale).toEqual({ x: 3, y: 4 });
  });
});
