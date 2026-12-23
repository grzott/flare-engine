import { describe, expect, it } from 'bun:test';
import type { GamepadSource } from '../src/gamepad-source.js';
import { InputManager } from '../src/input-manager.js';

/** A source reporting one pad with the given button and axis values. */
function padSource(pressed: boolean[], axes: number[]): GamepadSource {
  return {
    poll: () => [
      {
        id: 'pad',
        index: 0,
        timestamp: 1,
        buttons: pressed.map((p) => ({ pressed: p, value: p ? 1 : 0 })),
        axes,
      },
    ],
  };
}

describe('InputManager', () => {
  it('initializes with default pointer state', () => {
    const input = new InputManager();
    expect(input.pointer.isDown).toBe(false);
    expect(input.pointer.position).toEqual({ x: 0, y: 0 });
    expect(input.touches).toEqual([]);
  });

  it('onPointerDown updates pointer and adds touch', () => {
    const input = new InputManager();
    input.onPointerDown(1, 100, 200);
    expect(input.pointer.isDown).toBe(true);
    expect(input.pointer.justPressed).toBe(true);
    expect(input.pointer.position).toEqual({ x: 100, y: 200 });
    expect(input.touches).toHaveLength(1);
    expect(input.touches[0]).toEqual({
      id: 1,
      position: { x: 100, y: 200 },
      isDown: true,
    });
  });

  it('onPointerMove updates pointer and touch position', () => {
    const input = new InputManager();
    input.onPointerDown(1, 100, 200);
    input.onPointerMove(1, 150, 250);
    expect(input.pointer.position).toEqual({ x: 150, y: 250 });
    expect(input.touches[0]?.position).toEqual({ x: 150, y: 250 });
  });

  // DESK-2 (hover half) — a move with no prior press is a hover: the pointer
  // follows it, but nothing is pressed and no touch is recorded.
  describe('onPointerMove with no prior press is a hover', () => {
    it('moves pointer.position and delta without pressing or adding a touch', () => {
      const input = new InputManager();
      input.onPointerMove(1, 150, 250);
      expect(input.pointer.position).toEqual({ x: 150, y: 250 });
      expect(input.pointer.delta).toEqual({ x: 150, y: 250 });
      expect(input.pointer.isDown).toBe(false);
      expect(input.pointer.justPressed).toBe(false);
      expect(input.touches).toEqual([]);
    });

    it('a press after a hover adds no movement', () => {
      const input = new InputManager();
      input.onPointerMove(1, 150, 250);
      input.update();
      input.onPointerDown(1, 160, 260);
      expect(input.pointer.isDown).toBe(true);
      expect(input.pointer.justPressed).toBe(true);
      expect(input.pointer.position).toEqual({ x: 160, y: 260 });
      expect(input.pointer.delta).toEqual({ x: 0, y: 0 });
      expect(input.touches).toHaveLength(1);
    });

    it('a hover after the gesture ends moves the pointer again', () => {
      const input = new InputManager();
      input.onPointerDown(1, 100, 200);
      input.onPointerUp(1, 100, 200);
      input.update();
      input.onPointerMove(1, 300, 400);
      expect(input.pointer.position).toEqual({ x: 300, y: 400 });
      expect(input.pointer.isDown).toBe(false);
      expect(input.touches).toEqual([]);
    });
  });

  it('onPointerUp clears pointer and removes touch', () => {
    const input = new InputManager();
    input.onPointerDown(1, 100, 200);
    input.onPointerUp(1, 100, 200);
    expect(input.pointer.isDown).toBe(false);
    expect(input.pointer.justReleased).toBe(true);
    expect(input.touches).toHaveLength(0);
  });

  it('update resets per-frame flags', () => {
    const input = new InputManager();
    input.onPointerDown(1, 10, 20);
    expect(input.pointer.justPressed).toBe(true);

    input.update();
    expect(input.pointer.justPressed).toBe(false);
    expect(input.pointer.delta).toEqual({ x: 0, y: 0 });
    // isDown persists
    expect(input.pointer.isDown).toBe(true);
  });

  it('tracks multiple touches', () => {
    const input = new InputManager();
    input.onPointerDown(1, 10, 20);
    input.onPointerDown(2, 30, 40);
    expect(input.touches).toHaveLength(2);

    input.onPointerUp(1, 10, 20);
    expect(input.touches).toHaveLength(1);
    expect(input.touches[0]?.id).toBe(2);
  });

  it('removing non-existent touch is no-op', () => {
    const input = new InputManager();
    input.onPointerUp(999, 0, 0); // Should not throw
    expect(input.touches).toHaveLength(0);
  });

  // F038 — pointer.pointer must track only the primary (first) touch. A
  // second finger (e.g. a HUD button held under the other thumb) must not
  // move, release, or re-press the primary pointer.
  describe('pointer tracks only the primary touch (F038)', () => {
    it('a second finger down does not move or re-press the primary pointer', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20); // primary
      input.update();
      input.onPointerDown(2, 500, 500); // secondary — must not affect pointer
      expect(input.pointer.position).toEqual({ x: 10, y: 20 });
      expect(input.pointer.delta).toEqual({ x: 0, y: 0 });
      expect(input.pointer.justPressed).toBe(false);
      expect(input.touches).toHaveLength(2);
    });

    it('lifting the second finger leaves the primary pointer down with no release', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20); // primary
      input.onPointerDown(2, 500, 500); // secondary
      input.onPointerUp(2, 500, 500); // secondary lifts

      expect(input.pointer.isDown).toBe(true);
      expect(input.pointer.justReleased).toBe(false);
      expect(input.touches).toHaveLength(1);
      expect(input.touches[0]?.id).toBe(1);
    });

    it('a second finger moving does not move the primary pointer', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20); // primary
      input.onPointerDown(2, 500, 500); // secondary
      input.update();
      input.onPointerMove(2, 600, 600); // secondary moves

      expect(input.pointer.position).toEqual({ x: 10, y: 20 });
      expect(input.pointer.delta).toEqual({ x: 0, y: 0 });
      expect(input.touches.find((t) => t.id === 2)?.position).toEqual({ x: 600, y: 600 });
    });

    it('lifting the primary finger releases pointer even while a second finger is down, and does not transfer', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20); // primary
      input.onPointerDown(2, 500, 500); // secondary
      input.onPointerUp(1, 10, 20); // primary lifts

      expect(input.pointer.isDown).toBe(false);
      expect(input.pointer.justReleased).toBe(true);

      // The remaining finger does NOT become the new primary — its moves
      // are visible only via `touches`, not `pointer`.
      input.update();
      input.onPointerMove(2, 700, 700);
      expect(input.pointer.isDown).toBe(false);
      expect(input.pointer.position).toEqual({ x: 10, y: 20 });
    });

    it('a fresh touch while a stale finger is still down does not become primary', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20); // primary
      input.onPointerDown(2, 500, 500); // secondary
      input.onPointerUp(1, 10, 20); // primary lifts; 2 still down
      input.update(); // clear the stale justPressed/justReleased edges from above

      input.onPointerDown(3, 900, 900); // third finger — touchMap not empty
      expect(input.pointer.isDown).toBe(false);
      expect(input.pointer.justPressed).toBe(false);
      expect(input.touches).toHaveLength(2);
    });

    it('a new primary is assigned once every touch has lifted', () => {
      const input = new InputManager();
      input.onPointerDown(1, 10, 20);
      input.onPointerDown(2, 500, 500);
      input.onPointerUp(1, 10, 20);
      input.onPointerUp(2, 500, 500); // all fingers up

      input.onPointerDown(3, 900, 900); // fresh gesture
      expect(input.pointer.isDown).toBe(true);
      expect(input.pointer.justPressed).toBe(true);
      expect(input.pointer.position).toEqual({ x: 900, y: 900 });
    });
  });

  it('update resets keyboard per-frame flags', () => {
    const input = new InputManager();
    input.keyboard.keyDown('Enter');
    expect(input.keyboard.wasPressed('Enter')).toBe(true);

    input.update();
    expect(input.keyboard.wasPressed('Enter')).toBe(false);
    // isDown persists across the frame boundary
    expect(input.keyboard.isDown('Enter')).toBe(true);
  });

  describe('gamepads', () => {
    it('gamepad(index) returns the same disconnected state on every access', () => {
      const input = new InputManager();
      const pad = input.gamepad(1);
      expect(pad.connected).toBe(false);
      expect(pad.index).toBe(1);
      expect(input.gamepad(1)).toBe(pad);
      expect(input.gamepad(0)).not.toBe(pad);
    });

    it('pollGamepads applies the default dead zone of 0.15', () => {
      const input = new InputManager();
      input.pollGamepads(padSource([false], [0.1, 0.15, 0.575, -0.575]));
      const pad = input.gamepad(0);
      expect(pad.connected).toBe(true);
      expect(pad.axes[0]).toBe(0);
      expect(pad.axes[1]).toBe(0);
      // (0.575 - 0.15) / (1 - 0.15) = 0.425 / 0.85 = 0.5
      expect(pad.axes[2]).toBeCloseTo(0.5, 10);
      expect(pad.axes[3]).toBeCloseTo(-0.5, 10);
    });

    it('pollGamepads applies the dead zone set by setGamepadDeadZone', () => {
      const input = new InputManager();
      input.setGamepadDeadZone(0.5);
      input.pollGamepads(padSource([false], [0.4, 0.75]));
      expect(input.gamepad(0).axes[0]).toBe(0);
      // (0.75 - 0.5) / (1 - 0.5) = 0.5
      expect(input.gamepad(0).axes[1]).toBe(0.5);
    });

    it('setGamepadDeadZone clamps a value above 0.95 down to 0.95', () => {
      const input = new InputManager();
      input.setGamepadDeadZone(2);
      input.pollGamepads(padSource([false], [1, 0.975, 0.95]));
      const pad = input.gamepad(0);
      // (1 - 0.95) / (1 - 0.95) = 1
      expect(pad.axes[0]).toBeCloseTo(1, 10);
      // (0.975 - 0.95) / (1 - 0.95) = 0.025 / 0.05 = 0.5. An unclamped 2 would
      // read 0 here: the snapshot layer corrects it to 0.99, above 0.975.
      expect(pad.axes[1]).toBeCloseTo(0.5, 10);
      expect(pad.axes[2]).toBe(0);
    });

    it('setGamepadDeadZone treats a negative value as no dead zone', () => {
      const input = new InputManager();
      input.setGamepadDeadZone(-1);
      input.pollGamepads(padSource([false], [0.05, -0.05, 1]));
      const pad = input.gamepad(0);
      expect(pad.axes[0]).toBe(0.05);
      expect(pad.axes[1]).toBe(-0.05);
      expect(pad.axes[2]).toBe(1);
    });

    it('update clears pad edge flags when no new poll follows', () => {
      const input = new InputManager();
      input.pollGamepads(padSource([true, false], []));
      const pad = input.gamepad(0);
      expect(pad.buttons[0]?.justPressed).toBe(true);

      input.update();
      expect(pad.buttons[0]?.justPressed).toBe(false);
      expect(pad.buttons[0]?.pressed).toBe(true);

      input.pollGamepads(padSource([false, false], []));
      expect(pad.buttons[0]?.justReleased).toBe(true);
      input.update();
      expect(pad.buttons[0]?.justReleased).toBe(false);
      expect(pad.buttons[0]?.pressed).toBe(false);
    });

    it('a pad whose slot is gone from a shorter poll disconnects with a release edge', () => {
      const input = new InputManager();
      input.pollGamepads(padSource([true], [1, 0]));
      const pad = input.gamepad(0);
      expect(pad.connected).toBe(true);
      expect(pad.buttons[0]?.pressed).toBe(true);
      expect(pad.axes[0]).toBe(1);
      input.update();

      // The host dropped the slot instead of reporting it as null.
      input.pollGamepads({ poll: () => [] });

      expect(pad.connected).toBe(false);
      expect(pad.buttons[0]?.pressed).toBe(false);
      expect(pad.buttons[0]?.justReleased).toBe(true);
      expect(pad.axes[0]).toBe(0);
    });

    it('a dropped slot reads the same as a slot reported as null', () => {
      const dropped = new InputManager();
      const nulled = new InputManager();
      for (const input of [dropped, nulled]) {
        input.pollGamepads(padSource([true, false], [0.8, -0.6]));
        input.update();
      }

      dropped.pollGamepads({ poll: () => [] });
      nulled.pollGamepads({ poll: () => [null] });
      expect(dropped.gamepad(0)).toEqual(nulled.gamepad(0));

      // The release edge lasts one poll, as it does for a null slot.
      dropped.pollGamepads({ poll: () => [] });
      nulled.pollGamepads({ poll: () => [null] });
      expect(dropped.gamepad(0).buttons[0]?.justReleased).toBe(false);
      expect(dropped.gamepad(0)).toEqual(nulled.gamepad(0));
    });

    it('a shorter poll disconnects only the pads past its end, skipping unused slots', () => {
      const input = new InputManager();
      const snapshot = (index: number) => ({
        id: `pad${index}`,
        index,
        timestamp: 1,
        buttons: [{ pressed: true, value: 1 }],
        axes: [1],
      });
      input.pollGamepads({ poll: () => [snapshot(0), null, snapshot(2)] });
      // Slots 3 and 4 are never reported or read, so the manager holds no state for them.
      input.gamepad(5);
      input.update();

      input.pollGamepads({ poll: () => [snapshot(0)] });

      expect(input.gamepad(0).connected).toBe(true);
      expect(input.gamepad(0).buttons[0]?.pressed).toBe(true);
      expect(input.gamepad(2).connected).toBe(false);
      expect(input.gamepad(2).buttons[0]?.justReleased).toBe(true);
      expect(input.gamepad(2).axes[0]).toBe(0);
    });
  });
});
