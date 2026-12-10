import { describe, expect, it, spyOn } from 'bun:test';
import { createJoystickState, releaseJoystick, updateJoystick } from '../src/virtual-joystick.js';

describe('VirtualJoystick', () => {
  it('creates with default state', () => {
    const state = createJoystickState();
    expect(state.active).toBe(false);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.offset).toEqual({ x: 0, y: 0 });
  });

  it('reports zero in dead zone', () => {
    const state = createJoystickState();
    // Touch 5px right of center (within default deadZone of 10)
    updateJoystick(state, 100, 100, 105, 100);
    expect(state.active).toBe(true);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.magnitude).toBe(0);
    // The raw offset is kept inside the dead zone.
    expect(state.offset).toEqual({ x: 5, y: 0 });
  });

  it('a touch exactly on the dead-zone radius has a direction and zero magnitude', () => {
    const state = createJoystickState();
    // Touch 10px right of center (exactly the default deadZone of 10)
    updateJoystick(state, 100, 100, 110, 100);
    expect(state.active).toBe(true);
    expect(state.direction).toEqual({ x: 1, y: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.offset).toEqual({ x: 10, y: 0 });
  });

  it('reports direction outside dead zone', () => {
    const state = createJoystickState();
    // Touch 30px right of center (deadZone=10, maxRadius=50)
    updateJoystick(state, 100, 100, 130, 100);
    expect(state.active).toBe(true);
    expect(state.direction.x).toBeCloseTo(1);
    expect(state.direction.y).toBeCloseTo(0);
    // magnitude = (30 - 10) / (50 - 10) = 20/40 = 0.5
    expect(state.magnitude).toBeCloseTo(0.5);
  });

  it('clamps at max radius', () => {
    const state = createJoystickState();
    // Touch 100px right (beyond maxRadius=50)
    updateJoystick(state, 100, 100, 200, 100);
    expect(state.magnitude).toBeCloseTo(1);
    expect(state.offset.x).toBeCloseTo(50);
    expect(state.offset.y).toBeCloseTo(0);
  });

  it('handles diagonal input', () => {
    const state = createJoystickState();
    // Touch at 45 degrees, 50px away
    const dist = 50;
    const x = 100 + dist * Math.cos(Math.PI / 4);
    const y = 100 + dist * Math.sin(Math.PI / 4);
    updateJoystick(state, 100, 100, x, y);
    expect(state.direction.x).toBeCloseTo(Math.SQRT1_2);
    expect(state.direction.y).toBeCloseTo(Math.SQRT1_2);
    expect(state.magnitude).toBeCloseTo(1);
  });

  it('release resets state', () => {
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 150, 100);
    expect(state.active).toBe(true);

    releaseJoystick(state);
    expect(state.active).toBe(false);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.offset).toEqual({ x: 0, y: 0 });
  });

  it('respects custom config', () => {
    const state = createJoystickState();
    const config = { deadZone: 5, maxRadius: 100 };
    // 50px right: magnitude = (50-5)/(100-5) = 45/95 ≈ 0.4737
    updateJoystick(state, 0, 0, 50, 0, config);
    expect(state.magnitude).toBeCloseTo(45 / 95);
  });
});

// ---------------------------------------------------------------------------
// OSS-B23b — non-finite propagation. Every case below wrote NaN or Infinity
// into the reused state before the guards landed, and because the state object
// persists across frames the stick never recovered for the rest of the session.
// ---------------------------------------------------------------------------

