import {
  type ComponentType,
  type CSSProperties,
  type FunctionComponent,
  type JSX,
  type JSXElementConstructor,
  type MouseEventHandler,
  type PointerEvent,
  type PointerEventHandler,
  type ReactNode,
  type Ref,
  type RefAttributes,
  useCallback,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import type { Vec2Out } from '../core/conventions';
import { type LiveShadow, transformOriginOf } from '../core/live';
import type { RectLike } from '../core/placement';
import type { LiveDriver } from '../runtime/contracts';
import {
  type ElementPlatform,
  type FlareElementOptions,
  useFlareElement,
} from '../runtime/element';
import { withOverlayChild, withShadow } from '../runtime/live-shadow';
import { PresenceContext } from '../runtime/presence';
import { useFlareContext } from '../runtime/provider-context';
import { createWebLiveDriver, type WebLiveDriver } from '../web/live-driver';
import { exitA11yProps, moveFocusOff } from '../web/reduced-motion';
import { bindFlareFx } from './use-flare-fx';

/** What `createFlareComponent` wraps: a tag name, or a component. */
export type FlareHost = keyof JSX.IntrinsicElements | JSXElementConstructor<never>;

/**
 * The props of `T`: those of the element a tag names, or those of a component, with the `ref` a
 * class component takes but does not list among them.
 */
export type FlareHostProps<T> = T extends keyof JSX.IntrinsicElements
  ? JSX.IntrinsicElements[T]
  : T extends new (
        props: infer P,
        ...rest: never[]
      ) => infer Instance
    ? P & RefAttributes<Instance>
    : T extends (props: infer P) => unknown
      ? P
      : never;

/** `T` with the Flare element options added. It takes the same `ref` as `T`. */
export type FlareComponent<T extends FlareHost> = FunctionComponent<
  FlareHostProps<T> & FlareElementOptions
>;

/** The host props the wrapper reads, sets or wraps. Everything else passes through untouched. */
interface HostProps {
  ref?: Ref<unknown>;
  style?: CSSProperties;
  children?: unknown;
  dangerouslySetInnerHTML?: unknown;
  onPointerDown?: PointerEventHandler;
  onPointerUp?: PointerEventHandler;
  onPointerCancel?: PointerEventHandler;
  onPointerLeave?: PointerEventHandler;
  onClick?: MouseEventHandler;
}

// Also true of an element from another document, which `instanceof` would turn away.
const isElement = (host: unknown): host is HTMLElement =>
  typeof host === 'object' &&
  host !== null &&
  'animate' in host &&
  typeof host.animate === 'function';

// The tags that take no children, and so no shadow overlay either.
const VOID_TAGS: ReadonlySet<unknown> = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);

// The shadow overlay of a live emerge. The driver sets its background and its opacity.
const SHADOW_STYLE: CSSProperties = {
  position: 'absolute',
  top: 0,
  right: 0,
  bottom: 0,
  left: 0,
  pointerEvents: 'none',
  borderRadius: 'inherit',
};

/** The laid-out size of `host`, or `null` when it is not an element. */
function measuredSize(host: unknown): { w: number; h: number } | null {
  if (!isElement(host)) return null;
  const rect = host.getBoundingClientRect();
  return { w: rect.width, h: rect.height };
}

