import { afterEach, beforeEach, expect, jest, mock, test } from 'bun:test';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { fade, shatter, slide } from '../../src/core/presets';
import type { FlareModalProps } from '../../src/runtime/modal';
import type { FlareContextValue } from '../../src/runtime/provider-context';
import { done, firstFrame } from '../fx/native/support';
import { ContextProbe } from '../support/context-probe';
import { expectNotSameNode, expectSameNode, installDom, type Rendered } from '../support/dom';
import { advance } from '../support/fake-timers';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMockImage, installSkiaMock } from '../support/mock-skia';
import { createMounts, layOutModal, markLayerEffects } from '../support/rn-harness';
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

const still = staticReducedMotion(false);

const { mount, unmountNow, unmountAll } = createMounts();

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

/** Mounts `el` and gives its modal the size of the window, so that it shows on Android. */
const show = (el: ReactNode): Rendered => {
  const r = mount(el);
  layOutModal(sheet());
  return r;
};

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
  unmountAll();
  jest.useRealTimers();
});

test('a visible modal is a transparent Modal with no animation of its own, around a backdrop and its children', () => {
  show(tree());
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
  const r = show(tree());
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
  const r = show(tree(props));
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
  rn.platform.OS = 'ios';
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
  show(tree({ backdropOpacity: 0.25 }));
  expect(flat(rn.props(backdrop()).style).backgroundColor).toBe('rgba(0, 0, 0, 0.25)');
});

test('visible=false keeps the modal mounted until the exit ends', () => {
  const onClose = mock(() => {});
  const r = show(tree({ onClose }));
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
  const r = show(tree());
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
  show(<App />);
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
  show(tree({ onClose }));
  flush();
  const first = sheet();

  back();
  flush();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(sheet()).not.toBeNull();
  expectNotSameNode(sheet(), first);
  layOutModal(sheet());
  expect(exiting(content())).toBe(false);
});

