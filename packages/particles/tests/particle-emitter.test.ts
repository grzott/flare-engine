import { describe, expect, test } from 'bun:test';
import { Color } from '@flare-engine/math';
import { ParticleEmitter } from '../src/particle-emitter.js';

describe('ParticleEmitter', () => {
  test('creates an emitter with config', () => {
    const emitter = new ParticleEmitter({
      rate: 100,
      lifetime: 1,
      speed: 50,
      direction: 0,
      spread: Math.PI,
    });
    expect(emitter.config.rate).toBe(100);
    expect(emitter.emitting).toBe(true);
    expect(emitter.pool.activeCount).toBe(0);
  });

  test('emits particles over time based on rate', () => {
    const emitter = new ParticleEmitter({
      rate: 10,
      lifetime: 2,
      speed: 50,
      direction: 0,
      spread: 0,
    });
    emitter.update(1); // 10 particles/sec * 1 sec = 10 particles
    expect(emitter.pool.activeCount).toBe(10);
  });

  test('positions particles at emitter origin', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.x = 100;
    emitter.y = 200;
    emitter.update(1);
    const p = emitter.pool.particles[0]!;
    expect(p.x).toBe(100);
    expect(p.y).toBe(200);
  });

  test('respects direction and speed', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 100,
      direction: 0, // right
      spread: 0,
    });
    emitter.update(1); // emit 1 particle
    const p = emitter.pool.particles[0]!;
    expect(p.vx).toBe(100);
    expect(p.vy).toBe(0);
  });

  test('applies gravity to particles', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
      gravityY: 100,
    });
    emitter.update(1); // emit + update
    const p = emitter.pool.particles[0]!;
    // One 1 s step at 100 px/s²: velocity gains 100, then position moves by it.
    expect(p.vy).toBe(100);
    expect(p.y).toBe(100);
  });

  test('respects maxParticles limit', () => {
    const emitter = new ParticleEmitter(
      {
        rate: 1000,
        lifetime: 10,
        speed: 0,
        direction: 0,
        spread: 0,
        maxParticles: 50,
      },
      { maxParticles: 5 },
    );
    emitter.update(1); // Would emit 1000; opts (5) overrides config (50)
    expect(emitter.pool.activeCount).toBe(5);
  });

  test('does not emit when emitting is false', () => {
    const emitter = new ParticleEmitter({
      rate: 100,
      lifetime: 1,
      speed: 50,
      direction: 0,
      spread: 0,
    });
    emitter.emitting = false;
    emitter.update(1);
    expect(emitter.pool.activeCount).toBe(0);
  });

  test('burst emits a specified number of particles', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 1,
      speed: 50,
      direction: 0,
      spread: 0,
    });
    emitter.burst(20);
    expect(emitter.pool.activeCount).toBe(20);
  });

  test('burst respects maxParticles', () => {
    const emitter = new ParticleEmitter(
      {
        rate: 0,
        lifetime: 10,
        speed: 0,
        direction: 0,
        spread: 0,
        maxParticles: 30,
      },
      { maxParticles: 3 },
    );
    emitter.burst(10);
    expect(emitter.pool.activeCount).toBe(3);
  });

  test('applies start/end colors', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
      startColor: Color.create(1, 0, 0, 1),
      endColor: Color.create(0, 1, 0, 1),
    });
    emitter.update(1);
    const p = emitter.pool.particles[0]!;
    expect(p.startR).toBe(1);
    expect(p.startG).toBe(0);
    expect(p.endR).toBe(0);
    expect(p.endG).toBe(1);
  });

  test('a missing endColor defaults to white, so the particle fades to white', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
      startColor: Color.create(1, 0, 0, 1),
    });
    emitter.update(1);
    const p = emitter.pool.particles[0]!;
    expect([p.startR, p.startG, p.startB]).toEqual([1, 0, 0]);
    expect([p.endR, p.endG, p.endB]).toEqual([1, 1, 1]);
    // Half its life is gone: halfway from red to white.
    const mid = emitter.pool.getColor(p);
    expect([mid.r, mid.g, mid.b]).toEqual([1, 0.5, 0.5]);
  });

  test('a missing startColor defaults to white', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
      endColor: Color.create(0, 1, 0, 1),
    });
    emitter.burst(1);
    const p = emitter.pool.particles[0]!;
    expect([p.startR, p.startG, p.startB]).toEqual([1, 1, 1]);
    expect([p.endR, p.endG, p.endB]).toEqual([0, 1, 0]);
  });

  test('a reused particle gets the white default, not the colour it had before', () => {
    const emitter = new ParticleEmitter(
      {
        rate: 0,
        lifetime: 1,
        speed: 0,
        direction: 0,
        spread: 0,
        startColor: Color.create(1, 0, 0, 1),
        endColor: Color.create(0, 1, 0, 1),
      },
      { maxParticles: 1 },
    );
    emitter.burst(1);
    const first = emitter.pool.particles[0]!;
    expect([first.endR, first.endG, first.endB]).toEqual([0, 1, 0]);

    emitter.update(1); // the particle dies and its slot goes back to the pool
    expect(emitter.pool.activeCount).toBe(0);

    emitter.config.endColor = undefined;
    emitter.burst(1);
    const second = emitter.pool.particles[0]!;
    expect(second).toBe(first);
    expect([second.endR, second.endG, second.endB]).toEqual([1, 1, 1]);
  });

  test('applies startSize and endSize', () => {
    const emitter = new ParticleEmitter({
      rate: 1,
      lifetime: 2,
      speed: 0,
      direction: 0,
      spread: 0,
      startSize: 10,
      endSize: 2,
    });
    emitter.update(1);
    const p = emitter.pool.particles[0]!;
    expect(p.startSize).toBe(10);
    expect(p.endSize).toBe(2);
  });

  test('reset clears particles and stops emission', () => {
    const emitter = new ParticleEmitter({
      rate: 100,
      lifetime: 10,
      speed: 50,
      direction: 0,
      spread: 0,
    });
    emitter.update(1);
    expect(emitter.pool.activeCount).toBeGreaterThan(0);
    emitter.reset();
    expect(emitter.pool.activeCount).toBe(0);
    expect(emitter.emitting).toBe(false);
  });

  test('removes particles when lifetime expires', () => {
    const emitter = new ParticleEmitter({
      rate: 10,
      lifetime: 0.5,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.update(0.1); // Emit some particles
    const count = emitter.pool.activeCount;
    expect(count).toBeGreaterThan(0);

    emitter.emitting = false;
    emitter.update(1.0); // All should expire
    expect(emitter.pool.activeCount).toBe(0);
  });

  test('emits with spread cone', () => {
    const emitter = new ParticleEmitter({
      rate: 100,
      lifetime: 2,
      speed: 100,
      direction: 0,
      spread: Math.PI, // Full circle
    });
    emitter.update(1); // Emit 100 particles

    let hasPositiveVx = false;
    let hasNegativeVx = false;
    for (const p of emitter.pool.particles) {
      if (p.vx > 10) hasPositiveVx = true;
      if (p.vx < -10) hasNegativeVx = true;
    }
    expect(hasPositiveVx).toBe(true);
    expect(hasNegativeVx).toBe(true);
  });
});

