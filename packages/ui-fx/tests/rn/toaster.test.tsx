import { afterEach, beforeAll, beforeEach, expect, jest, mock, test } from 'bun:test';
import { act, createContext, type ReactNode } from 'react';
import { fade } from '../../src/core/presets';
import type { SafeAreaInsets } from '../../src/native/safe-area';
import type { ToastStore } from '../../src/runtime/toast-store';
import type { FlareToasterProps } from '../../src/runtime/toaster';
import { installDom, type Rendered, render } from '../support/dom';
import { advance } from '../support/fake-timers';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

// What the toaster reads of react-native-safe-area-context: the context its provider fills.
const SafeAreaInsetsContext = createContext<SafeAreaInsets | null>(null);
mock.module('react-native-safe-area-context', () => ({ SafeAreaInsetsContext }));

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlareProvider, FlareToaster, createToastStore, toast } = await import('../../src/index');
const { Text, View } = await import('react-native');

let store: ToastStore;

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const still = staticReducedMotion(false);

const mountToaster = (props: FlareToasterProps = {}): Rendered =>
  mount(
    <FlareProvider reducedMotion={still}>
      <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} {...props} />
    </FlareProvider>,
  );

const message = (id: string): ReactNode => <Text testID={`toast-${id}`}>{id}</Text>;

/** Shows a toast under `id` whose message can be found again. */
const show = (id: string, o: Parameters<ToastStore['show']>[1] = {}, into = store): void => {
  act(() => {
    into.show(message(id), { id, ...o });
  });
};

/** The ids of the toasts under `root`, in render order. */
const toasts = (root: ParentNode = document.body): string[] =>
  [...root.querySelectorAll('[data-testid^="toast-"]')].map((node) =>
    node.getAttribute('data-testid')!.slice('toast-'.length),
  );

/** The host view of the toast under `id`: the element the toaster animates. */
const hostOf = (id: string): Element =>
  document.body.querySelector(`[data-testid="toast-${id}"]`)!.parentElement!;

/** The view that places the toast under `id` in the layer. */
const slotOf = (id: string): Element => hostOf(id).parentElement!;

const slotStyle = (id: string): Record<string, unknown> =>
  rn.props(slotOf(id)).style as Record<string, unknown>;

const exiting = (id: string): boolean => rn.props(hostOf(id)).pointerEvents === 'none';

/** The slot of the toast under `id` reports a layout of this height. */
const layOut = (id: string, height: number): void => {
  const onLayout = rn.props(slotOf(id)).onLayout as (event: unknown) => void;
  act(() => onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 200, height } } }));
};

const touch = (id: string, handler: 'onTouchStart' | 'onTouchEnd' | 'onTouchCancel'): void => {
  const call = rn.props(hostOf(id))[handler] as (event: unknown) => void;
  act(() => call({ nativeEvent: { locationX: 1, locationY: 1 } }));
};

const ids = (): string[] => store.snapshot().map((record) => record.id);

// The first toaster to mount loads react-native-safe-area-context, and every toaster renders
// again when it arrives. Done here, so that no test has that render land outside an `act`.
beforeAll(async () => {
  const r = render(<FlareToaster store={createToastStore()} />);
  await act(async () => {});
  r.unmount();
});

beforeEach(() => {
  jest.useFakeTimers();
  rn.reset();
  reanimated.reset();
  store = createToastStore();
});

afterEach(() => {
  // Unmounted on the fake clock: the cleanup clears handles that clock gave out.
  for (const r of rendered.splice(0)) r.unmount();
  jest.useRealTimers();
});

test('the toasts are drawn in the provider’s overlay layer, which lets touches through', () => {
  const r = mountToaster();
  const overlay = r.container.lastElementChild!;
  expect(overlay.children).toHaveLength(0);

  show('a');
  expect(overlay.children).toHaveLength(1);
  const layer = overlay.firstElementChild!;
  expect(toasts(layer)).toEqual(['a']);
  expect(rn.props(layer).pointerEvents).toBe('box-none');
  expect(rn.props(slotOf('a')).pointerEvents).toBe('box-none');
  expect(rn.props(hostOf('a')).accessibilityLiveRegion).toBe('polite');
});

test('without a provider the toasts are drawn in place', () => {
  const r = mount(<FlareToaster store={store} duration={Number.POSITIVE_INFINITY} />);
  show('a');
  expect(toasts(r.container)).toEqual(['a']);
});

test('a message that is a string is put in a Text', () => {
  mountToaster();
  act(() => {
    store.show('Saved', { id: 'a' });
  });
  const text = document.body.querySelector('span')!;
  expect(text.textContent).toBe('Saved');
});

