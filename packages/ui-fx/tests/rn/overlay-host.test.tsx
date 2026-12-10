import { afterEach, beforeAll, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, createContext, type ReactNode, useLayoutEffect, useState } from 'react';
import { shatter } from '../../src/core/presets';
import type { EffectLayerProps, NativeEffects } from '../../src/fx/native/host';
import type { SafeAreaInsets } from '../../src/native/safe-area';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import type { ToastStore } from '../../src/runtime/toast-store';
import { ContextProbe, done, firstFrame } from '../fx/native/support';
import { expectSameNode, expectSameNodes, installDom, type Rendered, render } from '../support/dom';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { settle } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// What the toaster reads of react-native-safe-area-context: the context its provider fills.
const SafeAreaInsetsContext = createContext<SafeAreaInsets | null>(null);
mock.module('react-native-safe-area-context', () => ({ SafeAreaInsetsContext }));

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlareModal, FlareProvider, FlareToaster, FlareTooltip, createToastStore } = await import(
  '../../src/index'
);
const { useFlareContext } = await import('../../src/runtime/provider-context');
const { FlareFxHost } = await import('../../src/fx.native');
const { NativeFxHost } = await import('../../src/fx/native/host');
const { View } = await import('react-native');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

const still = staticReducedMotion(false);
const rendered: Rendered[] = [];
let store: ToastStore;

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const find = (testID: string): Element | null =>
  document.body.querySelector(`[data-testid="${testID}"]`);

/** One UI frame at `seconds` on the frame clock. */
const frame = (seconds: number): void => {
  act(() => {
    reanimated.frame(seconds * 1000);
  });
};

const fallbackWarnings = (): unknown[][] =>
  warn.mock.calls.filter(([message]) => String(message).includes('fallback'));

/** Sends `children` through the overlay of the context it is rendered under. */
function Sent({ children }: { children: ReactNode }): ReactNode {
  const { overlay: Overlay } = useFlareContext();
  return Overlay === null ? children : <Overlay>{children}</Overlay>;
}

// The first toaster to mount loads react-native-safe-area-context, and every toaster renders
// again when it arrives. Done here, so that no test has that render land outside an `act`.
beforeAll(async () => {
  const r = render(<FlareToaster store={createToastStore()} />);
  await act(async () => {});
  r.unmount();
});

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
  warn.mockClear();
  store = createToastStore();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('what is sent through the overlay under a FlareFxHost sees the host, in the provider’s layer', () => {
  let inline: FlareContextValue | null = null;
  let sent: FlareContextValue | null = null;
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <FlareFxHost>
        <ContextProbe
          onContext={(ctx) => {
            inline = ctx;
          }}
        />
        <Sent>
          <View testID="sent" />
          <ContextProbe
            onContext={(ctx) => {
              sent = ctx;
            }}
          />
        </Sent>
      </FlareFxHost>
    </FlareProvider>,
  );
  const here = inline as FlareContextValue | null;
  const there = sent as FlareContextValue | null;

  expect(r.container.lastElementChild!.contains(find('sent'))).toBe(true);
  expect(typeof here?.fx?.run).toBe('function');
  expect(there?.fx).toBe(here?.fx ?? null);
  expect(there?.capture).toBe(here?.capture ?? null);
  expect(there?.hostFactory).toBe(here?.hostFactory ?? null);
});

test('a host that renders again keeps the overlay content mounted, and its new value reaches it', () => {
  let mounts = 0;
  let sent: FlareContextValue | null = null;
  function Counted(): ReactNode {
    useLayoutEffect(() => {
      mounts++;
    }, []);
    return null;
  }
  const tree = (rtl: boolean, android?: { zOrderOnTop: boolean }): ReactNode => (
    <FlareProvider reducedMotion={still} rtl={rtl}>
      <FlareFxHost android={android}>
        <Sent>
          <Counted />
          <ContextProbe
            onContext={(ctx) => {
              sent = ctx;
            }}
          />
        </Sent>
      </FlareFxHost>
    </FlareProvider>
  );
  const r = mount(tree(false));
  const first = sent as FlareContextValue | null;
  expect(first?.rtl).toBe(false);

  // A new provider value, and so a new host value.
  r.rerender(tree(true));
  expect((sent as FlareContextValue | null)?.rtl).toBe(true);
  // A new nested-host factory, and so a new host value again.
  r.rerender(tree(true, { zOrderOnTop: true }));
  const last = sent as FlareContextValue | null;
  expect(last?.hostFactory).not.toBe(first?.hostFactory);
  expect(last?.overlay).toBe(first?.overlay ?? null);
  expect(mounts).toBe(1);
});

test('overlay content that sends to the overlay itself lands in the same layer, under the host', () => {
  let nested: FlareContextValue | null = null;
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <FlareFxHost>
        <Sent>
          <View testID="outer" />
          <Sent>
            <View testID="inner" />
            <ContextProbe
              onContext={(ctx) => {
                nested = ctx;
              }}
            />
          </Sent>
        </Sent>
      </FlareFxHost>
    </FlareProvider>,
  );
  const layer = r.container.lastElementChild!;

  expect(layer.contains(find('outer'))).toBe(true);
  expect(layer.contains(find('inner'))).toBe(true);
  expect(find('outer')!.contains(find('inner'))).toBe(false);
  expect(typeof (nested as FlareContextValue | null)?.fx?.run).toBe('function');
});

