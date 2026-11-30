import {
  type ComponentType,
  type FunctionComponent,
  type JSXElementConstructor,
  type ReactNode,
  type Ref,
  type RefAttributes,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import {
  findNodeHandle,
  type GestureResponderEvent,
  type LayoutChangeEvent,
  Platform,
  type View,
} from 'react-native';
import { createAnimatedComponent } from 'react-native-reanimated';
import type { Vec2Out } from '../core/conventions';
import { transformOriginOf } from '../core/live';
import type { RectLike } from '../core/placement';
import { exitA11yProps, moveAccessibilityFocus } from '../native/a11y';
import { FxCaptureRoot } from '../native/capture-root';
import { useNativeLiveDriver } from '../native/live-driver';
import type { LiveDriver } from '../runtime/contracts';
import {
  type ElementPlatform,
  type FlareElementOptions,
  useFlareElement,
} from '../runtime/element';
import { usePresence } from '../runtime/presence';
import { useFlareContext } from '../runtime/provider-context';
import { createWebLiveDriver } from '../web/live-driver';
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

/** The host props the wrapper reads, sets or wraps. Everything else passes through untouched. */
interface HostProps {
  ref?: Ref<unknown>;
  style?: unknown;
  pointerEvents?: 'box-none' | 'none' | 'box-only' | 'auto';
  onLayout?: (event: LayoutChangeEvent) => void;
  onTouchStart?: TouchHandler;
  onTouchEnd?: TouchHandler;
  onTouchCancel?: TouchHandler;
  onPressIn?: TouchHandler;
  onPressOut?: TouchHandler;
  onPress?: TouchHandler;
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
  return findNodeHandle(parent as Parameters<typeof findNodeHandle>[0]);
}

/** What a render gives its host: the driver its component owns, and the style that shows it. */
interface HostLive {
  driver: LiveDriver | null;
  style: unknown;
}

const NO_HOST_LIVE: HostLive = { driver: null, style: undefined };

/**
 * react-native-web: the driver is made from the mounted node instead, so a render owns none and
 * Reanimated is never asked for a style.
 */
const useNoLiveDriver = (_hiddenUntilPlay: boolean): HostLive => NO_HOST_LIVE;

const isAnimatable = (host: unknown): host is HTMLElement =>
  typeof host === 'object' &&
  host !== null &&
  'animate' in host &&
  typeof host.animate === 'function';

/**
 * The live driver of a mounted host: the seam where a platform swaps its own in. On native every
 * host is driven by the Reanimated driver its component owns. On react-native-web there is none
 * to own, and the host, a DOM node, gets a Web Animations driver of its own.
 */
function driverFor(host: unknown, native: LiveDriver | null): LiveDriver | null {
  if (native !== null) return native;
  return isAnimatable(host) ? createWebLiveDriver(host) : null;
}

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
  const useLiveDriver: (hiddenUntilPlay: boolean) => HostLive = web
    ? useNoLiveDriver
    : useNativeLiveDriver;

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
    // `useFlareElement` starts the enter under this condition, from a layout effect, so the host
    // is hidden until it plays instead of showing its rest pose for the first frame. On the web
    // that effect starts the animation before the first paint, so there is nothing to hide.
    const { driver, style: animated } = useLiveDriver(enter !== undefined && isPresent);
    const { capture } = useFlareContext();
    const host = useRef<unknown>(null);
    const captureRoot = useRef<View>(null);
    const pressPoint = useRef<Vec2Out | null>(null);
    const [origin, setOrigin] = useState<string | null>(null);
    const layout = useRef<Size | null>(null);
    const created = useRef<ElementPlatform | null>(null);
    created.current ??= {
      driver: null,
      target: null,
      size: () => layout.current ?? measuredSize(host.current),
    };
    const platform = created.current;

    // Declared before `useFlareElement`, so its mount effect already finds the driver.
    useLayoutEffect(() => {
      const made = driverFor(host.current, driver);
      platform.driver = made === null ? null : withOrigin(made, pressPoint, setOrigin);
      if (made === null || made === driver) return;
      // A driver made here holds animations on the node. Left behind, as by the first of
      // StrictMode's two effect passes, their transforms would add to the next driver's.
      return () => made.dispose();
    }, [platform, driver]);

    // After the effect above, whose driver hides the element, and before `useFlareElement`, whose
    // mount effect may already play a snapshot preset. Without a host the target stays `null`.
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
    }, [platform, capture]);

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

    if (handle.phase === 'released') return null;

    const pressIn: TouchHandler = (event) => {
      const point = { x: event.nativeEvent.locationX, y: event.nativeEvent.locationY };
      pressPoint.current = point;
      handle.onPressIn(point);
      (source === 'touch' ? onTouchStart : onPressIn)?.(event);
    };
    const pressOut =
      (own: TouchHandler | undefined): TouchHandler =>
      (event) => {
        handle.onPressOut();
        own?.(event);
      };
    const handlers: HostProps =
      source === 'touch'
        ? {
            onTouchStart: pressIn,
            onTouchEnd: pressOut(onTouchEnd),
            onTouchCancel: pressOut(onTouchCancel),
            onPressIn,
            onPressOut,
          }
        : {
            onTouchStart,
            onTouchEnd,
            onTouchCancel,
            onPressIn: pressIn,
            onPressOut: pressOut(onPressOut),
          };
    // A host that is not pressable gets no `onPress` it did not ask for: on a Text it would make
    // the text take touches.
    if (onPress !== undefined || exitOn === 'press') {
      handlers.onPress = (event) => {
        onPress?.(event);
        handle.onPress();
      };
    }

    // The origin follows the caller's style and so overrides its `transformOrigin`.
    const placed = origin === null ? style : [style, { transformOrigin: origin }];

    const element = (
      <Host
        {...rest}
        {...handlers}
        {...exitA11yProps(exiting)}
        ref={attach}
        style={animated === undefined ? placed : [placed, animated]}
        pointerEvents={exiting ? 'none' : pointerEvents}
        onLayout={(event) => {
          layout.current ??= { w: 0, h: 0 };
          layout.current.w = event.nativeEvent.layout.width;
          layout.current.h = event.nativeEvent.layout.height;
          onLayout?.(event);
        }}
      />
    );
    // Only under an FX host, so an app without one keeps the layout it has.
    if (web || capture === null) return element;
    return <FxCaptureRoot ref={captureRoot}>{element}</FxCaptureRoot>;
  }

  return FlareHost as unknown as FlareComponent<C>;
}

