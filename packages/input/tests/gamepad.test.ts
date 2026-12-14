import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import {
  createGamepadState,
  GamepadButton,
  type GamepadSnapshot,
  type GamepadState,
  getAxis,
  isButtonDown,
  resetGamepadFrame,
  updateGamepadFromSnapshot,
  wasButtonPressed,
  wasButtonReleased,
} from '../src/gamepad.js';

function snap(overrides: Partial<GamepadSnapshot> = {}): GamepadSnapshot {
  const buttons =
    overrides.buttons ?? Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  const axes = overrides.axes ?? [0, 0, 0, 0];
  return {
    id: overrides.id ?? 'standard',
    index: overrides.index ?? 0,
    timestamp: overrides.timestamp ?? 0,
    buttons,
    axes,
  };
}

/**
 * A separately evaluated copy of the gamepad module. The warn-once latch is
 * module-level, so a test that counts warnings loads its own copy rather than
 * depending on no earlier test having tripped the shared one.
 */
async function freshGamepadModule(tag: string): Promise<typeof import('../src/gamepad.js')> {
  const specifier = `../src/gamepad.js?${tag}`;
  return (await import(specifier)) as typeof import('../src/gamepad.js');
}

describe('gamepad state', () => {
  let state: GamepadState;
  beforeEach(() => {
    state = createGamepadState(0);
  });

  test('createGamepadState yields 17 buttons / 4 axes disconnected', () => {
    expect(state.connected).toBe(false);
    expect(state.buttons.length).toBe(17);
    expect(state.axes.length).toBe(4);
  });

  test('updating from a snapshot marks connected and copies values', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    updateGamepadFromSnapshot(state, snap({ buttons, axes: [0.5, -0.3, 0, 0] }));
    expect(state.connected).toBe(true);
    expect(isButtonDown(state, GamepadButton.A)).toBe(true);
    expect(wasButtonPressed(state, GamepadButton.A)).toBe(true);
    expect(wasButtonReleased(state, GamepadButton.A)).toBe(false);
    expect(getAxis(state, 0)).toBeCloseTo(0.5);
    expect(getAxis(state, 1)).toBeCloseTo(-0.3);
  });

  test('edge flags are per-frame', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    updateGamepadFromSnapshot(state, snap({ buttons }));
    expect(wasButtonPressed(state, GamepadButton.A)).toBe(true);

    // Second frame with same snapshot — button is held, not "just pressed".
    updateGamepadFromSnapshot(state, snap({ buttons }));
    expect(wasButtonPressed(state, GamepadButton.A)).toBe(false);
    expect(isButtonDown(state, GamepadButton.A)).toBe(true);

    // Release
    buttons[GamepadButton.A] = { pressed: false, value: 0 };
    updateGamepadFromSnapshot(state, snap({ buttons }));
    expect(wasButtonReleased(state, GamepadButton.A)).toBe(true);
    expect(isButtonDown(state, GamepadButton.A)).toBe(false);

    // Next frame — released edge is cleared.
    updateGamepadFromSnapshot(state, snap({ buttons }));
    expect(wasButtonReleased(state, GamepadButton.A)).toBe(false);
  });

  test('dead zone zeros small axes and rescales beyond', () => {
    updateGamepadFromSnapshot(state, snap({ axes: [0.1, 0.5, 0, 0] }), 0.2);
    expect(getAxis(state, 0)).toBe(0);
    // 0.5 beyond 0.2 dead zone → rescale (0.5 - 0.2) / (1 - 0.2) = 0.375
    expect(getAxis(state, 1)).toBeCloseTo(0.375, 4);
  });

  test('negative axes respect dead zone sign', () => {
    updateGamepadFromSnapshot(state, snap({ axes: [-0.5, 0, 0, 0] }), 0.2);
    expect(getAxis(state, 0)).toBeCloseTo(-0.375, 4);
  });

  test('disconnect (null snapshot) while held button produces released edge', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    updateGamepadFromSnapshot(state, snap({ buttons }));
    updateGamepadFromSnapshot(state, null);
    expect(state.connected).toBe(false);
    expect(wasButtonReleased(state, GamepadButton.A)).toBe(true);
    expect(isButtonDown(state, GamepadButton.A)).toBe(false);
  });

  test('a second null snapshot after a disconnect clears the release edge', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    updateGamepadFromSnapshot(state, snap({ buttons }));
    updateGamepadFromSnapshot(state, null);
    updateGamepadFromSnapshot(state, null);
    expect(wasButtonReleased(state, GamepadButton.A)).toBe(false);
    expect(isButtonDown(state, GamepadButton.A)).toBe(false);
    expect(state.connected).toBe(false);
  });

  test('disconnect zeroes the axes and clears the id', () => {
    updateGamepadFromSnapshot(state, snap({ id: 'pad-7', axes: [0.5, -0.5, 1, -1] }));
    updateGamepadFromSnapshot(state, null);
    expect(state.axes).toEqual([0, 0, 0, 0]);
    expect(state.id).toBe('');
  });

  test('a snapshot copies id, index and timestamp onto the state', () => {
    updateGamepadFromSnapshot(state, snap({ id: 'pad-7', index: 3, timestamp: 1234 }));
    expect(state.id).toBe('pad-7');
    expect(state.index).toBe(3);
    expect(state.timestamp).toBe(1234);
  });

  test('a snapshot with fewer buttons than the state releases the tail', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    buttons[GamepadButton.RB] = { pressed: true, value: 0.75 };
    updateGamepadFromSnapshot(state, snap({ buttons }));

    const short = snap({
      buttons: [
        { pressed: true, value: 1 },
        { pressed: false, value: 0 },
      ],
      axes: [0],
    });
    updateGamepadFromSnapshot(state, short);
    expect(state.buttons[GamepadButton.A]).toEqual({
      pressed: true,
      value: 1,
      justPressed: false,
      justReleased: false,
    });
    expect(state.buttons[GamepadButton.RB]).toEqual({
      pressed: false,
      value: 0,
      justPressed: false,
      justReleased: true,
    });

    // The tail's release edge lasts one frame, like any other.
    updateGamepadFromSnapshot(state, short);
    expect(wasButtonReleased(state, GamepadButton.RB)).toBe(false);
    expect(isButtonDown(state, GamepadButton.RB)).toBe(false);
  });

  test('a snapshot with fewer axes than the state zeroes the tail', () => {
    updateGamepadFromSnapshot(state, snap({ axes: [0.5, -0.5, 1, -1] }));
    updateGamepadFromSnapshot(state, snap({ axes: [0.25] }));
    expect(state.axes).toEqual([0.25, 0, 0, 0]);
  });

  test('resetGamepadFrame clears edges but keeps sticky pressed state', () => {
    const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
    buttons[GamepadButton.A] = { pressed: true, value: 1 };
    updateGamepadFromSnapshot(state, snap({ buttons }));
    resetGamepadFrame(state);
    expect(wasButtonPressed(state, GamepadButton.A)).toBe(false);
    expect(isButtonDown(state, GamepadButton.A)).toBe(true);
  });

  test('out-of-range button reads default false / 0', () => {
    expect(isButtonDown(state, 99)).toBe(false);
    expect(wasButtonPressed(state, 99)).toBe(false);
    expect(getAxis(state, 99)).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// OSS-B23b — the dead-zone rescale divides by (1 - deadZone). The documented
// contract is [0, 1), but nothing enforced it, so deadZone === 1 produced
// ±Infinity (or NaN) for any axis past the zone.
// ---------------------------------------------------------------------------

describe('gamepad dead zone — out-of-contract values (B23b)', () => {
  test('an axis beyond the [-1, 1] range stays finite at deadZone 1', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [1.5, 0, 0, 0] }), 1);
    expect(getAxis(state, 0)).toBe(1);
  });

  for (const deadZone of [0, 0.1, 1]) {
    test(`an axis of 1.5 or -1.5 reads 1 or -1 at deadZone ${deadZone}`, () => {
      const state = createGamepadState(0);
      updateGamepadFromSnapshot(state, snap({ axes: [1.5, -1.5, 0, 0] }), deadZone);
      expect(getAxis(state, 0)).toBe(1);
      expect(getAxis(state, 1)).toBe(-1);
    });
  }

  test('an infinite axis reads 1 or -1', () => {
    const state = createGamepadState(0);
    const axes = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 0, 0];
    updateGamepadFromSnapshot(state, snap({ axes }), 0.1);
    expect(getAxis(state, 0)).toBe(1);
    expect(getAxis(state, 1)).toBe(-1);
  });

  test('a deadZone of 1 is clamped below 1, so in-range axes keep the rescale', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [1, -1, 0.5, 0] }), 1);
    expect(getAxis(state, 0)).toBeCloseTo(1, 5);
    expect(getAxis(state, 1)).toBeCloseTo(-1, 5);
    expect(getAxis(state, 2)).toBe(0);
  });

  test('a NaN deadZone is treated as no dead zone', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0, 0, 0] }), Number.NaN);
    expect(getAxis(state, 0)).toBe(0.5);
  });

  test('a negative deadZone is treated as no dead zone', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [0.5, -0.25, 0, 0] }), -0.5);
    expect(getAxis(state, 0)).toBe(0.5);
    expect(getAxis(state, 1)).toBe(-0.25);
  });

  test('a non-finite axis reads as 0 rather than NaN', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [Number.NaN, 0, 0, 0] }), 0.1);
    expect(getAxis(state, 0)).toBe(0);
  });

  test('a valid dead zone is unchanged by the guard', () => {
    const state = createGamepadState(0);
    updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0, 0, 0] }), 0);
    expect(getAxis(state, 0)).toBeCloseTo(0.5, 5);
  });
});

