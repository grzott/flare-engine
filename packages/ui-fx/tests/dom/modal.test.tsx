import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { fade, flip, presetDuration, shatter } from '../../src/core/presets';
import type { FlareModalProps } from '../../src/runtime/modal';
import type { ToastStore } from '../../src/runtime/toast-store';
import type { WebRasterizer } from '../../src/web/capture';
import { settle } from '../fx/native/support';
import {
  expectNotSameNode,
  expectSameNode,
  expectSameNodes,
  flushFrames,
  installDom,
  type Rendered,
  render,
} from '../support/dom';
import { type FakeAnimation, installFakeAnimate } from '../support/fake-animate';
import { staticReducedMotion } from '../support/fakes';
import { type MockKit, makeMockKit } from '../support/mock-kit';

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

// A browser fires `close` from a task queued by `close()`; happy-dom fires it inside the call.
const closeNow = HTMLDialogElement.prototype.close;
HTMLDialogElement.prototype.close = function (this: HTMLDialogElement, returnValue?: string) {
  const dispatch = this.dispatchEvent;
  this.dispatchEvent = (event) => {
    if (event.type !== 'close') return dispatch.call(this, event);
    setTimeout(() => dispatch.call(this, event), 0);
    return true;
  };
  try {
    closeNow.call(this, returnValue);
  } finally {
    Reflect.deleteProperty(this, 'dispatchEvent');
  }
};

/** Lets the `close` events queued so far be fired. */
const closeTasks = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const { FlareFxHost, FlareModal, FlareProvider, FlareToaster, createToastStore } = await import(
  '../../src/dom'
);
const { setWebRasterizer } = await import('../../src/web/capture');

/** A raster result: only its size is read before it reaches CanvasKit. */
const raster = { width: 200, height: 80 } as HTMLCanvasElement;
const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster));

let kit: MockKit = makeMockKit();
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
    {props.children ?? <button type="button" data-testid="inside" />}
  </FlareModal>
);

const tree = (props: Props = {}): ReactNode => (
  <FlareProvider reducedMotion={still}>{modal(props)}</FlareProvider>
);

const dialog = (): HTMLDialogElement | null => document.body.querySelector('dialog');

const inside = (): HTMLElement | null => document.body.querySelector('[data-testid="inside"]');

/** The element the modal animates around its children. */
const content = (): HTMLElement => inside()!.parentElement!;

const backdrop = (): HTMLElement => dialog()!.firstElementChild as HTMLElement;

const exiting = (el: Element): boolean => el.getAttribute('aria-hidden') === 'true';

/** Runs the animations to their end and lets the driver hear of it. */
const finish = async (animations: FakeAnimation[]): Promise<void> => {
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
};

/** Runs every animation that is still playing to its end. */
const finishAll = (): Promise<void> =>
  finish(waapi.animations.filter((a) => !a.calls.includes('cancel')));

/** What Escape does to an open dialog. */
const cancel = (): Event => {
  const event = new Event('cancel', { cancelable: true });
  act(() => {
    dialog()!.dispatchEvent(event);
  });
  return event;
};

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
  for (const r of rendered.splice(0)) r.unmount();
  setWebRasterizer(null);
});

test('a visible modal is a dialog shown with showModal(), in place, around a backdrop and its children', () => {
  const showModal = spyOn(HTMLDialogElement.prototype, 'showModal');
  const r = mount(tree());

  const el = dialog()!;
  expectSameNode(el.parentElement, r.container);
  expect(showModal).toHaveBeenCalledTimes(1);
  showModal.mockRestore();
  expect(el.open).toBe(true);
  expect(el.style.background).toBe('transparent');
  expect(backdrop().style.backgroundColor.replaceAll(' ', '')).toBe('rgba(0,0,0,0.6)');
  expect(backdrop().style.position).toBe('fixed');
  expectSameNode(content().parentElement, el);
  // The enter of each: animations that were never cancelled.
  expect(waapi.liveOn(content()).length).toBeGreaterThan(0);
  expect(waapi.liveOn(backdrop()).length).toBeGreaterThan(0);
  expect(forbiddenLoads).toEqual([]);
});

test('a modal that is not visible renders nothing', () => {
  mount(tree({ visible: false }));
  expectSameNode(dialog(), null);
  expect(waapi.animations).toHaveLength(0);
});