/** The box of `host` in window coordinates, or `null` when it is not an element. */
function measuredRect(host: unknown): RectLike | null {
  if (!isElement(host)) return null;
  const rect = host.getBoundingClientRect();
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

/**
 * `driver`, telling `apply` the transform origin of each preset before it plays: a
 * `transform-origin` value, or `null` for a preset that sets none. `press` holds the last press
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

/**
 * Wrap a tag or a component so it takes the Flare element options: `enter`, `exit`, `press`,
 * `exitOn` and the rest of `FlareElementOptions`. Call it once, at module scope, never during a
 * render.
 *
 * A component must pass its `ref` and the host props it is given (`style`, `aria-hidden`, the
 * pointer handlers and `onClick`) on to one DOM element. That element is animated through the Web
 * Animations API: the transform adds to its own, and the opacity replaces its own while a preset's
 * animations are on the element. An effect that ends with the element at rest, as an enter does,
 * leaves none on it.
 *
 * A preset with an origin, a `flip`, turns about it: from the moment it plays until a preset
 * without one does, `style` also sets `transformOrigin`, over the caller's own, so the element's
 * own transform turns about it too. An origin of `'press'` is the last press point on the
 * element, or the centre before any press.
 *
 * While a live `emerge` is the last preset played, the element has one more child after its own:
 * an `aria-hidden` `<div>` that fills it, takes no pointer events and draws the shadow. An element
 * whose `position` is `static` is `position: relative` for as long. A tag that takes no children,
 * such as `img`, a `textarea`, and an element given `dangerouslySetInnerHTML` get no overlay, and
 * only darken and move. A component must render its `children` for the overlay to show.
 *
 * The press point is where `onPointerDown` landed, measured from the top left of the element's
 * `getBoundingClientRect()`. A click completes a press, so `exitOn: 'press'` exits on a click.
 * While the element exits it has `pointer-events: none` and `aria-hidden`, and keyboard focus
 * inside it moves to the next sibling that can take it; once a press exit has ended it renders
 * nothing.
 */
export function createFlareComponent<T extends FlareHost>(host: T): FlareComponent<T> {
  const Host = host as unknown as ComponentType<HostProps>;
  // The children of a `textarea` are its value, so it holds no overlay either.
  const overlaid = !VOID_TAGS.has(host) && host !== 'textarea';

  // biome-ignore lint/correctness/noComponentHookFactories: the factory runs once per component, at module scope
  function FlareHostComponent(props: HostProps & FlareElementOptions): ReactNode {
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
      onPointerDown,
      onPointerUp,
      onPointerCancel,
      onPointerLeave,
      onClick,
      ...rest
    } = props;

    const { capture } = useFlareContext();
    const underPresence = useContext(PresenceContext) !== null;
    const node = useRef<unknown>(null);
    const pressed = useRef(false);
    const pressPoint = useRef<Vec2Out | null>(null);
    const [origin, setOrigin] = useState<string | null>(null);
    const [shadow, setShadow] = useState<LiveShadow | null>(null);
    const live = useRef<WebLiveDriver | null>(null);
    const created = useRef<ElementPlatform | null>(null);
    created.current ??= {
      driver: null,
      target: null,
      size: () => measuredSize(node.current),
    };
    const platform = created.current;

    // Declared before `useFlareElement`, so its mount effect already finds the driver.
    useLayoutEffect(() => {
      if (!isElement(node.current)) return;
      const driver = createWebLiveDriver(node.current);
      live.current = driver;
      platform.driver = withShadow(withOrigin(driver, pressPoint, setOrigin), setShadow);
      // The driver holds animations on the element. Left behind, as by the first of StrictMode's
      // two effect passes, their transforms would add to the next driver's.
      return () => {
        platform.driver = null;
        live.current = null;
        driver.dispose();
      };
    }, [platform]);

    // After the effect above, whose driver hides the element, and before `useFlareElement`, whose
    // mount effect may already play a snapshot preset. Without a host the target stays `null`.
    useLayoutEffect(() => {
      const driver = platform.driver;
      if (capture === null || driver === null) return;
      platform.target = {
        measure: () => Promise.resolve(measuredRect(node.current)),
        capture: (maxPx) => capture(node, maxPx),
        hidden: driver.hidden,
        hideSync: () => driver.hideSync(),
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

    // On the render that starts the exit, so focus has left before anything hides the element.
    useLayoutEffect(() => {
      if (exiting && isElement(node.current)) moveFocusOff(node.current);
    }, [exiting]);

    useLayoutEffect(() => {
      const bound = node.current;
      if (typeof bound !== 'object' || bound === null) return;
      return bindFlareFx(bound, { play, prepare, swap });
    }, [play, prepare, swap]);

    const attach = useCallback(
      (next: unknown) => {
        node.current = next;
        if (typeof ref === 'function') {
          const cleanup = ref(next);
          if (typeof cleanup !== 'function') return;
          return () => {
            node.current = null;
            cleanup();
          };
        }
        if (ref != null) ref.current = next;
      },
      [ref],
    );

    // The overlay mounts in the render a play asks for, after the driver has started that play.
    const attachShadow = useCallback((next: HTMLElement | null) => {
      live.current?.setShadow(next);
    }, []);

    if (handle.phase === 'released') return null;

    const pressOut =
      (own: PointerEventHandler | undefined): PointerEventHandler =>
      (event) => {
        // A pointer that only passes over the element leaves it too, with nothing to release.
        if (pressed.current) {
          pressed.current = false;
          handle.onPressOut();
        }
        own?.(event);
      };
    const handlers: HostProps = {
      onPointerDown(event: PointerEvent) {
        const rect = event.currentTarget.getBoundingClientRect();
        const point = { x: event.clientX - rect.left, y: event.clientY - rect.top };
        pressed.current = true;
        pressPoint.current = point;
        handle.onPressIn(point);
        onPointerDown?.(event);
      },
      onPointerUp: pressOut(onPointerUp),
      onPointerCancel: pressOut(onPointerCancel),
      onPointerLeave: pressOut(onPointerLeave),
      onClick,
    };
    if (exitOn === 'press') {
      handlers.onClick = (event) => {
        onClick?.(event);
        handle.onPress();
      };
    }

    let hostStyle = style;
    if (origin !== null) hostStyle = { ...hostStyle, transformOrigin: origin };
    if (exiting) hostStyle = { ...hostStyle, pointerEvents: 'none' };

    const bare = (
      <Host {...rest} {...handlers} {...exitA11yProps(exiting)} ref={attach} style={hostStyle} />
    );
    const element =
      // React takes `dangerouslySetInnerHTML` or children, and throws when given both.
      shadow === null || !overlaid || rest.dangerouslySetInnerHTML != null
        ? bare
        : withOverlayChild(
            bare,
            rest.children,
            <div
              key="flare-shadow"
              ref={attachShadow}
              data-flare-shadow=""
              aria-hidden
              style={SHADOW_STYLE}
            />,
          );
    if (!underPresence) return element;
    // Only this element exits with the row or child it is in: what it holds unmounts with it.
    return <PresenceContext.Provider value={null}>{element}</PresenceContext.Provider>;
  }

  return FlareHostComponent as unknown as FlareComponent<T>;
}
