import {
  type ComponentRef,
  type ComponentType,
  type FunctionComponent,
  type JSXElementConstructor,
  type ReactNode,
  type Ref,
  type RefAttributes,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  findNodeHandle,
  type GestureResponderEvent,
  Image,
  type LayoutChangeEvent,
  Platform,
  type PointerEvent,
  type StyleProp,
  StyleSheet,
  Text,
  View,
  type ViewStyle,
} from 'react-native';
import Animated, { createAnimatedComponent, useReducedMotion } from 'react-native-reanimated';
import type { Vec2Out } from '../core/conventions';
import { type LiveShadow, transformOriginOf } from '../core/live';
import type { RectLike } from '../core/placement';
import { exitA11yProps, moveAccessibilityFocus } from '../native/a11y';
import {
  FILLS_PARENT,
  FxHiddenCaptureRoot,
  type RootFlow,
  SHRINKS_IN_PARENT,
} from '../native/capture-root';
import { useNativeLiveDriver } from '../native/live-driver';
import type { LiveDriver } from '../runtime/contracts';
import {
  type ElementPlatform,
  type FlareElementOptions,
  RecycleKeyContext,
  useFlareElement,
} from '../runtime/element';
import { withOverlayChild, withShadow } from '../runtime/live-shadow';
import { PresenceContext, usePresence } from '../runtime/presence';
import { useFlareContext } from '../runtime/provider-context';
import { createWebLiveDriver, type WebLiveDriver } from '../web/live-driver';
import { bindFlareFx } from './use-flare-fx';

/** The props of `C`, with the `ref` a class component takes but does not list among them. */
export type FlareHostProps<C> = C extends new (
  props: infer P,
  ...rest: never[]
) => infer Instance
  ? P & RefAttributes<Instance>
  : C extends (props: infer P) => unknown
    ? P
    : never;

/** `C` with the Flare element options added. It takes the same `ref` as `C`. */
export type FlareComponent<C extends JSXElementConstructor<never>> = FunctionComponent<
  FlareHostProps<C> & FlareElementOptions
>;

/** Where the press point comes from: every touch on the host, or a pressable's own press-in. */
type PressSource = 'touch' | 'press';

type TouchHandler = (event: GestureResponderEvent) => void;

type PointerHandler = (event: PointerEvent) => void;

/** The host props the wrapper reads, sets or wraps. Everything else passes through untouched. */
interface HostProps {
  ref?: Ref<unknown>;
  style?: unknown;
  children?: unknown;
  pointerEvents?: 'box-none' | 'none' | 'box-only' | 'auto';
  onLayout?: (event: LayoutChangeEvent) => void;
  onTouchStart?: TouchHandler;
  onTouchEnd?: TouchHandler;
  onTouchCancel?: TouchHandler;
  onPressIn?: TouchHandler;
  onPressOut?: TouchHandler;
  onPress?: TouchHandler;
  onPointerDown?: PointerHandler;
  onPointerUp?: PointerHandler;
  onPointerCancel?: PointerHandler;
  onPointerLeave?: PointerHandler;
}

interface Size {
  w: number;
  h: number;
}

interface Measurable {
  getBoundingClientRect(): { left: number; top: number; width: number; height: number };
}

const isMeasurable = (host: unknown): host is Measurable =>
  typeof host === 'object' &&
  host !== null &&
  'getBoundingClientRect' in host &&
  typeof host.getBoundingClientRect === 'function';

/** The size of a host that has not reported a layout yet, or `null` when it cannot be measured. */
function measuredSize(host: unknown): Size | null {
  if (!isMeasurable(host)) return null;
  const rect = host.getBoundingClientRect();
  return { w: rect.width, h: rect.height };
}

/** (`x`, `y`) as a press point, or `null` unless both are finite numbers. */
const pointOf = (x: number, y: number): Vec2Out | null =>
  Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;

/** The box of `view`, or `null` when it cannot be measured or has no size. */
function boxOf(view: unknown): ReturnType<Measurable['getBoundingClientRect']> | null {
  if (!isMeasurable(view)) return null;
  const rect = view.getBoundingClientRect();
  // What a view that is not mounted answers, and a node that has no layout of its own.
  return rect.width === 0 && rect.height === 0 ? null : rect;
}

/**
 * react-native-web: the viewport point (`x`, `y`) in the pixels of `host`'s own box, or `null`
 * when `host` has no box to measure.
 */
function pointIn(host: unknown, x: number, y: number): Vec2Out | null {
  const rect = boxOf(host);
  return rect === null ? null : pointOf(x - rect.left, y - rect.top);
}

/**
 * Native: the point (`x`, `y`) of a touch, which React Native measures from `target`, the view
 * the touch landed on, in the pixels of `host`'s own box. `target` is `host` or a view inside it.
 *
 * Only the difference of the two boxes is used. What `getBoundingClientRect()` adds to both alike
 * drops out: on Android that is the offset of the root view in the window, which the `pageX` and
 * `pageY` of a touch do not have, so those are not measured against a box here. Without both
 * boxes the point is left as it is.
 */
function pointFrom(target: unknown, host: unknown, x: number, y: number): Vec2Out | null {
  if (target === host) return pointOf(x, y);
  const inner = boxOf(target);
  const outer = inner === null ? null : boxOf(host);
  if (inner === null || outer === null) return pointOf(x, y);
  return pointOf(x + inner.left - outer.left, y + inner.top - outer.top) ?? pointOf(x, y);
}

interface ClientPoint {
  clientX: number;
  clientY: number;
}

