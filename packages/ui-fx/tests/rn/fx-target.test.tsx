import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import type { StyleProp, ViewStyle } from 'react-native';
import { shatter } from '../../src/core/presets';
import { FlarePresence } from '../../src/runtime/presence';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import { ContextProbe } from '../support/context-probe';
import { expectSameNode, expectSameNodes, installDom, type Rendered } from '../support/dom';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { createMounts, frame, silenceWarnings } from '../support/rn-harness';
import { settle, settleFrames } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlarePressable, FlareProvider, FlareView, useFlareFx } = await import('../../src/index');
const { CAPTURE_PADDING, FlareFxHost } = await import('../../src/fx.native');

// The mock has no display-mode module, which warns at every handoff.
const warn = silenceWarnings();

const { mount, unmountAll } = createMounts();

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
  warn.mockClear();
});

afterEach(unmountAll);

type Wrap = (children: ReactNode) => ReactNode;

const PLAIN_ROOT = { padding: 24, margin: -24 };
const GROWING_ROOT = { padding: 24, margin: -24, flexGrow: 1, flexShrink: 1 };

/** The style of the capture root of the element `testID`: the view right around it. */
const rootStyleOf = (r: Rendered, testID: string): unknown =>
  rn.props(find(r, testID)?.parentElement ?? null).style;

const underHost: Wrap = (children) => (
  <FlareProvider>
    <FlareFxHost>{children}</FlareFxHost>
  </FlareProvider>
);

const underProvider: Wrap = (children) => <FlareProvider>{children}</FlareProvider>;

const list = (wrap: Wrap, show: boolean, onExited?: (finished: boolean) => void): ReactNode =>
  wrap(
    <FlarePresence>
      {show ? <FlareView key="a" testID="row" exit={shatter()} onExited={onExited} /> : null}
    </FlarePresence>,
  );

const contextUnder = (wrap: Wrap): FlareContextValue => {
  let seen: FlareContextValue | null = null;
  mount(
    wrap(
      <ContextProbe
        onContext={(ctx) => {
          seen = ctx;
        }}
      />,
    ),
  );
  if (seen === null) throw new Error('the probe never rendered');
  return seen;
};

test('the context carries a capture function under a FlareFxHost, and null without one', () => {
  expect(typeof contextUnder(underHost).capture).toBe('function');
  expect(contextUnder(underProvider).capture).toBeNull();
  expect(contextUnder((children) => children).capture).toBeNull();
});

test('without a host a wrapper renders its host view and nothing around it', () => {
  const r = mount(
    <FlarePresence>
      <FlareView testID="box" />
    </FlarePresence>,
  );
  const box = find(r, 'box');

  expect(r.container.children).toHaveLength(1);
  expectSameNode(r.container.firstElementChild, box);
});

test('a FlareProvider alone adds no view around a wrapper either', () => {
  const provided = mount(underProvider(<FlareView testID="box" />));

  // The provider's overlay layer follows the wrapper; nothing is around it.
  expectSameNode(find(provided, 'box')?.parentElement, provided.container);
  expectSameNode(provided.container.firstElementChild, find(provided, 'box'));
});

test('under a host a wrapper sits in a view Fabric may not flatten, padded by the capture padding', () => {
  const r = mount(underHost(<FlareView testID="box" />));
  const root = find(r, 'box')?.parentElement ?? null;
  const props = rn.props(root);

  expect(CAPTURE_PADDING).toBe(24);
  expect(props.collapsable).toBe(false);
  // The margin takes back what the padding adds, so the element stays where it was. An element
  // that does not flex gets a root that does not grow: a growing one would make the view around
  // it as high as its parent.
  expect(props.style).toEqual({ padding: CAPTURE_PADDING, margin: -CAPTURE_PADDING });
  expect(props.pointerEvents).toBe('box-none');
  expect(root?.children).toHaveLength(1);
  const around = root?.parentElement;
  expect(reanimated.styleOf(rn.props(around ?? null).style)).toEqual({ opacity: 1 });
  expect(around?.children).toHaveLength(1);
});

test.each<{ name: string; style: StyleProp<ViewStyle>; grows: boolean }>([
  { name: 'no style', style: undefined, grows: false },
  { name: 'a fixed size', style: { width: 100, height: 50 }, grows: false },
  { name: 'flex: 0', style: { flex: 0 }, grows: false },
  { name: 'flexGrow: 0', style: { flexGrow: 0 }, grows: false },
  { name: 'flex: 1', style: { flex: 1 }, grows: true },
  { name: 'flexGrow: 1', style: { flexGrow: 1 }, grows: true },
  { name: 'flex: 1 in a nested style', style: [{ width: 80 }, [{ flex: 1 }]], grows: true },
])('under a host the capture root of an element with $name grows: $grows', ({ style, grows }) => {
  const r = mount(underHost(<FlareView testID="box" style={style} />));

  expect(rootStyleOf(r, 'box')).toEqual(grows ? GROWING_ROOT : PLAIN_ROOT);
  // The view around the root takes no layout style from the element.
  const around = find(r, 'box')?.parentElement?.parentElement ?? null;
  expect(reanimated.styleOf(rn.props(around).style)).toEqual({ opacity: 1 });
});

