import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { act, type ReactNode, StrictMode, useState } from 'react';
import { fade, flip, presetDuration, shatter } from '../../src/core/presets';
import type { FlareModalProps } from '../../src/dom/modal';
import type { ToastStore } from '../../src/runtime/toast-store';
import type { WebRasterizer } from '../../src/web/capture';
import {
  createMounter,
  expectNotSameNode,
  expectSameNode,
  expectSameNodes,
  flushFrames,
  installDom,
} from '../support/dom';
import { finishAnimations, forbidNativeModules } from '../support/dom-harness';
import { installFakeAnimate } from '../support/fake-animate';
import { staticReducedMotion } from '../support/fakes';
import { type MockKit, makeMockKit } from '../support/mock-kit';
import { settle } from '../support/run';

installDom();
const waapi = installFakeAnimate();

/** Every module `./dom` must never load that was asked for anyway. */
const forbiddenLoads = forbidNativeModules();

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

const { FlareModal, FlareProvider, FlareToaster, createToastStore } = await import('../../src/dom');
const { FlareFxHost } = await import('../../src/fx.web');
const { setWebRasterizer } = await import('../../src/web/capture');

/** A raster result: only its size is read before it reaches CanvasKit. */
const raster = { width: 200, height: 80 } as HTMLCanvasElement;
const rasterizer = mock<WebRasterizer>(() => Promise.resolve(raster));

let kit: MockKit = makeMockKit();
const { mount, unmountAll } = createMounter();
const still = staticReducedMotion(false);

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

/** Runs every animation that is still playing to its end. */
const finishAll = (): Promise<void> =>
  finishAnimations(waapi.animations.filter((a) => !a.calls.includes('cancel')));

/** A click that lands on `el` itself. */
const click = (el: Element): void => {
  act(() => {
    el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  });
};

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
  unmountAll();
  setWebRasterizer(null);
});

test('a visible modal is a dialog shown with showModal(), in place, around a backdrop and its children', () => {
  const showModal = spyOn(HTMLDialogElement.prototype, 'showModal');
  try {
    const r = mount(tree());
    expectSameNode(dialog()!.parentElement, r.container);
    expect(showModal).toHaveBeenCalledTimes(1);
  } finally {
    showModal.mockRestore();
  }

  const el = dialog()!;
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
  await finishAnimations(waapi.liveOn(backdrop()));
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

test('aria-label, aria-labelledby and aria-describedby name the dialog, and className styles the content', () => {
  mount(
    tree({
      'aria-label': 'Delete the file',
      'aria-labelledby': 'title',
      'aria-describedby': 'body',
      className: 'card wide',
    }),
  );
  const el = dialog()!;
  expect(el.getAttribute('aria-label')).toBe('Delete the file');
  expect(el.getAttribute('aria-labelledby')).toBe('title');
  expect(el.getAttribute('aria-describedby')).toBe('body');
  expect(content().className).toBe('card wide');
  expect(el.hasAttribute('class')).toBe(false);
  expect(backdrop().hasAttribute('class')).toBe(false);
  for (const part of [backdrop(), content()]) {
    expect(part.hasAttribute('aria-label')).toBe(false);
    expect(part.hasAttribute('aria-labelledby')).toBe(false);
    expect(part.hasAttribute('aria-describedby')).toBe(false);
  }
});

test('a modal given no name and no className has none of the attributes', () => {
  mount(tree());
  const el = dialog()!;
  expect(el.hasAttribute('aria-label')).toBe(false);
  expect(el.hasAttribute('aria-labelledby')).toBe(false);
  expect(el.hasAttribute('aria-describedby')).toBe(false);
  expect(content().hasAttribute('class')).toBe(false);
});

test('a click on the backdrop does nothing by default', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose }));
  await finishAll();
  const before = waapi.animations.length;

  click(backdrop());
  expect(exiting(content())).toBe(false);
  expect(exiting(backdrop())).toBe(false);
  expect(waapi.animations).toHaveLength(before);
  await finishAll();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()!.open).toBe(true);
});

test('with dismissOnBackdrop a click on the backdrop plays the exit, then closes and returns focus', async () => {
  const opener = document.createElement('button');
  document.body.appendChild(opener);
  opener.focus();
  let closed = 0;
  function App(): ReactNode {
    const [visible, setVisible] = useState(true);
    return tree({
      visible,
      dismissOnBackdrop: true,
      onClose() {
        closed++;
        setVisible(false);
      },
    });
  }
  mount(<App />);
  await finishAll();
  const el = dialog()!;
  inside()!.focus();
  const before = waapi.animations.length;

  click(backdrop());
  expect(el.open).toBe(true);
  expect(el.isConnected).toBe(true);
  expect(exiting(content())).toBe(true);
  expect(exiting(backdrop())).toBe(true);
  expect(waapi.animations.length).toBeGreaterThan(before);
  expect(closed).toBe(0);

  // The backdrop alone does not end it.
  await finishAnimations(waapi.liveOn(backdrop()));
  expect(closed).toBe(0);
  expect(el.isConnected).toBe(true);

  await finishAll();
  expect(closed).toBe(1);
  expect(el.open).toBe(false);
  expect(el.isConnected).toBe(false);
  expectSameNode(dialog(), null);
  expectSameNode(document.activeElement, opener);
  opener.remove();
});

