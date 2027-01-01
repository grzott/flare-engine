import type { InputManager } from '@flare-engine/input';
import {
  type ComponentRef,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
} from 'react';
import type { GestureResponderEvent, View } from 'react-native';

type TouchEventData = GestureResponderEvent['nativeEvent'];
type HostView = ComponentRef<typeof View>;
type ViewRef = { readonly current: HostView | null };

/** What a control does with the finger it holds. Positions count from the control's top-left corner. */
export interface TouchHandlers {
  down(x: number, y: number): void;
  move(x: number, y: number): void;
  up(): void;
}

/** An on-screen control that a `TouchRouter` can hand a finger to. */
export interface TouchControl extends TouchHandlers {
  readonly view: ViewRef;
  /** Whether a finger on the control is kept from `ctx.input`. */
  readonly exclusive: boolean;
}

/**
 * Sends each finger of a gesture to the control under it, and to `ctx.input`.
 *
 * React Native on Android picks the view under the first finger and sends every
 * later finger to that same view. The container of `<GameView>` still sees them
 * all, because touch events bubble, and each carries its own page position.
 *
 * The first finger goes to the view Android picked, so whatever covers a control
 * covers it here too. Only later fingers are matched by position. A gesture that
 * starts on a view of the app's own that takes the responder is left alone.
 */
export interface TouchRouter {
  /** Adds a control. Returns the function that removes it. */
  register(control: TouchControl): () => void;
  /** The gesture's first finger landed on `control`. */
  claim(control: TouchControl, event: TouchEventData): void;
  /** The container holds the responder and a finger landed. */
  onResponderStart(event: TouchEventData): void;
  /** Something else took the responder from the container. */
  onResponderTerminate(): void;
  onTouchStart(event: TouchEventData): void;
  onTouchMove(event: TouchEventData): void;
  /** Also for a cancelled touch. */
  onTouchEnd(event: TouchEventData): void;
}

/** The router of the nearest `<GameView>` on Android, and `null` anywhere else. */
export const TouchRouterContext: import('react').Context<TouchRouter | null> =
  createContext<TouchRouter | null>(null);

/** Turns the page position of a touch into a position on the canvas. */
export interface CanvasFrame {
  /** Reads where the canvas is now. */
  measure(): void;
  x(touch: TouchEventData): number;
  y(touch: TouchEventData): number;
}

/** For a platform whose `locationX` already counts from the canvas. */
export const LOCATION_FRAME: CanvasFrame = {
  measure() {},
  x: (touch) => touch.locationX,
  y: (touch) => touch.locationY,
};

interface Finger {
  readonly id: number;
  /** When it landed: one landing is reported by a responder event and by a touch event. */
  readonly timestamp: number;
  pageX: number;
  pageY: number;
  canvasX: number;
  canvasY: number;
  control: TouchControl | null;
  /** The page position of the control's top-left corner. */
  originX: number;
  originY: number;
  /** Whether `ctx.input` holds this finger. */
  onCanvas: boolean;
}

// `measure` calls back before it returns on the New Architecture, the only one the engine supports.
const _rect = { x: 0, y: 0, width: 0, height: 0 };

function storeRect(
  _x: number,
  _y: number,
  width: number,
  height: number,
  pageX: number,
  pageY: number,
): void {
  _rect.x = pageX;
  _rect.y = pageY;
  _rect.width = width;
  _rect.height = height;
}

/** Reads the page rect of `view` into `_rect`. Returns whether it has one. */
function measureView(view: ViewRef): boolean {
  _rect.width = 0;
  _rect.height = 0;
  view.current?.measure(storeRect);
  return _rect.width > 0 && _rect.height > 0;
}

/**
 * `layoutWidth` is the width the canvas is laid out at. It differs from the
 * measured one under a scale transform.
 */
