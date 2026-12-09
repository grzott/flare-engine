import { describe, expect, test } from 'bun:test';
import { ParticlePool } from '../src/particle-pool.js';

describe('ParticlePool', () => {
  test('starts with zero active particles', () => {
    const pool = new ParticlePool(64);
    expect(pool.activeCount).toBe(0);
    expect(pool.particles.length).toBe(0);
  });

  test('acquires a particle and makes it active', () => {
    const pool = new ParticlePool(64);
    const p = pool.acquire();
    expect(p.active).toBe(true);
    expect(pool.activeCount).toBe(1);
  });

  test('sets initial particle state on acquire', () => {
    const pool = new ParticlePool(64);
    expect(pool.acquire()).toEqual({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0,
      startSize: 1,
      endSize: 1,
      startAlpha: 1,
      endAlpha: 0,
      startR: 1,
      startG: 1,
      startB: 1,
      endR: 1,
      endG: 1,
      endB: 1,
      rotation: 0,
      angularVelocity: 0,
      active: true,
    });
  });

  test('updates active particles with gravity and position', () => {
    const pool = new ParticlePool(64);
    const p = pool.acquire();
    p.life = 2;
    p.maxLife = 2;
    p.vx = 100;
    p.vy = 0;

    pool.update(0.1, 0, 100); // gravity Y = 100
    expect(p.x).toBeCloseTo(10, 5); // 100 * 0.1
    expect(p.vy).toBeCloseTo(10, 5); // 100 * 0.1 gravity
    expect(p.y).toBeCloseTo(1, 5); // 10 * 0.1
  });

  test('removes dead particles on update', () => {
    const pool = new ParticlePool(64);
    const p = pool.acquire();
    p.life = 0.05;
    p.maxLife = 1;

    pool.update(0.1, 0, 0);
    expect(pool.activeCount).toBe(0);
    expect(p.active).toBe(false);
  });

  test('getSize interpolates between start and end', () => {
    const pool = new ParticlePool(8);
    const p = pool.acquire();
    p.life = 0.5;
    p.maxLife = 1;
    p.startSize = 10;
    p.endSize = 0;

    // t = 1 - 0.5/1 = 0.5
    expect(pool.getSize(p)).toBeCloseTo(5, 5);
  });

  test('getAlpha interpolates between start and end', () => {
    const pool = new ParticlePool(8);
    const p = pool.acquire();
    p.life = 0.25;
    p.maxLife = 1;
    p.startAlpha = 1;
    p.endAlpha = 0;

    // t = 1 - 0.25/1 = 0.75
    expect(pool.getAlpha(p)).toBeCloseTo(0.25, 5);
  });

  test('getColor interpolates between start and end', () => {
    const pool = new ParticlePool(8);
    const p = pool.acquire();
    p.life = 0.5;
    p.maxLife = 1;
    p.startR = 1;
    p.startG = 0;
    p.startB = 0;
    p.endR = 0;
    p.endG = 1;
    p.endB = 0;
    p.startAlpha = 1;
    p.endAlpha = 0;

    const c = pool.getColor(p);
    expect(c.r).toBeCloseTo(0.5, 5);
    expect(c.g).toBeCloseTo(0.5, 5);
    expect(c.b).toBe(0);
    expect(c.a).toBeCloseTo(0.5, 5);
  });

  test('getColor reuses its shared buffer across calls (zero-alloc)', () => {
    const pool = new ParticlePool(8);
    const p1 = pool.acquire();
    p1.life = 1;
    p1.maxLife = 1;
    const p2 = pool.acquire();
    p2.life = 1;
    p2.maxLife = 1;
    const c1 = pool.getColor(p1);
    const c2 = pool.getColor(p2);
    expect(c1).toBe(c2);
  });

  test('getColorInto writes into the caller-supplied out param', () => {
    const pool = new ParticlePool(8);
    const p = pool.acquire();
    p.life = 1;
    p.maxLife = 1;
    p.startR = 0.25;
    p.startG = 0.5;
    p.startB = 0.75;
    p.startAlpha = 1;
    p.endR = 0.25;
    p.endG = 0.5;
    p.endB = 0.75;
    p.endAlpha = 1;
    const out = { r: 0, g: 0, b: 0, a: 0 };
    const ret = pool.getColorInto(p, out);
    expect(ret).toBe(out);
    expect(out.r).toBeCloseTo(0.25, 5);
    expect(out.g).toBeCloseTo(0.5, 5);
    expect(out.b).toBeCloseTo(0.75, 5);
    expect(out.a).toBe(1);
  });

  test('clears all active particles', () => {
    const pool = new ParticlePool(64);
    for (let i = 0; i < 10; i++) {
      const p = pool.acquire();
      p.life = 10;
      p.maxLife = 10;
    }
    expect(pool.activeCount).toBe(10);
    pool.clear();
    expect(pool.activeCount).toBe(0);
  });

  test('recycles particles after release', () => {
    const pool = new ParticlePool(2);
    const p1 = pool.acquire();
    p1.life = 0.01;
    p1.maxLife = 1;
    pool.update(0.1, 0, 0); // kills p1

    const p2 = pool.acquire();
    // Should reuse the same object
    expect(p2).toBe(p1);
    expect(p2.active).toBe(true);
  });

  test('hands a recycled particle back with every field at its default', () => {
    const pool = new ParticlePool(1);
    const p1 = pool.acquire();
    p1.x = 11;
    p1.y = 12;
    p1.vx = 13;
    p1.vy = 14;
    p1.life = 0.5;
    p1.maxLife = 2;
    p1.startSize = 9;
    p1.endSize = 7;
    p1.startAlpha = 0.4;
    p1.endAlpha = 0.6;
    p1.startR = 0.1;
    p1.startG = 0.2;
    p1.startB = 0.3;
    p1.endR = 0.7;
    p1.endG = 0.8;
    p1.endB = 0.9;
    p1.rotation = 1.5;
    p1.angularVelocity = 3;
    // Survives this step, so the integrator dirties position, velocity and rotation too.
    pool.update(0.25, 5, 5);
    expect(pool.activeCount).toBe(1);
    pool.update(1, 0, 0);
    expect(pool.activeCount).toBe(0);

    const p2 = pool.acquire();
    expect(p2).toBe(p1);
    expect(p2).toEqual({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      life: 0,
      maxLife: 0,
      startSize: 1,
      endSize: 1,
      startAlpha: 1,
      endAlpha: 0,
      startR: 1,
      startG: 1,
      startB: 1,
      endR: 1,
      endG: 1,
      endB: 1,
      rotation: 0,
      angularVelocity: 0,
      active: true,
    });
  });

  test('hands back default fields after clear() as well', () => {
    const pool = new ParticlePool(1);
    const p1 = pool.acquire();
    p1.life = 5;
    p1.maxLife = 5;
    p1.rotation = 2;
    p1.angularVelocity = 4;
    p1.startR = 0.25;
    p1.endB = 0.5;
    pool.clear();

    const p2 = pool.acquire();
    expect(p2).toBe(p1);
    expect(p2.rotation).toBe(0);
    expect(p2.angularVelocity).toBe(0);
    expect(p2.startR).toBe(1);
    expect(p2.endB).toBe(1);
    expect(p2.life).toBe(0);
    expect(p2.active).toBe(true);
  });

  test('applies rotation over time', () => {
    const pool = new ParticlePool(8);
    const p = pool.acquire();
    p.life = 2;
    p.maxLife = 2;
    p.angularVelocity = Math.PI;

    pool.update(1, 0, 0);
    expect(p.rotation).toBeCloseTo(Math.PI, 5);
  });

  describe('created counter', () => {
    test('is 0 after construction even though the constructor prewarms', () => {
      // prewarm fills the free list via factory but Pool does not count those
      // calls in _created; the counter tracks only acquire/tryAcquire factory hits.
      const pool = new ParticlePool(8);
      expect(pool.created).toBe(0);
    });

    test('increments by the overflow count when capacity is exceeded', () => {
      const cap = 4;
      const pool = new ParticlePool(cap);
      // First `cap` acquires pull from the prewarmed free list — no factory calls.
      for (let i = 0; i < cap; i++) {
        pool.acquire();
      }
      expect(pool.created).toBe(0);
      // Two more acquires exceed capacity — factory is called twice.
      pool.acquire();
      pool.acquire();
      expect(pool.created).toBe(2);
    });

    test('does not increment when releasing and re-acquiring within prewarmed capacity', () => {
      const cap = 4;
      const pool = new ParticlePool(cap);
      // Drain the entire prewarmed free list so the only way to satisfy the
      // next acquire() is from a recycled particle, not a leftover prewarm slot.
      for (let i = 0; i < cap; i++) pool.acquire();
      expect(pool.created).toBe(0);
      // Kill the first active particle via update — releases it back to the free list.
      const victim = pool.particles[0]!;
      victim.life = 0.01;
      victim.maxLife = 1;
      pool.update(0.1, 0, 0);
      // Re-acquire recycles the released item — no factory call.
      pool.acquire();
      expect(pool.created).toBe(0);
    });
  });
});
