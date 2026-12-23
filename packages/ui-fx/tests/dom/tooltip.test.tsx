import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { type Placement, placeFloatingInto, type RectLike } from '../../src/core/placement';
import { FlareContext } from '../../src/runtime/provider-context';
import { type FlareTooltipProps, TOOLTIP_PLACEMENT } from '../../src/runtime/tooltip';
import { createMounter, expectSameNode, installDom } from '../support/dom';
import { finishAnimations } from '../support/dom-harness';
import { installFakeAnimate } from '../support/fake-animate';
import { advance } from '../support/fake-timers';
import { createTestContext, staticReducedMotion } from '../support/fakes';

installDom();
const waapi = installFakeAnimate();

const { FlareProvider, FlareTooltip } = await import('../../src/dom');

const BUBBLE = { width: 120, height: 40 };

/** What the anchor answers `getBoundingClientRect()` with. */
let anchorRect: RectLike;

// happy-dom lays nothing out, so the two boxes the tooltip measures are given here.
Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
  if (this.hasAttribute('data-flare-tooltip'))
    return new DOMRect(0, 0, BUBBLE.width, BUBBLE.height);
  if (this.querySelector(':scope > [data-trigger]') !== null) {
    return new DOMRect(anchorRect.x, anchorRect.y, anchorRect.width, anchorRect.height);
  }
  return new DOMRect(0, 0, 0, 0);
};

const { mount, unmountAll } = createMounter();

const tree = (props: Partial<FlareTooltipProps> = {}): ReactNode => (
  <FlareProvider reducedMotion={staticReducedMotion(false)}>
    <FlareTooltip content={<span data-tip="" />} {...props}>
      <button type="button" data-trigger="" />
    </FlareTooltip>
  </FlareProvider>
);

const trigger = (): HTMLElement => document.body.querySelector<HTMLElement>('[data-trigger]')!;

/** The element that places the bubble, or `null` while there is none. */
const slot = (): HTMLElement | null =>
  document.body.querySelector<HTMLElement>('[data-flare-tooltip]');

/** The bubble itself: the element the tooltip animates. */
const bubble = (): HTMLElement => slot()!.firstElementChild as HTMLElement;

const exiting = (): boolean => bubble().getAttribute('aria-hidden') === 'true';

const fire = (el: EventTarget, event: Event): void => {
  act(() => {
    el.dispatchEvent(event);
  });
};

const pointer = (type: string): void =>
  fire(trigger(), new PointerEvent(type, { bubbles: true, relatedTarget: null }));

const click = (): void => fire(trigger(), new MouseEvent('click', { bubbles: true }));

const viewport = (): RectLike => ({
  x: 0,
  y: 0,
  width: window.innerWidth,
  height: window.innerHeight,
});

const expected = (o: Pick<Placement, 'side'> & { align: 'start' | 'center' | 'end' }): Placement =>
  placeFloatingInto(
    anchorRect,
    BUBBLE.width,
    BUBBLE.height,
    viewport(),
    { ...TOOLTIP_PLACEMENT, side: o.side, align: o.align, offset: 8 },
    { x: 0, y: 0, side: 'top', arrowOffset: 0 },
  );

beforeEach(() => {
  jest.useFakeTimers();
  waapi.reset();
  anchorRect = { x: 200, y: 300, width: 80, height: 30 };
});

afterEach(() => {
  // Unmounted on the fake clock: the cleanup clears handles that clock gave out.
  unmountAll();
  jest.useRealTimers();
});

test('the bubble is portalled into document.body, where placeFloatingInto puts it', () => {
  const r = mount(tree({ trigger: 'press' }));
  expectSameNode(slot(), null);

  click();
  const at = expected({ side: 'top', align: 'center' });
  expect(at).toMatchObject({ x: 180, y: 252, side: 'top' });
  expectSameNode(r.container.querySelector('[data-flare-tooltip]'), null);
  expectSameNode(slot()!.parentElement, document.body);
  expect(slot()!.getAttribute('data-flare-tooltip')).toBe('top');
  expect(slot()!.style.position).toBe('fixed');
  expect(slot()!.style.left).toBe(`${at.x}px`);
  expect(slot()!.style.top).toBe(`${at.y}px`);
  expect(slot()!.style.pointerEvents).toBe('none');
  expect(slot()!.style.visibility).toBe('');
  expect(bubble().querySelector('[data-tip]')).not.toBeNull();
});

test('side, align and offset reach the solver', () => {
  mount(tree({ trigger: 'press', side: 'right', align: 'start', offset: 20 }));
  click();
  expect(slot()!.getAttribute('data-flare-tooltip')).toBe('right');
  expect(slot()!.style.left).toBe(`${200 + 80 + 20}px`);
  expect(slot()!.style.top).toBe('300px');
});

test('it flips below an anchor at the top of the viewport', () => {
  anchorRect = { x: 200, y: 10, width: 80, height: 30 };
  mount(tree({ trigger: 'press' }));
  click();
  const at = expected({ side: 'top', align: 'center' });
  expect(at.side).toBe('bottom');
  expect(slot()!.getAttribute('data-flare-tooltip')).toBe('bottom');
  expect(slot()!.style.top).toBe(`${10 + 30 + 8}px`);
});

