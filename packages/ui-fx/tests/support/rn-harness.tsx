import { afterAll, beforeAll, mock, spyOn } from 'bun:test';
import {
  act,
  type Context,
  createContext,
  type ReactElement,
  type ReactNode,
  useLayoutEffect,
} from 'react';
import { createPresetRegistry } from '../../src/core/registry';
import type { EffectLayerProps, NativeEffects } from '../../src/fx/native/host';
import type { SafeAreaInsets } from '../../src/native/safe-area';
import type { ElementCapture } from '../../src/runtime/contracts';
import { type FlareContextValue, useFlareContext } from '../../src/runtime/provider-context';
import { type Rendered, render } from './dom';
import { staticReducedMotion } from './fakes';
import { reanimated } from './mock-reanimated';
import { rn } from './mock-rn';

// Read when a fixture renders, not when this file loads: a static import would run before the
// test file's `installRnMock()`.
const reactNative = (): typeof import('react-native') => require('react-native');

export interface Mounts {
  mount(el: ReactNode): Rendered;
  /** Unmounts `r` now and leaves every other root of the file mounted. */
  unmountNow(r: Rendered): void;
  /** Unmounts every root still mounted. Call it in the file's `afterEach`. */
  unmountAll(): void;
}

/** The roots one test file mounts. */
export const createMounts = (): Mounts => {
  const rendered: Rendered[] = [];
  return {
    mount(el) {
      const r = render(el);
      rendered.push(r);
      return r;
    },
    unmountNow(r) {
      const at = rendered.indexOf(r);
      if (at < 0) throw new Error('rn-harness: the root is not mounted');
      rendered.splice(at, 1);
      r.unmount();
    },
    unmountAll() {
      for (const r of rendered.splice(0)) r.unmount();
    },
  };
};

/** The context an element gets without a provider or a host, with `over` on top. */
export const makeFlareContext = (over: Partial<FlareContextValue> = {}): FlareContextValue => ({
  registry: createPresetRegistry(),
  reducedMotion: staticReducedMotion(false),
  fx: null,
  capture: null,
  overlay: null,
  hostFactory: null,
  rtl: false,
  ...over,
});

export interface FakeCapture {
  /** What an FX host puts in the context as `capture`. */
  capture: ElementCapture;
  /** What the `ref` of every call held, in call order. */
  captured: unknown[];
}

/**
 * The capture function of a host. With it and an FX runtime in the context, a wrapper builds the
 * target of its snapshot runs itself, as it does under a `FlareFxHost`. Every capture resolves a
 * new 148 by 88 image, a 100 by 40 element with the capture padding around it.
 */
export const createFakeCapture = (): FakeCapture => {
  const fake: FakeCapture = {
    captured: [],
    capture(ref) {
      fake.captured.push(ref.current);
      return Promise.resolve({
        width: 148,
        height: 88,
        pixelRatio: 1,
        padding: 24,
        handle: fake.captured.length,
      });
    },
  };
  return fake;
};

export interface Item {
  id: string;
}

export const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));

export const keyOf = (item: Item): string => item.id;

/** A row as a `Text` under the test id `row-<id>`. */
export const renderRow = ({ item }: { item: Item }): ReactElement => {
  const { Text } = reactNative();
  return <Text testID={`row-${item.id}`}>{item.id}</Text>;
};

/** The ids of the rows on screen, top to bottom. */
export const rows = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-testid^="row-"]')].map((node) =>
    node.getAttribute('data-testid')!.slice('row-'.length),
  );

/** The host view of the row under `id`: the element the list animates. */
export const hostOf = (r: Rendered, id: string): Element | null =>
  r.container.querySelector(`[data-testid="row-${id}"]`)!.parentElement;

/** Sends `children` through the overlay of the context it is rendered under. */
export function Sent({ children }: { children: ReactNode }): ReactNode {
  const { overlay: Overlay } = useFlareContext();
  return Overlay === null ? children : <Overlay>{children}</Overlay>;
}

