import { beforeEach, describe, expect, it, mock } from 'bun:test';

// This file runs in its own process (scripts/test-isolated.mjs), so these mocks reach no other file.

// Controlled stub for @flare-engine/input — tests component wiring, not math.
// updateJoystick sets offset = (touchX - centerX, touchY - centerY), unclamped, so
// the exact output is predictable without re-implementing the real algorithm.
// Unclamped is also what keeps the coordinate source visible: with the real
// clamp, a finger past the rim reads 50 whichever coordinates were used.
// The real maths, config included, is covered in virtual-controls-multitouch.test.ts.
let lastConfig: unknown;
mock.module('@flare-engine/input', () => ({
  createJoystickState: () => ({
    active: false,
    direction: { x: 0, y: 0 },
    magnitude: 0,
    offset: { x: 0, y: 0 },
  }),
  updateJoystick(
    s: { offset: { x: number; y: number }; active: boolean },
    cx: number,
    cy: number,
    tx: number,
    ty: number,
    config?: unknown,
  ): void {
    lastConfig = config;
    s.active = true;
    s.offset.x = tx - cx;
    s.offset.y = ty - cy;
  },
  releaseJoystick(s: { offset: { x: number; y: number }; active: boolean }): void {
    s.active = false;
    s.offset.x = 0;
    s.offset.y = 0;
  },
}));

type Knob = { x: number; y: number };
type KnobUpdater = (prev: Knob) => Knob;

// The functional updater the component last handed to setKnob.
let capturedSetKnob: KnobUpdater | null = null;
// Stable ref objects keyed by call order — useRef must return the SAME object
// across re-invocations of the component function so sizeRef.current persists.
const refStore: Array<{ current: unknown }> = [];
let refCallCount = 0;

mock.module('react', () => ({
  createContext: () => ({ Provider: 'Provider' }),
  useContext: () => null,
  useRef(init: unknown) {
    const idx = refCallCount++;
    if (!refStore[idx]) refStore[idx] = { current: init };
    return refStore[idx];
  },
  useState(init: unknown) {
    const value = typeof init === 'function' ? (init as () => unknown)() : init;
    const setter = (updater: unknown) => {
      capturedSetKnob = updater as KnobUpdater;
    };
    return [value, setter];
  },
  useCallback: (fn: unknown) => fn,
  useMemo: (fn: () => unknown) => fn(),
  useEffect: () => {},
}));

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

mock.module('react-native', () => ({
  View: 'View',
  StyleSheet: {
    create: (s: unknown) => s,
    absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  },
}));

// Import AFTER all mock.module registrations.
const { VirtualJoystick } = await import('../src/virtual-joystick.js');

// Each test starts from a fresh mount: no refs, updater or config from the test before.
beforeEach(() => {
  refStore.length = 0;
  capturedSetKnob = null;
  lastConfig = undefined;
});

function render(props: Parameters<typeof VirtualJoystick>[0] = {}): void {
  jsxCalls.length = 0;
  refCallCount = 0;
  VirtualJoystick(props);
}

// A named prop handler from the captured JSX calls.
function handler<T>(propName: string): T {
  for (const call of jsxCalls) {
    if (propName in call.props) return call.props[propName] as T;
  }
  throw new Error(`${propName} missing`);
}

// Renders the stick and lays it out as a `size` × `size` square, centre (size/2, size/2).
function setup(props: Parameters<typeof VirtualJoystick>[0] = {}, size = 100): void {
  render(props);
  handler<(e: unknown) => void>('onLayout')({
    nativeEvent: { layout: { width: size, height: size } },
  });
}

// The updater from the latest setKnob call; throws when there has been none.
function updater(): KnobUpdater {
  if (capturedSetKnob === null) throw new Error('setKnob was not called');
  return capturedSetKnob;
}

function knobAfterLastUpdate(): Knob {
  return updater()({ x: 0, y: 0 });
}

// Where the stick's top-left corner sits on the page in these tests.
const PAGE_X = 24;
const PAGE_Y = 600;

type Touch = {
  identifier: number;
  pageX: number;
  pageY: number;
  locationX: number;
  locationY: number;
};

// A finger at (x, y) inside the stick, with locationX/Y measured against the stick.
function finger(identifier: number, x: number, y: number): Touch {
  return { identifier, pageX: PAGE_X + x, pageY: PAGE_Y + y, locationX: x, locationY: y };
}

// The event RN delivers: the changed touch's fields on the event itself, every
// finger on the screen in `touches`.
function touchEvent(changed: Touch, touches: Touch[] = [changed]): unknown {
  return { nativeEvent: { ...changed, touches } };
}

function grantAt(x: number, y: number): void {
  handler<(e: unknown) => void>('onResponderGrant')(touchEvent(finger(1, x, y)));
}

