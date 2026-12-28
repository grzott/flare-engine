import { describe, expect, it } from 'bun:test';
import { installGameViewMocks } from './support/game-view-mocks.js';

const rig = await installGameViewMocks();

interface Finger {
  identifier: string;
  locationX: number;
  locationY: number;
  pageX: number;
  pageY: number;
}

function finger(id: number, x: number, y: number): Finger {
  return { identifier: String(id), locationX: x, locationY: y, pageX: x, pageY: y };
}

/** A responder event for `changed`, with `touches` the fingers still on the screen. */
function responderEvent(changed: Finger, touches: readonly Finger[]) {
  return {
    nativeEvent: {
      identifier: changed.identifier,
      locationX: changed.locationX,
      locationY: changed.locationY,
      changedTouches: [changed],
      touches: [...touches],
    },
  };
}

/** Call a responder prop of the container when GameView set one, as the platform does. */
function dispatch(name: string, event: unknown): void {
  const handler = rig.run.containerProps?.[name];
  if (typeof handler === 'function') (handler as (e: unknown) => void)(event);
}

/**
 * Replays fingers on the container in the order react-native-web's
 * ResponderSystem delivers them to the view holding the responder:
 *
 * - first finger down: `onResponderGrant`, then `onResponderStart`
 * - any later finger down: `onResponderStart` only
 * - a finger lifts while another stays: `onResponderEnd` only
 * - the last finger inside the view lifts: `onResponderEnd`, then
 *   `onResponderRelease`, even while a finger outside the view stays down
 * - the OS cancels the touch: `onResponderEnd`, then `onResponderTerminate`
 * - an ancestor takes the responder: `onResponderTerminate` only, carrying
 *   the event that caused it
 *
 * React Native's Fabric renderer differs on the third line. Its touches carry
 * a view tag as `target`, which its test for a touch still inside the
 * responder never matches, so any finger lifting gets `onResponderEnd`, then
 * `onResponderRelease`, and nothing more arrives for a finger still down
 * until a new touch starts. Seen by running React Native 0.83.6's renderer JS
 * on native-shaped events, not on a device. `liftReleasing` replays it.
 */
function fingers() {
  const down: Finger[] = [];
  const indexOf = (id: number) => down.findIndex((f) => f.identifier === String(id));
  const take = (id: number, x: number, y: number): Finger => {
    const i = indexOf(id);
    if (i !== -1) down.splice(i, 1);
    return finger(id, x, y);
  };
  return {
    press(id: number, x: number, y: number): void {
      const f = finger(id, x, y);
      down.push(f);
      const event = responderEvent(f, down);
      if (down.length === 1) dispatch('onResponderGrant', event);
      dispatch('onResponderStart', event);
    },
    move(id: number, x: number, y: number): void {
      const f = finger(id, x, y);
      down[indexOf(id)] = f;
      dispatch('onResponderMove', responderEvent(f, down));
    },
    lift(id: number, x: number, y: number): void {
      const event = responderEvent(take(id, x, y), down);
      dispatch('onResponderEnd', event);
      if (down.length === 0) dispatch('onResponderRelease', event);
    },
    /**
     * A finger lifts and the responder is released with others still down: on
     * react-native-web when they sit outside the container, on native always.
     */
    liftReleasing(id: number, x: number, y: number): void {
      const event = responderEvent(take(id, x, y), down);
      dispatch('onResponderEnd', event);
      dispatch('onResponderRelease', event);
    },
    cancel(id: number, x: number, y: number): void {
      const event = responderEvent(take(id, x, y), down);
      dispatch('onResponderEnd', event);
      dispatch('onResponderTerminate', event);
    },
    /** A finger lands and an ancestor takes the responder from the container on it. */
    takenByAncestor(id: number, x: number, y: number): void {
      const f = finger(id, x, y);
      dispatch('onResponderTerminate', responderEvent(f, [...down, f]));
    },
  };
}

function touchIds(): number[] {
  return rig.run.input!.touches.map((t) => t.id);
}

