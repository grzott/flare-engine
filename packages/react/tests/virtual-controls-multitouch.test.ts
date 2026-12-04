import { describe, expect, it, mock } from 'bun:test';
import type { VirtualButtonState, VirtualJoystickState } from '@flare-engine/input';

// ---------------------------------------------------------------------------
// CW7-1: simultaneous VirtualJoystick + VirtualButton contracts.
//
// This file runs before virtual-controls.test.ts and virtual-joystick-knob.test.ts
// alphabetically ('-' < '.'), so later files override these mocks as needed.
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

mock.module('react', () => ({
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
  useEffect: () => {},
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
  joystickStates.length = 0;
  VirtualJoystick({ onStateChange: recordJoystick, ...props });
}

function renderButton(props: Parameters<typeof VirtualButton>[0] = {}): void {
  jsxCalls.length = 0;
  refCallCount = 0;
  refStore.length = 0;
  buttonStates.length = 0;
  VirtualButton({ onStateChange: recordButton, ...props });
}

function layout(width: number, height: number): void {
  handler<(e: unknown) => void>('onLayout')({ nativeEvent: { layout: { width, height } } });
}

// A finger at (x, y) inside a stick whose top-left corner is at page (24, 600).
function touchAt(x: number, y: number): unknown {
  const touch = { identifier: 1, pageX: 24 + x, pageY: 600 + y, locationX: x, locationY: y };
  return { nativeEvent: { ...touch, touches: [touch] } };
}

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
    handler<() => void>('onTouchStart')();

    expect(buttonStates).toEqual([{ isPressed: true, justPressed: true, justReleased: false }]);
  });

  it('calling onTouchEnd fires release with the release edge set', () => {
    renderButton();
    handler<() => void>('onTouchStart')();
    handler<() => void>('onTouchEnd')();

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('onTouchCancel releases a pressed button', () => {
    renderButton();
    handler<() => void>('onTouchStart')();
    handler<() => void>('onTouchCancel')();

    expect(buttonStates).toHaveLength(2);
    expect(buttonStates[1]).toEqual({ isPressed: false, justPressed: false, justReleased: true });
  });

  it('a press after a release carries a fresh press edge and no stale release edge', () => {
    renderButton();
    handler<() => void>('onTouchStart')();
    handler<() => void>('onTouchEnd')();
    handler<() => void>('onTouchStart')();

    expect(buttonStates).toHaveLength(3);
    expect(buttonStates[2]).toEqual({ isPressed: true, justPressed: true, justReleased: false });
  });
});

// ---------------------------------------------------------------------------
// Combined — simultaneous joystick + button (CW7-1)
//
// The fail-old behavior: with pre-fix code,
//   - VirtualJoystick had no onResponderTerminationRequest → vector was zeroed
//   - VirtualButton had no onTouchStart → press never fired via raw touch
// Both assertions below would fail on pre-fix source.
// ---------------------------------------------------------------------------

describe('VirtualJoystick + VirtualButton — simultaneous use (CW7-1)', () => {
  it('joystick keeps non-zero vector AND button fires press when both are operated (fail-old: both broken)', () => {
    renderJoystick();
    layout(100, 100);
    handler<(e: unknown) => void>('onResponderGrant')(touchAt(80, 50));
    const joystickRefused = handler<() => boolean>('onResponderTerminationRequest')() === false;

    renderButton();
    handler<() => void>('onTouchStart')();

    expect(joystickStates.at(-1)?.offset).toEqual({ x: 30, y: 0 });
    expect(joystickRefused).toBe(true);
    expect(buttonStates.at(-1)?.isPressed).toBe(true);
  });
});