test('a message that is a number is put in a Text too', () => {
  mountToaster();
  act(() => {
    store.show(42, { id: 'a' });
  });
  const texts = [...document.body.querySelectorAll('span')].map((node) => node.textContent);
  expect(texts).toEqual(['42']);
});

test('a toast exits with the toaster preset, or with its own', () => {
  mountToaster({ exit: fade({ duration: 0.6 }) });
  show('a');
  show('b', { exit: fade({ duration: 0.3 }) });
  act(() => reanimated.flush());
  const before = reanimated.timings.length;

  act(() => store.dismiss('a'));
  act(() => store.dismiss('b'));
  expect(reanimated.timings.slice(before).map((timing) => timing.duration)).toEqual([600, 300]);
});

test('a position that ends in left keeps the toasts to the left edge', () => {
  mountToaster({ position: 'top-left' });
  show('a');
  expect(slotStyle('a')).toEqual({
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'flex-start',
    top: 16,
  });
});

test('visibleToasts above the default stacks every one of them at its own distance', () => {
  mountToaster({ visibleToasts: 5 });
  const heights = { a: 10, b: 20, c: 30, d: 40, e: 50 };
  for (const [id, height] of Object.entries(heights)) {
    show(id);
    layOut(id, height);
  }
  show('f');
  expect(toasts()).toEqual(['a', 'b', 'c', 'd', 'e']);
  // Each toast sits above the heights before it, 14 apart, from 16 off the edge.
  expect(['a', 'b', 'c', 'd', 'e'].map((id) => slotStyle(id).bottom)).toEqual([
    16, 40, 74, 118, 172,
  ]);
});

test('two toasters given the same store both render its toasts, each with a timer of its own', () => {
  const first = mountToaster({ duration: 2 });
  const second = mountToaster({ duration: 5 });
  show('a');
  expect(toasts(first.container)).toEqual(['a']);
  expect(toasts(second.container)).toEqual(['a']);

  // A finger on the first toaster's toast holds that toaster's timer, and not the other's.
  const held = first.container.querySelector('[data-testid="toast-a"]')!.parentElement;
  const onTouchStart = rn.props(held).onTouchStart as (event: unknown) => void;
  act(() => onTouchStart({ nativeEvent: { locationX: 1, locationY: 1 } }));
  advance(4999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
  expect(toasts(first.container)).toEqual(['a']);
  expect(toasts(second.container)).toEqual(['a']);

  act(() => reanimated.flush());
  expect(toasts()).toEqual([]);
});

test('a toast enters with the toaster preset, or with its own', () => {
  mountToaster({ enter: fade({ duration: 0.5 }) });
  show('a');
  expect(reanimated.timings.map((timing) => timing.duration)).toEqual([500]);

  show('b', { enter: fade({ duration: 0.25 }) });
  expect(reanimated.timings.map((timing) => timing.duration)).toEqual([500, 250]);
});

test('a bottom stack grows up from the offset, by the heights the toasts report', () => {
  mountToaster();
  show('a');
  show('b');
  expect(slotStyle('a')).toEqual({
    position: 'absolute',
    left: 16,
    right: 16,
    alignItems: 'center',
    bottom: 16,
  });
  // Until `a` reports its height, `b` is stacked on a toast of none.
  expect(slotStyle('b').bottom).toBe(16 + 14);

  layOut('a', 40);
  layOut('b', 60);
  expect(slotStyle('a').bottom).toBe(16);
  expect(slotStyle('b').bottom).toBe(16 + 40 + 14);
});

test('a top stack grows down, and position names the side it keeps to', () => {
  mountToaster({ position: 'top-right', gap: 8, offset: 10 });
  show('a');
  show('b');
  layOut('a', 40);
  expect(slotStyle('a')).toEqual({
    position: 'absolute',
    left: 10,
    right: 10,
    alignItems: 'flex-end',
    top: 10,
  });
  expect(slotStyle('b').top).toBe(10 + 40 + 8);
});

test('the stack keeps inside the safe-area insets', () => {
  const insets = { top: 24, right: 6, bottom: 34, left: 4 };
  const tree = (position: FlareToasterProps['position']): ReactNode => (
    <SafeAreaInsetsContext.Provider value={insets}>
      <FlareProvider reducedMotion={still}>
        <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} position={position} />
      </FlareProvider>
    </SafeAreaInsetsContext.Provider>
  );
  const r = mount(tree('bottom'));
  show('a');
  show('b');
  layOut('a', 40);
  expect(slotStyle('a')).toMatchObject({ left: 4 + 16, right: 6 + 16, bottom: 34 + 16 });
  expect(slotStyle('b').bottom).toBe(34 + 16 + 40 + 14);

  r.rerender(tree('top'));
  expect(slotStyle('a').top).toBe(24 + 16);
  expect(slotStyle('b').top).toBe(24 + 16 + 40 + 14);
});