describe('GameView — input wiring', () => {
  it('calls input.update() once per onLateUpdate tick', () => {
    rig.mount();
    const loop = rig.run.loop!;
    const input = rig.run.input!;

    loop.onLateUpdate._handler?.(0.016);
    loop.onLateUpdate._handler?.(0.016);

    expect(input.updateCalls).toBe(2);
    rig.unmount();
  });

  it('claims the responder for a touch that starts on the container', () => {
    rig.mount();
    const claim = rig.run.containerProps?.onStartShouldSetResponder as () => boolean;

    expect(claim()).toBe(true);
    rig.unmount();
  });

  it('a touch the OS cancels is lifted once, where it was cancelled', () => {
    rig.mount();
    const touch = fingers();

    touch.press(4, 30, 40);
    touch.cancel(4, 35, 45);

    expect(rig.run.input!.pointerUpCalls).toEqual([{ id: 4, x: 35, y: 45 }]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('an ancestor taking the responder lifts every held touch at its last position', () => {
    rig.mount();
    const touch = fingers();

    touch.press(0, 30, 40);
    touch.press(1, 200, 300);
    touch.move(0, 32, 44);
    touch.takenByAncestor(2, 500, 600);

    const ups = rig.run.input!.pointerUpCalls;
    expect(ups).toHaveLength(2);
    expect(ups).toContainEqual({ id: 0, x: 32, y: 44 });
    expect(ups).toContainEqual({ id: 1, x: 200, y: 300 });
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('a finger outside the container is lifted when the responder is released', () => {
    rig.mount();
    const touch = fingers();

    touch.press(0, 30, 40);
    touch.press(1, 900, 40);
    touch.liftReleasing(0, 30, 40);

    expect(rig.run.input!.pointerUpCalls).toEqual([
      { id: 0, x: 30, y: 40 },
      { id: 1, x: 900, y: 40 },
    ]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('a terminate that names no touch of ours still lifts the held touch', () => {
    rig.mount();
    const touch = fingers();
    touch.press(3, 30, 40);

    // What react-native-web sends when the window loses focus: one made-up
    // touch with identifier 0 and no coordinates.
    dispatch('onResponderTerminate', {
      nativeEvent: {
        identifier: 0,
        locationX: Number.NaN,
        locationY: Number.NaN,
        changedTouches: [
          { identifier: 0, locationX: Number.NaN, locationY: Number.NaN, pageX: 0, pageY: 0 },
        ],
        touches: [],
      },
    });

    expect(rig.run.input!.pointerUpCalls).toEqual([{ id: 3, x: 30, y: 40 }]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('a claim the current responder refuses reports no touch', () => {
    rig.mount();
    // React Native calls onResponderGrant on the view asking for the responder
    // before it asks the current one, a held VirtualJoystick, to give it up.
    // The stick refuses, so the container gets onResponderReject and nothing
    // more for that finger.
    const event = responderEvent(finger(1, 80, 120), [finger(0, 10, 10), finger(1, 80, 120)]);
    dispatch('onResponderGrant', event);
    dispatch('onResponderReject', event);

    expect(rig.run.input!.pointerDownCalls).toEqual([]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });
});

// ---------------------------------------------------------------------------
// Multi-touch routing through GameView's responder.
//
// GameView must route concurrent touches to InputManager with their real
// pointer identifiers, not a hardcoded id 0, and every finger that goes down
// must come up again whatever order the fingers lift in.
// ---------------------------------------------------------------------------

describe('GameView — multi-touch routing', () => {
  it('a tap is one pointer down and one pointer up with its real identifier', () => {
    rig.mount();
    const touch = fingers();

    touch.press(5, 80, 120);
    touch.lift(5, 82, 121);

    expect(rig.run.input!.pointerDownCalls).toEqual([{ id: 5, x: 80, y: 120 }]);
    expect(rig.run.input!.pointerUpCalls).toEqual([{ id: 5, x: 82, y: 121 }]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('a move is routed with its real identifier', () => {
    rig.mount();
    const touch = fingers();

    touch.press(2, 10, 10);
    touch.move(2, 40, 60);

    expect(rig.run.input!.pointerMoveCalls).toEqual([{ id: 2, x: 40, y: 60 }]);
    rig.unmount();
  });

  it('a second finger that lands and never moves is reported down', () => {
    rig.mount();
    const touch = fingers();

    touch.press(1, 50, 50);
    touch.press(2, 200, 300);

    expect(rig.run.input!.pointerDownCalls).toEqual([
      { id: 1, x: 50, y: 50 },
      { id: 2, x: 200, y: 300 },
    ]);
    expect(touchIds()).toEqual([1, 2]);
    rig.unmount();
  });

  it('the first finger lifting leaves the second down, and no touch once both are up', () => {
    rig.mount();
    const touch = fingers();

    touch.press(1, 50, 50);
    touch.press(2, 200, 300);
    touch.move(2, 210, 310);
    touch.lift(1, 50, 50);

    expect(touchIds()).toEqual([2]);

    touch.lift(2, 210, 310);

    expect(rig.run.input!.pointerUpCalls).toEqual([
      { id: 1, x: 50, y: 50 },
      { id: 2, x: 210, y: 310 },
    ]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('the second finger lifting first leaves the first down, and no touch once both are up', () => {
    rig.mount();
    const touch = fingers();

    touch.press(1, 50, 50);
    touch.press(2, 200, 300);
    touch.move(2, 210, 310);
    touch.lift(2, 210, 310);

    expect(touchIds()).toEqual([1]);

    touch.lift(1, 50, 50);

    expect(rig.run.input!.pointerUpCalls).toEqual([
      { id: 2, x: 210, y: 310 },
      { id: 1, x: 50, y: 50 },
    ]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('native order, first finger lifts: both touches come up and a later tap is tracked', () => {
    rig.mount();
    const touch = fingers();

    touch.press(0, 50, 50);
    touch.press(1, 200, 300);
    touch.move(1, 210, 310);
    touch.liftReleasing(0, 52, 54);

    expect(rig.run.input!.pointerUpCalls).toEqual([
      { id: 0, x: 52, y: 54 },
      { id: 1, x: 210, y: 310 },
    ]);
    expect(touchIds()).toEqual([]);

    // Finger 1 is still on the glass, but the container no longer holds the
    // responder: its moves and its lift are not delivered.
    const tap = fingers();
    tap.press(0, 80, 90);

    expect(touchIds()).toEqual([0]);

    tap.lift(0, 80, 90);

    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('native order, second finger lifts: both touches come up, none is left held', () => {
    rig.mount();
    const touch = fingers();

    touch.press(0, 50, 50);
    touch.press(1, 200, 300);
    touch.move(0, 60, 70);
    touch.liftReleasing(1, 200, 300);

    expect(rig.run.input!.pointerUpCalls).toEqual([
      { id: 1, x: 200, y: 300 },
      { id: 0, x: 60, y: 70 },
    ]);
    expect(touchIds()).toEqual([]);
    rig.unmount();
  });

  it('falls back to the event identifier when changedTouches is empty', () => {
    rig.mount();
    dispatch('onResponderStart', {
      nativeEvent: {
        identifier: '7',
        locationX: 11,
        locationY: 22,
        changedTouches: [],
        touches: [],
      },
    });
    expect(rig.run.input?.pointerDownCalls).toEqual([{ id: 7, x: 11, y: 22 }]);
    rig.unmount();
  });
});

describe('GameView — positions on native', () => {
  const measure = (cb: (...args: number[]) => void) => cb(0, 0, 400, 600, 10, 100);
  // A finger on a child at page (331, 580): `locationX/Y` count from the child.
  const onChild = { identifier: 0, locationX: 4, locationY: 6, pageX: 335, pageY: 586 };
  const event = { nativeEvent: { ...onChild, changedTouches: [onChild], touches: [onChild] } };

  it('iOS counts from the canvas, not from the child under the finger', () => {
    rig.env.platformOS = 'ios';
    rig.env.viewport = { w: 400, h: 600 };
    rig.mount({}, { host: { measure } });
    dispatch('onResponderStart', event);

    expect(rig.run.input!.pointerDownCalls).toEqual([{ id: 0, x: 325, y: 486 }]);
    rig.unmount();
  });

  it('Android counts from the canvas and follows the finger by its touch events', () => {
    rig.env.platformOS = 'android';
    rig.env.viewport = { w: 400, h: 600 };
    rig.mount({}, { host: { measure } });
    const moved = { ...onChild, pageX: 345 };
    dispatch('onResponderStart', event);
    dispatch('onTouchStart', event);
    dispatch('onTouchMove', {
      nativeEvent: { ...moved, changedTouches: [moved], touches: [moved] },
    });
    dispatch('onTouchEnd', { nativeEvent: { ...moved, changedTouches: [moved], touches: [] } });

    expect(rig.run.input!.pointerDownCalls).toEqual([{ id: 0, x: 325, y: 486 }]);
    expect(rig.run.input!.pointerMoveCalls).toEqual([{ id: 0, x: 335, y: 486 }]);
    expect(rig.run.input!.pointerUpCalls).toEqual([{ id: 0, x: 335, y: 486 }]);
    rig.unmount();
  });

  it('web keeps the position react-native-web measured', () => {
    rig.env.platformOS = 'web';
    rig.mount({}, { host: { measure, querySelector: () => null } });
    dispatch('onResponderStart', event);

    expect(rig.run.input!.pointerDownCalls).toEqual([{ id: 0, x: 4, y: 6 }]);
    rig.unmount();
  });
});