describe('VirtualJoystick — non-finite guards (B23b)', () => {
  const finite = (v: number): boolean => Number.isFinite(v);

  it('deadZone 0 with the touch exactly on centre does not divide by zero', () => {
    // Old: dist === 0 passes `dist < 0` === false, so 1 / 0 → Infinity and
    // direction became 0 * Infinity → NaN.
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 100, 100, { deadZone: 0, maxRadius: 50 });
    expect(finite(state.direction.x)).toBe(true);
    expect(finite(state.direction.y)).toBe(true);
    expect(finite(state.magnitude)).toBe(true);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.offset).toEqual({ x: 0, y: 0 });
  });

  it('maxRadius equal to deadZone falls back to deadZone plus the default radius', () => {
    // Old: (clampedDist - deadZone) / 0 → NaN, and Math.min(NaN, 1) is NaN.
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 140, 100, { deadZone: 20, maxRadius: 20 });
    // maxRadius becomes 20 + 50, so magnitude = (40 - 20) / (70 - 20) = 0.4
    expect(state.magnitude).toBeCloseTo(0.4);
    expect(state.direction).toEqual({ x: 1, y: 0 });
    expect(state.offset).toEqual({ x: 40, y: 0 });
  });

  it('a NaN deadZone falls back to the default dead zone', () => {
    // Old: `dist < NaN` is false, so the centred branch was skipped and every
    // subsequent term was NaN.
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 130, 100, { deadZone: Number.NaN, maxRadius: 50 });
    // deadZone becomes 10, so magnitude = (30 - 10) / (50 - 10) = 0.5
    expect(state.magnitude).toBeCloseTo(0.5);
    expect(state.direction).toEqual({ x: 1, y: 0 });
    expect(state.offset).toEqual({ x: 30, y: 0 });
  });

  it('a NaN deadZone still centres a touch inside the default dead zone', () => {
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 105, 100, { deadZone: Number.NaN, maxRadius: 50 });
    expect(state.magnitude).toBe(0);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.offset).toEqual({ x: 5, y: 0 });
  });

  it('a non-finite touch coordinate reads as a centred, active stick', () => {
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 150, 100);
    updateJoystick(state, 100, 100, Number.NaN, 100);
    expect(state.active).toBe(true);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.offset).toEqual({ x: 0, y: 0 });
  });

  it('a zero-size config writes no NaN on the frame it occurs', () => {
    // deadZone === maxRadius === 0 hits every unguarded division at once:
    // normalizedDist = 0/0, invDist = 1/0, scale = 0/0.
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 100, 100, { deadZone: 0, maxRadius: 0 });
    expect(state.magnitude).toBe(0);
    expect(state.direction).toEqual({ x: 0, y: 0 });
    expect(state.offset).toEqual({ x: 0, y: 0 });
  });

  it('a zero-size config falls back to the default radius for an off-centre touch', () => {
    const state = createJoystickState();
    updateJoystick(state, 100, 100, 130, 100, { deadZone: 0, maxRadius: 0 });
    // maxRadius becomes 0 + 50, so magnitude = (30 - 0) / (50 - 0) = 0.6
    expect(state.magnitude).toBeCloseTo(0.6);
    expect(state.direction).toEqual({ x: 1, y: 0 });
    expect(state.offset).toEqual({ x: 30, y: 0 });
  });
});

describe('VirtualJoystick — invalid config dev warning', () => {
  const g = globalThis as { __DEV__?: boolean };
  const invalid = { deadZone: 20, maxRadius: 5 };

  /**
   * A separately evaluated copy of the joystick module. The warn-once latch is
   * module-level, so a test that counts warnings loads its own copy rather than
   * depending on no earlier test having tripped the shared one.
   */
  async function freshJoystickModule(
    tag: string,
  ): Promise<typeof import('../src/virtual-joystick.js')> {
    const specifier = `../src/virtual-joystick.js?${tag}`;
    return (await import(specifier)) as typeof import('../src/virtual-joystick.js');
  }

  it('warns once in dev, naming the offending values, however often the guard runs', async () => {
    const fresh = await freshJoystickModule('warn-once-dev');
    const originalDev = g.__DEV__;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      g.__DEV__ = true;
      const state = fresh.createJoystickState();
      fresh.updateJoystick(state, 100, 100, 130, 100, invalid);
      fresh.updateJoystick(state, 100, 100, 135, 100, invalid);
      expect(warn).toHaveBeenCalledTimes(1);
      const message = String(warn.mock.calls[0]?.[0]);
      expect(message).toContain('deadZone=20');
      expect(message).toContain('maxRadius=5');
    } finally {
      g.__DEV__ = originalDev;
      warn.mockRestore();
    }
  });

  it('is silent without __DEV__ and leaves the dev warning unspent', async () => {
    const fresh = await freshJoystickModule('warn-once-production');
    const originalDev = g.__DEV__;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      g.__DEV__ = undefined;
      const state = fresh.createJoystickState();
      fresh.updateJoystick(state, 100, 100, 130, 100, invalid);
      expect(warn).not.toHaveBeenCalled();

      g.__DEV__ = true;
      fresh.updateJoystick(state, 100, 100, 130, 100, invalid);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      g.__DEV__ = originalDev;
      warn.mockRestore();
    }
  });
});
