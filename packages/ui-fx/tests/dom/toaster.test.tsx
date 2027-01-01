import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { flip, slide } from '../../src/core/presets';
import { FlareContext } from '../../src/runtime/provider-context';
import type { ToastStore } from '../../src/runtime/toast-store';
import type { FlareToasterProps } from '../../src/runtime/toaster';
import { createMounter, expectSameNode, installDom, type Rendered } from '../support/dom';
import { finishAnimations } from '../support/dom-harness';
import { installFakeAnimate } from '../support/fake-animate';
import { advance } from '../support/fake-timers';
import { createTestContext, staticReducedMotion } from '../support/fakes';

installDom();
const waapi = installFakeAnimate();

const { FlareProvider, FlareToaster, createToastStore, toast } = await import('../../src/dom');

let store: ToastStore;

const { mount, unmountAll } = createMounter();

const mountToaster = (props: FlareToasterProps = {}): Rendered =>
  mount(
    <FlareProvider reducedMotion={staticReducedMotion(false)}>
      <FlareToaster store={store} {...props} />
    </FlareProvider>,
  );

const message = (id: string): ReactNode => <span data-toast={id}>{id}</span>;

/** Shows a toast under `id` whose message can be found again. */
const show = (id: string, o: Parameters<ToastStore['show']>[1] = {}, into = store): void => {
  act(() => {
    into.show(message(id), { id, ...o });
  });
};

/** The ids of the toasts under `root`, in document order. */
const toasts = (root: ParentNode = document.body): string[] =>
  [...root.querySelectorAll('[data-toast]')].map((node) => node.getAttribute('data-toast')!);

/** The element of the toast under `id`: the one the toaster animates. */
const toastOf = (id: string): HTMLElement =>
  document.body.querySelector(`[data-toast="${id}"]`)!.parentElement!;

const exiting = (id: string): boolean => toastOf(id).getAttribute('aria-hidden') === 'true';

const ids = (): string[] => store.snapshot().map((record) => record.id);

const pointer = (el: Element, type: 'pointerover' | 'pointerout'): void => {
  act(() => {
    el.dispatchEvent(new PointerEvent(type, { bubbles: true, relatedTarget: null }));
  });
};

/** Focus comes to `el`, or leaves it for `to`: for nothing in the page when `to` is `null`. */
const focus = (el: Element, type: 'focusin' | 'focusout', to: Element | null = null): void => {
  act(() => {
    el.dispatchEvent(new FocusEvent(type, { bubbles: true, relatedTarget: to }));
  });
};

/** The live region of this urgency, of the first toaster under `root`. */
const region = (urgency: 'polite' | 'assertive', root: ParentNode = document.body): HTMLElement =>
  root.querySelector<HTMLElement>(`[data-flare-toast-region="${urgency}"]`)!;

/** What the live region of this urgency holds: the text of each of its messages, in order. */
const announced = (urgency: 'polite' | 'assertive'): string[] =>
  [...region(urgency).children].map((node) => node.textContent);

beforeEach(() => {
  jest.useFakeTimers();
  waapi.reset();
  store = createToastStore();
});

afterEach(() => {
  // Unmounted on the fake clock: the cleanup clears handles that clock gave out.
  unmountAll();
  jest.useRealTimers();
});

test('the toasts are portalled into document.body, in a fixed container at the bottom', () => {
  const r = mountToaster();
  expectSameNode(document.body.querySelector('[data-flare-toaster]'), null);

  show('a');
  expect(toasts(r.container)).toEqual([]);
  const container = document.body.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expectSameNode(container.parentElement, document.body);
  expect(toasts(container)).toEqual(['a']);
  expect(container.style.position).toBe('fixed');
  expect(container.style.flexDirection).toBe('column-reverse');
  expect(container.style.alignItems).toBe('center');
  expect(container.style.gap).toBe('14px');
  expect(container.style.pointerEvents).toBe('none');
  expect(toastOf('a').style.pointerEvents).toBe('auto');
  // The live regions carry the roles: a toast with one of its own would be read twice.
  expect(toastOf('a').getAttribute('role')).toBeNull();
});