/**
 * Runs `body` on a page whose root element has the client size given, which happy-dom, laying
 * nothing out, leaves at 0.
 */
function withRoot(clientWidth: number, clientHeight: number, body: () => void): void {
  const root = document.documentElement;
  Object.defineProperty(root, 'clientWidth', { configurable: true, get: () => clientWidth });
  Object.defineProperty(root, 'clientHeight', { configurable: true, get: () => clientHeight });
  try {
    body();
  } finally {
    Reflect.deleteProperty(root, 'clientWidth');
    Reflect.deleteProperty(root, 'clientHeight');
  }
}

test('it slides clear of a vertical scrollbar, which the window counts as its own', () => {
  // A page that scrolls down, with a scrollbar 15 px thick.
  const clientWidth = window.innerWidth - 15;
  withRoot(clientWidth, window.innerHeight, () => {
    // Kept inside the window, the bubble would end 7 px under the scrollbar.
    anchorRect = { x: clientWidth - 90, y: 300, width: 80, height: 30 };
    mount(tree({ trigger: 'press' }));
    click();

    expect(slot()!.getAttribute('data-flare-tooltip')).toBe('top');
    expect(slot()!.style.left).toBe(`${clientWidth - TOOLTIP_PLACEMENT.padding - BUBBLE.width}px`);
  });
});

test("the height is the window's, where a root that is shorter is not what shows", () => {
  // A phone's browser with its address bar hidden: the root keeps the height it had under the
  // bar, 56 px short of the window, and a fixed bubble shows in all of the window.
  withRoot(window.innerWidth, window.innerHeight - 56, () => {
    // Beside an anchor in the strip the root does not count, where the bubble fits as it is.
    anchorRect = { x: 200, y: window.innerHeight - 50, width: 80, height: 30 };
    mount(tree({ trigger: 'press', side: 'right' }));
    click();

    expect(slot()!.getAttribute('data-flare-tooltip')).toBe('right');
    expect(slot()!.style.top).toBe(`${window.innerHeight - 50 + 15 - BUBBLE.height / 2}px`);
  });
});

test('below an anchor near the bottom it does not flip while it fits in the window', () => {
  withRoot(window.innerWidth, window.innerHeight - 56, () => {
    anchorRect = { x: 200, y: window.innerHeight - 100, width: 80, height: 30 };
    mount(tree({ trigger: 'press', side: 'bottom' }));
    click();

    expect(slot()!.getAttribute('data-flare-tooltip')).toBe('bottom');
    expect(slot()!.style.top).toBe(`${window.innerHeight - 100 + 30 + 8}px`);
  });
});

test('a hover opens it after openDelay and a leave closes it after closeDelay', () => {
  // Two delays that differ, so that one taken for the other shows.
  mount(tree({ openDelay: 0.3, closeDelay: 0.2 }));
  pointer('pointerover');
  advance(299);
  expectSameNode(slot(), null);

  advance(1);
  expect(slot()).not.toBeNull();
  expect(exiting()).toBe(false);

  pointer('pointerout');
  advance(199);
  expect(exiting()).toBe(false);
  advance(1);
  expect(exiting()).toBe(true);
});

test('a pointer that leaves before openDelay never opens it', () => {
  mount(tree({ openDelay: 0.3 }));
  pointer('pointerover');
  advance(299);
  pointer('pointerout');
  advance(10_000);
  expectSameNode(slot(), null);
});

test('a hover by a touch never opens it, and one by a mouse does', () => {
  mount(tree({ openDelay: 0.3 }));
  const over = (pointerType: string): void =>
    fire(
      trigger(),
      new PointerEvent('pointerover', { bubbles: true, relatedTarget: null, pointerType }),
    );

  over('touch');
  advance(10_000);
  expectSameNode(slot(), null);

  pointer('pointerout');
  over('mouse');
  advance(300);
  expect(slot()).not.toBeNull();
});

test('a long press ends when the pointer leaves the anchor while it is down', () => {
  mount(tree({ trigger: 'long-press', openDelay: 0.3, closeDelay: 0 }));
  pointer('pointerdown');
  advance(299);
  pointer('pointerout');
  advance(10_000);
  expectSameNode(slot(), null);
});

test('by default focus opens it at once and blur closes it', () => {
  mount(tree());
  fire(trigger(), new FocusEvent('focusin', { bubbles: true }));
  expect(slot()).not.toBeNull();

  fire(trigger(), new FocusEvent('focusout', { bubbles: true }));
  expect(exiting()).toBe(true);
});

test('a trigger takes only its own events', () => {
  mount(tree({ trigger: 'focus', openDelay: 0 }));
  pointer('pointerover');
  click();
  advance(10_000);
  expectSameNode(slot(), null);
});