test('the capture root follows an element whose style starts or stops flexing', () => {
  const r = mount(underHost(<FlareView testID="box" style={{ height: 50 }} />));
  expect(rootStyleOf(r, 'box')).toEqual(PLAIN_ROOT);

  r.rerender(underHost(<FlareView testID="box" style={{ flex: 1 }} />));
  expect(rootStyleOf(r, 'box')).toEqual(GROWING_ROOT);

  r.rerender(underHost(<FlareView testID="box" style={{ height: 50 }} />));
  expect(rootStyleOf(r, 'box')).toEqual(PLAIN_ROOT);
});

test('the style function of a pressable is read as it is when not pressed', () => {
  const states: unknown[] = [];
  const flexing = (state: { pressed: boolean }) => {
    states.push(state);
    return { flex: state.pressed ? 0 : 1 };
  };
  const fixed = ({ pressed }: { pressed: boolean }) => ({ flexGrow: pressed ? 1 : 0 });
  const r = mount(
    underHost(
      <>
        <FlarePressable testID="flexing" style={flexing} />
        <FlarePressable testID="fixed" style={fixed} />
      </>,
    ),
  );

  expect(rootStyleOf(r, 'flexing')).toEqual(GROWING_ROOT);
  expect(rootStyleOf(r, 'fixed')).toEqual(PLAIN_ROOT);
  expect(states.length).toBeGreaterThan(0);
  for (const state of states) expect(state).toEqual({ pressed: false });
});

test('under a host a snapshot exit is captured once, of the padded view, and plays on the canvas', async () => {
  const onExited = mock((_finished: boolean) => {});
  const image = createMockImage(148, 88);
  skia.nextImage = image;
  const r = mount(list(underHost, true, onExited));
  const row = find(r, 'row');
  const root = row?.parentElement;

  r.rerender(list(underHost, false, onExited));
  await settle();

  // Measured through `measureInWindow`, on the element itself and not on the padded view.
  expectSameNodes(rn.measured, [row!]);
  expectSameNodes(skia.captured, [root]);
  // The layer of a shatter: it mounted, and the live fallback never started.
  expect(skia.vertices.mounts).toBe(1);
  expect(reanimated.timings).toEqual([]);
  expect(find(r, 'row')).not.toBeNull();
  expect(onExited).not.toHaveBeenCalled();

  // The first frame hands the element off: the overlay has replaced it.
  frame(0);
  expectSameNode(find(r, 'row'), null);
  expect(onExited).not.toHaveBeenCalled();

  frame(60);
  expect(onExited.mock.calls).toEqual([[true]]);
  expect(skia.vertices.unmounts).toBe(1);
  expect(skia.captured).toHaveLength(1);
  // The mock has no display-mode module, which warns; nothing warns of a fallback.
  expect(warn.mock.calls.filter(([message]) => String(message).includes('fallback'))).toEqual([]);
});

test('the first frame of the overlay hides the element through its driver', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(
    underHost(
      <FlarePresence>
        <FlareView key="row" testID="row" exit={shatter()} holdSpace />
      </FlarePresence>,
    ),
  );
  r.rerender(underHost(<FlarePresence>{null}</FlarePresence>));
  await settle();
  // Under a host the hide shows on the view around the capture root.
  const around = (): Element | null => find(r, 'row')?.parentElement?.parentElement ?? null;
  const style = (): unknown => reanimated.styleOf(rn.props(around()).style).opacity;
  expect(style()).toBe(1);

  frame(0);
  // `holdSpace` keeps the element mounted, hidden, for as long as the overlay plays.
  expect(style()).toBe(0);
});