test('both live regions are in the document before any toast, and stay when the last has left', async () => {
  const r = mountToaster({ duration: Number.POSITIVE_INFINITY });
  const polite = region('polite');
  const assertive = region('assertive');
  expectSameNode(polite.parentElement, document.body);
  expectSameNode(assertive.parentElement, document.body);
  expect(r.container.querySelector('[data-flare-toast-region]')).toBeNull();
  expect(polite.getAttribute('role')).toBe('status');
  expect(polite.getAttribute('aria-live')).toBe('polite');
  expect(assertive.getAttribute('role')).toBe('alert');
  expect(assertive.getAttribute('aria-live')).toBe('assertive');
  expect(polite.childNodes).toHaveLength(0);
  expect(assertive.childNodes).toHaveLength(0);
  // Read, not seen: clipped to a pixel, and out of the way of the pointer.
  expect(polite.style.position).toBe('fixed');
  expect(polite.style.width).toBe('1px');
  expect(polite.style.overflow).toBe('hidden');
  expect(polite.style.pointerEvents).toBe('none');

  show('a');
  expectSameNode(region('polite'), polite);
  act(() => store.dismiss());
  await finishAnimations(waapi.liveOn(toastOf('a')));
  expect(toasts()).toEqual([]);
  expectSameNode(region('polite'), polite);
  expectSameNode(region('assertive'), assertive);
});

test('an assertive toast goes to the assertive region, and any other to the polite one', () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  show('saved');
  show('failed', { assertive: true });
  show('sent', { assertive: false });
  expect(announced('polite')).toEqual(['saved', 'sent']);
  expect(announced('assertive')).toEqual(['failed']);
  // The toasts themselves stay in the stack, in the order of the store.
  expect(toasts(document.body.querySelector('[data-flare-toaster]')!)).toEqual([
    'saved',
    'failed',
    'sent',
  ]);
  expect(toasts(region('polite'))).toEqual([]);
});

test('a region holds the text of a message, and loses it when the toast is dismissed', () => {
  mountToaster({ duration: 2 });
  // Not written in the JSX: the repo's lint takes text there for React Native text.
  const title = 'Not saved.';
  const action = 'Retry';
  act(() => {
    store.show(
      <p>
        <strong>{title}</strong>
        <button type="button">{action}</button>
      </p>,
      { id: 'a', assertive: true },
    );
  });
  // With a space between the two: read as one run of text they would be one word.
  expect(announced('assertive')).toEqual(['Not saved. Retry']);
  expect(region('assertive').querySelector('button')).toBeNull();

  advance(2000);
  expect(ids()).toEqual([]);
  expect(announced('assertive')).toEqual([]);
});

test('an update of a toast is written again, into the region it now asks for', () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  act(() => {
    store.show('Saving', { id: 'a' });
  });
  const first = region('polite').firstElementChild;
  expect(announced('polite')).toEqual(['Saving']);

  act(() => {
    store.show('Saving', { id: 'a' });
  });
  expect(announced('polite')).toEqual(['Saving']);
  // A new node: a region reads what is added to it, and the same text set again is no addition.
  expect(region('polite').firstElementChild === first).toBe(false);

  act(() => {
    store.show('Not saved', { id: 'a', assertive: true });
  });
  expect(announced('polite')).toEqual([]);
  expect(announced('assertive')).toEqual(['Not saved']);
});

test('a toast waiting behind the visible ones is not written until it shows', () => {
  mountToaster({ visibleToasts: 1, duration: Number.POSITIVE_INFINITY });
  show('a');
  show('b');
  expect(announced('polite')).toEqual(['a']);

  act(() => store.dismiss('a'));
  expect(announced('polite')).toEqual(['b']);
});

test('a message without text writes nothing', () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  act(() => {
    store.show(<img alt="" />, { id: 'a' });
  });
  expect(region('polite').childNodes).toHaveLength(0);
});

test('position picks the edge the stack grows from and the side it keeps to', () => {
  mountToaster({ position: 'top-right', gap: 8 });
  show('a');
  const container = document.body.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expect(container.getAttribute('data-flare-toaster')).toBe('top-right');
  expect(container.style.flexDirection).toBe('column');
  expect(container.style.alignItems).toBe('flex-end');
  expect(container.style.gap).toBe('8px');
});

