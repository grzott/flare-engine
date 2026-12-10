import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactNode, StrictMode, useLayoutEffect, useState } from 'react';
import { fade, shatter, slide } from '../../src/core/presets';
import type { EffectLayerProps, NativeEffects } from '../../src/fx/native/host';
import type { FlareModalProps } from '../../src/runtime/modal';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import { ContextProbe, done, firstFrame } from '../fx/native/support';
import {
  expectNotSameNode,
  expectSameNode,
  installDom,
  type Rendered,
  render,
} from '../support/dom';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { settle } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const skia = installSkiaMock();

// Loaded after the mocks, so neither entry reaches the real `react-native`, Reanimated or Skia.
const { FlareModal, FlareProvider, FlareToaster, createToastStore } = await import(
  '../../src/index'
);
const { NativeFxHost } = await import('../../src/fx/native/host');
const { View } = await import('react-native');

const rendered: Rendered[] = [];
const still = staticReducedMotion(false);

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

type Props = Partial<FlareModalProps>;

const modal = (props: Props = {}): ReactNode => (
  <FlareModal visible onClose={() => {}} {...props}>
    {props.children ?? <View testID="inside" />}
  </FlareModal>
);

const tree = (props: Props = {}): ReactNode => (
  <FlareProvider reducedMotion={still}>{modal(props)}</FlareProvider>
);

/** The mocked `Modal`, which is mounted while the native one is shown. */
const sheet = (): Element | null => document.body.querySelector('section');

const inside = (): Element | null => document.body.querySelector('[data-testid="inside"]');

/** The host view the modal animates around its children. */
const content = (): Element => inside()!.parentElement!;

const flat = (style: unknown): Record<string, unknown> =>
  Object.assign({}, ...[style].flat(Number.POSITIVE_INFINITY));

/** The host view of the backdrop: the one with a colour. */
const backdrop = (): Element => {
  const found = [...sheet()!.querySelectorAll('div')].find((node) => {
    try {
      return 'backgroundColor' in flat(rn.props(node).style);
    } catch {
      return false;
    }
  });
  if (found === undefined) throw new Error('the modal has no backdrop');
  return found;
};

const exiting = (el: Element): boolean => rn.props(el).pointerEvents === 'none';

/** Runs every timing to its end. */
const flush = (): void => {
  act(() => reanimated.flush());
};

/** What the Android back button does to a shown modal. */
const back = (): void => {
  const handler = rn.props(sheet()).onRequestClose;
  if (typeof handler !== 'function') throw new Error('the modal has no onRequestClose');
  act(() => {
    handler();
  });
};

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  skia.reset();
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('a visible modal is a transparent Modal with no animation of its own, around a backdrop and its children', () => {
  mount(tree());
  const props = rn.props(sheet());

  expect(props.visible).toBe(true);
  expect(props.transparent).toBe(true);
  expect(props.animationType).toBe('none');
  expect(sheet()!.contains(inside())).toBe(true);
  expect(flat(rn.props(backdrop()).style).backgroundColor).toBe('rgba(0, 0, 0, 0.6)');
  // The enters of the backdrop and of the content.
  expect(reanimated.timings).toHaveLength(2);
});

interface Pose {
  opacity: number;
  translateY: number;
}

/** Where the animated style of a host puts it now. */
const poseOf = (el: Element): Pose => {
  const style = reanimated.styleOf(rn.props(el).style);
  const transform = style.transform as Record<string, number>[];
  const shift = transform.find((entry) => 'translateY' in entry);
  if (shift === undefined) throw new Error('no translateY in the transform list');
  return { opacity: style.opacity as number, translateY: shift.translateY! };
};

/** Milliseconds of every timing started since `from`, oldest first. */
const durationsSince = (from: number): (number | undefined)[] =>
  reanimated.timings.slice(from).map((timing) => timing.duration);

