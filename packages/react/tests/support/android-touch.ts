import type { TouchRouter } from '../../src/touch-router.js';

type TouchEventData = Parameters<TouchRouter['onTouchStart']>[0];

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A mounted view with a page rect, measured as the New Architecture does: before it returns. */
export function viewAt(rect: Rect) {
  const measure = (cb: (...args: number[]) => void) =>
    cb(0, 0, rect.width, rect.height, rect.x, rect.y);
  return { current: { measure } as never };
}

/** The view under the first finger, which Android sends the whole gesture to. */
export interface Target {
  rect: Rect;
  /** The view's own `onTouchStart`, when it is a control. */
  onTouchStart?: (event: never) => void;
  /** Whether the view, or one of the app's own around it, takes the responder. */
  takesResponder?: boolean;
}

/**
 * Sends fingers the way React Native's Android renderer does (`JSTouchDispatcher.kt`,
 * `TouchesHelper.kt` in 0.83.6): the view under the first finger is the target of every later
 * one, `locationX/Y` count from that view, a start or an end names one finger, and a move names
 * all of them, once per finger. The touch event bubbles from the target to the container.
 */
export function androidGesture(router: TouchRouter, responderFirst = true) {
  let target: Target | null = null;
  let clock = 0;
  const down = new Map<number, { x: number; y: number; timestamp: number }>();

  const touchOf = (id: number, at: { x: number; y: number; timestamp: number }) => ({
    identifier: id,
    pageX: at.x,
    pageY: at.y,
    locationX: at.x - (target?.rect.x ?? 0),
    locationY: at.y - (target?.rect.y ?? 0),
    timestamp: at.timestamp,
  });
  const event = (changed: object[]): TouchEventData => {
    const touches = [...down].map(([id, at]) => touchOf(id, at));
    return { ...changed[0], changedTouches: changed, touches } as never;
  };

  return {
    press(id: number, x: number, y: number, on?: Target): void {
      if (down.size === 0) target = on ?? null;
      const at = { x, y, timestamp: ++clock };
      down.set(id, at);
      const e = event([touchOf(id, at)]);
      const responder = () => {
        if (target?.takesResponder !== true) router.onResponderStart(e);
      };
      const touch = () => {
        target?.onTouchStart?.({ nativeEvent: e } as never);
        router.onTouchStart(e);
      };
      if (responderFirst) responder();
      touch();
      if (!responderFirst) responder();
    },
    move(id: number, x: number, y: number): void {
      const at = down.get(id);
      if (at === undefined) throw new Error(`finger ${id} is not down`);
      at.x = x;
      at.y = y;
      for (let i = 0; i < down.size; i++) {
        router.onTouchMove(event([...down].map(([other, pos]) => touchOf(other, pos))));
      }
    },
    lift(id: number): void {
      const at = down.get(id);
      if (at === undefined) throw new Error(`finger ${id} is not down`);
      down.delete(id);
      router.onTouchEnd(event([touchOf(id, at)]));
    },
    cancel(): void {
      const changed = [...down].map(([id, at]) => touchOf(id, at));
      down.clear();
      router.onResponderTerminate();
      for (let i = 0; i < changed.length; i++) router.onTouchEnd(event(changed));
    },
    /** The target view was removed: Android reports nothing more for this gesture. */
    lose(): void {
      down.clear();
    },
  };
}