test('a toast enters with the toaster preset, or with its own', () => {
  mountToaster();
  show('a');
  // A slide and its paint: two animations on the element.
  expect(waapi.liveOn(toastOf('a'))).toHaveLength(2);
  expect(waapi.liveOn(toastOf('a'))[0]!.keyframes[0]!.transform).toBe(
    'translate(0px, 48px) rotate(0deg) scale(1)',
  );

  show('b', { enter: flip() });
  expect(toastOf('b').style.transformOrigin).not.toBe('');
  expect(toastOf('a').style.transformOrigin).toBe('');
});

const FLIP_POSE =
  'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(90deg) rotate(0deg) scale(1)';

test('enter of the toaster is what a toast enters with, unless it has its own', () => {
  mountToaster({ enter: flip() });
  show('a');
  expect(toastOf('a').style.transformOrigin).toBe('50% 50%');
  expect(waapi.liveOn(toastOf('a'))[0]!.keyframes[0]!.transform).toBe(FLIP_POSE);

  show('b', { enter: slide({ from: 'left' }) });
  expect(toastOf('b').style.transformOrigin).toBe('');
  expect(waapi.liveOn(toastOf('b'))[0]!.keyframes[0]!.transform).toBe(
    'translate(-48px, 0px) rotate(0deg) scale(1)',
  );
});

test('exit of the toaster is what a toast exits with, unless it has its own', async () => {
  mountToaster({ exit: flip(), duration: Number.POSITIVE_INFINITY });
  show('a');
  show('b', { exit: slide({ from: 'right' }) });
  await finishAnimations(waapi.animations);
  expect(toastOf('a').style.transformOrigin).toBe('');
  waapi.reset();

  act(() => store.dismiss());
  expect(toastOf('a').style.transformOrigin).toBe('50% 50%');
  expect(waapi.liveOn(toastOf('a'))[0]!.keyframes.at(-1)!.transform).toBe(FLIP_POSE);
  expect(toastOf('b').style.transformOrigin).toBe('');
  expect(waapi.liveOn(toastOf('b'))[0]!.keyframes.at(-1)!.transform).toBe(
    'translate(48px, 0px) rotate(0deg) scale(1)',
  );
});

test('offset is how far the container keeps from its edges, inside the safe area', () => {
  mountToaster({ offset: 32 });
  show('a');
  const { style } = document.body.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expect(style.left).toBe('calc(32px + env(safe-area-inset-left, 0px))');
  expect(style.right).toBe('calc(32px + env(safe-area-inset-right, 0px))');
  expect(style.bottom).toBe('calc(32px + env(safe-area-inset-bottom, 0px))');
  expect(style.top).toBe('');
});

test('a top position keeps the offset from the top, and the default offset is 16', () => {
  mountToaster({ position: 'top-left' });
  show('a');
  const { style } = document.body.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expect(style.top).toBe('calc(16px + env(safe-area-inset-top, 0px))');
  expect(style.left).toBe('calc(16px + env(safe-area-inset-left, 0px))');
  expect(style.bottom).toBe('');
  expect(style.alignItems).toBe('flex-start');
});

test('a -left position keeps the stack to the left', () => {
  mountToaster({ position: 'bottom-left' });
  show('a');
  const container = document.body.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expect(container.style.alignItems).toBe('flex-start');
  expect(container.style.flexDirection).toBe('column-reverse');
});

