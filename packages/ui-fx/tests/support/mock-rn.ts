import { mock } from 'bun:test';
import {
  createElement,
  Fragment,
  type ReactNode,
  type Ref,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

type Handler = (enabled: boolean) => void;

type HostProps = Record<string, unknown> & {
  ref?: Ref<unknown>;
  testID?: string;
  children?: unknown;
};

type MeasureCallback = (x: number, y: number, width: number, height: number) => void;

const hostProps = new WeakMap<object, HostProps>();
const tags = new WeakMap<object, number>();
let nextTag = 1;

/** What the tests drive and read. */
export const rn = {
  platform: { OS: 'android' },
  i18n: { isRTL: false },
  /** What `PixelRatio.get()` answers. */
  pixelRatio: 1,
  /** What `useWindowDimensions()` answers. */
  windowSize: { width: 360, height: 780, scale: 1, fontScale: 1 },
  handlers: new Map<string, Set<Handler>>(),
  /** The row indices a `FlatList` renders, both ends included. `null` renders every row. */
  listWindow: null as { first: number; last: number } | null,
  /** Every tag `AccessibilityInfo.setAccessibilityFocus` was called with. */
  focused: [] as number[],
  /** Runs inside every `setAccessibilityFocus` call. */
  onFocus: null as (() => void) | null,
  /** What `measureInWindow` answers on every host component. */
  windowRect: { x: 10, y: 20, width: 100, height: 40 },
  /** The node of every `measureInWindow` call. */
  measured: [] as Element[],
  /**
   * What `AccessibilityInfo.isReduceMotionEnabled()` answers: `false` at once, unless a test puts
   * another answer here, one it settles itself or one that rejects.
   */
  reduceMotionAnswer: (): Promise<boolean> => Promise.resolve(false),
  /** How many `reduceMotionChanged` listeners are registered. */
  reduceMotionListeners(): number {
    return rn.handlers.get('reduceMotionChanged')?.size ?? 0;
  },
  emit(name: string, enabled: boolean): void {
    for (const handler of rn.handlers.get(name) ?? []) handler(enabled);
  },
  /** The props the host component behind a DOM node was last rendered with. */
  props(node: Element | null): HostProps {
    const props = node === null ? undefined : hostProps.get(node);
    if (props === undefined) throw new Error('mock-rn: not a mounted host component');
    return props;
  },
  /** The native tag `findNodeHandle` gives a node. */
  tagOf(node: object): number {
    let tag = tags.get(node);
    if (tag === undefined) {
      tag = nextTag++;
      tags.set(node, tag);
    }
    return tag;
  },
  /** Forgets accessibility calls. Listeners stay: a module-scope source adds its own only once. */
  reset(): void {
    rn.focused = [];
    rn.onFocus = null;
    rn.windowRect = { x: 10, y: 20, width: 100, height: 40 };
    rn.measured = [];
    rn.platform.OS = 'android';
    rn.i18n.isRTL = false;
    rn.pixelRatio = 1;
    rn.windowSize = { width: 360, height: 780, scale: 1, fontScale: 1 };
    rn.listWindow = null;
  },
};

/**
 * The ref of the DOM node behind a host component. It changes identity only when the caller's
 * `ref` does, so React attaches and detaches the caller's ref when it would on a real host: not
 * on every render, and through the cleanup a callback ref returned, when it returned one.
 * `rn.props` answers the props of the last commit.
 */
function useHostRef(
  props: HostProps,
  ref: Ref<unknown> | undefined,
  measurable: boolean,
): (node: Element) => () => void {
  const mounted = useRef<Element | null>(null);
  // After the node of this commit is attached, and before any effect of the component under test.
  useLayoutEffect(() => {
    if (mounted.current !== null) hostProps.set(mounted.current, props);
  });
  // React 19 detaches through the cleanup this returns, so it never calls it with `null`.
  return useCallback(
    (node: Element) => {
      mounted.current = node;
      if (measurable) {
        Reflect.set(node, 'measureInWindow', (done: MeasureCallback) => {
          rn.measured.push(node);
          const { x, y, width, height } = rn.windowRect;
          done(x, y, width, height);
        });
      }
      const detach = (): void => {
        mounted.current = null;
      };
      if (typeof ref === 'function') {
        const cleanup = ref(node);
        return () => {
          detach();
          if (typeof cleanup === 'function') cleanup();
          else ref(null);
        };
      }
      if (ref != null) ref.current = node;
      return () => {
        detach();
        if (ref != null) ref.current = null;
      };
    },
    [ref, measurable],
  );
}

const host = (tag: string) =>
  function Host(props: HostProps): ReactNode {
    const { ref, testID, children } = props;
    const attach = useHostRef(props, ref, true);
    const content = typeof children === 'function' ? children({ pressed: false }) : children;
    return createElement(
      tag,
      { ref: attach, 'data-testid': testID },
      tag === 'img' ? undefined : (content as ReactNode),
    );
  };

const PressableHost = host('button');

type PressHandler = (event: unknown) => void;

/**
 * A `Pressable`. As React Native's does, it calls `style` and `children` only when the prop itself
 * is a function, with the pressed state it keeps from its own `onPressIn` and `onPressOut`. On
 * the web the state also has `hovered` and `focused`, as react-native-web's has.
 */
function MockPressable(props: HostProps): ReactNode {
  const { style, children } = props;
  const [pressed, setPressed] = useState(false);
  if (typeof style !== 'function' && typeof children !== 'function') {
    return createElement(PressableHost, props);
  }
  const state =
    rn.platform.OS === 'web' ? { hovered: false, focused: false, pressed } : { pressed };
  const pressTo =
    (next: boolean, own: unknown): PressHandler =>
    (event) => {
      setPressed(next);
      if (typeof own === 'function') own(event);
    };
  return createElement(
    PressableHost,
    {
      ...props,
      style: typeof style === 'function' ? style(state) : style,
      onPressIn: pressTo(true, props.onPressIn),
      onPressOut: pressTo(false, props.onPressOut),
    },
    (typeof children === 'function' ? children(state) : children) as ReactNode,
  );
}

interface ListProps extends HostProps {
  data?: ArrayLike<unknown> | null;
  renderItem?: ((info: { item: unknown; index: number }) => ReactNode) | null;
  keyExtractor?: (item: unknown, index: number) => string;
}

/** A `FlatList` that mounts the rows inside `rn.listWindow` and unmounts the others. */
export function MockFlatList(props: ListProps): ReactNode {
  const { data, renderItem, keyExtractor, testID } = props;
  // A `FlatList` ref is a list handle, not a node, so the caller's is not attached to the `div`.
  const attach = useHostRef(props, undefined, false);
  const window = rn.listWindow;
  const cells: ReactNode[] = [];
  Array.from(data ?? []).forEach((item, index) => {
    if (window !== null && (index < window.first || index > window.last)) return;
    const key = keyExtractor === undefined ? String(index) : keyExtractor(item, index);
    cells.push(createElement(Fragment, { key }, renderItem?.({ item, index })));
  });
  return createElement('div', { ref: attach, 'data-testid': testID }, cells);
}

/** The `View`: a `div`. `Animated.View` of `mock-reanimated` is the same component. */
export const MockView = host('div');

const ModalHost = host('section');

/** A `Modal` that mounts its children while it is `visible`. */
function MockModal(props: HostProps): ReactNode {
  return props.visible === false ? null : createElement(ModalHost, props);
}

/** `StyleSheet.flatten`: the objects of a nested `style`, merged in order. */
const flattenStyle = (style: unknown): Record<string, unknown> | undefined => {
  if (typeof style !== 'object' || style === null) return undefined;
  if (!Array.isArray(style)) return style as Record<string, unknown>;
  const flat: Record<string, unknown> = {};
  for (const part of style) Object.assign(flat, flattenStyle(part));
  return flat;
};

const NAMED_COLORS: Record<string, number> = { black: 0xff000000, navy: 0xff000080 };

/** `processColor` for a hex or one of two named colours: 0xAARRGGBB, or `null` for any other. */
const processColor = (color: unknown): number | null | undefined => {
  if (color === undefined) return undefined;
  if (typeof color !== 'string') return null;
  const named = NAMED_COLORS[color];
  if (named !== undefined) return named;
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color)?.[1];
  if (hex === undefined) return null;
  const full = hex.length === 3 ? hex.replace(/./g, '$&$&') : hex;
  const rgb = Number.parseInt(full.slice(0, 6), 16);
  const alpha = full.length === 8 ? Number.parseInt(full.slice(6), 16) : 255;
  return alpha * 0x1000000 + rgb;
};

