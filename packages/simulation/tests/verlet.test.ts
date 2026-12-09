import { describe, expect, test } from 'bun:test';
import { type AccelFn, leapfrogInto, verletStep } from '../src/integrate/verlet.js';

// Harmonic oscillator: a = -omega^2 * x (1D embedded in 2D SoA).
const omega = 2.0;
const harmonicAccel: AccelFn = (count, px, _py, _vx, _vy, ax, ay) => {
  for (let i = 0; i < count; i++) {
    ax[i] = -(omega * omega) * (px[i] ?? 0);
    ay[i] = -(omega * omega) * (_py[i] ?? 0);
  }
};

const zeroAccel: AccelFn = (_c, _px, _py, _vx, _vy, ax, ay) => {
  ax.fill(0);
  ay.fill(0);
};

/** SoA lanes for one particle, with the scratch lanes both integrators need. */
function particle(x: number, y: number, vx0: number, vy0: number) {
  return {
    count: 1,
    px: new Float32Array([x]),
    py: new Float32Array([y]),
    vx: new Float32Array([vx0]),
    vy: new Float32Array([vy0]),
    ax: new Float32Array(1),
    ay: new Float32Array(1),
    axPrev: new Float32Array(1),
    ayPrev: new Float32Array(1),
  };
}

type Particle = ReturnType<typeof particle>;

/** The oscillator released from rest at x = 1, so x(t) = cos(omega·t). */
const oscillator = (): Particle => particle(1, 0, 0, 0);

function leapfrog(p: Particle, dt: number, accel: AccelFn, steps: number): void {
  for (let i = 0; i < steps; i++) {
    leapfrogInto(p.count, p.px, p.py, p.vx, p.vy, dt, accel, p.ax, p.ay);
  }
}

/** Primes ax/ay with a(t), as verletStep requires on entry, then steps. */
function verlet(p: Particle, dt: number, accel: AccelFn, steps: number): void {
  accel(p.count, p.px, p.py, p.vx, p.vy, p.ax, p.ay);
  for (let i = 0; i < steps; i++) {
    verletStep(p.count, p.px, p.py, p.vx, p.vy, dt, accel, p.ax, p.ay, p.axPrev, p.ayPrev);
  }
}

// Total energy for harmonic oscillator: E = 0.5*(vx^2 + vy^2) + 0.5*omega^2*(x^2 + y^2).
function harmonicEnergy(p: Particle): number {
  return (
    0.5 * ((p.vx[0] ?? 0) ** 2 + (p.vy[0] ?? 0) ** 2) +
    0.5 * omega * omega * ((p.px[0] ?? 0) ** 2 + (p.py[0] ?? 0) ** 2)
  );
}

describe('leapfrogInto', () => {
  test('harmonic oscillator energy stays in a tight band (symplectic — forward-Euler would fail)', () => {
    const p = oscillator();

    const e0 = harmonicEnergy(p);
    leapfrog(p, 0.01, harmonicAccel, 2000);
    const e1 = harmonicEnergy(p);

    // Symplectic integrator: energy bounded within 1% of initial.
    expect(Math.abs(e1 - e0)).toBeLessThan(e0 * 0.01);
    // Symplectic run must not blow up — the amplitude stays bounded near its initial value
    // (the trajectory itself is asserted separately in the next test).
    expect(Math.abs(p.px[0] ?? 0)).toBeLessThan(1.1);
  });

  test('harmonic oscillator follows x = cos(omega·t), v = −omega·sin(omega·t)', () => {
    const p = oscillator();
    // 200 steps of 0.01 is t = 2, past the half period pi/omega ≈ 1.57, so x has changed sign.
    leapfrog(p, 0.01, harmonicAccel, 200);
    // The scheme's phase error at this step size is ~1e-4 rad by t = 2.
    expect(p.px[0] ?? Number.NaN).toBeCloseTo(Math.cos(4), 3); // −0.6536
    expect(p.vx[0] ?? Number.NaN).toBeCloseTo(-2 * Math.sin(4), 3); // 1.5136
    expect(p.py[0]).toBe(0);
    expect(p.vy[0]).toBe(0);
  });

  test('zero acceleration: position drifts linearly, velocity unchanged', () => {
    const p = particle(0, 0, 3, 4);
    const dt = 0.1;
    const steps = 50;
    leapfrog(p, dt, zeroAccel, steps);
    // x = vx0 * dt * steps = 3 * 0.1 * 50 = 15 (Float32 accumulation: precision 3)
    expect(p.px[0] ?? 0).toBeCloseTo(3.0 * dt * steps, 3);
    expect(p.py[0] ?? 0).toBeCloseTo(4.0 * dt * steps, 3);
    // velocity unchanged
    expect(p.vx[0] ?? 0).toBeCloseTo(3.0, 5);
    expect(p.vy[0] ?? 0).toBeCloseTo(4.0, 5);
  });
});

describe('verletStep', () => {
  test('reproduces same trajectory as leapfrogInto within tolerance for harmonic oscillator', () => {
    const dt = 0.01;
    const steps = 500;

    const lf = oscillator();
    leapfrog(lf, dt, harmonicAccel, steps);

    const vs = oscillator();
    verlet(vs, dt, harmonicAccel, steps);

    // Both integrators are velocity-Verlet equivalent — trajectories should match very closely.
    expect(Math.abs((lf.px[0] ?? 0) - (vs.px[0] ?? 0))).toBeLessThan(1e-3);
    expect(Math.abs((lf.vx[0] ?? 0) - (vs.vx[0] ?? 0))).toBeLessThan(1e-3);
  });

  test('zero acceleration: position drifts linearly, velocity unchanged', () => {
    const p = particle(0, 0, 5, 2);
    const dt = 0.1;
    const steps = 50;
    verlet(p, dt, zeroAccel, steps);
    expect(p.px[0] ?? 0).toBeCloseTo(5.0 * dt * steps, 5);
    expect(p.py[0] ?? 0).toBeCloseTo(2.0 * dt * steps, 5);
    expect(p.vx[0] ?? 0).toBeCloseTo(5.0, 5);
    expect(p.vy[0] ?? 0).toBeCloseTo(2.0, 5);
  });

  test('energy bounded for harmonic oscillator (symplectic)', () => {
    const p = oscillator();

    const e0 = harmonicEnergy(p);
    verlet(p, 0.01, harmonicAccel, 2000);
    const e1 = harmonicEnergy(p);
    expect(Math.abs(e1 - e0)).toBeLessThan(e0 * 0.01);
  });
});