test('a second backdrop click while the modal exits does not call onClose again', async () => {
  let closed = 0;
  function App(): ReactNode {
    const [visible, setVisible] = useState(true);
    return tree({
      visible,
      dismissOnBackdrop: true,
      onClose() {
        closed++;
        setVisible(false);
      },
    });
  }
  mount(<App />);
  await finishAll();

  click(backdrop());
  expect(exiting(backdrop())).toBe(true);
  const during = waapi.animations.length;
  click(backdrop());
  expect(waapi.animations).toHaveLength(during);
  expect(closed).toBe(0);

  await finishAll();
  expect(closed).toBe(1);
  expectSameNode(dialog(), null);
});

test('with dismissOnBackdrop a click in the content does not close the modal', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose, dismissOnBackdrop: true }));
  await finishAll();
  const before = waapi.animations.length;

  click(inside()!);
  click(content());
  expect(exiting(content())).toBe(false);
  expect(waapi.animations).toHaveLength(before);
  await finishAll();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()!.open).toBe(true);
});

test('with dismissOnBackdrop a click whose target is the dialog itself does not close the modal', async () => {
  const onClose = mock(() => {});
  mount(tree({ onClose, dismissOnBackdrop: true }));
  await finishAll();
  const before = waapi.animations.length;

  // As the click of a drag that starts in the content and ends over the backdrop: its target is
  // the ancestor both have in common.
  click(dialog()!);
  expect(exiting(content())).toBe(false);
  expect(exiting(backdrop())).toBe(false);
  expect(waapi.animations).toHaveLength(before);
  await finishAll();
  expect(onClose).not.toHaveBeenCalled();
  expect(dialog()!.open).toBe(true);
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
  // In document order: the nested host's canvas, inside the dialog, then the root host's.
  const [nested, root, ...others] = document.body.querySelectorAll('canvas');
  expectSameNodes(others, []);
  expectSameNode(nested?.parentElement, el);
  expectSameNode(root?.parentElement, document.body);
  if (nested === undefined || root === undefined) throw new Error('a host has no canvas');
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
  await finishAnimations(waapi.liveOn(backdrop()));
  expect(el.isConnected).toBe(true);
  expect(nested.isConnected).toBe(true);

  await flushFrames(Math.ceil(presetDuration(shatter()) * 60) + 2);
  expect(el.isConnected).toBe(false);
  expect(nested.isConnected).toBe(false);
  expect(root.isConnected).toBe(true);
  expect(forbiddenLoads).toEqual([]);
});

const page = (): HTMLElement => document.documentElement;

/** The inline styles of the root element and the body: `null` is no `style` attribute at all. */
const pageStyles = (): (string | null)[] => [
  page().getAttribute('style'),
  document.body.getAttribute('style'),
];

const locked = (): boolean =>
  page().style.getPropertyValue('overflow-x') === 'hidden' &&
  page().style.getPropertyValue('overflow-y') === 'hidden';

/**
 * Gives the root element the widths of a page whose scrollbar is 15 px wide. Its box is 985 wide
 * while the page scrolls, or while what `keepsGutter` answers holds, and 1000 otherwise. Its
 * `clientWidth` is the same, unless `clientWidthSeesGutter` is `false`: then it is 1000 whenever
 * the page is locked, as in Chromium, which leaves a kept gutter out of the box but not out of
 * `clientWidth`. Returns what undoes it.
 */
const withScrollbar = (
  keepsGutter: (style: CSSStyleDeclaration) => boolean,
  clientWidthSeesGutter = true,
): (() => void) => {
  const box = (): number => (!locked() || keepsGutter(page().style) ? 985 : 1000);
  Object.defineProperty(page(), 'clientWidth', {
    configurable: true,
    get: () => (locked() && !clientWidthSeesGutter ? 1000 : box()),
  });
  Object.defineProperty(page(), 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(0, 0, box(), 900),
  });
  return () => {
    Reflect.deleteProperty(page(), 'clientWidth');
    Reflect.deleteProperty(page(), 'getBoundingClientRect');
  };
};