test('StrictMode changes nothing: the modal shows, and exits once', () => {
  const onClose = mock(() => {});
  const r = show(<StrictMode>{tree({ onClose })}</StrictMode>);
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
  const r = show(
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
  show(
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
  const { layers, effects } = markLayerEffects();
  const hosted = (props: Props): ReactNode => (
    <FlareProvider reducedMotion={still}>
      <NativeFxHost effects={effects}>{modal({ exit: shatter(), ...props })}</NativeFxHost>
    </FlareProvider>
  );
  skia.nextImage = createMockImage(148, 88);
  const r = show(hosted({}));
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

/** Whether the content is rendered, which on Android it is only once the modal shows. */
const shown = (): boolean => inside() !== null;

const hasBackdrop = (): boolean => {
  try {
    backdrop();
    return true;
  } catch {
    return false;
  }
};

test('on Android nothing is rendered in the modal until it is laid out at the size of the window', () => {
  rn.windowSize = { width: 412, height: 914, scale: 2.625, fontScale: 1 };
  mount(tree());
  expect(sheet()).not.toBeNull();
  expect(shown()).toBe(false);
  expect(hasBackdrop()).toBe(false);

  // The window without the system bars.
  layOutModal(sheet(), 412, 838);
  expect(shown()).toBe(false);
  expect(hasBackdrop()).toBe(false);
  expect(reanimated.timings).toEqual([]);

  layOutModal(sheet(), 412, 914);
  expect(shown()).toBe(true);
  // The backdrop is first rendered at its size, and both enters start here.
  expect(flat(rn.props(backdrop()).style)).toMatchObject({ width: 412, height: 914 });
  expect(durationsSince(0)).toEqual([250, 350]);
  expect(poseOf(content())).toEqual({ opacity: 1, translateY: 24 });
});

test('a size within 1 dp of the window is the size of the window', () => {
  mount(tree());
  layOutModal(sheet(), 361.5, 780);
  expect(shown()).toBe(false);

  layOutModal(sheet(), 359.2, 780.9);
  expect(shown()).toBe(true);
});

test('a modal that never gets the size of the window shows 200 ms after it is mounted', () => {
  jest.useFakeTimers();
  mount(tree());
  layOutModal(sheet(), 360, 704);

  advance(199);
  expect(shown()).toBe(false);
  expect(hasBackdrop()).toBe(false);

  advance(1);
  expect(shown()).toBe(true);
  expect(flat(rn.props(backdrop()).style)).toMatchObject({ width: 360, height: 704 });
  expect(reanimated.timings).toHaveLength(2);
});

test('the back button during the wait unmounts the modal and calls onClose once', () => {
  jest.useFakeTimers();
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

  back();
  expectSameNode(sheet(), null);
  expect(closed).toBe(1);
  expect(reanimated.timings).toEqual([]);

  advance(200);
  expectSameNode(sheet(), null);
  expect(closed).toBe(1);
});

test('visible=false during the wait unmounts the modal and does not call onClose', () => {
  jest.useFakeTimers();
  const onClose = mock(() => {});
  const r = mount(tree({ onClose }));

  r.rerender(tree({ onClose, visible: false }));
  expectSameNode(sheet(), null);

  advance(200);
  expectSameNode(sheet(), null);
  expect(onClose).not.toHaveBeenCalled();
});

test('a caller that keeps the modal visible after a back press during the wait gets it back, waiting', () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  const first = sheet();

  back();
  expect(onClose).toHaveBeenCalledTimes(1);
  expectNotSameNode(sheet(), first);
  expect(shown()).toBe(false);

  layOutModal(sheet());
  expect(shown()).toBe(true);
});

test('a modal opened again waits again', () => {
  jest.useFakeTimers();
  const r = show(tree());
  flush();
  r.rerender(tree({ visible: false }));
  flush();
  expectSameNode(sheet(), null);

  r.rerender(tree());
  expect(sheet()).not.toBeNull();
  expect(shown()).toBe(false);
  expect(hasBackdrop()).toBe(false);
  advance(199);
  expect(shown()).toBe(false);

  advance(1);
  expect(shown()).toBe(true);
});

test('a modal that comes back after a back press waits again', () => {
  show(tree());
  flush();

  back();
  flush();
  expect(sheet()).not.toBeNull();
  expect(shown()).toBe(false);

  layOutModal(sheet());
  expect(shown()).toBe(true);
});

test('the timer of the wait is cleared when the modal unmounts, and when it shows', () => {
  jest.useFakeTimers();
  const idle = jest.getTimerCount();
  const r = mount(tree());
  expect(jest.getTimerCount()).toBe(idle + 1);
  unmountNow(r);
  expect(jest.getTimerCount()).toBe(idle);

  show(tree());
  expect(jest.getTimerCount()).toBe(idle);
});

test('StrictMode changes nothing in the wait: one timer, and a back press calls onClose once', () => {
  jest.useFakeTimers();
  const idle = jest.getTimerCount();
  const onClose = mock(() => {});
  const strict = (props: Props): ReactNode => (
    <StrictMode>{tree({ onClose, ...props })}</StrictMode>
  );
  const r = mount(strict({}));
  expect(shown()).toBe(false);
  expect(jest.getTimerCount()).toBe(idle + 1);

  advance(200);
  expect(shown()).toBe(true);
  // StrictMode runs the effects of what mounts twice, so each part starts its enter twice, as
  // in a modal that does not wait.
  expect(reanimated.timings).toHaveLength(4);
  expect(jest.getTimerCount()).toBe(idle);
  flush();
  r.rerender(strict({ visible: false }));
  flush();
  expectSameNode(sheet(), null);
  expect(onClose).not.toHaveBeenCalled();

  r.rerender(strict({}));
  expect(shown()).toBe(false);
  back();
  expect(onClose).toHaveBeenCalledTimes(1);
  r.rerender(strict({ visible: false }));
  expectSameNode(sheet(), null);
  expect(jest.getTimerCount()).toBe(idle);
});

test('a later, smaller size leaves the backdrop and the content mounted', () => {
  jest.useFakeTimers();
  show(tree());
  flush();
  const before = reanimated.timings.length;

  // A keyboard.
  layOutModal(sheet(), 360, 480);
  advance(200);
  expect(shown()).toBe(true);
  expect(flat(rn.props(backdrop()).style)).toMatchObject({ width: 360, height: 480 });
  expect(exiting(content())).toBe(false);
  expect(reanimated.timings).toHaveLength(before);
});

for (const os of ['ios', 'web']) {
  test(`on ${os} the backdrop and the content are rendered at once`, () => {
    jest.useFakeTimers();
    const idle = jest.getTimerCount();
    rn.platform.OS = os;
    mount(tree());

    expect(shown()).toBe(true);
    expect(hasBackdrop()).toBe(true);
    expect(reanimated.timings).toHaveLength(2);
    expect(jest.getTimerCount()).toBe(idle);
  });
}