const reactNativeModule = {
  StyleSheet: { flatten: flattenStyle },
  processColor,
  FlatList: MockFlatList,
  Modal: MockModal,
  View: MockView,
  Text: host('span'),
  Image: host('img'),
  Pressable: MockPressable,
  Platform: rn.platform,
  I18nManager: rn.i18n,
  PixelRatio: { get: (): number => rn.pixelRatio },
  useWindowDimensions: (): typeof rn.windowSize => rn.windowSize,
  findNodeHandle: (node: object | null): number | null => (node === null ? null : rn.tagOf(node)),
  AccessibilityInfo: {
    isReduceMotionEnabled: (): Promise<boolean> => rn.reduceMotionAnswer(),
    addEventListener(name: string, handler: Handler) {
      const set = rn.handlers.get(name) ?? new Set<Handler>();
      rn.handlers.set(name, set);
      set.add(handler);
      return { remove: () => set.delete(handler) };
    },
    setAccessibilityFocus(reactTag: number): void {
      rn.focused.push(reactTag);
      rn.onFocus?.();
    },
  },
};

/**
 * Replaces `react-native`. Call it before importing the module under test.
 *
 * `View`, `Text`, `Image` and `Pressable` render a `div`, `span`, `img` and `button`, so a test
 * can tell by its tag which host a wrapper was built from. A `Pressable` whose `style` or
 * `children` is a function is read back with the result of the call. The DOM node
 * takes only `testID` (as `data-testid`); every other prop, `style` and the event handlers
 * included, is read back with `rn.props(node)`. Each node answers `measureInWindow` with
 * `rn.windowRect`. `FlatList` renders a `div` around its rows, with
 * no virtualization beyond `rn.listWindow`. `Modal` renders a `section`, in place, unless
 * `visible` is `false`.
 */
export const installRnMock = (): typeof rn => {
  mock.module('react-native', () => reactNativeModule);
  return rn;
};