test('by default the content slides up 24 px in 0.35 s and fades out, over a backdrop that fades', () => {
  const r = mount(tree());
  expect(poseOf(backdrop())).toEqual({ opacity: 0, translateY: 0 });
  expect(poseOf(content())).toEqual({ opacity: 1, translateY: 24 });
  // In mount order: the backdrop's fade, then the content's slide.
  expect(durationsSince(0)).toEqual([250, 350]);

  flush();
  expect(poseOf(backdrop())).toEqual({ opacity: 1, translateY: 0 });
  expect(poseOf(content())).toEqual({ opacity: 1, translateY: 0 });

  r.rerender(tree({ visible: false }));
  expect(durationsSince(2)).toEqual([250, 250]);
  // The end of both exits, before their callbacks unmount the modal.
  act(() => reanimated.advance(1));
  expect(poseOf(backdrop())).toEqual({ opacity: 0, translateY: 0 });
  expect(poseOf(content())).toEqual({ opacity: 0, translateY: 0 });
});

test('enter and exit play on the content, and backdrop on the backdrop both ways', () => {
  const props: Props = {
    enter: fade({ duration: 0.5 }),
    exit: slide({ from: 'top', distance: 40, duration: 0.3 }),
    backdrop: fade({ opacity: 0.5, duration: 0.1 }),
  };
  const r = mount(tree(props));
  expect(poseOf(backdrop())).toEqual({ opacity: 0.5, translateY: 0 });
  expect(poseOf(content())).toEqual({ opacity: 0, translateY: 0 });
  expect(durationsSince(0)).toEqual([100, 500]);
  flush();

  r.rerender(tree({ ...props, visible: false }));
  expect(durationsSince(2)).toEqual([100, 300]);
  act(() => reanimated.advance(1));
  expect(poseOf(backdrop())).toEqual({ opacity: 0.5, translateY: 0 });
  expect(poseOf(content())).toEqual({ opacity: 1, translateY: -40 });
});

test('the backdrop takes the size of the view that fills the modal', () => {
  mount(tree());
  const slot = backdrop().parentElement;
  const props = rn.props(slot);
  expect(props.style).toEqual({ position: 'absolute', left: 0, top: 0, right: 0, bottom: 0 });
  expect(props.pointerEvents).toBe('none');
  expect(flat(rn.props(backdrop()).style)).toMatchObject({ width: 0, height: 0 });

  const onLayout = props.onLayout;
  if (typeof onLayout !== 'function') throw new Error('the slot has no onLayout');
  act(() => {
    onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 780 } } });
  });
  expect(flat(rn.props(backdrop()).style)).toMatchObject({ width: 360, height: 780 });
});

test('a modal that is not visible renders nothing', () => {
  mount(tree({ visible: false }));
  expectSameNode(sheet(), null);
  expect(reanimated.timings).toEqual([]);
});

test('backdropOpacity sets how dark the backdrop is', () => {
  mount(tree({ backdropOpacity: 0.25 }));
  expect(flat(rn.props(backdrop()).style).backgroundColor).toBe('rgba(0, 0, 0, 0.25)');
});

test('visible=false keeps the modal mounted until the exit ends', () => {
  const onClose = mock(() => {});
  const r = mount(tree({ onClose }));
  flush();
  const before = reanimated.timings.length;

  r.rerender(tree({ onClose, visible: false }));
  expect(sheet()).not.toBeNull();
  expect(exiting(content())).toBe(true);
  expect(exiting(backdrop())).toBe(true);
  expect(reanimated.timings).toHaveLength(before + 2);

  flush();
  expectSameNode(sheet(), null);
  // The caller closed it, so there is nothing to tell them.
  expect(onClose).not.toHaveBeenCalled();
});

test('a modal made visible again while it exits stays', () => {
  const r = mount(tree());
  flush();

  r.rerender(tree({ visible: false }));
  r.rerender(tree());
  flush();
  expect(sheet()).not.toBeNull();
  expect(exiting(content())).toBe(false);
});

test('the back button routes through the exit, then onClose is called', () => {
  let closed = 0;
  function App(): ReactNode {
    const [visible, setVisible] = useState(true);
    return tree({
      visible,
      onClose() {
        closed++;
        setVisible(false);
      },
    });
  }
  mount(<App />);
  flush();

  back();
  expect(sheet()).not.toBeNull();
  expect(exiting(content())).toBe(true);
  expect(closed).toBe(0);

  // A second press while it exits changes nothing.
  back();
  flush();
  expect(closed).toBe(1);
  expectSameNode(sheet(), null);
});

