import { describe, expect, it, mock } from 'bun:test';
import type { VirtualButtonState, VirtualJoystickState } from '@flare-engine/input';
import type { TouchRouter } from '../src/touch-router.js';
import { androidGesture, type Rect, viewAt } from './support/android-touch.js';

// ---------------------------------------------------------------------------
// CW7-1: simultaneous VirtualJoystick + VirtualButton contracts.
//
// This file runs in its own process (scripts/test-isolated.mjs), so these mocks reach no other file.
//
// Fail-old evidence for each test is documented inline.
// ---------------------------------------------------------------------------

type JsxCall = { type: unknown; props: Record<string, unknown> };
const jsxCalls: JsxCall[] = [];

function capturingJsx(type: unknown, props: Record<string, unknown> | null): null {
  jsxCalls.push({ type, props: props ?? {} });
  return null;
}

mock.module('react/jsx-runtime', () => ({
  jsx: capturingJsx,
  jsxs: capturingJsx,
  jsxDEV: capturingJsx,
  Fragment: null,
}));
mock.module('react/jsx-dev-runtime', () => ({
  jsx: capturingJsx,
  jsxs: capturingJsx,
  jsxDEV: capturingJsx,
  Fragment: null,
}));

// Stable ref store so sizeRef persists across re-invocations.
const refStore: Array<{ current: unknown }> = [];
let refCallCount = 0;

// Effects run during the render call, each in its own slot, and again only when
// their deps change; unmount() runs the cleanups they returned.
interface EffectSlot {
  deps: readonly unknown[] | undefined;
  cleanup: (() => void) | undefined;
}
const effectStore: EffectSlot[] = [];
let effectCallCount = 0;

function sameDeps(a: readonly unknown[] | undefined, b: readonly unknown[] | undefined): boolean {
  if (a === undefined || b === undefined || a.length !== b.length) return false;
  return a.every((value, i) => Object.is(value, b[i]));
}

function unmount(): void {
  for (const slot of effectStore.splice(0)) slot.cleanup?.();
}

// What the controls read from TouchRouterContext: `null` is no router, as off Android.
let router: TouchRouter | null = null;