export function createCanvasFrame(view: ViewRef, layoutWidth: () => number): CanvasFrame {
  let measured = false;
  let left = 0;
  let top = 0;
  let scale = 1;
  return {
    measure() {
      if (!measureView(view)) return;
      measured = true;
      left = _rect.x;
      top = _rect.y;
      const width = layoutWidth();
      scale = width > 0 ? width / _rect.width : 1;
    },
    x: (touch) => (measured ? (touch.pageX - left) * scale : touch.locationX),
    y: (touch) => (measured ? (touch.pageY - top) * scale : touch.locationY),
  };
}

export function createTouchRouter(input: InputManager, frame: CanvasFrame): TouchRouter {
  const controls: TouchControl[] = [];
  const fingers: Finger[] = [];
  /** Whether the current gesture is the canvas's or a control's. */
  let active = false;

  const indexOf = (id: number): number => {
    for (let i = 0; i < fingers.length; i++) if (fingers[i]?.id === id) return i;
    return -1;
  };

  const lift = (index: number): void => {
    const finger = fingers[index];
    if (finger === undefined) return;
    fingers.splice(index, 1);
    if (finger.onCanvas) input.onPointerUp(finger.id, finger.canvasX, finger.canvasY);
    finger.control?.up();
  };

  /** The control under a page position that no finger holds yet, or `null`. */
  const controlAt = (pageX: number, pageY: number): TouchControl | null => {
    // Backwards: of two controls that overlap, the one mounted later is drawn on top.
    for (let i = controls.length - 1; i >= 0; i--) {
      const control = controls[i];
      if (control === undefined || !measureView(control.view)) continue;
      const x = pageX - _rect.x;
      const y = pageY - _rect.y;
      if (x >= 0 && y >= 0 && x < _rect.width && y < _rect.height) return control;
    }
    return null;
  };

  const isHeld = (control: TouchControl): boolean => fingers.some((f) => f.control === control);

  const hold = (finger: Finger, control: TouchControl, originX: number, originY: number): void => {
    finger.control = control;
    finger.originX = originX;
    finger.originY = originY;
    control.down(finger.pageX - originX, finger.pageY - originY);
  };

  /** Starts to follow a finger that landed, or finds it when its landing was reported before. */
  const follow = (touch: TouchEventData, isFirst: boolean): Finger | null => {
    const id = Number(touch.identifier);
    const known = indexOf(id);
    if (known !== -1) {
      if (fingers[known]?.timestamp === touch.timestamp) return null;
      lift(known);
    }
    // Nothing reports the end of a gesture whose first view was removed.
    if (isFirst) for (let i = fingers.length - 1; i >= 0; i--) lift(i);
    frame.measure();
    const finger: Finger = {
      id,
      timestamp: touch.timestamp,
      pageX: touch.pageX,
      pageY: touch.pageY,
      canvasX: frame.x(touch),
      canvasY: frame.y(touch),
      control: null,
      originX: 0,
      originY: 0,
      onCanvas: false,
    };
    fingers.push(finger);
    return finger;
  };

  const sendToCanvas = (finger: Finger): void => {
    finger.onCanvas = true;
    input.onPointerDown(finger.id, finger.canvasX, finger.canvasY);
  };

  const land = (event: TouchEventData): void => {
    const isFirst = event.touches.length <= 1;
    for (const touch of changedTouches(event)) {
      const finger = follow(touch, isFirst);
      if (finger === null) continue;
      // The first finger's own control claims it from its touch event.
      const control = isFirst ? null : controlAt(finger.pageX, finger.pageY);
      const { x, y } = _rect;
      if (control === null || !control.exclusive) sendToCanvas(finger);
      if (control !== null && !isHeld(control)) hold(finger, control, x, y);
    }
  };

  return {
    register(control) {
      controls.push(control);
      return () => {
        const index = controls.indexOf(control);
        if (index !== -1) controls.splice(index, 1);
        for (const finger of fingers) if (finger.control === control) finger.control = null;
      };
    },
    claim(control, event) {
      active = true;
      const touch = event.changedTouches[0] ?? event;
      const started = follow(touch, true);
      const finger = started ?? fingers[indexOf(Number(touch.identifier))];
      if (finger === undefined || finger.control !== null) return;
      if (started !== null && !control.exclusive) sendToCanvas(started);
      hold(finger, control, touch.pageX - touch.locationX, touch.pageY - touch.locationY);
    },
    onResponderStart(event) {
      active = true;
      land(event);
    },
    onResponderTerminate() {
      active = false;
      for (const finger of fingers) {
        if (!finger.onCanvas) continue;
        finger.onCanvas = false;
        input.onPointerUp(finger.id, finger.canvasX, finger.canvasY);
      }
    },
    onTouchStart(event) {
      if (active && event.touches.length > 1) land(event);
    },
    onTouchMove(event) {
      // Android names every finger on the screen in each move, moved or not.
      for (const touch of changedTouches(event)) {
        const finger = fingers[indexOf(Number(touch.identifier))];
        if (finger === undefined) continue;
        if (finger.pageX === touch.pageX && finger.pageY === touch.pageY) continue;
        finger.pageX = touch.pageX;
        finger.pageY = touch.pageY;
        finger.canvasX = frame.x(touch);
        finger.canvasY = frame.y(touch);
        if (finger.onCanvas) input.onPointerMove(finger.id, finger.canvasX, finger.canvasY);
        finger.control?.move(finger.pageX - finger.originX, finger.pageY - finger.originY);
      }
    },
    onTouchEnd(event) {
      for (const touch of changedTouches(event)) {
        const index = indexOf(Number(touch.identifier));
        const finger = fingers[index];
        if (finger === undefined) continue;
        finger.canvasX = frame.x(touch);
        finger.canvasY = frame.y(touch);
        lift(index);
      }
      if (event.touches.length > 0) return;
      active = false;
      for (let i = fingers.length - 1; i >= 0; i--) lift(i);
    },
  };
}