describe('ParticleEmitter cap enforcement', () => {
  test('burst never exceeds cap — no allocation past cap', () => {
    const cap = 5;
    const emitter = new ParticleEmitter(
      { rate: 0, lifetime: 10, speed: 0, direction: 0, spread: 0 },
      { maxParticles: cap },
    );
    emitter.burst(100);
    expect(emitter.pool.activeCount).toBe(cap);
    // A second burst after cap is full adds zero particles
    emitter.burst(100);
    expect(emitter.pool.activeCount).toBe(cap);
  });

  test('update loop never exceeds cap', () => {
    const cap = 7;
    const emitter = new ParticleEmitter(
      { rate: 10000, lifetime: 10, speed: 0, direction: 0, spread: 0 },
      { maxParticles: cap },
    );
    emitter.update(1);
    expect(emitter.pool.activeCount).toBe(cap);
    emitter.update(1);
    expect(emitter.pool.activeCount).toBe(cap);
  });

  test('cap from config.maxParticles when no opts provided', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
      maxParticles: 4,
    });
    emitter.burst(100);
    expect(emitter.pool.activeCount).toBe(4);
  });

  test('opts.maxParticles wins over a smaller config.maxParticles too', () => {
    const emitter = new ParticleEmitter(
      { rate: 0, lifetime: 10, speed: 0, direction: 0, spread: 0, maxParticles: 3 },
      { maxParticles: 8 },
    );
    emitter.burst(100);
    expect(emitter.pool.activeCount).toBe(8);
  });

  test('caps at 256 when neither config nor opts sets maxParticles', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.burst(300);
    expect(emitter.pool.activeCount).toBe(256);
  });

  test('drops the emission backlog when the cap is hit', () => {
    const emitter = new ParticleEmitter(
      { rate: 8, lifetime: 100, speed: 0, direction: 0, spread: 0 },
      { maxParticles: 2 },
    );
    emitter.update(1); // 8 due, 2 fit
    expect(emitter.pool.activeCount).toBe(2);
    emitter.pool.clear();
    // Half a particle is due. A kept backlog of 5 would refill the pool here.
    emitter.update(0.0625);
    expect(emitter.pool.activeCount).toBe(0);
    emitter.update(0.0625);
    expect(emitter.pool.activeCount).toBe(1);
  });
});