const isClientPoint = (touch: unknown): touch is ClientPoint =>
  typeof touch === 'object' &&
  touch !== null &&
  'clientX' in touch &&
  'clientY' in touch &&
  typeof touch.clientX === 'number' &&
  typeof touch.clientY === 'number';

interface WindowMeasurable {
  measureInWindow(done: (x: number, y: number, width: number, height: number) => void): void;
}

const isWindowMeasurable = (host: unknown): host is WindowMeasurable =>
  typeof host === 'object' &&
  host !== null &&
  'measureInWindow' in host &&
  typeof host.measureInWindow === 'function';

/**
 * The box of `host` in window coordinates, or `null` when it cannot be measured: through
 * `measureInWindow` on native, and from `getBoundingClientRect()` on react-native-web.
 */
function measuredRect(host: unknown, web: boolean): Promise<RectLike | null> {
  if (web) {
    if (!isMeasurable(host)) return Promise.resolve(null);
    const rect = host.getBoundingClientRect();
    return Promise.resolve({ x: rect.left, y: rect.top, width: rect.width, height: rect.height });
  }
  if (!isWindowMeasurable(host)) return Promise.resolve(null);
  return new Promise((resolve) => {
    host.measureInWindow((x, y, width, height) => resolve({ x, y, width, height }));
  });
}

/**
 * The native tag of the view around `host` to move accessibility focus to, or `null` to leave
 * focus alone. Only iOS gets one.
 */
function parentTagOf(host: unknown): number | null {
  // On Android `setAccessibilityFocus` only sends a view-focused event. TalkBack ignores it on a
  // container with nothing to read, and a parent Fabric flattened has no view, so the event fails
  // with a logged MissingViewState error. TalkBack finds the next element itself once the exited
  // one is released. react-native-web has no native tags to give.
  if (Platform.OS !== 'ios') return null;
  if (typeof host !== 'object' || host === null || !('parentElement' in host)) return null;
  const parent = host.parentElement;
  if (typeof parent !== 'object' || parent === null) return null;
  // The generated React Native types let `findNodeHandle` return `undefined` as well as `null`.
  return findNodeHandle(parent as Parameters<typeof findNodeHandle>[0]) ?? null;
}

/**
 * What a render gives its host: the driver its component owns, the style that shows it, the style
 * of the shadow overlay of a live emerge, and whether a view above the host has to hide it in
 * this commit, which is the `concealed` of `useNativeLiveDriver`.
 */
interface HostLive {
  driver: LiveDriver | null;
  style: unknown;
  shadowStyle: unknown;
  concealed: boolean;
}

const NO_HOST_LIVE: HostLive = {
  driver: null,
  style: undefined,
  shadowStyle: undefined,
  concealed: false,
};

// A plain style, on a view that has no animated one: Reanimated puts the last value of an
// animated `opacity` back over one that React commits.
const CONCEALS = { opacity: 0 } as const;

// The shadow overlay of a live emerge: it fills the host and lets every touch through.
const SHADOW_FILL = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  pointerEvents: 'none',
} as const;

const BORDER_SIDES = [
  ['top', 'borderTopWidth'],
  ['right', 'borderRightWidth'],
  ['bottom', 'borderBottomWidth'],
  ['left', 'borderLeftWidth'],
] as const;

const BORDER_LOGICAL_SIDES = [
  ['start', 'borderStartWidth'],
  ['end', 'borderEndWidth'],
] as const;

const RADIUS_KEYS = [
  'borderRadius',
  'borderTopLeftRadius',
  'borderTopRightRadius',
  'borderBottomLeftRadius',
  'borderBottomRightRadius',
  'borderTopStartRadius',
  'borderTopEndRadius',
  'borderBottomStartRadius',
  'borderBottomEndRadius',
  'borderStartStartRadius',
  'borderStartEndRadius',
  'borderEndStartRadius',
  'borderEndEndRadius',
] as const;

const widthOf = (width: unknown): number => (typeof width === 'number' ? width : 0);

/**
 * Where the overlay of a host with `style` stands, read from the style once flattened: over the
 * host's border, with the host's corner radii.
 *
 * An absolute child is placed against the inside of the border, so each inset is minus the width
 * of the border on that side; the overlay then has the size of the host, and the host's radii
 * are its own. `start` and `end` are set only for a host that sets those border widths. A native
 * view does not clip its children to its corners unless it hides its overflow, so the overlay
 * rounds its own.
 */
function overlayFrameOf(style: unknown): Record<string, unknown> {
  const flat = StyleSheet.flatten(style as StyleProp<ViewStyle>);
  const frame: Record<string, unknown> = { top: 0, right: 0, bottom: 0, left: 0 };
  if (flat == null) return frame;
  for (const [side, key] of BORDER_SIDES) frame[side] = 0 - widthOf(flat[key] ?? flat.borderWidth);
  for (const [side, key] of BORDER_LOGICAL_SIDES) {
    if (flat[key] !== undefined) frame[side] = 0 - widthOf(flat[key]);
  }
  for (const key of RADIUS_KEYS) {
    if (flat[key] !== undefined) frame[key] = flat[key];
  }
  return frame;
}

/**
 * Whether a host with `style` clips its children to the inside of a border, read from the style
 * once flattened: it has an `overflow` other than `visible` and a border wider than 0 on a side.
 * A side's width is its own key, or `borderWidth` where it sets none. No overlay reaches the
 * border of such a host.
 */