mock.module('react', () => ({
  createContext: () => ({ Provider: 'Provider' }),
  useContext: () => router,
  useRef(init: unknown) {
    const idx = refCallCount++;
    if (!refStore[idx]) refStore[idx] = { current: init };
    return refStore[idx];
  },
  useState(init: unknown) {
    const value = typeof init === 'function' ? (init as () => unknown)() : init;
    return [value, () => {}];
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect(fn: () => undefined | (() => void), deps?: readonly unknown[]) {
    const idx = effectCallCount++;
    const slot = effectStore[idx];
    if (slot !== undefined && sameDeps(slot.deps, deps)) return;
    slot?.cleanup?.();
    const cleanup = fn();
    effectStore[idx] = { deps, cleanup: typeof cleanup === 'function' ? cleanup : undefined };
  },
}));

mock.module('react-native', () => ({
  View: 'View',
  StyleSheet: {
    create: (s: unknown) => s,
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  },
}));

// @flare-engine/input is deliberately not mocked: it is pure first-party code,
// and a stub's state shape and press/release guards drift from the real ones.
// State is observed the way a game observes it, through onStateChange.

const { VirtualJoystick } = await import('../src/virtual-joystick.js');
const { VirtualButton } = await import('../src/virtual-button.js');

function findProp<T>(propName: string): T | undefined {
  for (const call of jsxCalls) {
    if (propName in call.props) return call.props[propName] as T;
  }
  return undefined;
}

function handler<T>(propName: string): T {
  const found = findProp<T>(propName);
  if (found === undefined) throw new Error(`${propName} missing`);
  return found;
}

// The components hand out one mutable state object, so each notification is
// copied at call time; reading it later would only show the final values.
const joystickStates: VirtualJoystickState[] = [];
const buttonStates: VirtualButtonState[] = [];

function recordJoystick(s: VirtualJoystickState): void {
  joystickStates.push({
    active: s.active,
    magnitude: s.magnitude,
    direction: { x: s.direction.x, y: s.direction.y },
    offset: { x: s.offset.x, y: s.offset.y },
  });
}

function recordButton(s: VirtualButtonState): void {
  buttonStates.push({ ...s });
}

function renderJoystick(props: Parameters<typeof VirtualJoystick>[0] = {}): void {
  jsxCalls.length = 0;
  refCallCount = 0;
  refStore.length = 0;
  effectCallCount = 0;
  effectStore.length = 0;
  joystickStates.length = 0;
  VirtualJoystick({ onStateChange: recordJoystick, ...props });
}

function renderButton(props: Parameters<typeof VirtualButton>[0] = {}): void {
  jsxCalls.length = 0;
  refCallCount = 0;
  refStore.length = 0;
  effectCallCount = 0;
  effectStore.length = 0;
  buttonStates.length = 0;
  VirtualButton({ onStateChange: recordButton, ...props });
}

/** Render the mounted button again with new props: refs and effects are kept. */
function rerenderButton(props: Parameters<typeof VirtualButton>[0]): void {
  jsxCalls.length = 0;
  refCallCount = 0;
  effectCallCount = 0;
  VirtualButton(props);
}

function layout(width: number, height: number): void {
  handler<(e: unknown) => void>('onLayout')({ nativeEvent: { layout: { width, height } } });
}

// A finger at (x, y) inside a stick whose top-left corner is at page (24, 600).
function touchAt(x: number, y: number): unknown {
  const touch = { identifier: 1, pageX: 24 + x, pageY: 600 + y, locationX: x, locationY: y };
  return { nativeEvent: { ...touch, touches: [touch] } };
}

type TouchProp = (e: unknown) => void;

/** A touch event about finger `id`, with the fingers in `down` on the screen after it. */
function touchEvent(id: number, down: readonly number[]): unknown {
  const touch = { identifier: id };
  const touches = down.map((identifier) => ({ identifier }));
  return { nativeEvent: { ...touch, changedTouches: [touch], touches } };
}

/** Finger `id` lands while the fingers in `others` are down. */
const landing = (id: number, ...others: number[]): unknown => touchEvent(id, [...others, id]);

/** Finger `id` lifts and the fingers in `others` stay down. */
const lifting = (id: number, ...others: number[]): unknown => touchEvent(id, others);

// ---------------------------------------------------------------------------
// VirtualJoystick — refuses responder termination (CW7-1)
// ---------------------------------------------------------------------------

describe('VirtualJoystick — onResponderTerminationRequest (CW7-1)', () => {
  it('onResponderTerminationRequest returns false — joystick holds responder when button touched', () => {
    renderJoystick();
    expect(handler<() => boolean>('onResponderTerminationRequest')()).toBe(false);
  });

  it('joystick vector remains non-zero after grant — not zeroed by termination refusal', () => {
    renderJoystick();
    layout(100, 100);

    handler<(e: unknown) => void>('onResponderGrant')(touchAt(80, 50));
    handler<() => boolean>('onResponderTerminationRequest')();

    // Centre (50,50), finger at (80,50): 30 px right, inside the default radius 50.
    expect(joystickStates).toHaveLength(1);
    expect(joystickStates[0]?.active).toBe(true);
    expect(joystickStates[0]?.offset).toEqual({ x: 30, y: 0 });
  });
});

// ---------------------------------------------------------------------------
// VirtualJoystick — onStateChange and config reach the real input maths
// ---------------------------------------------------------------------------

describe('VirtualJoystick — onStateChange and config', () => {
  // Both values differ from the defaults (deadZone 10, maxRadius 50), so a
  // dropped config changes the grant and the move results below.
  function setup(): void {
    renderJoystick({ config: { maxRadius: 80, deadZone: 20 } });
    // Centre (80,80).
    layout(160, 160);
  }

  const RELEASED = {
    active: false,
    magnitude: 0,
    direction: { x: 0, y: 0 },
    offset: { x: 0, y: 0 },
  };

  it('grant inside the configured dead zone reports active with zero magnitude', () => {
    setup();
    // 15 px right of centre: past the default dead zone (10), inside this one (20).
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(95, 80));

    expect(joystickStates).toEqual([
      { active: true, magnitude: 0, direction: { x: 0, y: 0 }, offset: { x: 15, y: 0 } },
    ]);
  });

  it('move past the rim reports the offset clamped to the configured maxRadius', () => {
    setup();
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(95, 80));
    // 120 px below centre: clamped to 80, not to the default 50.
    handler<(e: unknown) => void>('onResponderMove')(touchAt(80, 200));

    expect(joystickStates).toHaveLength(2);
    expect(joystickStates[1]).toEqual({
      active: true,
      magnitude: 1,
      direction: { x: 0, y: 1 },
      offset: { x: 0, y: 80 },
    });
  });

  it('release reports inactive with a zero offset', () => {
    setup();
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(95, 80));
    handler<(e: unknown) => void>('onResponderMove')(touchAt(80, 200));
    handler<() => void>('onResponderRelease')();

    expect(joystickStates).toHaveLength(3);
    expect(joystickStates[2]).toEqual(RELEASED);
  });

  it('terminate reports inactive with a zero offset', () => {
    setup();
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(95, 80));
    handler<(e: unknown) => void>('onResponderMove')(touchAt(80, 200));
    handler<() => void>('onResponderTerminate')();

    expect(joystickStates).toHaveLength(3);
    expect(joystickStates[2]).toEqual(RELEASED);
  });
});