/**
 * Effects for a `NativeFxHost` whose every preset draws with a layer that leaves a
 * `[data-fx-layer]` mark in the canvas it is mounted in. `layers` holds the props of every layer
 * render that committed, oldest first.
 */
export const markLayerEffects = (): { layers: EffectLayerProps[]; effects: NativeEffects } => {
  const layers: EffectLayerProps[] = [];
  function MarkLayer(props: EffectLayerProps): ReactNode {
    useLayoutEffect(() => {
      layers.push(props);
    }, [props]);
    return <i data-fx-layer="" />;
  }
  return { layers, effects: () => ({ sprites: () => 0, Layer: MarkLayer }) };
};

/** The view that fills the `FlareModal` in `sheet` and reports the size of its window. */
const modalFill = (sheet: Element): Element => {
  const found = [...sheet.querySelectorAll('div')].find((node) => {
    try {
      const { onLayout, pointerEvents, style } = rn.props(node);
      return (
        typeof onLayout === 'function' &&
        pointerEvents === 'none' &&
        (style as { position?: unknown } | undefined)?.position === 'absolute'
      );
    } catch {
      return false;
    }
  });
  if (found === undefined) throw new Error('rn-harness: the modal has no view that fills it');
  return found;
};

/**
 * Lays out the `FlareModal` in `sheet`, the mocked `Modal`, at `width` by `height`. Without a
 * size it is the one `useWindowDimensions()` answers, which is when a modal on Android shows.
 */
export const layOutModal = (
  sheet: Element | null,
  width = rn.windowSize.width,
  height = rn.windowSize.height,
): void => {
  if (sheet === null) throw new Error('rn-harness: no modal is mounted');
  const onLayout = rn.props(modalFill(sheet)).onLayout;
  if (typeof onLayout !== 'function') throw new Error('rn-harness: the view has no onLayout');
  act(() => {
    onLayout({ nativeEvent: { layout: { x: 0, y: 0, width, height } } });
  });
};

/** One UI frame at `seconds` on the frame clock of `mock-reanimated`. */
export const frame = (seconds: number): void => {
  act(() => {
    reanimated.frame(seconds * 1000);
  });
};

/**
 * Replaces `react-native-safe-area-context` with what the toaster reads of it: the context its
 * provider fills, which this returns. Call it before importing the module under test.
 */
export const installSafeAreaMock = (): Context<SafeAreaInsets | null> => {
  const SafeAreaInsetsContext = createContext<SafeAreaInsets | null>(null);
  mock.module('react-native-safe-area-context', () => ({ SafeAreaInsetsContext }));
  return SafeAreaInsetsContext;
};

/**
 * Mounts `toaster()` once before the file's tests. The first toaster to mount loads
 * react-native-safe-area-context, and every toaster renders again when it arrives. Done here, so
 * that no test has that render land outside an `act`.
 */
export const loadSafeAreaBeforeAll = (toaster: () => ReactNode): void => {
  beforeAll(async () => {
    const r = render(toaster());
    await act(async () => {});
    r.unmount();
  });
};

/**
 * happy-dom lays nothing out, so every `getBoundingClientRect()` of the file answers
 * `rectOf(element)` instead. The patch is on `Element.prototype`, which the file's process shares
 * with nothing else: each test file runs in a process of its own. It is taken off after the
 * file's last test all the same.
 */
export const layOutElements = (rectOf: (element: Element) => DOMRect): void => {
  const original = Element.prototype.getBoundingClientRect;
  Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
    return rectOf(this);
  };
  afterAll(() => {
    Element.prototype.getBoundingClientRect = original;
  });
};

/**
 * Silences `console.warn` for the file and returns the spy to read the warnings from. Clear it
 * before each test. The original is put back after the file's last test.
 */
export const silenceWarnings = () => {
  const warn = spyOn(console, 'warn').mockImplementation(() => {});
  afterAll(() => {
    warn.mockRestore();
  });
  return warn;
};