function clipsInsideBorder(style: unknown): boolean {
  const flat = StyleSheet.flatten(style as StyleProp<ViewStyle>);
  if (flat == null || flat.overflow === undefined || flat.overflow === 'visible') return false;
  for (const [, key] of BORDER_SIDES) {
    if (widthOf(flat[key] ?? flat.borderWidth) > 0) return true;
  }
  for (const [, key] of BORDER_LOGICAL_SIDES) {
    if (widthOf(flat[key]) > 0) return true;
  }
  return false;
}

interface PressState {
  pressed: boolean;
}

/** The `style` of a pressable when it is a function of the press state. */
type StyleFn = (state: PressState) => unknown;

const isStyleFn = (style: unknown): style is StyleFn => typeof style === 'function';

const NOT_PRESSED: PressState = { pressed: false };
const PRESSED: PressState = { pressed: true };

const MARGIN_KEYS = [
  'margin',
  'marginTop',
  'marginRight',
  'marginBottom',
  'marginLeft',
  'marginStart',
  'marginEnd',
  'marginHorizontal',
  'marginVertical',
  'marginBlock',
  'marginBlockStart',
  'marginBlockEnd',
  'marginInline',
  'marginInlineStart',
  'marginInlineEnd',
] as const;

// The style keys through which a parent sizes or places a view, and `display`, which takes a
// view out of its parent's layout.
const PLACING_KEYS: ReadonlySet<string> = new Set([
  'flex',
  'flexGrow',
  'flexShrink',
  'flexBasis',
  'alignSelf',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'start',
  'end',
  'inset',
  'insetBlock',
  'insetBlockStart',
  'insetBlockEnd',
  'insetInline',
  'insetInlineStart',
  'insetInlineEnd',
  'width',
  'height',
  'minWidth',
  'minHeight',
  'maxWidth',
  'maxHeight',
  ...MARGIN_KEYS,
  'aspectRatio',
  'zIndex',
  'display',
]);

// The placing keys that set the width of a view or where it stands. A view the parent does not
// size or place gives them to the view around the capture root, so it has no margin and no inset
// of its own inside the root: the layers draw a capture as if the element stood at the capture
// padding from the root's left and top. Its height is not among them: the root in that view does
// not grow, so the height has to stay on the element.
const WIDTH_AND_PLACE_KEYS: ReadonlySet<string> = new Set([
  'alignSelf',
  'flexShrink',
  'flexBasis',
  ...MARGIN_KEYS,
  'width',
  'minWidth',
  'maxWidth',
  'position',
  'top',
  'right',
  'bottom',
  'left',
  'start',
  'end',
  'inset',
  'insetBlock',
  'insetBlockStart',
  'insetBlockEnd',
  'insetInline',
  'insetInlineStart',
  'insetInlineEnd',
  'zIndex',
  'display',
]);

const isPercent = (length: unknown): boolean => typeof length === 'string' && length.endsWith('%');

/**
 * Whether the parent sizes or places a view with the flattened style `flat`: it has a `flex` or
 * `flexGrow` above 0, `position: 'absolute'`, or a percent `width` or `height`.
 */
function isPlaced(flat: ViewStyle): boolean {
  return (
    Number(flat.flex) > 0 ||
    Number(flat.flexGrow) > 0 ||
    flat.position === 'absolute' ||
    isPercent(flat.width) ||
    isPercent(flat.height)
  );
}

/**
 * Whether the flattened style `flat` sets the width of a view or where it stands: it has a key of
 * `WIDTH_AND_PLACE_KEYS` whose value is not `undefined`.
 */
function setsWidthOrPlace(flat: ViewStyle): boolean {
  return Object.entries(flat).some(
    ([key, value]) => value !== undefined && WIDTH_AND_PLACE_KEYS.has(key),
  );
}

/**
 * How the capture root of a view with the flattened style `flat` lies in the view around it, or
 * `null` for a view that keeps its whole style. A placed view with a percent `width` and no
 * `height` is laid out through rows, any other placed view through a root that fills, and a view
 * that is not placed but sets its width or where it stands through a root that only shrinks.
 */
function flowOf(flat: ViewStyle): RootFlow | null {
  if (isPlaced(flat)) {
    const sized = flat.height !== undefined && flat.height !== 'auto';
    return isPercent(flat.width) && !sized ? 'row' : 'fills';
  }
  return setsWidthOrPlace(flat) ? 'shrinks' : null;
}

/**
 * `style` without the keys in `moved`. A part that has none of them is passed on as it is, so an
 * animated style among the parts stays one.
 */
function withoutKeys(style: unknown, moved: ReadonlySet<string>): unknown {
  if (Array.isArray(style)) return style.map((part) => withoutKeys(part, moved));
  if (typeof style !== 'object' || style === null) return style;
  const entries = Object.entries(style);
  if (!entries.some(([key]) => moved.has(key))) return style;
  return Object.fromEntries(entries.filter(([key]) => !moved.has(key)));
}

/**
 * A style split in two: the keys the view around the capture root takes, and the rest. `flow` is
 * how the root lies in that view.
 */
interface MovedStyle {
  outer: ViewStyle;
  inner: unknown;
  flow: RootFlow;
}

/**
 * `style` split for an element whose layout goes through the view around the capture root, or
 * `null` for one that keeps its whole style. `resting` decides which, and which keys are moved:
 * the style the element has when it is not pressed.
 */