describe('ParticleEmitter emission contracts', () => {
  test('carries fractional emission across updates', () => {
    const emitter = new ParticleEmitter({
      rate: 4,
      lifetime: 100,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    // 4/s * 0.125 s = half a particle per update.
    emitter.update(0.125);
    expect(emitter.pool.activeCount).toBe(0);
    emitter.update(0.125);
    expect(emitter.pool.activeCount).toBe(1);
    emitter.update(0.125);
    expect(emitter.pool.activeCount).toBe(1);
    emitter.update(0.125);
    expect(emitter.pool.activeCount).toBe(2);
  });

  test('keeps every velocity inside direction +/- spread, on both sides of direction', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 100,
      direction: Math.PI / 2,
      spread: Math.PI / 8,
    });
    emitter.burst(200);
    expect(emitter.pool.activeCount).toBe(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      const angle = Math.atan2(p.vy, p.vx);
      expect(angle).toBeGreaterThanOrEqual((3 * Math.PI) / 8 - 1e-9);
      expect(angle).toBeLessThanOrEqual((5 * Math.PI) / 8 + 1e-9);
      expect(Math.hypot(p.vx, p.vy)).toBeCloseTo(100, 9);
      if (angle < min) min = angle;
      if (angle > max) max = angle;
    }
    // The cone is two-sided: samples reach the outer half of each side.
    expect(min).toBeLessThan((7 * Math.PI) / 16);
    expect(max).toBeGreaterThan((9 * Math.PI) / 16);
  });

  test('draws speed between speed and speedMax', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 50,
      speedMax: 150,
      direction: 0,
      spread: Math.PI,
    });
    emitter.burst(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      const speed = Math.hypot(p.vx, p.vy);
      expect(speed).toBeGreaterThanOrEqual(50 - 1e-9);
      expect(speed).toBeLessThanOrEqual(150 + 1e-9);
      if (speed < min) min = speed;
      if (speed > max) max = speed;
    }
    expect(min).toBeLessThan(75);
    expect(max).toBeGreaterThan(125);
  });

  test('draws lifetime between lifetime and lifetimeMax', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 1,
      lifetimeMax: 3,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.burst(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      expect(p.life).toBeGreaterThanOrEqual(1);
      expect(p.life).toBeLessThanOrEqual(3);
      expect(p.maxLife).toBe(p.life);
      if (p.life < min) min = p.life;
      if (p.life > max) max = p.life;
    }
    expect(min).toBeLessThan(1.5);
    expect(max).toBeGreaterThan(2.5);
  });

  test('uses lifetime exactly when lifetimeMax is not set', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 1.5,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.burst(3);
    for (const p of emitter.pool.particles) {
      expect(p.life).toBe(1.5);
      expect(p.maxLife).toBe(1.5);
    }
  });

  test('applies angularVelocity and spins the particle with it', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
      angularVelocity: 2,
    });
    emitter.burst(1);
    const p = emitter.pool.particles[0]!;
    expect(p.angularVelocity).toBe(2);
    expect(p.rotation).toBe(0);
    emitter.update(0.5);
    expect(p.rotation).toBe(1);
  });

  test('draws angular velocity between angularVelocity and angularVelocityMax', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
      angularVelocity: 2,
      angularVelocityMax: 6,
    });
    emitter.burst(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      expect(p.angularVelocity).toBeGreaterThanOrEqual(2);
      expect(p.angularVelocity).toBeLessThanOrEqual(6);
      if (p.angularVelocity < min) min = p.angularVelocity;
      if (p.angularVelocity > max) max = p.angularVelocity;
    }
    expect(min).toBeLessThan(3);
    expect(max).toBeGreaterThan(5);
  });

  test('treats angularVelocityMax: 0 as the upper bound of a negative range', () => {
    const emitter = new ParticleEmitter(
      {
        rate: 0,
        lifetime: 10,
        speed: 0,
        direction: 0,
        spread: 0,
        angularVelocity: -2,
        angularVelocityMax: 0,
      },
      { seed: 42 },
    );
    emitter.burst(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      expect(p.angularVelocity).toBeGreaterThanOrEqual(-2);
      expect(p.angularVelocity).toBeLessThanOrEqual(0);
      if (p.angularVelocity < min) min = p.angularVelocity;
      if (p.angularVelocity > max) max = p.angularVelocity;
    }
    expect(min).toBeLessThan(-1.5);
    expect(max).toBeGreaterThan(-0.5);
  });

  test('treats speedMax: 0 as a bound, for a point emitter and a shaped one', () => {
    for (const shape of [undefined, { kind: 'circle', radius: 10 }] as const) {
      const emitter = new ParticleEmitter(
        { rate: 0, lifetime: 10, speed: 50, speedMax: 0, direction: 0, spread: 0, shape },
        { seed: 42 },
      );
      emitter.burst(200);

      let min = Number.POSITIVE_INFINITY;
      let max = Number.NEGATIVE_INFINITY;
      for (const p of emitter.pool.particles) {
        const speed = Math.hypot(p.vx, p.vy);
        expect(speed).toBeLessThanOrEqual(50 + 1e-9);
        if (speed < min) min = speed;
        if (speed > max) max = speed;
      }
      expect(min).toBeLessThan(12.5);
      expect(max).toBeGreaterThan(37.5);
    }
  });

  test('treats lifetimeMax: 0 as a bound', () => {
    const emitter = new ParticleEmitter(
      { rate: 0, lifetime: 2, lifetimeMax: 0, speed: 0, direction: 0, spread: 0 },
      { seed: 42 },
    );
    emitter.burst(200);

    let min = Number.POSITIVE_INFINITY;
    let max = Number.NEGATIVE_INFINITY;
    for (const p of emitter.pool.particles) {
      expect(p.life).toBeGreaterThanOrEqual(0);
      expect(p.life).toBeLessThanOrEqual(2);
      expect(p.maxLife).toBe(p.life);
      if (p.life < min) min = p.life;
      if (p.life > max) max = p.life;
    }
    expect(min).toBeLessThan(0.5);
    expect(max).toBeGreaterThan(1.5);
  });

  test('fills size, alpha, colour and spin defaults when the config omits them', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
    });
    emitter.burst(1);
    const p = emitter.pool.particles[0]!;
    expect(p.startSize).toBe(4);
    expect(p.endSize).toBe(0);
    expect(p.startAlpha).toBe(1);
    expect(p.endAlpha).toBe(0);
    expect([p.startR, p.startG, p.startB, p.endR, p.endG, p.endB]).toEqual([1, 1, 1, 1, 1, 1]);
    expect(p.angularVelocity).toBe(0);
    expect(p.rotation).toBe(0);
  });

  test('applies startAlpha and endAlpha', () => {
    const emitter = new ParticleEmitter({
      rate: 0,
      lifetime: 10,
      speed: 0,
      direction: 0,
      spread: 0,
      startAlpha: 0.8,
      endAlpha: 0.2,
    });
    emitter.burst(1);
    const p = emitter.pool.particles[0]!;
    expect(p.startAlpha).toBe(0.8);
    expect(p.endAlpha).toBe(0.2);
  });

  test('starts a recycled particle at rotation 0', () => {
    const emitter = new ParticleEmitter(
      { rate: 0, lifetime: 1, speed: 0, direction: 0, spread: 0, angularVelocity: 4 },
      { maxParticles: 1 },
    );
    emitter.burst(1);
    const first = emitter.pool.particles[0]!;
    emitter.update(0.5);
    expect(first.rotation).toBe(2);
    emitter.update(1);
    expect(emitter.pool.activeCount).toBe(0);

    emitter.burst(1);
    const second = emitter.pool.particles[0]!;
    expect(second).toBe(first);
    expect(second.rotation).toBe(0);
  });
});