// ---------------------------------------------------------------------------
// VirtualButton — raw touch events, no responder (CW7-1)
// ---------------------------------------------------------------------------

describe('VirtualButton — raw touch events (CW7-1)', () => {
  it('does NOT render onStartShouldSetResponder — button no longer competes for the responder', () => {
    renderButton();
    expect(findProp<unknown>('onStartShouldSetResponder')).toBeUndefined();
  });

  it('calling onTouchStart fires press — button pressed independently of responder (fail-old: onTouchStart absent)', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));

    expect(buttonStates).toEqual([{ isPressed: true, justPressed: true, justReleased: false }]);
  });

  it('calling onTouchEnd fires release with the release edge set', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchEnd')(lifting(1));

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('onTouchCancel releases a pressed button', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchCancel')(lifting(1));

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('a press after a release carries a fresh press edge and no stale release edge', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchEnd')(lifting(1));
    handler<TouchProp>('onTouchStart')(landing(1));

    expect(buttonStates).toHaveLength(3);
    expect(buttonStates[2]).toEqual({ isPressed: true, justPressed: true, justReleased: false });
  });
});

// ---------------------------------------------------------------------------
// Two fingers on one control with no router: iOS, the web, or outside a GameView.
// ---------------------------------------------------------------------------

describe('VirtualButton — a second finger, without a router', () => {
  const PRESSED = { isPressed: true, justPressed: true, justReleased: false };
  const RELEASED = { isPressed: false, justPressed: false, justReleased: true };

  it('neither presses the button again nor releases it', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchStart')(landing(2, 1));
    handler<TouchProp>('onTouchEnd')(lifting(2, 1));
    expect(buttonStates).toEqual([PRESSED]);

    handler<TouchProp>('onTouchEnd')(lifting(1));
    expect(buttonStates).toEqual([PRESSED, RELEASED]);
  });

  it('does not keep the button pressed once the finger that pressed it lifts', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchStart')(landing(2, 1));
    handler<TouchProp>('onTouchEnd')(lifting(1, 2));
    expect(buttonStates).toEqual([PRESSED, RELEASED]);

    handler<TouchProp>('onTouchEnd')(lifting(2));
    expect(buttonStates).toHaveLength(2);
  });

  it('presses again for a new finger when the end of the last one never came', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchStart')(landing(2));
    expect(buttonStates).toEqual([PRESSED, { ...PRESSED, justPressed: false }]);

    handler<TouchProp>('onTouchEnd')(lifting(2));
    expect(buttonStates[2]).toEqual(RELEASED);
  });
});