test('without a host the same exit plays its live fallback, and nothing is captured', () => {
  const onExited = mock((_finished: boolean) => {});
  skia.nextImage = createMockImage(148, 88);
  const r = mount(list(underProvider, true, onExited));
  expectSameNode(find(r, 'row')?.parentElement, r.container);

  r.rerender(list(underProvider, false, onExited));

  expectSameNodes(skia.captured, []);
  expectSameNodes(rn.measured, []);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);
  expect(find(r, 'row')).not.toBeNull();

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('a capture that cannot be taken falls back to the live preset', async () => {
  const onExited = mock((_finished: boolean) => {});
  // `makeImageFromView` rejects.
  skia.nextImage = null;
  const r = mount(list(underHost, true, onExited));

  r.rerender(list(underHost, false, onExited));
  await settle();
  // The run asks five more times, a frame apart, before it gives up.
  await settleFrames(5);

  expect(skia.captured).toHaveLength(6);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(onExited.mock.calls).toEqual([[true]]);
});

const entering = (onEntered?: () => void): ReactNode =>
  underHost(<FlareView testID="box" enter={shatter()} onEntered={onEntered} />);

/** The opacity the animated style of a host component gives it now. */
const opacityOf = (node: Element | null | undefined): unknown =>
  reanimated.styleOf(rn.props(node ?? null).style).opacity;

test('under a host a pending enter is hidden above the capture root, and nothing in the capture is', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(entering());
  const box = find(r, 'box');
  const root = box?.parentElement;
  const wrapper = root?.parentElement;

  // The enter has started and its capture is not taken yet. Android multiplies the opacity of
  // the captured view, and of every view in it, into the image.
  expect(rn.props(root ?? null).collapsable).toBe(false);
  expect(rn.props(root ?? null).style).not.toHaveProperty('opacity');
  expect(opacityOf(box)).toBe(1);
  expect(root?.querySelectorAll('*')).toHaveLength(1);
  // The element is hidden all the same, by the view around the root.
  expect(opacityOf(wrapper)).toBe(0);
  expect(rn.props(wrapper ?? null).pointerEvents).toBe('box-none');
  expectSameNode(wrapper?.parentElement, r.container);

  await settle();
  expectSameNodes(skia.captured, [root]);
  expect(skia.vertices.mounts).toBe(1);
  expect(opacityOf(box)).toBe(1);
  expect(opacityOf(wrapper)).toBe(0);

  frame(0);
  expect(opacityOf(wrapper)).toBe(0);
  // The overlay's last frame shows the element.
  frame(60);
  expect(opacityOf(wrapper)).toBe(1);
  expect(opacityOf(box)).toBe(1);
});

test('an enter whose first capture fails is captured again a frame later and plays its effect', async () => {
  const onEntered = mock(() => {});
  // `makeImageFromView` rejects, as it does on a view that has no size yet.
  skia.nextImage = null;
  mount(entering(onEntered));
  await settle();

  expect(skia.captured).toHaveLength(1);

  skia.nextImage = createMockImage(148, 88);
  await settleFrames(1);

  expect(skia.captured).toHaveLength(2);
  expect(skia.vertices.mounts).toBe(1);
  // The live fallback never started.
  expect(reanimated.timings).toEqual([]);

  frame(0);
  frame(60);
  expect(onEntered).toHaveBeenCalledTimes(1);
  expect(reanimated.timings).toEqual([]);
});

test('an enter whose every capture fails plays its live fallback once', async () => {
  const onEntered = mock(() => {});
  skia.nextImage = null;
  const r = mount(entering(onEntered));
  const around = find(r, 'box')?.parentElement?.parentElement;
  await settle();
  await settleFrames(4);
  // Still waiting: nothing has played, and the element is hidden.
  expect(reanimated.timings).toEqual([]);
  expect(opacityOf(around)).toBe(0);

  await settleFrames(1);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);
  // The fallback's play clears the hide, and its pose shows the element from there.
  expect(opacityOf(around)).toBe(1);

  await settleFrames(2);
  expect(skia.captured).toHaveLength(6);
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(onEntered).toHaveBeenCalledTimes(1);
});

test('under a host useFlareFx().swap with a snapshot preset draws the old content before the update', async () => {
  skia.nextImage = createMockImage(148, 88);
  let fx: ReturnType<typeof useFlareFx> | null = null;
  function Card(): ReactNode {
    fx = useFlareFx();
    return <FlareView ref={fx.ref} testID="card" />;
  }
  mount(underHost(<Card />));
  const update = mock(() => {});

  let swapped: Promise<boolean> | null = null;
  act(() => {
    swapped = fx!.swap(update, shatter());
  });
  await settle();

  expect(skia.captured).toHaveLength(1);
  expect(skia.vertices.mounts).toBe(1);
  expect(update).not.toHaveBeenCalled();

  frame(0);
  await settle();
  expect(update).toHaveBeenCalledTimes(1);

  frame(60);
  frame(120);
  await settle();
  expect(await swapped!).toBe(true);
});

test('a press changes the style of a pressable under a host, and not whether its capture root grows', () => {
  const r = mount(
    underHost(
      <FlarePressable testID="pressable" style={({ pressed }) => ({ flex: pressed ? 0 : 1 })} />,
    ),
  );
  const ownStyle = (): unknown =>
    [rn.props(find(r, 'pressable')).style].flat(Number.POSITIVE_INFINITY)[0];
  expect(ownStyle()).toEqual({ flex: 1 });
  expect(rootStyleOf(r, 'pressable')).toEqual(GROWING_ROOT);

  const pressIn = rn.props(find(r, 'pressable')).onPressIn as (event: unknown) => void;
  act(() => {
    pressIn({ nativeEvent: { locationX: 1, locationY: 1 } });
  });
  expect(ownStyle()).toEqual({ flex: 0 });
  expect(rootStyleOf(r, 'pressable')).toEqual(GROWING_ROOT);
});