function moveTo(x: number, y: number): void {
  handler<(e: unknown) => void>('onResponderMove')(touchEvent(finger(1, x, y)));
}

// Grants finger 1 at the centre of a 100 × 100 stick, then moves it.
function grantThenMoveTo(x: number, y: number): void {
  grantAt(50, 50);
  moveTo(x, y);
}

describe('VirtualJoystick — real component wiring (Option B)', () => {
  it('handleTouch calls setKnob with a functional updater that returns stub offset', () => {
    setup();
    grantAt(50, 50);

    // Reset to detect the call from the move only.
    capturedSetKnob = null;

    // Touch at (80,50), centre (50,50) → stub sets offset.x = 80-50 = 30.
    moveTo(80, 50);

    expect(knobAfterLastUpdate()).toEqual({ x: 30, y: 0 });
  });

  it('setKnob updater is identity when knob already matches offset (no redundant render)', () => {
    setup();
    grantThenMoveTo(80, 50);

    const prev = { x: 30, y: 0 };
    expect(updater()(prev)).toBe(prev);
  });

  it('handleRelease calls setKnob with an updater that returns {x:0,y:0}', () => {
    setup();
    // Move first so knob is non-zero.
    grantThenMoveTo(80, 50);

    capturedSetKnob = null;
    handler<() => void>('onResponderRelease')();

    expect(updater()({ x: 30, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('release updater is identity when knob is already at {x:0,y:0}', () => {
    setup();
    handler<() => void>('onResponderRelease')();

    const zero = { x: 0, y: 0 };
    expect(updater()(zero)).toBe(zero);
  });

  it('onResponderGrant also calls setKnob (grant fires same handleTouch)', () => {
    setup();
    grantAt(70, 50);

    // center=50,50 → offset.x = 70-50 = 20
    expect(knobAfterLastUpdate()).toEqual({ x: 20, y: 0 });
  });

  it('onResponderTerminate also calls setKnob with release updater', () => {
    setup();
    grantThenMoveTo(80, 50);

    capturedSetKnob = null;
    handler<() => void>('onResponderTerminate')();

    expect(updater()({ x: 30, y: 0 })).toEqual({ x: 0, y: 0 });
  });

  it('grant and move both hand the config prop to updateJoystick', () => {
    const config = { maxRadius: 80, deadZone: 20 };
    setup({ config }, 160);

    grantAt(80, 80);
    expect(lastConfig).toBe(config);

    lastConfig = undefined;
    moveTo(100, 80);
    expect(lastConfig).toBe(config);
  });
});

// Android hit-tests every MOVE again and measures locationX/Y against whichever
// view is under the finger now (JSTouchDispatcher + TouchesHelper), while pageX/Y
// stay in root coordinates. Fabric also fills the event's own fields from the
// first *changed* touch, which may be another finger.
describe('VirtualJoystick — follows its own finger on every platform', () => {
  // A stick held by finger 1 at its centre; returns the move handler.
  function setupHeld(): (e: unknown) => void {
    setup();
    grantAt(50, 50);
    capturedSetKnob = null;
    return handler<(e: unknown) => void>('onResponderMove');
  }

  it('finger over the knob: locationX measured against the knob does not move the stick', () => {
    const move = setupHeld();
    // Finger at (60,50) in the stick, over the centred 40x40 knob (30..70), so
    // Android reports locationX/Y against the knob: (30, 20).
    move(touchEvent({ ...finger(1, 60, 50), locationX: 30, locationY: 20 }));
    expect(knobAfterLastUpdate()).toEqual({ x: 10, y: 0 });
  });

  it('finger past the rim, over the game view: locationX measured against the game view', () => {
    const move = setupHeld();
    // Finger at (130,50) in the stick, outside it, over a full-screen canvas at (0,0).
    move(touchEvent({ ...finger(1, 130, 50), locationX: PAGE_X + 130, locationY: PAGE_Y + 50 }));
    expect(knobAfterLastUpdate()).toEqual({ x: 80, y: 0 });
  });

  it('a second finger moving does not move the stick', () => {
    const move = setupHeld();
    const own = finger(1, 60, 50);
    const other = { identifier: 2, pageX: 300, pageY: 200, locationX: 300, locationY: 200 };
    move(touchEvent(other, [own, other]));
    expect(knobAfterLastUpdate()).toEqual({ x: 10, y: 0 });
  });

  it('a move that does not carry its finger leaves the stick where it is', () => {
    const move = setupHeld();
    const other = { identifier: 2, pageX: 300, pageY: 200, locationX: 300, locationY: 200 };
    move(touchEvent(other, [other]));
    expect(capturedSetKnob).toBeNull();
  });
});