test('two toasters on one store both show its toasts, each with a timer of its own', () => {
  mount(
    <FlareProvider reducedMotion={staticReducedMotion(false)}>
      <FlareToaster store={store} duration={2} position="top" />
      <FlareToaster store={store} duration={2} position="bottom" />
    </FlareProvider>,
  );
  show('a');
  const top = document.body.querySelector<HTMLElement>('[data-flare-toaster="top"]')!;
  const bottom = document.body.querySelector<HTMLElement>('[data-flare-toaster="bottom"]')!;
  expect(toasts(top)).toEqual(['a']);
  expect(toasts(bottom)).toEqual(['a']);

  // Only the timer of the toast under the pointer stops: the other toaster's still dismisses it.
  pointer(top.querySelector('[data-toast="a"]')!.parentElement!, 'pointerover');
  advance(1999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('a fourth toast waits until one dismisses', async () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  for (const id of ['a', 'b', 'c', 'd']) show(id);
  expect(toasts()).toEqual(['a', 'b', 'c']);

  act(() => store.dismiss('b'));
  expect(toasts()).toEqual(['a', 'b', 'c', 'd']);
  expect(exiting('b')).toBe(true);
  expect(exiting('d')).toBe(false);

  await finishAnimations(waapi.liveOn(toastOf('b')));
  expect(toasts()).toEqual(['a', 'c', 'd']);
});

test('visibleToasts sets how many show at once', () => {
  mountToaster({ visibleToasts: 1, duration: Number.POSITIVE_INFINITY });
  show('a');
  show('b');
  expect(toasts()).toEqual(['a']);
});

test('the exit preset plays before the toast is removed', async () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  show('a');
  const el = toastOf('a');
  await finishAnimations(waapi.liveOn(el));
  const before = waapi.animations.length;

  act(() => store.dismiss('a'));
  expect(el.isConnected).toBe(true);
  expect(exiting('a')).toBe(true);
  expect(el.style.pointerEvents).toBe('none');
  expect(waapi.animations.length).toBeGreaterThan(before);

  await finishAnimations(waapi.liveOn(el));
  expect(el.isConnected).toBe(false);
  expectSameNode(document.body.querySelector('[data-flare-toaster]'), null);
});

test('dismiss() exits every toast, the waiting ones without showing them', async () => {
  mountToaster({ duration: Number.POSITIVE_INFINITY });
  for (const id of ['a', 'b', 'c', 'd']) show(id);

  act(() => store.dismiss());
  expect(toasts()).toEqual(['a', 'b', 'c']);
  expect(['a', 'b', 'c'].map(exiting)).toEqual([true, true, true]);

  await finishAnimations(waapi.animations.filter((a) => !a.calls.includes('cancel')));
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

test('a waiting toast starts its count when it shows', () => {
  mountToaster({ visibleToasts: 1, duration: Number.POSITIVE_INFINITY });
  show('a');
  show('b', { duration: 2 });
  advance(10_000);
  expect(ids()).toEqual(['a', 'b']);

  act(() => store.dismiss('a'));
  advance(1999);
  expect(ids()).toEqual(['b']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('hovering a toast pauses its timer, and leaving lets the rest of it run', () => {
  mountToaster({ duration: 2 });
  show('a');
  show('b');
  advance(1500);
  pointer(toastOf('a'), 'pointerover');

  advance(10_000);
  expect(ids()).toEqual(['a']);
  expect(exiting('a')).toBe(false);

  // 500 ms of the 2 s were left when the pointer came.
  pointer(toastOf('a'), 'pointerout');
  advance(499);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
  expect(exiting('a')).toBe(true);
});

test('a toast with focus inside is not dismissed, and blur lets the rest of its count run', () => {
  mountToaster({ duration: 2 });
  show('a');
  advance(1500);
  focus(toastOf('a').firstElementChild!, 'focusin');

  advance(10_000);
  expect(ids()).toEqual(['a']);
  expect(exiting('a')).toBe(false);

  focus(toastOf('a').firstElementChild!, 'focusout');
  advance(499);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('focus that moves inside a toast keeps its count paused', () => {
  mountToaster({ duration: 2 });
  act(() => {
    store.show(
      <span data-toast="a">
        <button type="button" data-action="undo" />
        <button type="button" data-action="close" />
      </span>,
      { id: 'a' },
    );
  });
  const undo = toastOf('a').querySelector('[data-action="undo"]')!;
  const close = toastOf('a').querySelector('[data-action="close"]')!;
  focus(undo, 'focusin');
  focus(undo, 'focusout', close);
  focus(close, 'focusin');
  advance(10_000);
  expect(ids()).toEqual(['a']);

  focus(close, 'focusout', document.body);
  advance(1999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

/** A toast under `a` with two buttons, which Undo replaces with a plain message. */
const showUndo = (update: ReactNode): HTMLElement => {
  act(() => {
    store.show(
      <span data-toast="a">
        <button type="button" key="undo" data-action="undo" />
        <button type="button" key="close" data-action="close" />
      </span>,
      { id: 'a' },
    );
  });
  const undo = toastOf('a').querySelector<HTMLElement>('[data-action="undo"]')!;
  undo.addEventListener('click', () => store.show(update, { id: 'a' }));
  act(() => undo.focus());
  expect(document.activeElement === undo).toBe(true);
  advance(10_000);
  expect(ids()).toEqual(['a']);
  return undo;
};

test('an update that removes the focused control lets the count run', () => {
  mountToaster({ duration: 2 });
  const undo = showUndo(message('a'));
  act(() => undo.click());
  expect(undo.isConnected).toBe(false);

  advance(1999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('an update that removes the focused control leaves the count paused under the pointer', () => {
  mountToaster({ duration: 2 });
  const undo = showUndo(message('a'));
  pointer(toastOf('a'), 'pointerover');
  act(() => undo.click());

  advance(10_000);
  expect(ids()).toEqual(['a']);

  pointer(toastOf('a'), 'pointerout');
  advance(2000);
  expect(ids()).toEqual([]);
});

test('an update that keeps the focused control keeps the count paused', () => {
  mountToaster({ duration: 2 });
  const undo = showUndo(
    <span data-toast="a">
      <button type="button" key="undo" data-action="undo" />
    </span>,
  );
  act(() => undo.click());
  expect(undo.isConnected).toBe(true);

  advance(10_000);
  expect(ids()).toEqual(['a']);
});

test('the pointer leaving does not start the count again while focus is still inside', () => {
  mountToaster({ duration: 2 });
  show('a');
  pointer(toastOf('a'), 'pointerover');
  focus(toastOf('a').firstElementChild!, 'focusin');
  pointer(toastOf('a'), 'pointerout');

  advance(10_000);
  expect(ids()).toEqual(['a']);

  focus(toastOf('a').firstElementChild!, 'focusout');
  advance(1999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('blur does not start the count again while the pointer is still over the toast', () => {
  mountToaster({ duration: 2 });
  show('a');
  focus(toastOf('a').firstElementChild!, 'focusin');
  pointer(toastOf('a'), 'pointerover');
  focus(toastOf('a').firstElementChild!, 'focusout');

  advance(10_000);
  expect(ids()).toEqual(['a']);

  pointer(toastOf('a'), 'pointerout');
  advance(1999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('an update of a toast starts its count again', () => {
  mountToaster({ duration: 4 });
  show('a');
  advance(2500);
  show('a');
  // Past the end of the first count, and a millisecond short of the end of the second.
  advance(3999);
  expect(ids()).toEqual(['a']);
  advance(1);
  expect(ids()).toEqual([]);
});

test('without a store the toaster renders the one behind toast()', async () => {
  mount(<FlareToaster duration={Number.POSITIVE_INFINITY} />);
  act(() => {
    toast(message('a'));
  });
  expect(toasts()).toEqual(['a']);

  act(() => toast.dismiss());
  await finishAnimations(waapi.liveOn(toastOf('a')));
  expect(toasts()).toEqual([]);
});

test('two toasters, the root one and one inside a modal, render independently', async () => {
  const dialog = document.createElement('dialog');
  document.body.appendChild(dialog);
  const inner = createToastStore();
  // What a modal gives its content: an overlay inside its own top-layer element.
  const modal = createTestContext({ overlay: ({ children }) => createPortal(children, dialog) });
  mount(
    <FlareProvider reducedMotion={staticReducedMotion(false)}>
      <FlareToaster store={store} duration={Number.POSITIVE_INFINITY} />
      <FlareContext.Provider value={modal}>
        <FlareToaster store={inner} duration={Number.POSITIVE_INFINITY} position="top" />
      </FlareContext.Provider>
    </FlareProvider>,
  );

  show('a');
  show('b', {}, inner);
  const root = document.body.querySelector<HTMLElement>(':scope > [data-flare-toaster]')!;
  const nested = dialog.querySelector<HTMLElement>('[data-flare-toaster]')!;
  expect(toasts(root)).toEqual(['a']);
  expect(toasts(nested)).toEqual(['b']);
  expectSameNode(nested.parentElement, dialog);
  // A modal dialog makes the page outside it inert: its toaster's regions are in the dialog.
  expectSameNode(region('polite', dialog).parentElement, dialog);
  expect(region('polite', dialog).textContent).toBe('b');
  const outer = document.body.querySelector(':scope > [data-flare-toast-region="polite"]')!;
  expect(outer.textContent).toBe('a');

  act(() => inner.dismiss());
  expect(exiting('b')).toBe(true);
  expect(exiting('a')).toBe(false);
  await finishAnimations(waapi.liveOn(toastOf('b')));
  expect(toasts(dialog)).toEqual([]);
  expect(toasts(root)).toEqual(['a']);
  dialog.remove();
});