/**
 * Wrap a component so it takes the Flare element options: `enter`, `exit`, `press`, `exitOn` and
 * the rest of `FlareElementOptions`. Call it once, at module scope, never during a render.
 *
 * `C` must pass its `ref` and the host props it is given (`style`, `pointerEvents`, `onLayout`,
 * the touch handlers and the accessibility props) on to one host view. The animated style comes
 * last in `style` and owns `opacity` and `transform`.
 *
 * A preset with an origin, a `flip`, turns about it: from the moment it plays until a preset
 * without one does, `style` also sets `transformOrigin`, over the caller's own. An origin of
 * `'press'` is the last press point on the element, or the centre before any press.
 *
 * On react-native-web `C` is used as it is, with no Reanimated around it, and its `ref` must
 * reach a DOM node. The element is animated through the Web Animations API instead: the
 * transform adds to the node's own, and the opacity replaces it once a preset has played.
 *
 * Under a `FlareFxHost` on native, `C` is rendered inside one more view, the one a snapshot
 * effect captures: it is `collapsable={false}`, lets touches through, and is larger than `C` by
 * the capture padding on every side, with a negative margin of the same size. A style that places
 * `C` against its parent, such as `flex` or `position: 'absolute'`, then places it against that
 * view. Without a host, and on react-native-web, nothing is rendered around `C`.
 *
 * The press point is read from `onTouchStart`. `exitOn: 'press'` needs a `C` that calls `onPress`.
 * While the element exits it takes no touches and is hidden from the accessibility tree; once a
 * press exit has ended it renders nothing.
 */
export function createFlareComponent<C extends JSXElementConstructor<never>>(
  component: C,
): FlareComponent<C> {
  return createFlareHost(component, 'touch');
}

/** `createFlareComponent` for a pressable: the press point is read from `onPressIn` instead. */
export function createFlarePressable<C extends JSXElementConstructor<never>>(
  component: C,
): FlareComponent<C> {
  return createFlareHost(component, 'press');
}