function movedStyleOf(style: unknown, resting: unknown): MovedStyle | null {
  const atRest = StyleSheet.flatten(resting as StyleProp<ViewStyle>);
  const flow = atRest == null ? null : flowOf(atRest);
  if (flow === null) return null;
  const moved = flow === 'shrinks' ? WIDTH_AND_PLACE_KEYS : PLACING_KEYS;
  const flat = style === resting ? atRest : StyleSheet.flatten(style as StyleProp<ViewStyle>);
  const outer: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat ?? {})) {
    if (moved.has(key)) outer[key] = value;
  }
  // `flexDirection` is not a moved key, so the element's own stays on the element.
  if (flow === 'row') outer.flexDirection = 'row';
  return { outer, inner: withoutKeys(style, moved), flow };
}

type ShadowView = ComponentType<{ ref?: Ref<unknown>; style?: unknown }>;

/**
 * react-native-web: the driver is made from the mounted node instead, so a render owns none and
 * Reanimated is never asked for a style.
 */
const useNoLiveDriver = (
  _hiddenUntilPlay: boolean,
  _resetKey: string | null,
  _hiddenAbove: boolean,
  _overlaid: boolean,
): HostLive => NO_HOST_LIVE;

const isAnimatable = (host: unknown): host is HTMLElement =>
  typeof host === 'object' &&
  host !== null &&
  'animate' in host &&
  typeof host.animate === 'function';

/**
 * `driver`, telling `apply` the transform origin of each preset before it plays: a
 * `transformOrigin` value, or `null` for a preset that sets none. `press` holds the last press
 * point in element pixels.
 */
function withOrigin(
  driver: LiveDriver,
  press: { readonly current: Vec2Out | null },
  apply: (origin: string | null) => void,
): LiveDriver {
  return {
    ...driver,
    play(c, direction, o) {
      apply(transformOriginOf(c, press.current));
      driver.play(c, direction, o);
    },
  };
}

