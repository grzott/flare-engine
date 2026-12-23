import {
  createGamepadState,
  type GamepadSnapshot,
  type GamepadState,
  resetGamepadFrame,
  updateGamepadFromSnapshot,
} from './gamepad.js';
import type { GamepadSource } from './gamepad-source.js';
import { createKeyboard, type KeyboardState } from './keyboard.js';
import {
  createPointer,
  type Pointer,
  pointerDown,
  pointerMove,
  pointerUp,
  resetPointerFrame,
  type TouchPoint,
} from './pointer.js';
import type { RemapTable } from './remap.js';
import { applyRemapInto } from './remap.js';

/** A pad's remap table plus the manager-owned snapshot it is applied into. */
interface RemapSlot {
  table: RemapTable;
  scratch: GamepadSnapshot;
}

/** Size `scratch` to `table` so the per-poll remap finds every record in place. */
function sizeRemapScratch(scratch: GamepadSnapshot, table: RemapTable): void {
  const buttons = scratch.buttons;
  buttons.length = Math.min(buttons.length, table.buttons.length);
  for (let i = buttons.length; i < table.buttons.length; i++) {
    buttons[i] = { pressed: false, value: 0 };
  }
  const axes = scratch.axes;
  axes.length = Math.min(axes.length, table.axes.length);
  for (let i = axes.length; i < table.axes.length; i++) axes[i] = 0;
}

/**
 * InputManager provides a polling-based input model.
 *
 * Feed events from the platform (RN touch/gesture handlers) via the on* methods.
 * Call `update()` once per frame, after game logic has read the input: it
 * clears the per-frame flags (`justPressed`, `justReleased`, `delta`, keyboard
 * and gamepad edges). Events arrive between frames, so an `update()` at the
 * start of the frame clears them before the logic sees them.
 */
export class InputManager {
  /**
   * Primary pointer — the touch that started the current gesture (first
   * `onPointerDown` while no touch was active), or the mouse.
   *
   * Once assigned, the primary id stays fixed to that touch until it lifts;
   * it does NOT transfer to a remaining finger. While a second finger is
   * down, its events reach only `touches` — `pointer` neither moves nor
   * releases because of it. When the primary lifts, `pointer.isDown` goes
   * false even if other fingers remain down, and a new primary is assigned
   * only once every touch has lifted and a fresh `onPointerDown` arrives.
   * This keeps `pointer` a single continuous stream with no mid-gesture
   * teleport; read `touches` for anything beyond one finger.
   */
  readonly pointer: Pointer = createPointer();

  /** Buffered keyboard state. Feed via `attachKeyboardListeners` (web) or `keyboard.keyDown`/`keyUp` (mobile/RN). */
  readonly keyboard: KeyboardState = createKeyboard();

  /** All active touch points. */
  readonly touches: TouchPoint[] = [];

  private _touchMap = new Map<number, TouchPoint>();
  private _primaryTouchId: number | null = null;
  private _gamepads: GamepadState[] = [];
  private _gamepadDeadZone = 0.15;
  private _gamepadRemaps = new Map<number, RemapSlot>();

  /** Call once per frame, after game logic has read the input, to reset per-frame flags. */
  update(): void {
    resetPointerFrame(this.pointer);
    this.keyboard.reset();
    for (let i = 0; i < this._gamepads.length; i++) {
      const pad = this._gamepads[i];
      if (pad) resetGamepadFrame(pad);
    }
  }

  /** Feed a touch/pointer begin event. */
  onPointerDown(id: number, x: number, y: number): void {
    if (this._touchMap.size === 0) {
      this._primaryTouchId = id;
    }
    if (id === this._primaryTouchId) {
      pointerDown(this.pointer, x, y);
    }
    this._addOrUpdateTouch(id, x, y, true);
  }

  /**
   * Feed a touch/pointer move event.
   *
   * A move for an id that was never pressed, while no primary is active, is a
   * hover (a mouse with no button held): `pointer.position` and `delta`
   * follow it, but `isDown` / `justPressed` stay untouched and no `TouchPoint`
   * is recorded.
   */
  onPointerMove(id: number, x: number, y: number): void {
    if (this._primaryTouchId === null && !this._touchMap.has(id)) {
      pointerMove(this.pointer, x, y);
      return;
    }
    if (id === this._primaryTouchId) {
      pointerMove(this.pointer, x, y);
    }
    this._addOrUpdateTouch(id, x, y, true);
  }

  /** Feed a touch/pointer end event. */
  onPointerUp(id: number, x: number, y: number): void {
    if (id === this._primaryTouchId) {
      pointerUp(this.pointer, x, y);
      this._primaryTouchId = null;
    }
    this._removeTouch(id);
  }

  /** Access the gamepad state at `index`. Allocates on first access. */
  gamepad(index: number): GamepadState {
    let pad = this._gamepads[index];
    if (!pad) {
      pad = createGamepadState(index);
      this._gamepads[index] = pad;
    }
    return pad;
  }

  /** Dead zone in [0, 1). Axes at or below this magnitude read as 0. */
  setGamepadDeadZone(deadZone: number): void {
    this._gamepadDeadZone = Math.max(0, Math.min(0.95, deadZone));
  }

  /** Install a remap table for a specific gamepad index. Pass `null` to clear. */
  setGamepadRemap(index: number, table: RemapTable | null): void {
    if (table === null) {
      this._gamepadRemaps.delete(index);
      return;
    }
    let slot = this._gamepadRemaps.get(index);
    if (slot) {
      slot.table = table;
    } else {
      slot = { table, scratch: { id: '', index, timestamp: 0, buttons: [], axes: [] } };
      this._gamepadRemaps.set(index, slot);
    }
    sizeRemapScratch(slot.scratch, table);
  }

  /**
   * Poll all gamepads from the given source, applying remap + dead zones. A pad whose slot is
   * past the end of the polled array reads as disconnected, the same as a `null` slot.
   *
   * Each call describes every slot, so poll one source per `InputManager` per frame. A second
   * source polled in the same frame disconnects the pads it reports as `null` or that lie past
   * the end of its array, and a held button on a pad the other source reconnects then reads
   * `justPressed` on every frame.
   */
  pollGamepads(source: GamepadSource): void {
    const snapshots = source.poll();
    for (let i = 0; i < snapshots.length; i++) {
      const pad = this.gamepad(i);
      const snap = snapshots[i] ?? null;
      const slot = snap !== null ? this._gamepadRemaps.get(i) : undefined;
      const remapped =
        snap !== null && slot ? applyRemapInto(snap, slot.table, slot.scratch) : snap;
      updateGamepadFromSnapshot(pad, remapped, this._gamepadDeadZone);
    }
    // A source may drop a disconnected pad's slot instead of reporting it as null.
    for (let i = snapshots.length; i < this._gamepads.length; i++) {
      const pad = this._gamepads[i];
      if (pad) updateGamepadFromSnapshot(pad, null, this._gamepadDeadZone);
    }
  }

  private _addOrUpdateTouch(id: number, x: number, y: number, isDown: boolean): void {
    let touch = this._touchMap.get(id);
    if (!touch) {
      touch = { id, position: { x, y }, isDown };
      this._touchMap.set(id, touch);
      this.touches.push(touch);
    } else {
      touch.position.x = x;
      touch.position.y = y;
      touch.isDown = isDown;
    }
  }

  private _removeTouch(id: number): void {
    const touch = this._touchMap.get(id);
    if (!touch) return;
    this._touchMap.delete(id);
    const idx = this.touches.indexOf(touch);
    if (idx !== -1) {
      this.touches.splice(idx, 1);
    }
  }
}