test('backdropOpacity sets how dark the backdrop is', () => {
  mount(tree({ backdropOpacity: 0.25 }));
  expect(backdrop().style.backgroundColor.replaceAll(' ', '')).toBe('rgba(0,0,0,0.25)');
});

test('visible=false keeps the modal mounted until the exit ends', async () => {
  const onClose = mock(() => {});
  const r = mount(tree({ onClose }));
  await finishAll();
  const el = dialog()!;
  const before = waapi.animations.length;

  r.rerender(tree({ onClose, visible: false }));
  expect(el.isConnected).toBe(true);
  expect(el.open).toBe(true);
  expect(exiting(content())).toBe(true);
  expect(exiting(backdrop())).toBe(true);
  expect(waapi.animations.length).toBeGreaterThan(before);

  // The backdrop alone does not end it.
  await finish(waapi.liveOn(backdrop()));
  expect(el.isConnected).toBe(true);

  await finishAll();
  expect(el.isConnected).toBe(false);
  expect(el.open).toBe(false);
  // The caller closed it, so there is nothing to tell them.
  expect(onClose).not.toHaveBeenCalled();
});

test('a modal made visible again while it exits stays', async () => {
  const r = mount(tree());
  await finishAll();
  const el = dialog()!;

  r.rerender(tree({ visible: false }));
  r.rerender(tree());
  await finishAll();
  expectSameNode(dialog(), el);
  expect(el.open).toBe(true);
  expect(exiting(content())).toBe(false);
});

test('Escape is prevented and routed through the exit, then the dialog closes and onClose is called', async () => {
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
  await finishAll();
  const el = dialog()!;

  const event = cancel();
  expect(event.defaultPrevented).toBe(true);
  expect(el.open).toBe(true);
  expect(exiting(content())).toBe(true);
  expect(closed).toBe(0);

  await finishAll();
  expect(closed).toBe(1);
  expect(el.open).toBe(false);
  expect(el.isConnected).toBe(false);
});

test('a cancel that bubbles from inside the modal, as from a file input, is left alone', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  await finishAll();
  const before = waapi.animations.length;

  const event = new Event('cancel', { bubbles: true, cancelable: true });
  act(() => {
    inside()!.dispatchEvent(event);
  });
  expect(event.defaultPrevented).toBe(false);
  expect(exiting(content())).toBe(false);
  expect(waapi.animations).toHaveLength(before);

  await finishAll();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()!.open).toBe(true);
});

test('a close that bubbles from inside the modal is not the dialog’s own', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  await finishAll();

  // The dialog's own `close` counts once it is no longer open, so this one is told apart by its
  // target alone.
  dialog()!.removeAttribute('open');
  act(() => {
    inside()!.dispatchEvent(new Event('close', { bubbles: true }));
  });
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()).not.toBeNull();
});

const FLIP_POSE =
  'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(90deg) rotate(0deg) scale(1)';

test('by default the content slides up 24 px and the backdrop fades in from nothing', () => {
  mount(tree());
  const [move] = waapi.liveOn(content());
  expect(move!.keyframes[0]!.transform).toBe('translate(0px, 24px) rotate(0deg) scale(1)');
  expect(content().style.transformOrigin).toBe('');
  const [still, paint] = waapi.liveOn(backdrop());
  expect(still!.keyframes[0]!.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
  expect(paint!.keyframes[0]!.opacity).toBe(0);
});

test('enter is played by the content and backdrop by the backdrop, forwards and back', async () => {
  const props: Props = { enter: flip(), backdrop: fade({ opacity: 0.5, duration: 0.75 }) };
  const r = mount(tree(props));

  expect(content().style.transformOrigin).toBe('50% 50%');
  expect(waapi.liveOn(content())[0]!.keyframes[0]!.transform).toBe(FLIP_POSE);
  expect(backdrop().style.transformOrigin).toBe('');
  const [, paint] = waapi.liveOn(backdrop());
  expect(paint!.keyframes[0]!.opacity).toBe(0.5);
  expect(paint!.options.duration).toBe(750);

  await finishAll();
  waapi.reset();
  r.rerender(tree({ ...props, visible: false }));
  const [, back] = waapi.liveOn(backdrop());
  expect(back!.keyframes.at(-1)!.opacity).toBe(0.5);
  expect(back!.options.duration).toBe(750);
});

test('a caller that keeps the modal visible after onClose gets it back, entering', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  await finishAll();
  const el = dialog()!;

  cancel();
  await finishAll();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(el.isConnected).toBe(false);
  const again = dialog()!;
  expect(again.open).toBe(true);
  expect(exiting(content())).toBe(false);
  expect(waapi.liveOn(content()).length).toBeGreaterThan(0);
});