describe('ParticleEmitter seed / reseed', () => {
  const config = { rate: 0, lifetime: 10, speed: 100, direction: 0, spread: Math.PI };
  const rangedConfig = { ...config, speed: 50, speedMax: 150 };

  test('same seed produces identical burst velocity sequence', () => {
    const a = new ParticleEmitter(config, { seed: 42, maxParticles: 20 });
    const b = new ParticleEmitter(config, { seed: 42, maxParticles: 20 });
    a.burst(20);
    b.burst(20);
    const ap = a.pool.particles;
    const bp = b.pool.particles;
    expect(ap.length).toBe(bp.length);
    for (let i = 0; i < ap.length; i++) {
      expect(ap[i]!.vx).toBe(bp[i]!.vx);
      expect(ap[i]!.vy).toBe(bp[i]!.vy);
    }
  });

  test('different seeds produce different sequences', () => {
    const a = new ParticleEmitter(config, { seed: 1, maxParticles: 10 });
    const b = new ParticleEmitter(config, { seed: 99999, maxParticles: 10 });
    a.burst(10);
    b.burst(10);
    // At least one particle should differ
    let differs = false;
    for (let i = 0; i < 10; i++) {
      if (a.pool.particles[i]!.vx !== b.pool.particles[i]!.vx) {
        differs = true;
        break;
      }
    }
    expect(differs).toBe(true);
  });

  test('reseed restarts the sequence identically to a fresh emitter', () => {
    const fresh = new ParticleEmitter(config, { seed: 7, maxParticles: 10 });
    fresh.burst(10);
    const freshVx = fresh.pool.particles.map((p) => p.vx);

    // Emit with a different seed first, then reseed and re-burst
    const reseeded = new ParticleEmitter(config, { seed: 999, maxParticles: 10 });
    reseeded.burst(10);
    reseeded.reset();
    reseeded.emitting = true;
    reseeded.reseed(7);
    reseeded.burst(10);
    const reseededVx = reseeded.pool.particles.map((p) => p.vx);

    expect(reseededVx).toEqual(freshVx);
  });

  test('seed 0 is normalized — RNG is non-degenerate (not a dead fixed point)', () => {
    const emitter = new ParticleEmitter(rangedConfig, { seed: 0, maxParticles: 20 });
    emitter.burst(10);
    const particles = emitter.pool.particles;
    const vxValues = new Set(particles.map((p) => p.vx));
    expect(vxValues.size).toBeGreaterThan(1);
    for (const p of particles) {
      expect(Number.isFinite(p.vx)).toBe(true);
      expect(Number.isFinite(p.vy)).toBe(true);
    }
  });

  test('reseed(0) is normalized — RNG is non-degenerate', () => {
    const emitter = new ParticleEmitter(rangedConfig, { seed: 42, maxParticles: 20 });
    emitter.reseed(0);
    emitter.burst(10);
    const particles = emitter.pool.particles;
    const vxValues = new Set(particles.map((p) => p.vx));
    expect(vxValues.size).toBeGreaterThan(1);
    for (const p of particles) {
      expect(Number.isFinite(p.vx)).toBe(true);
      expect(Number.isFinite(p.vy)).toBe(true);
    }
  });

  test('negative seeds are normalized — RNG is non-degenerate', () => {
    const emitter = new ParticleEmitter(rangedConfig, { seed: -42, maxParticles: 20 });
    emitter.burst(10);
    const vxValues = new Set(emitter.pool.particles.map((p) => p.vx));
    expect(vxValues.size).toBeGreaterThan(1);
    for (const p of emitter.pool.particles) {
      expect(Number.isFinite(p.vx)).toBe(true);
    }
  });

  test('seed 2147483647 (modulus — dead point) is normalized', () => {
    const emitter = new ParticleEmitter(rangedConfig, { seed: 2147483647, maxParticles: 20 });
    emitter.burst(10);
    const vxValues = new Set(emitter.pool.particles.map((p) => p.vx));
    expect(vxValues.size).toBeGreaterThan(1);
  });
});