test('a fourth toast waits until one dismisses', () => {
  mountToaster();
  for (const id of ['a', 'b', 'c', 'd']) show(id);
  expect(toasts()).toEqual(['a', 'b', 'c']);

  act(() => store.dismiss('b'));
  expect(toasts()).toEqual(['a', 'b', 'c', 'd']);
  expect(exiting('b')).toBe(true);
  expect(exiting('d')).toBe(false);

  act(() => reanimated.flush());
  expect(toasts()).toEqual(['a', 'c', 'd']);
});

test('a toast that exits stays where it was, and the others close the gap at once', () => {
  mountToaster({ exit: fade() });
  for (const id of ['a', 'b', 'c']) {
    show(id);
    layOut(id, 40);
  }
  expect(slotStyle('b').bottom).toBe(16 + 54);
  expect(slotStyle('c').bottom).toBe(16 + 108);

  act(() => store.dismiss('b'));
  expect(slotStyle('a').bottom).toBe(16);
  expect(slotStyle('b').bottom).toBe(16 + 54);
  expect(slotStyle('c').bottom).toBe(16 + 54);
});

test('the exit preset plays before the toast is removed', () => {
  mountToaster({ exit: fade({ duration: 0.3 }) });
  show('a');
  act(() => reanimated.flush());
  const before = reanimated.timings.length;

  act(() => store.dismiss('a'));
  expect(toasts()).toEqual(['a']);
  expect(exiting('a')).toBe(true);
  expect(reanimated.timings).toHaveLength(before + 1);
  expect(reanimated.timings.at(-1)!.duration).toBe(300);

  act(() => reanimated.flush());
  expect(toasts()).toEqual([]);
});

test('dismiss() exits every toast, the waiting ones without showing them', () => {
  mountToaster();
  for (const id of ['a', 'b', 'c', 'd']) show(id);

  act(() => store.dismiss());
  expect(toasts()).toEqual(['a', 'b', 'c']);
  expect(['a', 'b', 'c'].map(exiting)).toEqual([true, true, true]);

  act(() => reanimated.flush());
  expect(toasts()).toEqual([]);
});

test('a toast is dismissed after the duration, its own before the toaster’s', () => {
  mountToaster({ duration: 2 });
  show('a');
  show('b', { duration: Number.POSITIVE_INFINITY });

  advance(1999);
  expect(ids()).toEqual(['a', 'b']);
  expect(exiting('a')).toBe(false);

  advance(1);
  expect(ids()).toEqual(['b']);
  expect(exiting('a')).toBe(true);
  expect(exiting('b')).toBe(false);
});

test('a press pauses the timer, and its end lets the rest of it run', () => {
  mountToaster({ duration: 2 });
  show('a');
  show('b');
  show('c');
  advance(1500);
  touch('a', 'onTouchStart');
  touch('c', 'onTouchStart');

  advance(10_000);
  expect(ids()).toEqual(['a', 'c']);

  // 500 ms of the 2 s were left when the presses began.
  touch('a', 'onTouchEnd');
  touch('c', 'onTouchCancel');
  advance(499);
  expect(ids()).toEqual(['a', 'c']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('without a store the toaster renders the one behind toast()', () => {
  mount(<FlareToaster duration={Number.POSITIVE_INFINITY} />);
  act(() => {
    toast(message('a'));
  });
  expect(toasts()).toEqual(['a']);

  act(() => toast.dismiss());
  act(() => reanimated.flush());
  expect(toasts()).toEqual([]);
});

test('two toasters, the root one and one inside a modal, render independently', () => {
  const inner = createToastStore();
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} />
      <View testID="modal">
        <FlareProvider reducedMotion={still}>
          <FlareToaster store={inner} duration={Number.POSITIVE_INFINITY} position="top" />
        </FlareProvider>
      </View>
    </FlareProvider>,
  );
  const modal = r.container.querySelector('[data-testid="modal"]')!;
  const rootOverlay = r.container.lastElementChild!;

  show('a');
  show('b', {}, inner);
  expect(toasts(rootOverlay)).toEqual(['a']);
  expect(toasts(modal)).toEqual(['b']);
  expect(slotStyle('a').bottom).toBe(16);
  expect(slotStyle('b').top).toBe(16);

  act(() => inner.dismiss());
  expect(exiting('b')).toBe(true);
  expect(exiting('a')).toBe(false);
  act(() => reanimated.flush());
  expect(toasts(modal)).toEqual([]);
  expect(toasts(rootOverlay)).toEqual(['a']);
});