test('a dialog the browser closed itself ends the modal at once', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  await finishAll();

  // As a `<form method="dialog">` inside it does.
  act(() => {
    dialog()!.close();
  });
  // Not before the browser says so.
  expect(onClose).not.toHaveBeenCalled();
  await closeTasks();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test('focus returns to the opener when the modal has closed', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  expectSameNode(document.activeElement, opener);

  const r = mount(tree());
  await finishAll();
  inside()!.focus();
  expectSameNode(document.activeElement, inside());

  r.rerender(tree({ visible: false }));
  expectNotSameNode(document.activeElement, opener);
  await finishAll();
  expectSameNode(dialog(), null);
  expectSameNode(document.activeElement, opener);
  opener.remove();
});

test('StrictMode shows one open dialog, and closing it still returns focus', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  const onClose = mock(() => {});
  const r = mount(<StrictMode>{tree({ onClose })}</StrictMode>);
  await finishAll();
  expect(document.body.querySelectorAll('dialog')).toHaveLength(1);
  expect(dialog()!.open).toBe(true);
  expect(exiting(content())).toBe(false);

  // The `close` of the first of the two times the ref ran arrives once the dialog shows again.
  await closeTasks();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()!.open).toBe(true);
  expect(exiting(content())).toBe(false);

  r.rerender(<StrictMode>{tree({ onClose, visible: false })}</StrictMode>);
  await finishAll();
  expectSameNode(dialog(), null);
  expectSameNode(document.activeElement, opener);
  opener.remove();
});

test('a toaster inside the modal draws in the dialog, not in document.body', () => {
  const store: ToastStore = createToastStore();
  mount(
    tree({
      children: (
        <>
          <button type="button" data-testid="inside" />
          <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} />
        </>
      ),
    }),
  );
  act(() => {
    store.show(<span data-toast="a" />, { id: 'a' });
  });

  const toaster = document.body.querySelector('[data-flare-toaster]')!;
  expectSameNode(toaster.parentElement, dialog());
});

test('without an FX host the modal mounts none, and a shatter exit plays its live fallback', async () => {
  const r = mount(tree({ exit: shatter() }));
  await finishAll();
  expect(document.body.querySelectorAll('canvas')).toHaveLength(0);

  r.rerender(tree({ exit: shatter(), visible: false }));
  await settle();
  expect(rasterizer).not.toHaveBeenCalled();
  await finishAll();
  expectSameNode(dialog(), null);
});

test('a shatter exit inside the modal draws on the nested host, whose canvas is in the dialog', async () => {
  const hosted = (props: Props): ReactNode => (
    <FlareProvider reducedMotion={still}>
      <FlareFxHost canvasKit={kit.kit}>{modal({ exit: shatter(), ...props })}</FlareFxHost>
    </FlareProvider>
  );
  const r = mount(hosted({}));
  await finishAll();
  const el = dialog()!;
  const canvases = [...document.body.querySelectorAll('canvas')];
  expect(canvases).toHaveLength(2);
  const root = canvases.find((canvas) => canvas.parentElement === document.body)!;
  const nested = canvases.find((canvas) => canvas.parentElement === el)!;
  expect(root).toBeDefined();
  expect(nested).toBeDefined();
  expect(nested.style.position).toBe('fixed');
  expect(nested.style.pointerEvents).toBe('none');
  const card = content();

  r.rerender(hosted({ visible: false }));
  await settle();
  expect(rasterizer).toHaveBeenCalledTimes(1);
  expectSameNode(rasterizer.mock.calls[0]?.[0], card);

  await flushFrames(1);
  expect(kit.callsOf('drawAtlas')).toHaveLength(1);
  // The only surface made is the nested canvas's: the root host drew nothing.
  expectSameNodes(kit.surfaces, [nested]);
  // The modal outlives the handoff: its host is what draws the shards.
  await finish(waapi.liveOn(backdrop()));
  expect(el.isConnected).toBe(true);
  expect(nested.isConnected).toBe(true);

  await flushFrames(Math.ceil(presetDuration(shatter()) * 60) + 2);
  expect(el.isConnected).toBe(false);
  expect(nested.isConnected).toBe(false);
  expect(root.isConnected).toBe(true);
  expect(forbiddenLoads).toEqual([]);
});
