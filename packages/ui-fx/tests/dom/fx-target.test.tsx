import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { presetDuration, shatter } from '../../src/core/presets';
import { FlarePresence } from '../../src/runtime/presence';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import type { WebRasterizer } from '../../src/web/capture';
import { ContextProbe } from '../fx/native/support';
import { expectSameNode, flushFrames, installDom, type Rendered, render } from '../support/dom';
import { type FakeAnimation, installFakeAnimate } from '../support/fake-animate';
import { type MockKit, makeMockKit } from '../support/mock-kit';
import { settle } from '../support/run';

installDom();
const waapi = installFakeAnimate();

/** Every module `./dom` must never load that was asked for anyway. */
const forbiddenLoads: string[] = [];
for (const name of ['react-native', 'react-native-reanimated', '@shopify/react-native-skia']) {
  mock.module(name, () => {
    forbiddenLoads.push(name);
    throw new Error(`./dom loaded ${name}`);
  });
}

// happy-dom lays nothing out: every element is 100 by 40 at (10, 20).
Element.prototype.getBoundingClientRect = () => new DOMRect(10, 20, 100, 40);

const { FlareDiv, FlareFxHost, FlareProvider, useFlareFx } = await import('../../src/dom');
const { setWebRasterizer } = await import('../../src/web/capture');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

/** A raster result: only its size is read before it reaches CanvasKit. */
const raster = { width: 200, height: 80 } as HTMLCanvasElement;
const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster));

let kit: MockKit = makeMockKit();
const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const find = (r: Rendered, id: string): HTMLElement | null =>
  r.container.querySelector<HTMLElement>(`[data-testid="${id}"]`);

/** Runs the animations to their end and lets the driver hear of it. */
const finish = async (animations: FakeAnimation[]): Promise<void> => {
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
};

beforeEach(() => {
  Reflect.set(globalThis, 'innerWidth', 400);
  Reflect.set(globalThis, 'innerHeight', 300);
  Reflect.set(globalThis, 'devicePixelRatio', 2);
  kit = makeMockKit();
  waapi.reset();
  rasterizer.mockClear();
  warn.mockClear();
  setWebRasterizer(rasterizer);
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
  setWebRasterizer(null);
});

type Wrap = (children: ReactNode) => ReactNode;

const underHost: Wrap = (children) => (
  <FlareProvider>
    <FlareFxHost canvasKit={kit.kit}>{children}</FlareFxHost>
  </FlareProvider>
);

const underProvider: Wrap = (children) => <FlareProvider>{children}</FlareProvider>;

const list = (wrap: Wrap, show: boolean, onExited?: (finished: boolean) => void): ReactNode =>
  wrap(
    <FlarePresence>
      {show ? <FlareDiv key="a" data-testid="row" exit={shatter()} onExited={onExited} /> : null}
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

test('a host adds no element around a wrapper', () => {
  const bare = mount(<FlareDiv data-testid="box" />);
  const hosted = mount(underHost(<FlareDiv data-testid="box" />));

  expectSameNode(find(bare, 'box')?.parentElement, bare.container);
  expectSameNode(find(hosted, 'box')?.parentElement, hosted.container);
});

test('under a host a snapshot exit is captured once, of the element, and drawn by the effect', async () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(underHost, true, onExited));
  const row = find(r, 'row')!;

  r.rerender(list(underHost, false, onExited));
  await settle();
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expectSameNode(rasterizer.mock.calls[0]?.[0], row);
  expect(rasterizer.mock.calls[0]?.[1]).toBe(2);
  expect(kit.images.map((image) => image.source)).toEqual([raster]);
  expectSameNode(find(r, 'row'), row);
  expect(row.style.visibility).toBe('');

  // The first frame draws the shards, hides the element through its driver and hands it off.
  await flushFrames(1);
  expect(kit.callsOf('drawAtlas')).toHaveLength(1);
  expect(row.style.visibility).toBe('hidden');
  expectSameNode(find(r, 'row'), null);
  expect(onExited).not.toHaveBeenCalled();
  // The live fallback never started.
  expect(waapi.animations).toHaveLength(0);

  await flushFrames(Math.ceil(presetDuration(shatter()) * 60) + 2);
  expect(onExited.mock.calls).toEqual([[true]]);
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expect(warn).not.toHaveBeenCalled();
  expect(forbiddenLoads).toEqual([]);
});

test('without a host the same exit plays its live fallback, and nothing is captured', async () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(underProvider, true, onExited));

  r.rerender(list(underProvider, false, onExited));
  await settle();

  expect(rasterizer).not.toHaveBeenCalled();
  expect(kit.calls).toEqual([]);
  expect(waapi.animations).toHaveLength(2);
  expect(find(r, 'row')).not.toBeNull();

  await finish(waapi.animations);
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('with no rasterizer set the exit falls back to the live preset', async () => {
  setWebRasterizer(null);
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(underHost, true, onExited));

  r.rerender(list(underHost, false, onExited));
  await settle();

  expect(kit.callsOf('drawAtlas')).toEqual([]);
  expect(waapi.animations).toHaveLength(2);

  await finish(waapi.animations);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('under a host useFlareFx().swap with a snapshot preset draws the old content before the update', async () => {
  let fx: ReturnType<typeof useFlareFx<HTMLDivElement>> | null = null;
  function Card(): ReactNode {
    fx = useFlareFx<HTMLDivElement>();
    return <FlareDiv ref={fx.ref} data-testid="card" />;
  }
  const r = mount(underHost(<Card />));
  const update = mock(() => {});

  act(() => {
    fx!.swap(update, shatter());
  });
  await settle();
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expect(update).not.toHaveBeenCalled();

  await flushFrames(1);
  expect(kit.callsOf('drawAtlas')).toHaveLength(1);
  expect(update).toHaveBeenCalledTimes(1);
  // A swap never hides the element: the overlay draws over it.
  expect(find(r, 'card')?.style.visibility).toBe('');
});