/** The touches an event is about. An event without a list is about its own touch. */
export function changedTouches(event: TouchEventData): readonly TouchEventData[] {
  return event.changedTouches.length === 0 ? [event] : event.changedTouches;
}

/** Whether finger `id` is among those the event lists as on the screen, which a lifted one is not. */
export function isDown(event: TouchEventData, id: TouchEventData['identifier'] | null): boolean {
  const touches = event.touches;
  for (let i = 0; i < touches.length; i++) if (touches[i]?.identifier === id) return true;
  return false;
}

/** What `useTouchControl` gives a control under a `TouchRouter`. */
export interface RoutedControl {
  /** Goes on the control's outer view. */
  readonly view: { current: HostView | null };
  /** Goes on the same view as `onTouchStart`. `null` when no router sends the control its touches. */
  readonly onTouchStart: ((event: GestureResponderEvent) => void) | null;
}

/** Registers a control with the router above it. `handlers` may change with every render. */
export function useTouchControl(exclusive: boolean, handlers: TouchHandlers): RoutedControl {
  const router = useContext(TouchRouterContext);
  const view = useRef<HostView | null>(null);
  const latest = useRef(handlers);
  useEffect(() => {
    latest.current = handlers;
  });

  const created = useRef<TouchControl | null>(null);
  created.current ??= {
    view,
    exclusive,
    down: (x, y) => latest.current.down(x, y),
    move: (x, y) => latest.current.move(x, y),
    up: () => latest.current.up(),
  };
  const control = created.current;

  useEffect(() => router?.register(control), [router, control]);

  const onTouchStart = useCallback(
    (event: GestureResponderEvent): void => {
      // A later finger on this gesture reaches the view too, wherever it landed.
      if (event.nativeEvent.touches.length <= 1) router?.claim(control, event.nativeEvent);
    },
    [router, control],
  );
  return { view, onTouchStart: router === null ? null : onTouchStart };
}