test('a host without a provider above it has no overlay', () => {
  let seen: FlareContextValue | null = null;
  mount(
    <FlareFxHost>
      <ContextProbe
        onContext={(ctx) => {
          seen = ctx;
        }}
      />
    </FlareFxHost>,
  );
  expect((seen as FlareContextValue | null)?.overlay).toBeNull();
});

test('under a host a toast’s shatter exit is captured once and plays on the canvas', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <FlareFxHost>
        <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} exit={shatter()} />
      </FlareFxHost>
    </FlareProvider>,
  );
  act(() => {
    store.show(<View testID="toast" />, { id: 'a' });
  });
  act(() => reanimated.flush());
  const timings = reanimated.timings.length;
  const host = find('toast')!.parentElement!;
  expect(r.container.lastElementChild!.contains(host)).toBe(true);

  act(() => store.dismiss('a'));
  await settle();

  // Measured on the toast's own view, and captured of the padded view around it.
  expectSameNodes(rn.measured, [host]);
  expectSameNodes(skia.captured, [host.parentElement]);
  expect(rn.props(host.parentElement).collapsable).toBe(false);
  // The layer of a shatter: it mounted, and the live fallback never started.
  expect(skia.vertices.mounts).toBe(1);
  expect(reanimated.timings).toHaveLength(timings);
  expect(find('toast')).not.toBeNull();

  frame(0);
  expectSameNode(find('toast'), null);
  frame(60);
  expect(skia.vertices.unmounts).toBe(1);
  expect(skia.captured).toHaveLength(1);
  expect(fallbackWarnings()).toEqual([]);
});

test('under a host a tooltip’s shatter exit is captured once and plays on the canvas', async () => {
  skia.nextImage = createMockImage(148, 88);
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <FlareFxHost>
        <FlareTooltip content={<View testID="tip" />} trigger="press" exit={shatter()}>
          <View testID="trigger" />
        </FlareTooltip>
      </FlareFxHost>
    </FlareProvider>,
  );
  const press = (): void => {
    const handler = rn.props(find('trigger')!.parentElement).onTouchEnd;
    if (typeof handler !== 'function') throw new Error('the anchor has no onTouchEnd');
    act(() => {
      handler({ nativeEvent: {} });
    });
  };
  press();
  act(() => reanimated.flush());
  const timings = reanimated.timings.length;
  const bubble = find('tip')!.parentElement!;
  expect(r.container.lastElementChild!.contains(bubble)).toBe(true);

  press();
  await settle();

  expectSameNodes(skia.captured, [bubble.parentElement]);
  expect(skia.vertices.mounts).toBe(1);
  expect(reanimated.timings).toHaveLength(timings);

  frame(0);
  expectSameNode(find('tip'), null);
  frame(60);
  expect(skia.vertices.unmounts).toBe(1);
  expect(skia.captured).toHaveLength(1);
  expect(fallbackWarnings()).toEqual([]);
});

test('a toast inside a modal under a host plays its shatter exit on the modal’s nested host', async () => {
  const layers: EffectLayerProps[] = [];
  // Every preset draws with a layer that leaves a mark in the canvas it is mounted in.
  function MarkLayer(props: EffectLayerProps): ReactNode {
    useLayoutEffect(() => {
      layers.push(props);
    }, [props]);
    return <i data-fx-layer="" />;
  }
  const effects: NativeEffects = () => ({ sprites: () => 0, Layer: MarkLayer });
  skia.nextImage = createMockImage(148, 88);
  function App(): ReactNode {
    const [visible] = useState(true);
    return (
      <FlareProvider reducedMotion={still}>
        <NativeFxHost effects={effects}>
          <FlareModal visible={visible} onClose={() => {}}>
            <View testID="inside" />
            <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} exit={shatter()} />
          </FlareModal>
        </NativeFxHost>
      </FlareProvider>
    );
  }
  const r = mount(<App />);
  act(() => {
    store.show(<View testID="toast" />, { id: 'a' });
  });
  act(() => reanimated.flush());
  const timings = reanimated.timings.length;

  const sheet = document.body.querySelector('section')!;
  const nested = sheet.querySelector('[data-skia="canvas"]')!;
  const root = [...r.container.querySelectorAll('[data-skia="canvas"]')].find(
    (canvas) => canvas !== nested,
  )!;
  const host = find('toast')!.parentElement!;
  // In the overlay layer of the modal's own provider, not in the root one.
  expect(sheet.lastElementChild!.contains(host)).toBe(true);
  expect(r.container.lastElementChild!.contains(host)).toBe(false);

  act(() => store.dismiss('a'));
  await settle();

  expectSameNodes(skia.captured, [host.parentElement]);
  expect(layers).toHaveLength(1);
  expect(nested.querySelector('[data-fx-layer]')).not.toBeNull();
  expectSameNode(root.querySelector('[data-fx-layer]'), null);
  expect(reanimated.timings).toHaveLength(timings);

  firstFrame(layers[0]!);
  expectSameNode(find('toast'), null);
  done(layers[0]!, true);
  expectSameNode(nested.querySelector('[data-fx-layer]'), null);
  expect(skia.captured).toHaveLength(1);
  expect(find('inside')).not.toBeNull();
});