function createFlareHost<C extends JSXElementConstructor<never>>(
  component: C,
  source: PressSource,
): FlareComponent<C> {
  // Read once, here: the platform never changes, and a render may not pick between hooks.
  const web = Platform.OS === 'web';
  const Host = (web
    ? component
    : createAnimatedComponent(
        component as unknown as FunctionComponent<HostProps>,
      )) as unknown as ComponentType<HostProps>;
  const useLiveDriver: (
    hiddenUntilPlay: boolean,
    resetKey: string | null,
    hiddenAbove: boolean,
    overlaid: boolean,
  ) => HostLive = web ? useNoLiveDriver : useNativeLiveDriver;
  // A `Text` lays its children out as text and an `Image` takes none: neither can hold an overlay.
  const overlaid = (component as unknown) !== Text && (component as unknown) !== Image;
  const Shadow = (web ? View : Animated.View) as unknown as ShadowView;

  // biome-ignore lint/correctness/noComponentHookFactories: the factory runs once per component, at module scope
  function FlareHost(props: HostProps & FlareElementOptions): ReactNode {
    const {
      enter,
      exit,
      press,
      exitOn,
      holdSpace,
      progress,
      reduceMotion,
      onEntered,
      onExited,
      onFx,
      ref,
      style,
      pointerEvents,
      onLayout,
      onTouchStart,
      onTouchEnd,
      onTouchCancel,
      onPressIn,
      onPressOut,
      onPress,
      ...rest
    } = props;

    const [isPresent] = usePresence();
    const { capture } = useFlareContext();
    const underPresence = useContext(PresenceContext) !== null;
    const recycleKey = useContext(RecycleKeyContext);
    // `useFlareElement` starts the enter under this condition, from a layout effect, so the host
    // is hidden until it plays instead of showing its rest pose for the first frame. On the web
    // that effect starts the animation before the first paint, so there is nothing to hide.
    // Under an FX host the view around the capture root shows the hide, not the host's style.
    // A pressable calls `style` only when the prop itself is a function, and the animated host
    // gets an array. So on native the function is called here, with a pressed state kept only
    // for it: a press on an element with any other style renders nothing. react-native-web's
    // pressable still gets a function, and calls it with its own state, which also has `hovered`
    // and `focused`.
    const [pressed, setPressed] = useState(false);
    const styleFn = isStyleFn(style) ? style : null;
    const tracksPress = !web && styleFn !== null;
    const own = tracksPress ? styleFn(pressed ? PRESSED : NOT_PRESSED) : style;
    const resting = tracksPress && pressed ? styleFn(NOT_PRESSED) : own;
    // A style function is read as not pressed, so a press cannot change how the host darkens.
    const clipsBorder = useMemo(() => !web && clipsInsideBorder(resting), [resting]);
    // A host that gets the overlay of a live emerge is darkened by it, and so takes no `filter`;
    // `withOverlayChild` gives none to a host whose children are a function. A host that clips
    // the overlay to the inside of its border darkens through `filter`, which reaches the border.
    const overlayDarkens = overlaid && typeof rest.children !== 'function' && !clipsBorder;
    const {
      driver,
      style: animated,
      shadowStyle,
      concealed,
    } = useLiveDriver(
      enter !== undefined && isPresent,
      recycleKey,
      capture !== null,
      overlayDarkens,
    );
    const host = useRef<unknown>(null);
    const captureRoot = useRef<ComponentRef<typeof View>>(null);
    const pressPoint = useRef<Vec2Out | null>(null);
    // react-native-web: a pointer went down on the host and has not been released.
    const pointerHeld = useRef(false);
    // react-native-web: a touch that no pointer came before started a press, not yet released.
    const touchHeld = useRef(false);
    const [origin, setOrigin] = useState<string | null>(null);
    const [shadow, setShadow] = useState<LiveShadow | null>(null);
    const webLive = useRef<WebLiveDriver | null>(null);
    const layout = useRef<Size | null>(null);
    const reducedAtLaunch = useReducedMotion();
    const created = useRef<ElementPlatform | null>(null);
    created.current ??= {
      driver: null,
      target: null,
      size: () => layout.current ?? measuredSize(host.current),
      reducedAtLaunch: !web && reducedAtLaunch,
    };
    const platform = created.current;
    const drivenKey = useRef(recycleKey);

    // Declared before `useFlareElement`, so its mount effect already finds the driver. This is
    // the seam where a platform swaps its own in: on native every host is driven by the
    // Reanimated driver its component owns. On react-native-web there is none to own, and the
    // host, a DOM node, gets a Web Animations driver of its own.
    useLayoutEffect(() => {
      // A recycled cell was given another row. The native driver has put itself back and the web
      // one is made anew below; what the last row's plays and presses left here goes too.
      const recycled = drivenKey.current !== recycleKey;
      drivenKey.current = recycleKey;
      if (recycled) {
        pressPoint.current = null;
        setOrigin(null);
        setShadow(null);
      }
      const own =
        driver === null && isAnimatable(host.current) ? createWebLiveDriver(host.current) : null;
      // A snapshot exit of the last row may have left the node hidden.
      if (recycled) own?.hideSync();
      const made = driver ?? own;
      platform.driver =
        made === null ? null : withShadow(withOrigin(made, pressPoint, setOrigin), setShadow);
      if (own === null) return;
      webLive.current = own;
      // A driver made here holds animations on the node. Left behind, as by the first of
      // StrictMode's two effect passes, their transforms would add to the next driver's.
      return () => {
        webLive.current = null;
        own.dispose();
      };
    }, [platform, driver, recycleKey]);

    // After the effect above, whose driver hides the element, and before `useFlareElement`, whose
    // mount effect may already play a snapshot preset. Without a host the target stays `null`.
    // biome-ignore lint/correctness/useExhaustiveDependencies: the effect above makes the web driver anew for each `recycleKey`, and the target hides through the driver it read
    useLayoutEffect(() => {
      const made = platform.driver;
      if (capture === null || made === null) return;
      platform.target = {
        measure: () => measuredRect(host.current, web),
        // On native the capture is of the padded view around the host. On the web it is of the
        // host itself, which the rasterizer pads.
        capture: (maxPx) => capture(web ? host : captureRoot, maxPx),
        hidden: made.hidden,
        hideSync: () => made.hideSync(),
      };
      return () => {
        platform.target = null;
      };
    }, [platform, capture, recycleKey]);

    const handle = useFlareElement(
      {
        enter,
        exit,
        press,
        exitOn,
        holdSpace,
        progress,
        reduceMotion,
        onEntered,
        onExited,
        onFx,
      },
      platform,
    );
    const { play, prepare, swap } = handle;
    const exiting = handle.phase === 'exiting';
    // A held placeholder is still hidden when its key has come back, so it stays inert.
    const inert = exiting || handle.holdSpace;

    // An exit that starts while the owner still renders the element was started by its own press.
    const exitingByPress = exiting && isPresent;
    useLayoutEffect(() => {
      if (exitingByPress) moveAccessibilityFocus(parentTagOf(host.current));
    }, [exitingByPress]);

    useLayoutEffect(() => {
      const node = host.current;
      if (typeof node !== 'object' || node === null) return;
      return bindFlareFx(node, { play, prepare, swap });
    }, [play, prepare, swap]);

    const attach = useCallback(
      (node: unknown) => {
        host.current = node;
        if (typeof ref === 'function') {
          const cleanup = ref(node);
          if (typeof cleanup !== 'function') return;
          return () => {
            host.current = null;
            cleanup();
          };
        }
        if (ref != null) ref.current = node;
      },
      [ref],
    );

    // react-native-web: the overlay mounts in the render a play asks for, after the driver has
    // started that play, and the driver draws on it. On native its animated style does.
    const attachShadow = useCallback((node: unknown) => {
      webLive.current?.setShadow(isAnimatable(node) ? node : null);
    }, []);

    // The `onPressOut` of a press that started an exit may come late or not at all.
    if (pressed && (exiting || !tracksPress)) setPressed(false);

    // Under an FX host the styles through which the parent sizes or places the element go to the
    // view around the capture root, which then stands where the element would, and the root and
    // the element fill it. Of an element that is not placed but has a key that sets its width or
    // where it stands, that view takes those keys, and the root and the element only shrink: the
    // element then has no margin and no inset inside the root, which a snapshot effect would be
    // drawn shifted by. A list's cell sets the size of a row, so nothing of a row is moved. A style
    // function is read as not pressed, so a press cannot change which view holds the keys.
    const moves = driver !== null && capture !== null && recycleKey === null;
    const moved = useMemo(() => (moves ? movedStyleOf(own, resting) : null), [moves, own, resting]);

    if (handle.phase === 'released') return null;

    const pressAt = (point: Vec2Out | null): void => {
      pressPoint.current = point;
      if (tracksPress) setPressed(true);
      handle.onPressIn(point);
    };
    const pressIn: TouchHandler = (event) => {
      const { locationX, locationY } = event.nativeEvent;
      // React Native measures `locationX` and `locationY` from the view the touch landed on,
      // which may be a child of the host. react-native-web measures them from the pressable.
      pressAt(
        web
          ? pointOf(locationX, locationY)
          : pointFrom(event.target, host.current, locationX, locationY),
      );
      (source === 'touch' ? onTouchStart : onPressIn)?.(event);
    };
    const pressOut =
      (own: TouchHandler | undefined): TouchHandler =>
      (event) => {
        if (tracksPress) setPressed(false);
        handle.onPressOut();
        own?.(event);
      };
    const pointerOut =
      (own: PointerHandler | undefined): PointerHandler =>
      (event) => {
        // A pointer that only passes over the host leaves it too, with nothing to release.
        if (pointerHeld.current) {
          pointerHeld.current = false;
          handle.onPressOut();
        }
        own?.(event);
      };
    const touchOut =
      (own: TouchHandler | undefined): TouchHandler =>
      (event) => {
        if (touchHeld.current) {
          touchHeld.current = false;
          handle.onPressOut();
        }
        own?.(event);
      };
    let handlers: HostProps;
    if (source === 'press') {
      handlers = {
        onTouchStart,
        onTouchEnd,
        onTouchCancel,
        onPressIn: pressIn,
        onPressOut: pressOut(onPressOut),
      };
    } else if (web) {
      // A mouse sends no touches, so the press is read from the pointer. A browser sends a
      // finger's `pointerdown` before its `touchstart`: a touch starts a press only on a host
      // that heard no pointer, which is a `C` that passes on the touch handlers alone.
      // react-native-web passes a touch on as the DOM event, which has no `locationX`.
      handlers = {
        onTouchStart(event) {
          if (!pointerHeld.current) {
            touchHeld.current = true;
            const first: unknown = event.nativeEvent.changedTouches?.[0];
            pressAt(
              isClientPoint(first) ? pointIn(host.current, first.clientX, first.clientY) : null,
            );
          }
          onTouchStart?.(event);
        },
        onTouchEnd: touchOut(onTouchEnd),
        onTouchCancel: touchOut(onTouchCancel),
        onPressIn,
        onPressOut,
        onPointerDown(event) {
          pointerHeld.current = true;
          pressAt(pointIn(host.current, event.nativeEvent.clientX, event.nativeEvent.clientY));
          rest.onPointerDown?.(event);
        },
        onPointerUp: pointerOut(rest.onPointerUp),
        onPointerCancel: pointerOut(rest.onPointerCancel),
        onPointerLeave: pointerOut(rest.onPointerLeave),
      };
    } else {
      handlers = {
        onTouchStart: pressIn,
        onTouchEnd: pressOut(onTouchEnd),
        onTouchCancel: pressOut(onTouchCancel),
        onPressIn,
        onPressOut,
      };
    }
    // A host that is not pressable gets no `onPress` it did not ask for: on a Text it would make
    // the text take touches.
    if (onPress !== undefined || exitOn === 'press') {
      handlers.onPress = (event) => {
        onPress?.(event);
        handle.onPress();
      };
    }

    // The origin follows the caller's style and so overrides its `transformOrigin`.
    let placed: unknown = own;
    if (moved !== null) {
      placed = [moved.inner, moved.flow === 'shrinks' ? SHRINKS_IN_PARENT : FILLS_PARENT];
    }
    if (origin !== null) {
      const turned = { transformOrigin: origin };
      placed =
        web && styleFn !== null
          ? (state: PressState) => [styleFn(state), turned]
          : [placed, turned];
    }
    // On native the row of a recycling list is rendered inside one more view, which can hide it
    // with the commit that gives the cell the row. What stands right inside that view fills it.
    const recycles = driver !== null && recycleKey !== null;
    const laidOut = recycles && capture === null ? [FILLS_PARENT, placed] : placed;

    const bare = (
      <Host
        {...rest}
        {...handlers}
        {...exitA11yProps(inert)}
        ref={attach}
        style={animated === undefined ? laidOut : [laidOut, animated]}
        pointerEvents={inert ? 'none' : pointerEvents}
        onLayout={(event) => {
          layout.current ??= { w: 0, h: 0 };
          layout.current.w = event.nativeEvent.layout.width;
          layout.current.h = event.nativeEvent.layout.height;
          onLayout?.(event);
        }}
      />
    );
    const element =
      shadow === null || !overlaid
        ? bare
        : withOverlayChild(
            bare,
            rest.children,
            web ? (
              <Shadow key="flare-shadow" ref={attachShadow} style={SHADOW_FILL} />
            ) : (
              <Shadow
                key="flare-shadow"
                style={
                  overlayDarkens
                    ? [SHADOW_FILL, overlayFrameOf(own), shadowStyle]
                    : [
                        SHADOW_FILL,
                        overlayFrameOf(own),
                        { backgroundColor: shadow.color },
                        shadowStyle,
                      ]
                }
              />
            ),
          );
    // Only under an FX host, so an app without one keeps the layout it has. The root grows only
    // where the view around it is sized from outside: a growing root makes a view of no set
    // height as high as its parent allows, which takes an element its parent centres along a
    // column to the start.
    const rooted =
      driver === null || capture === null ? (
        element
      ) : (
        <FxHiddenCaptureRoot
          ref={captureRoot}
          hidden={driver.hidden}
          placement={moved?.outer}
          fills={recycles}
          flow={moved?.flow}
        >
          {element}
        </FxHiddenCaptureRoot>
      );
    // Mounted for as long as the cell is, so hiding a row and showing it moves no view.
    const hideable = recycles ? (
      <View collapsable={false} pointerEvents="box-none" style={concealed ? CONCEALS : undefined}>
        {rooted}
      </View>
    ) : (
      rooted
    );
    // The row's content is not started over with the row, so no element in it sees the key.
    const keyed =
      recycleKey === null ? (
        hideable
      ) : (
        <RecycleKeyContext.Provider value={null}>{hideable}</RecycleKeyContext.Provider>
      );
    if (!underPresence) return keyed;
    // Only this element exits with the row or child it is in: what it holds unmounts with it.
    return <PresenceContext.Provider value={null}>{keyed}</PresenceContext.Provider>;
  }

  return FlareHost as unknown as FlareComponent<C>;
}