describe('VirtualJoystick — a second finger, without a router', () => {
  function held(): void {
    renderJoystick();
    layout(100, 100);
    handler<TouchProp>('onResponderGrant')(touchAt(80, 50));
  }

  it('releases the stick when its own finger lifts and the other stays on it', () => {
    held();
    handler<TouchProp>('onResponderEnd')(lifting(1, 2));
    expect(joystickStates.map((s) => s.active)).toEqual([true, false]);

    // The other finger is the last to lift, and only then does the responder end.
    handler<TouchProp>('onResponderEnd')(lifting(2));
    handler<TouchProp>('onResponderRelease')(lifting(2));
    expect(joystickStates).toHaveLength(2);
  });

  it('stays held when the other finger lifts', () => {
    held();
    handler<TouchProp>('onResponderEnd')(lifting(2, 1));
    expect(joystickStates.map((s) => s.active)).toEqual([true]);
  });

  it('is not moved by a later finger that gets the identifier of the one that lifted', () => {
    held();
    handler<TouchProp>('onResponderEnd')(lifting(1, 2));
    handler<TouchProp>('onResponderMove')(touchAt(20, 50));
    expect(joystickStates).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Unmounted while held: no touch end or responder release reaches a removed
// view, so the control reports the release itself.
// ---------------------------------------------------------------------------

describe('VirtualButton — unmounted while pressed', () => {
  it('reports the release', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));

    unmount();

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('reports it to the callback of the latest render', () => {
    const first: VirtualButtonState[] = [];
    const latest: VirtualButtonState[] = [];
    renderButton({ onStateChange: (s) => first.push({ ...s }) });
    handler<TouchProp>('onTouchStart')(landing(1));
    rerenderButton({ onStateChange: (s) => latest.push({ ...s }) });

    unmount();

    expect(first).toEqual([{ isPressed: true, justPressed: true, justReleased: false }]);
    expect(latest).toEqual([{ isPressed: false, justPressed: false, justReleased: true }]);
  });

  it('reports nothing when it was not pressed', () => {
    renderButton();
    handler<TouchProp>('onTouchStart')(landing(1));
    handler<TouchProp>('onTouchEnd')(lifting(1));

    unmount();

    expect(buttonStates).toHaveLength(2);
  });
});

describe('VirtualJoystick — unmounted while held', () => {
  const RELEASED = {
    active: false,
    magnitude: 0,
    direction: { x: 0, y: 0 },
    offset: { x: 0, y: 0 },
  };

  it('reports the release', () => {
    renderJoystick();
    layout(100, 100);
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(80, 50));

    unmount();

    expect(joystickStates).toHaveLength(2);
    expect(joystickStates[1]).toEqual(RELEASED);
  });

  it('reports the release once when the platform also terminates the removed responder', () => {
    renderJoystick();
    layout(100, 100);
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(80, 50));
    const terminate = handler<() => void>('onResponderTerminate');

    // react-native-web terminates the responder when its node is removed.
    unmount();
    terminate();

    expect(joystickStates).toHaveLength(2);
    expect(joystickStates[1]).toEqual(RELEASED);
  });

  it('reports nothing when it was not held', () => {
    renderJoystick();
    layout(100, 100);
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(80, 50));
    handler<() => void>('onResponderRelease')();

    unmount();

    expect(joystickStates).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Under a GameView on Android: the router sends each control its own finger.
// ---------------------------------------------------------------------------

describe('VirtualButton and VirtualJoystick — under a TouchRouter', () => {
  const RECT: Rect = { x: 24, y: 600, width: 100, height: 100 };

  async function routed(render: () => void) {
    const { createCanvasFrame, createTouchRouter } = await import('../src/touch-router.js');
    const { InputManager } = await import('@flare-engine/input');
    const frame = createCanvasFrame({ current: null }, () => 0);
    router = createTouchRouter(new InputManager(), frame);
    render();
    const gesture = androidGesture(router);
    router = null;
    findProp<{ current: unknown }>('ref')!.current = viewAt(RECT).current;
    return gesture;
  }

  it('a button the canvas finger did not land on is pressed and released by its own finger', async () => {
    const gesture = await routed(renderButton);

    gesture.press(0, 200, 100, { rect: { x: 0, y: 0, width: 400, height: 800 } });
    gesture.press(1, 60, 640);
    gesture.lift(0);

    expect(buttonStates).toEqual([{ isPressed: true, justPressed: true, justReleased: false }]);

    gesture.lift(1);

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('a stick the first finger did not land on follows its own finger', async () => {
    const gesture = await routed(renderJoystick);
    layout(100, 100);

    gesture.press(0, 200, 100, { rect: { x: 0, y: 0, width: 400, height: 800 } });
    // Centre (50, 50) of the stick is page (74, 650).
    gesture.press(1, 74, 650);
    gesture.move(1, 104, 650);
    gesture.move(0, 210, 100);
    gesture.lift(1);

    expect(joystickStates.map((s) => [s.active, s.offset.x, s.offset.y])).toEqual([
      [true, 0, 0],
      [true, 30, 0],
      [false, 0, 0],
    ]);
  });

  it('leaves the touch and responder events that name another finger unhandled', async () => {
    await routed(renderButton);
    expect(findProp('onTouchEnd')).toBeUndefined();
    expect(findProp('onTouchCancel')).toBeUndefined();

    await routed(renderJoystick);
    expect(handler<() => boolean>('onStartShouldSetResponder')()).toBe(true);
    expect(findProp('onResponderMove')).toBeUndefined();
    expect(findProp('onResponderRelease')).toBeUndefined();
  });
});