test('a long press opens it once it has been held for openDelay', () => {
  mount(tree({ trigger: 'long-press', openDelay: 0.3, closeDelay: 0 }));
  pointer('pointerdown');
  advance(299);
  pointer('pointerup');
  advance(10_000);
  expectSameNode(slot(), null);

  pointer('pointerdown');
  advance(299);
  expectSameNode(slot(), null);
  advance(1);
  expect(slot()).not.toBeNull();
  pointer('pointerup');
  expect(exiting()).toBe(true);
});

test('a tooltip that names no enter plays fade(): from transparent, with no movement and no shadow', () => {
  mount(tree({ trigger: 'press' }));
  click();

  const [transform, paint] = waapi.liveOn(bubble());
  expect(waapi.liveOn(bubble())).toHaveLength(2);
  expect(paint!.keyframes[0]!.opacity).toBe(0);
  expect(paint!.keyframes.at(-1)!.opacity).toBe(1);
  for (const keyframe of transform!.keyframes) {
    expect(keyframe.transform).toBe('translate(0px, 0px) rotate(0deg) scale(1)');
  }
  // A live emerge darkens the bubble twice: with a brightness, and with an overlay child.
  for (const keyframe of paint!.keyframes) expect(keyframe.filter).toBeUndefined();
  expectSameNode(bubble().querySelector('[data-flare-shadow]'), null);
});

test('Escape closes it, and it is removed once its exit has played', async () => {
  mount(tree({ trigger: 'press' }));
  click();
  const el = bubble();
  await finishAnimations(waapi.liveOn(el));
  const before = waapi.animations.length;

  fire(document, new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  expect(el.isConnected).toBe(true);
  expect(exiting()).toBe(true);
  expect(waapi.animations.length).toBeGreaterThan(before);

  await finishAnimations(waapi.liveOn(el));
  expectSameNode(slot(), null);
});

test('a press while it is open closes it, and one while it exits brings it back', () => {
  mount(tree({ trigger: 'press' }));
  click();
  click();
  expect(exiting()).toBe(true);
  click();
  expect(exiting()).toBe(false);
});

test('the bubble is a tooltip that describes the anchor’s element while it shows', async () => {
  mount(tree({ trigger: 'press' }));
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);

  click();
  expect(bubble().getAttribute('role')).toBe('tooltip');
  expect(bubble().id).not.toBe('');
  expect(trigger().getAttribute('aria-describedby')).toBe(bubble().id);

  click();
  await finishAnimations(waapi.liveOn(bubble()));
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);
});

test('a child that is described already keeps its own description beside the bubble', async () => {
  mount(
    <FlareProvider reducedMotion={staticReducedMotion(false)}>
      <FlareTooltip content="Saves the file" trigger="press">
        <button type="button" data-trigger="" aria-describedby="hint" />
      </FlareTooltip>
    </FlareProvider>,
  );
  expect(trigger().getAttribute('aria-describedby')).toBe('hint');

  click();
  expect(bubble().id).not.toBe('');
  expect(trigger().getAttribute('aria-describedby')).toBe(`hint ${bubble().id}`);
  expect(trigger().parentElement!.hasAttribute('aria-describedby')).toBe(false);

  click();
  await finishAnimations(waapi.liveOn(bubble()));
  expect(trigger().getAttribute('aria-describedby')).toBe('hint');
});

test('a Fragment child is described through the anchor', () => {
  mount(
    <FlareTooltip content="Saves the file" trigger="press">
      {/* biome-ignore lint/complexity/noUselessFragments: the Fragment is the child under test */}
      <>
        <i data-trigger="" />
      </>
    </FlareTooltip>,
  );
  const anchor = trigger().parentElement!;
  expect(anchor.hasAttribute('aria-describedby')).toBe(false);
  click();
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);
  expect(anchor.getAttribute('aria-describedby')).toBe(bubble().id);
});

test('children that are not one element are described through the anchor', () => {
  mount(
    <FlareTooltip content="Saves the file" trigger="press">
      <i data-trigger="" />
      <i />
    </FlareTooltip>,
  );
  const anchor = trigger().parentElement!;
  click();
  expect(trigger().hasAttribute('aria-describedby')).toBe(false);
  expect(anchor.getAttribute('aria-describedby')).toBe(bubble().id);
  expectSameNode(slot()!.parentElement, document.body);
});

test('an anchor inside a modal uses the modal’s own overlay', () => {
  const dialog = document.createElement('dialog');
  document.body.appendChild(dialog);
  // What a modal gives its content: an overlay inside its own top-layer element.
  const modal = createTestContext({ overlay: ({ children }) => createPortal(children, dialog) });
  mount(
    <FlareProvider reducedMotion={staticReducedMotion(false)}>
      <FlareContext.Provider value={modal}>
        <FlareTooltip content="Saves the file" trigger="press">
          <button type="button" data-trigger="" />
        </FlareTooltip>
      </FlareContext.Provider>
    </FlareProvider>,
  );

  click();
  expectSameNode(slot()!.parentElement, dialog);
  expectSameNode(document.body.querySelector(':scope > [data-flare-tooltip]'), null);
  dialog.remove();
});
