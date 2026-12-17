import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import type { ReactNode } from 'react';
import { shatter } from '../../src/core/presets';
import { FlarePresence } from '../../src/runtime/presence';
import type { WebRasterizer } from '../../src/web/capture';
import {
  expectSameNode,
  expectSameNodes,
  flushFrames,
  installDom,
  type Rendered,
} from '../support/dom';
import { installFakeAnimate } from '../support/fake-animate';
import { type MockKit, makeMockKit } from '../support/mock-kit';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMounts, layOutElements, Sent } from '../support/rn-harness';
import { settle } from '../support/run';

installDom();
const waapi = installFakeAnimate();
const rn = installRnMock();
installReanimatedMock();

// react-native-web: the wrappers read the platform once, when they are created at import.
rn.platform.OS = 'web';

// Every element is 100 by 40 at (10, 20).
layOutElements(() => new DOMRect(10, 20, 100, 40));

const { FlareProvider, FlareView } = await import('../../src/index');
// What `./fx` resolves to under react-native-web.
const { FlareFxHost, setWebRasterizer } = await import('../../src/fx.web');

/** A raster result: only its size is read before it reaches CanvasKit. */
const raster = { width: 200, height: 80 } as HTMLCanvasElement;
const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster));

let kit: MockKit = makeMockKit();

const { mount, unmountAll } = createMounts();

const find = (r: Rendered, testID: string): HTMLElement | null =>
  r.container.querySelector<HTMLElement>(`[data-testid="${testID}"]`);

beforeEach(() => {
  Reflect.set(globalThis, 'innerWidth', 400);
  Reflect.set(globalThis, 'innerHeight', 300);
  Reflect.set(globalThis, 'devicePixelRatio', 2);
  kit = makeMockKit();
  waapi.reset();
  rasterizer.mockClear();
  setWebRasterizer(rasterizer);
});

afterEach(() => {
  unmountAll();
  setWebRasterizer(null);
});

const list = (show: boolean): ReactNode => (
  <FlareProvider>
    <FlareFxHost canvasKit={kit.kit}>
      <FlarePresence>
        {show ? <FlareView key="a" testID="row" exit={shatter()} /> : null}
      </FlarePresence>
    </FlareFxHost>
  </FlareProvider>
);

test('on the web a host adds no padded view: the element itself is captured, and hidden at handoff', async () => {
  const r = mount(list(true));
  const row = find(r, 'row')!;
  // The parent is not a host component of the wrapper's making.
  expect(() => rn.props(row.parentElement)).toThrow();

  r.rerender(list(false));
  await settle();
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expectSameNode(rasterizer.mock.calls[0]?.[0], row);
  expect(rasterizer.mock.calls[0]?.[1]).toBe(2);
  // Measured from the DOM, not through `measureInWindow`.
  expectSameNodes(rn.measured, []);

  await flushFrames(1);
  expect(kit.callsOf('drawAtlas')).toHaveLength(1);
  expect(row.style.visibility).toBe('hidden');
  expectSameNode(find(r, 'row'), null);
  expect(waapi.animations).toHaveLength(0);
});

test('on the web a host moves nothing off an element that its parent places', () => {
  const style = { flex: 1, backgroundColor: 'red' };
  const r = mount(
    <FlareProvider>
      <FlareFxHost canvasKit={kit.kit}>
        <FlareView testID="box" style={style} />
      </FlareFxHost>
    </FlareProvider>,
  );

  expect(rn.props(find(r, 'box')).style).toBe(style);
});

test.each([
  { name: 'flexShrink: 1', style: { flexShrink: 1, width: 80 } },
  { name: "alignSelf: 'center'", style: { alignSelf: 'center' } },
  { name: "marginLeft: 'auto'", style: { marginLeft: 'auto' } },
  { name: 'margin: 40', style: { margin: 40 } },
  { name: 'relative insets', style: { position: 'relative', top: 4, left: 4 } },
  { name: 'zIndex: 2', style: { zIndex: 2, width: 80 } },
  { name: "width: '50%'", style: { width: '50%' } },
] as const)('on the web a host moves nothing off an element with $name', ({ style }) => {
  const r = mount(
    <FlareProvider>
      <FlareFxHost canvasKit={kit.kit}>
        <FlareView testID="box" style={style} />
      </FlareFxHost>
    </FlareProvider>,
  );

  expect(rn.props(find(r, 'box')).style).toBe(style);
});

test('on the web an element sent through the overlay is captured and drawn by the host', async () => {
  const sent = (show: boolean): ReactNode => (
    <FlareProvider>
      <FlareFxHost canvasKit={kit.kit}>
        <Sent>
          <FlarePresence>
            {show ? <FlareView key="a" testID="row" exit={shatter()} /> : null}
          </FlarePresence>
        </Sent>
      </FlareFxHost>
    </FlareProvider>
  );
  const r = mount(sent(true));
  const row = find(r, 'row')!;
  // In the provider's overlay layer, its last child.
  expect(r.container.lastElementChild!.contains(row)).toBe(true);

  r.rerender(sent(false));
  await settle();
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expectSameNode(rasterizer.mock.calls[0]?.[0], row);

  await flushFrames(1);
  expect(kit.callsOf('drawAtlas')).toHaveLength(1);
  expectSameNode(find(r, 'row'), null);
  expect(waapi.animations).toHaveLength(0);
});
