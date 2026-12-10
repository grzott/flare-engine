import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { shatter } from '../../src/core/presets';
import { FlarePresence } from '../../src/runtime/presence';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import { ContextProbe } from '../fx/native/support';
import { expectSameNode, expectSameNodes, installDom, type Rendered, render } from '../support/dom';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { settle } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlareProvider, FlareView, useFlareFx } = await import('../../src/index');
const { CAPTURE_PADDING, FlareFxHost } = await import('../../src/fx.native');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

/** One UI frame at `seconds` on the frame clock. */
const frame = (seconds: number): void => {
  act(() => {
    reanimated.frame(seconds * 1000);
  });
};

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
  warn.mockClear();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

type Wrap = (children: ReactNode) => ReactNode;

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
  const bare = mount(<FlareView testID="box" />);
  const provided = mount(underProvider(<FlareView testID="box" />));

  expect(find(provided, 'box')?.parentElement?.tagName).toBe(
    find(bare, 'box')?.parentElement?.tagName,
  );
  expect(rn.props(find(provided, 'box')).collapsable).toBeUndefined();
  expect(() => rn.props(find(provided, 'box')?.parentElement ?? null)).toThrow();
});

test('under a host a wrapper sits in a view Fabric may not flatten, padded by the capture padding', () => {
  const r = mount(underHost(<FlareView testID="box" />));
  const root = find(r, 'box')?.parentElement ?? null;
  const props = rn.props(root);

  expect(CAPTURE_PADDING).toBe(24);
  expect(props.collapsable).toBe(false);
  // The margin takes back what the padding adds, so the element stays where it was.
  expect(props.style).toEqual({ padding: CAPTURE_PADDING, margin: -CAPTURE_PADDING });
  expect(props.pointerEvents).toBe('box-none');
  expect(root?.children).toHaveLength(1);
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
        <FlareView testID="row" exit={shatter()} holdSpace />
      </FlarePresence>,
    ),
  );
  r.rerender(underHost(<FlarePresence>{null}</FlarePresence>));
  await settle();
  const style = (): unknown => reanimated.styleOf(rn.props(find(r, 'row')).style).opacity;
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

  expect(skia.captured).toHaveLength(1);
  expect(skia.vertices.mounts).toBe(0);
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(onExited.mock.calls).toEqual([[true]]);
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