test('without lockScroll the modal sets no style on the page, open, exiting or gone', async () => {
  expect(pageStyles()).toEqual([null, null]);
  const r = mount(tree());
  await finishAll();
  expect(pageStyles()).toEqual([null, null]);

  r.rerender(tree({ visible: false }));
  expect(pageStyles()).toEqual([null, null]);
  await finishAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll holds the page from when the modal shows until its exit has ended', async () => {
  const r = mount(tree({ lockScroll: true }));
  expect(locked()).toBe(true);
  // From script, on the root element alone: no style element, and nothing on the body.
  expect(document.querySelectorAll('style')).toHaveLength(0);
  expect(document.body.getAttribute('style')).toBeNull();
  // No scrollbar gave up any width, so there is none to keep.
  expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('');
  expect(page().style.getPropertyValue('padding-right')).toBe('');
  await finishAll();
  expect(locked()).toBe(true);

  r.rerender(tree({ lockScroll: true, visible: false }));
  expect(locked()).toBe(true);
  // The backdrop alone does not end the exit.
  await finishAnimations(waapi.liveOn(backdrop()));
  expect(dialog()!.isConnected).toBe(true);
  expect(locked()).toBe(true);

  await finishAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll is released after an exit the user asked for with Escape', async () => {
  function App(): ReactNode {
    const [visible, setVisible] = useState(true);
    return tree({ visible, lockScroll: true, onClose: () => setVisible(false) });
  }
  mount(<App />);
  await finishAll();

  cancel();
  expect(locked()).toBe(true);
  await finishAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll is released when the browser closes the dialog itself', async () => {
  function App(): ReactNode {
    const [visible, setVisible] = useState(true);
    return tree({ visible, lockScroll: true, onClose: () => setVisible(false) });
  }
  mount(<App />);
  await finishAll();
  expect(locked()).toBe(true);

  act(() => {
    dialog()!.close();
  });
  await closeTasks();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll is released when the modal unmounts while it is open', async () => {
  mount(tree({ lockScroll: true }));
  await finishAll();
  expect(locked()).toBe(true);

  unmountAll();
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll is released when the modal unmounts during its exit', async () => {
  const r = mount(tree({ lockScroll: true }));
  await finishAll();

  r.rerender(tree({ lockScroll: true, visible: false }));
  expect(exiting(content())).toBe(true);
  expect(locked()).toBe(true);

  unmountAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('lockScroll follows the prop while the modal is open', async () => {
  const r = mount(tree());
  await finishAll();
  const el = dialog()!;

  r.rerender(tree({ lockScroll: true }));
  expect(locked()).toBe(true);
  r.rerender(tree());
  expect(pageStyles()).toEqual([null, null]);
  // The dialog was not shown anew for it.
  expectSameNode(dialog(), el);
  expect(el.open).toBe(true);
});

test('StrictMode leaves one hold on the page, which the exit releases', async () => {
  const r = mount(<StrictMode>{tree({ lockScroll: true })}</StrictMode>);
  await finishAll();
  expect(locked()).toBe(true);

  r.rerender(<StrictMode>{tree({ lockScroll: true, visible: false })}</StrictMode>);
  await finishAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('nested modals release the page with the last one, and its own inline styles come back', async () => {
  // What the page set itself: one of the two overflows, with a priority, and something unrelated.
  page().style.setProperty('overflow-y', 'scroll', 'important');
  page().style.setProperty('color', 'red');
  const own = page().getAttribute('style');
  const both = (outer: boolean, inner: boolean): ReactNode => (
    <FlareProvider reducedMotion={still}>
      <FlareModal visible={outer} onClose={() => {}} lockScroll>
        <button type="button" data-testid="outer" />
        <FlareModal visible={inner} onClose={() => {}} lockScroll>
          <button type="button" data-testid="inner" />
        </FlareModal>
      </FlareModal>
    </FlareProvider>
  );
  try {
    const r = mount(both(true, true));
    await finishAll();
    expect(document.body.querySelectorAll('dialog')).toHaveLength(2);
    expect(locked()).toBe(true);
    expect(page().style.getPropertyValue('color')).toBe('red');

    r.rerender(both(true, false));
    await finishAll();
    expect(document.body.querySelectorAll('dialog')).toHaveLength(1);
    expect(locked()).toBe(true);

    r.rerender(both(false, false));
    await finishAll();
    expectSameNode(dialog(), null);
    expect(page().getAttribute('style')).toBe(own);
    expect(page().style.getPropertyValue('overflow-y')).toBe('scroll');
    expect(page().style.getPropertyPriority('overflow-y')).toBe('important');
    expect(page().style.getPropertyValue('overflow-x')).toBe('');
  } finally {
    page().removeAttribute('style');
  }
});

test('two modals side by side release the page with the last one, whichever goes first', async () => {
  const both = (first: boolean, second: boolean): ReactNode => (
    <FlareProvider reducedMotion={still}>
      {modal({ visible: first, lockScroll: true })}
      {modal({ visible: second, lockScroll: true })}
    </FlareProvider>
  );
  const r = mount(both(true, true));
  await finishAll();

  r.rerender(both(false, true));
  await finishAll();
  expect(document.body.querySelectorAll('dialog')).toHaveLength(1);
  expect(locked()).toBe(true);

  r.rerender(both(false, false));
  await finishAll();
  expectSameNode(dialog(), null);
  expect(pageStyles()).toEqual([null, null]);
});

test('where the scrollbar takes up space, lockScroll keeps that space as a stable gutter', async () => {
  const undo = withScrollbar((style) => style.getPropertyValue('scrollbar-gutter') === 'stable');
  try {
    const r = mount(tree({ lockScroll: true }));
    expect(locked()).toBe(true);
    expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('stable');
    expect(page().style.getPropertyValue('padding-right')).toBe('');
    expect(page().clientWidth).toBe(985);

    r.rerender(tree({ lockScroll: true, visible: false }));
    await finishAll();
    expect(pageStyles()).toEqual([null, null]);
  } finally {
    undo();
  }
});

test('lockScroll keeps the gutter where clientWidth does not show it, as in Chromium', async () => {
  const stable = (style: CSSStyleDeclaration): boolean =>
    style.getPropertyValue('scrollbar-gutter').startsWith('stable');
  const undo = withScrollbar(stable, false);
  try {
    const r = mount(tree({ lockScroll: true }));
    expect(locked()).toBe(true);
    expect(page().clientWidth).toBe(1000);
    expect(page().getBoundingClientRect().width).toBe(985);
    expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('stable');
    expect(page().style.getPropertyValue('padding-right')).toBe('');

    r.rerender(tree({ lockScroll: true, visible: false }));
    await finishAll();
    expect(pageStyles()).toEqual([null, null]);
  } finally {
    undo();
  }
});

test('lockScroll leaves a page alone that keeps a gutter of its own on both edges', async () => {
  page().style.setProperty('scrollbar-gutter', 'stable both-edges');
  const own = page().getAttribute('style');
  const undo = withScrollbar(
    (style) => style.getPropertyValue('scrollbar-gutter') === 'stable both-edges',
    false,
  );
  try {
    const r = mount(tree({ lockScroll: true }));
    expect(locked()).toBe(true);
    expect(page().getBoundingClientRect().width).toBe(985);
    expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('stable both-edges');
    expect(page().style.getPropertyValue('padding-right')).toBe('');

    r.rerender(tree({ lockScroll: true, visible: false }));
    await finishAll();
    expect(page().getAttribute('style')).toBe(own);
  } finally {
    undo();
    page().removeAttribute('style');
  }
});

test('lockScroll pads a centred page of a set width, whose box moves but does not grow', async () => {
  // As WebKit does with `html { max-width: 800px; margin: 0 auto }`: it drops the gutter.
  Object.defineProperty(page(), 'clientWidth', {
    configurable: true,
    get: () => (locked() ? 1000 : 985),
  });
  Object.defineProperty(page(), 'getBoundingClientRect', {
    configurable: true,
    value: () => new DOMRect(locked() ? 100 : 92.5, 0, 800, 900),
  });
  try {
    const r = mount(tree({ lockScroll: true }));
    expect(locked()).toBe(true);
    expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('');
    expect(page().style.getPropertyValue('padding-right')).toBe('15px');

    r.rerender(tree({ lockScroll: true, visible: false }));
    await finishAll();
    expect(pageStyles()).toEqual([null, null]);
  } finally {
    Reflect.deleteProperty(page(), 'clientWidth');
    Reflect.deleteProperty(page(), 'getBoundingClientRect');
  }
});

test('in a browser that keeps no gutter, lockScroll pads the page by the width of the scrollbar', async () => {
  page().style.setProperty('scrollbar-gutter', 'auto');
  page().style.setProperty('padding-right', '5px');
  const own = page().getAttribute('style');
  const undo = withScrollbar(() => false);
  try {
    const r = mount(tree({ lockScroll: true }));
    expect(locked()).toBe(true);
    // The gutter that kept nothing is not left behind: the page's own value is back.
    expect(page().style.getPropertyValue('scrollbar-gutter')).toBe('auto');
    expect(page().style.getPropertyValue('padding-right')).toBe('20px');

    r.rerender(tree({ lockScroll: true, visible: false }));
    await finishAll();
    expect(page().getAttribute('style')).toBe(own);
  } finally {
    undo();
    page().removeAttribute('style');
  }
});