/**
 * Wrap a component so it takes the Flare element options: `enter`, `exit`, `press`, `exitOn` and
 * the rest of `FlareElementOptions`. Call it once, at module scope, never during a render.
 *
 * `C` must pass its `ref` and the host props it is given (`style`, `pointerEvents`, `onLayout`,
 * the touch handlers and the accessibility props) on to one host view. The animated style comes
 * last in `style` and owns `opacity` and `transform`. On react-native-web a `C` that also passes
 * on the pointer handlers is pressed by a mouse too.
 *
 * A `style` that is a function, as a pressable takes, is supported. On native the wrapper calls
 * it, with `{ pressed }`: `true` from the press-in the press point is read from until the
 * press-out, a cancelled press included, and `false` once the element exits. `C` then gets what
 * the function gave, in an array, and the overlay of a live `emerge` reads it too. On
 * react-native-web `C` is still given a function and calls it with its own state.
 *
 * A preset with an origin, a `flip`, turns about it: from the moment it plays until a preset
 * without one does, `style` also sets `transformOrigin`, over the caller's own. An origin of
 * `'press'` is the last press point on the element, or the centre before any press.
 *
 * While a live `emerge` is the last preset played, `C` is given one more child after its own: a
 * view that covers it, border included, has the corner radii of `style` and takes no touches. It
 * both darkens `C` and draws the shadow, as one layer whose colour and opacity follow the preset,
 * so the animated style sets no `filter` and the caller's own stays. What of a child of `C`
 * overhangs `C` is not under the overlay, and is not darkened. The shadow has no angled edge on
 * native. `C` must render its `children`, or it neither darkens nor shows a shadow.
 *
 * A `C` that clips its children to the inside of a border would stay bright along that border
 * under the overlay, so it darkens through the animated style instead and its overlay draws the
 * shadow alone: a view in the shadow colour whose opacity is the shadow's. That is a `C` whose
 * `style`, flattened, has an `overflow` other than `'visible'` and a border wider than 0 on any
 * side: `borderTopWidth`, `borderRightWidth`, `borderBottomWidth` or `borderLeftWidth`, each
 * `borderWidth` where it is not set, or `borderStartWidth` or `borderEndWidth`. A pressable's
 * `style` function is read as it is when not pressed. From its first live `emerge` on, the
 * animated style of such a `C` sets `filter`, to a brightness, over the caller's own: 1 when no
 * emerge darkens the element. A `style` that starts or stops clipping so while `C` is mounted may
 * leave the `filter` or the overlay colour it had.
 *
 * A `filter` darkens a view with its children, so on such a `C` it darkens the shadow as well,
 * where the overlay of any other `C` has the shadow over the darkened colour. With the default
 * black shadow the two look the same: on a Pixel 7 with React Native 0.88.1 the inside of the two
 * had the same colour to within 2 of 255, and the border darkened with the rest. A shadow colour
 * other than black starts black on such a `C`: there a shadow of `#1565ff` and opacity 1 started
 * at (0, 0, 0), and at (18, 85, 218) on another `C`. The two were the same again at the end.
 *
 * A `Text`, an `Image`, and a host whose `children` are a function get no overlay: they show no
 * shadow, and darken through the same `filter`. React Native treats a view with that key as
 * filtered for as long as it has it: on React Native 0.88.1 a child that overhangs such a view
 * was cut off from the first emerge on. A host that hides its overflow has no such child, and of
 * these three only the last can have one; give it children that are not a function to avoid that.
 *
 * On react-native-web `C` is used as it is, with no Reanimated around it, and its `ref` must
 * reach a DOM node. The element is animated through the Web Animations API instead: the
 * transform adds to the node's own, and the opacity replaces it while a preset's animations are
 * on the node; an effect that ends with the node at rest, as an enter does, leaves none on it. The
 * shadow overlay of a live emerge is a plain `View` there, drawn by the same driver as a gradient
 * at the preset's angle. `C` darkens through a CSS `filter` there, which darkens an element with
 * its children, so a shadow colour other than black starts black on every `C`, with or without a
 * border and `overflow: 'hidden'`. In Chromium, Firefox and WebKit a shadow of `#1565ff` and
 * opacity 1 on a box of `#f4a52a` started at (0, 0, 0). The shadow colour shows only as the box
 * brightens: in Chromium, 2 s into an emerge of 3 s, the far corner of a box without a border was
 * (22, 56, 123), and (12, 8, 2) with a black shadow, while the middle was (128, 86, 22) with
 * either. The two were the same at the end, (244, 165, 42).
 *
 * Under a `FlareFxHost` on native, `C` is rendered inside two more views. The inner one is what a
 * snapshot effect captures: it is `collapsable={false}`, lets touches through, and is larger than
 * `C` by the capture padding on every side, with a negative margin of the same size. The outer one
 * lets touches through. It hides `C` until its enter plays and while a snapshot effect draws in
 * its place, through an opacity of 0, so the animated style's `opacity` is then the preset's
 * alone. Without a host, and on react-native-web, nothing is rendered around `C`, no style is
 * moved and the animated style hides it.
 *
 * When the parent sizes or places `C`, the outer view takes the styles that do it, and the inner
 * view and `C` fill the outer one. That is when `style`, flattened, has a `flex` or `flexGrow`
 * above 0, `position: 'absolute'`, or a percent `width` or `height`; a pressable's `style`
 * function is read as it is when not pressed. The outer view is then given, from the flattened
 * style: `flex`, `flexGrow`, `flexShrink`, `flexBasis`, `alignSelf`, `position`, the insets
 * (`top`, `right`, `bottom`, `left`, `start`, `end` and the `inset*` keys), `width`, `height`,
 * the minimum and maximum sizes, the margins, `aspectRatio`, `zIndex` and `display`. `C` gets the
 * rest of `style`, then `flexGrow: 1, flexShrink: 1`, and the inner view grows and shrinks too.
 * Where that `style` has a percent `width` and no `height`, or a `height` of `'auto'`, the outer
 * and the inner view also get `flexDirection: 'row'`, so the inner view and `C` grow along the
 * width and the outer view is as high as its content. This was measured on Android through
 * the wrapper: of 100 layouts of `FlareView` and `FlareText` under a `FlareFxHost`, 94 were as
 * with a plain `View` and `Text`. The insets `top`, `right`, `bottom` and `left`, the minimum and
 * maximum sizes and `aspectRatio` were among the styles; the logical insets and margins,
 * `inset*`, `zIndex` and `display` were not.
 *
 * A `C` the parent does not size or place that way, but whose `style` sets its width or where it
 * stands, gives the outer view those keys. That is when `style`, flattened and read the same way,
 * has any of these keys with a value other than `undefined`: `alignSelf`, `flexShrink`,
 * `flexBasis`, a margin, `width`, `minWidth`, `maxWidth`, `position`, an inset (`top`, `right`,
 * `bottom`, `left`, `start`, `end` and the `inset*` keys), `zIndex` or `display`. The outer view
 * is then given every one of them that `style` has. `C` gets the rest of `style`, its height
 * among it, then `flexShrink: 1`; the inner view shrinks too, and neither grows. So `C` has no
 * margin and no inset of its own inside the inner view. A snapshot effect is drawn as if `C` stood
 * at the capture padding from the left and the top of the inner view, and a margin or an inset
 * that `C` kept would shift what is drawn by its size. A `zIndex` on the outer view orders `C`
 * among its siblings, which one on `C` inside that view would not.
 *
 * Any other `C` keeps its whole `style`, and the outer view has no layout style: it is as large as
 * `C`, and a parent that centres its children centres `C`. React Native keeps Yoga's legacy
 * `StretchFlexBasis` behaviour, under which an inner view that grows makes an outer one of no set
 * height as high as its parent allows, so `C` would stand at the start of a column that centres
 * it. Two cases in a row are therefore not laid out as on a plain `View`. A `C` with no height of
 * its own that the parent does not size or place is as high as its content, where a `View` is
 * stretched to the height of the row, with `alignSelf: 'stretch'` too. And a `C` with a `flex` or
 * `flexGrow` above 0 and no height of its own is stretched to the height of the row also when the
 * row centres its children and has a set height, where a `View` is as high as its content and
 * centred. One case in a column is not laid out as on a plain `View` either: a `C` with a
 * `flexShrink` above 0 and a `flexBasis` is as high as its content. Two of
 * `flexShrink: 1, flexBasis: 200` in a column 300 high are 150 high each as `View`s; through the
 * wrapper the second was 40 high. In the row of a recycling list nothing is moved: the outer and
 * the inner view fill the view the list renders the row in.
 *
 * On native the press is read from `onTouchStart`, `onTouchEnd` and `onTouchCancel`. Its point is
 * the touch's `locationX` and `locationY`, which React Native measures from the view the touch
 * landed on: the event's `target`, which may be a child of `C`. For a touch on a child the point
 * is moved by where `getBoundingClientRect()` puts that child inside the `ref` of `C`, so it is in
 * the pixels of the element's own box, as it is for a touch on `C` itself. The two boxes are the
 * views as they are drawn, so for a touch on a child the point is off by as much as a preset has
 * scaled the element when it is touched. When either box cannot be read (a `ref` or a `target`
 * with no `getBoundingClientRect()`, or with a box of no size), the point is `locationX` and
 * `locationY` as they are.
 *
 * On react-native-web the press is read from `onPointerDown`, `onPointerUp`, `onPointerCancel`
 * and `onPointerLeave`, which a mouse sends too. A touch that no pointer event came before, as on
 * a `C` that passes on the touch handlers alone, is read from `onTouchStart`, `onTouchEnd` and
 * `onTouchCancel`. The point is the `clientX` and `clientY` of the pointer or of the touch, less
 * where `getBoundingClientRect()` puts the node. A press whose point cannot be read, on either
 * platform, has none, and an origin of `'press'` is then the centre.
 *
 * On native a `brightness` shows only in a play that has a live `emerge` in it: the `brightness`
 * of a `press`, and of a custom live preset played without one, darkens nothing there. On
 * react-native-web both do.
 *
 * `exitOn: 'press'` needs a `C` that calls `onPress`. While the element exits it takes no touches
 * and is hidden from the accessibility tree; once a press exit has ended it renders nothing.
 */
export function createFlareComponent<C extends JSXElementConstructor<never>>(
  component: C,
): FlareComponent<C> {
  return createFlareHost(component, 'touch');
}

/**
 * `createFlareComponent` for a pressable: the press is read from `onPressIn` and `onPressOut`
 * instead, on react-native-web too. There the point is the `locationX` and `locationY` of the
 * press-in, which react-native-web measures from the pressable.
 */
export function createFlarePressable<C extends JSXElementConstructor<never>>(
  component: C,
): FlareComponent<C> {
  return createFlareHost(component, 'press');
}