describe('gamepad dead zone — dev warning', () => {
  const g = globalThis as { __DEV__?: boolean };

  test('warns once in dev, naming the offending value, however often the guard runs', async () => {
    const fresh = await freshGamepadModule('warn-once-dev');
    const originalDev = g.__DEV__;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      g.__DEV__ = true;
      const state = fresh.createGamepadState(0);
      fresh.updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0.5, 0.5, 0.5] }), 1.5);
      fresh.updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0.5, 0.5, 0.5] }), 1.5);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(String(warn.mock.calls[0]?.[0])).toContain('deadZone=1.5');
    } finally {
      g.__DEV__ = originalDev;
      warn.mockRestore();
    }
  });

  test('is silent without __DEV__ and leaves the dev warning unspent', async () => {
    const fresh = await freshGamepadModule('warn-once-production');
    const originalDev = g.__DEV__;
    const warn = spyOn(console, 'warn').mockImplementation(() => {});
    try {
      g.__DEV__ = undefined;
      const state = fresh.createGamepadState(0);
      fresh.updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0, 0, 0] }), 1.5);
      expect(warn).not.toHaveBeenCalled();

      g.__DEV__ = true;
      fresh.updateGamepadFromSnapshot(state, snap({ axes: [0.5, 0, 0, 0] }), 1.5);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      g.__DEV__ = originalDev;
      warn.mockRestore();
    }
  });
});