test('a caller that keeps the modal visible after onClose gets it back, entering', () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  flush();
  const first = sheet();

  back();
  flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sheet()).not.toBeNull();
  expectNotSameNode(sheet(), first);
  expect(exiting(content())).toBe(false);
});

test('StrictMode changes nothing: the modal shows, and exits once', () => {
  const onClose = mock(() => {});
  const r = mount(<StrictMode>{tree({ onClose })}</StrictMode>);
  flush();
  expect(sheet()).not.toBeNull();
  expect(exiting(content())).toBe(false);

  back();
  flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  r.rerender(<StrictMode>{tree({ onClose, visible: false })}</StrictMode>);
  flush();
  expectSameNode(sheet(), null);
});

test('the modal has an overlay of its own, which a toaster inside it draws in', () => {
  const store = createToastStore();
  const r = mount(
    tree({
      children: (
        <>
          <View testID="inside" />
          <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} />
        </>
      ),
    }),
  );
  act(() => {
    store.show(<View testID="toast" />, { id: 'a' });
  });

  const toast = document.body.querySelector('[data-testid="toast"]')!;
  const rootOverlay = r.container.lastElementChild!;
  expect(sheet()!.lastElementChild!.contains(toast)).toBe(true);
  expect(rootOverlay.contains(toast)).toBe(false);
});

test('the modal keeps the registry, reduced motion and direction of the provider above it', () => {
  let outer: FlareContextValue | null = null;
  let inner: FlareContextValue | null = null;
  mount(
    <FlareProvider reducedMotion={still} rtl>
      <ContextProbe
        onContext={(ctx) => {
          outer = ctx;
        }}
      />
      {modal({
        children: (
          <ContextProbe
            onContext={(ctx) => {
              inner = ctx;
            }}
          />
        ),
      })}
    </FlareProvider>,
  );
  const above = outer as FlareContextValue | null;
  const within = inner as FlareContextValue | null;

  expect(within?.registry).toBe(above?.registry);
  expect(within?.reducedMotion).toBe(still);
  expect(within?.rtl).toBe(true);
  expect(within?.overlay).not.toBeNull();
  // No host above it, so none inside it.
  expect(within?.fx).toBeNull();
  expect(skia.canvas.mounts).toBe(0);
});

test('a shatter exit inside the modal draws on the nested host, not the root host', async () => {
  const layers: EffectLayerProps[] = [];
  // Every preset draws with a layer that leaves a mark in the canvas it is mounted in.
  function MarkLayer(props: EffectLayerProps): ReactNode {
    useLayoutEffect(() => {
      layers.push(props);
    }, [props]);
    return <i data-fx-layer="" />;
  }
  const effects: NativeEffects = () => ({ sprites: () => 0, Layer: MarkLayer });
  const hosted = (props: Props): ReactNode => (
    <FlareProvider reducedMotion={still}>
      <NativeFxHost effects={effects}>{modal({ exit: shatter(), ...props })}</NativeFxHost>
    </FlareProvider>
  );
  skia.nextImage = createMockImage(148, 88);
  const r = mount(hosted({}));
  flush();

  expect(skia.canvas.mounts).toBe(2);
  const nested = sheet()!.querySelector('[data-skia="canvas"]')!;
  const root = [...r.container.querySelectorAll('[data-skia="canvas"]')].find(
    (canvas) => canvas !== nested,
  )!;
  expect(nested).not.toBeNull();
  expect(sheet()!.contains(root)).toBe(false);

  r.rerender(hosted({ visible: false }));
  await settle();
  expect(skia.captured).toHaveLength(1);
  expect(layers).toHaveLength(1);
  expect(nested.querySelector('[data-fx-layer]')).not.toBeNull();
  expectSameNode(root.querySelector('[data-fx-layer]'), null);

  // The modal outlives the handoff: its host is what draws the shards.
  firstFrame(layers[0]!);
  flush();
  expect(sheet()).not.toBeNull();
  expect(nested.querySelector('[data-fx-layer]')).not.toBeNull();

  done(layers[0]!, true);
  expectSameNode(sheet(), null);
  expect(root.isConnected).toBe(true);
});
