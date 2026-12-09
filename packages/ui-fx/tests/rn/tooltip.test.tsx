import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { placeFloatingInto, type RectLike } from '../../src/core/placement';
import { fade } from '../../src/core/presets';
import { type FlareTooltipProps, TOOLTIP_PLACEMENT } from '../../src/runtime/tooltip';
import { expectSameNode, installDom, type Rendered, render } from '../support/dom';
import { advance } from '../support/fake-timers';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlareProvider, FlareTooltip } = await import('../../src/index');
const { Text, View } = await import('react-native');

const BUBBLE = { width: 120, height: 40 };
// The overlay layer, in window coordinates: below a status bar, as when the provider is.
const LAYER: RectLike = { x: 0, y: 24, width: 400, height: 800 };

/** What the anchor answers `getBoundingClientRect()` with. */
let anchorRect: RectLike;

const holds = (node: Element, selector: string): boolean => node.querySelector(selector) !== null;

// happy-dom lays nothing out, so the three boxes the tooltip measures are given here.
Element.prototype.getBoundingClientRect = function getBoundingClientRect(this: Element): DOMRect {
  if (holds(this, ':scope > [data-testid="trigger"]')) {
    return new DOMRect(anchorRect.x, anchorRect.y, anchorRect.width, anchorRect.height);
  }
  if (holds(this, ':scope > * > [data-testid="tip"]')) {
    return new DOMRect(0, 0, BUBBLE.width, BUBBLE.height);
  }
  if (holds(this, ':scope > * > * > [data-testid="tip"]')) {
    return new DOMRect(LAYER.x, LAYER.y, LAYER.width, LAYER.height);
  }
  return new DOMRect(0, 0, 0, 0);
};

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

const still = staticReducedMotion(false);

const tooltip = (props: Partial<FlareTooltipProps> = {}): ReactNode => (
  <FlareTooltip content={<Text testID="tip">Saves the file</Text>} {...props}>
    <View testID="trigger" />
  </FlareTooltip>
);

const tree = (props: Partial<FlareTooltipProps> = {}): ReactNode => (
  <FlareProvider reducedMotion={still}>{tooltip(props)}</FlareProvider>
);

const anchor = (): Element =>
  document.body.querySelector('[data-testid="trigger"]')!.parentElement!;

const tip = (): Element | null => document.body.querySelector('[data-testid="tip"]');

/** The host view of the bubble: the element the tooltip animates. */
const bubble = (): Element => tip()!.parentElement!;

/** The view that places the bubble in the layer. */
const slot = (): Element => bubble().parentElement!;

const slotStyle = (): Record<string, unknown> => rn.props(slot()).style as Record<string, unknown>;

const exiting = (): boolean => rn.props(bubble()).pointerEvents === 'none';

const fire = (name: string, nativeEvent: Record<string, unknown> = {}): void => {
  const handler = rn.props(anchor())[name];
  if (typeof handler !== 'function') throw new Error(`the anchor has no ${name}`);
  act(() => {
    handler({ nativeEvent });
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  rn.reset();
  reanimated.reset();
  anchorRect = { x: 200, y: 300, width: 80, height: 30 };
});

afterEach(() => {
  // Unmounted on the fake clock: the cleanup clears handles that clock gave out.
  for (const r of rendered.splice(0)) r.unmount();
  jest.useRealTimers();
});

test('the bubble is drawn in the provider’s overlay layer, where placeFloatingInto puts it', () => {
  const r = mount(tree({ trigger: 'press' }));
  const overlay = r.container.lastElementChild!;
  expect(overlay.children).toHaveLength(0);

  fire('onTouchEnd');
  expect(overlay.contains(tip())).toBe(true);
  const at = placeFloatingInto(
    anchorRect,
    BUBBLE.width,
    BUBBLE.height,
    LAYER,
    { ...TOOLTIP_PLACEMENT, side: 'top', align: 'center', offset: 8 },
    { x: 0, y: 0, side: 'top', arrowOffset: 0 },
  );
  expect(at).toMatchObject({ x: 180, y: 252, side: 'top' });
  // The layer is where the slot is laid out, so the place is counted from the layer's corner.
  expect(slotStyle()).toEqual({
    position: 'absolute',
    left: at.x - LAYER.x,
    top: at.y - LAYER.y,
    opacity: 1,
  });
  expect(rn.props(slot().parentElement).pointerEvents).toBe('none');
});

test('side, align and offset reach the solver', () => {
  mount(tree({ trigger: 'press', side: 'bottom', align: 'start', offset: 20 }));
  fire('onTouchEnd');
  expect(slotStyle()).toMatchObject({ left: 200, top: 300 + 30 + 20 - LAYER.y });
});

test('it flips below an anchor at the top of the layer', () => {
  anchorRect = { x: 200, y: 40, width: 80, height: 30 };
  mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle().top).toBe(40 + 30 + 8 - LAYER.y);
});

test('by default a long press opens it, and lifting the finger closes it after closeDelay', () => {
  // Two delays that differ, so that one taken for the other shows.
  mount(tree({ openDelay: 0.3, closeDelay: 0.2, exit: fade({ duration: 0.3 }) }));
  fire('onTouchStart');
  advance(299);
  expectSameNode(tip(), null);

  advance(1);
  expect(tip()).not.toBeNull();
  expect(exiting()).toBe(false);

  fire('onTouchEnd');
  advance(199);
  expect(exiting()).toBe(false);
  advance(1);
  expect(exiting()).toBe(true);
  expect(reanimated.timings.at(-1)!.duration).toBe(300);

  act(() => reanimated.flush());
  expectSameNode(tip(), null);
});

test('a touch that ends or is cancelled before openDelay never opens it', () => {
  mount(tree({ openDelay: 0.3 }));
  fire('onTouchStart');
  advance(299);
  fire('onTouchEnd');
  fire('onTouchStart');
  advance(299);
  fire('onTouchCancel');
  advance(10_000);
  expectSameNode(tip(), null);
});

test('a press toggles it under trigger="press" only', () => {
  mount(tree({ trigger: 'press' }));
  fire('onTouchStart');
  expectSameNode(tip(), null);
  fire('onTouchEnd');
  expect(tip()).not.toBeNull();
  fire('onTouchEnd');
  expect(exiting()).toBe(true);
});

test('hover and focus open it when they are the trigger', () => {
  const r = mount(tree({ trigger: 'focus' }));
  fire('onPointerEnter');
  expectSameNode(tip(), null);
  fire('onFocus');
  expect(tip()).not.toBeNull();
  fire('onBlur');
  expect(exiting()).toBe(true);
  r.unmount();
  rendered.length = 0;

  mount(tree({ trigger: 'hover', openDelay: 0.3 }));
  fire('onPointerEnter');
  advance(299);
  expectSameNode(tip(), null);
  advance(1);
  expect(tip()).not.toBeNull();
});

test('the anchor is a view that is never collapsed, and hugs its children', () => {
  mount(tree());
  expect(rn.props(anchor()).collapsable).toBe(false);
  expect(rn.props(anchor()).style).toEqual({ alignSelf: 'flex-start' });
});

test('content that is a string is put in a Text, and is the hint of the anchor’s element', () => {
  mount(
    <FlareProvider reducedMotion={still}>
      <FlareTooltip content="Saves the file" trigger="press">
        <View testID="trigger" />
      </FlareTooltip>
    </FlareProvider>,
  );
  const child = document.body.querySelector('[data-testid="trigger"]')!;
  expect(rn.props(child).accessibilityHint).toBe('Saves the file');

  fire('onTouchEnd');
  const text = [...document.body.querySelectorAll('span')].find(
    (node) => node.textContent === 'Saves the file',
  );
  expect(text).toBeDefined();
});

test('content that is not a string gives no hint', () => {
  mount(tree());
  const child = document.body.querySelector('[data-testid="trigger"]')!;
  expect(rn.props(child).accessibilityHint).toBeUndefined();
});

test('the anchor takes the hint when its children are not one element without a hint', () => {
  const around = (children: ReactNode): ReactNode => (
    <FlareProvider reducedMotion={still}>
      <FlareTooltip content="Saves the file">{children}</FlareTooltip>
    </FlareProvider>
  );
  const trigger = (): Element => document.body.querySelector('[data-testid="trigger"]')!;

  const r = mount(around(<View testID="trigger" />));
  expect(rn.props(anchor()).accessibilityHint).toBeUndefined();

  r.rerender(around(<View testID="trigger" accessibilityHint="Its own" />));
  expect(rn.props(anchor()).accessibilityHint).toBe('Saves the file');
  expect(rn.props(trigger()).accessibilityHint).toBe('Its own');

  r.rerender(
    around([<View key="trigger" testID="trigger" />, <View key="other" testID="other" />]),
  );
  expect(rn.props(anchor()).accessibilityHint).toBe('Saves the file');
  expect(rn.props(trigger()).accessibilityHint).toBeUndefined();

  r.rerender(
    around(
      <>
        <View testID="trigger" />
        <View testID="other" />
      </>,
    ),
  );
  expect(rn.props(anchor()).accessibilityHint).toBe('Saves the file');
  expect(rn.props(trigger()).accessibilityHint).toBeUndefined();
});

test('on native the anchor reads a press from the touches, not from the pointer', () => {
  mount(tree());
  const props = rn.props(anchor());
  expect(typeof props.onTouchStart).toBe('function');
  expect(typeof props.onTouchEnd).toBe('function');
  expect(typeof props.onTouchCancel).toBe('function');
  expect(props.onPointerDown).toBeUndefined();
  expect(props.onPointerUp).toBeUndefined();
  expect(props.onPointerCancel).toBeUndefined();
});

test('on the web the default is a hover of openDelay, which a held press does not open', () => {
  rn.platform.OS = 'web';
  mount(tree({ openDelay: 0.3, closeDelay: 0.2 }));
  const props = rn.props(anchor());
  expect(props.onTouchStart).toBeUndefined();
  expect(props.onTouchEnd).toBeUndefined();
  expect(props.onTouchCancel).toBeUndefined();

  fire('onPointerDown');
  advance(10_000);
  expectSameNode(tip(), null);
  fire('onPointerUp');

  fire('onPointerEnter', { pointerType: 'mouse' });
  advance(299);
  expectSameNode(tip(), null);
  advance(1);
  expect(tip()).not.toBeNull();
  expect(exiting()).toBe(false);

  fire('onPointerLeave');
  advance(199);
  expect(exiting()).toBe(false);
  advance(1);
  expect(exiting()).toBe(true);
});

test('on the web the default also opens on focus, at once, and Escape closes it', () => {
  rn.platform.OS = 'web';
  mount(tree({ openDelay: 0.3, closeDelay: 0.2 }));
  fire('onFocus');
  expect(tip()).not.toBeNull();
  fire('onBlur');
  expect(exiting()).toBe(true);
  act(() => reanimated.flush());
  expectSameNode(tip(), null);

  fire('onFocus');
  expect(exiting()).toBe(false);
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  });
  expect(exiting()).toBe(false);
  act(() => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
  });
  expect(exiting()).toBe(true);
});

test('a hover by a touch never opens it', () => {
  rn.platform.OS = 'web';
  mount(tree({ openDelay: 0.3 }));
  fire('onPointerEnter', { pointerType: 'touch' });
  advance(10_000);
  expectSameNode(tip(), null);

  fire('onPointerEnter', { pointerType: 'pen' });
  advance(300);
  expect(tip()).not.toBeNull();
});

test('on the web a press is read from the pointer, and toggles it under trigger="press"', () => {
  rn.platform.OS = 'web';
  mount(tree({ trigger: 'press' }));
  fire('onPointerDown');
  expectSameNode(tip(), null);
  fire('onPointerUp');
  expect(tip()).not.toBeNull();
  expect(exiting()).toBe(false);
  fire('onPointerUp');
  expect(exiting()).toBe(true);
});

test('on the web a long press that is cancelled before openDelay never opens it', () => {
  rn.platform.OS = 'web';
  mount(tree({ trigger: 'long-press', openDelay: 0.3, closeDelay: 0.2 }));
  fire('onPointerDown');
  advance(299);
  fire('onPointerCancel');
  advance(10_000);
  expectSameNode(tip(), null);

  fire('onPointerDown');
  advance(300);
  expect(tip()).not.toBeNull();
  fire('onPointerUp');
  advance(200);
  expect(exiting()).toBe(true);
});

test('without a provider the bubble is drawn in place', () => {
  const r = mount(tooltip({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(r.container.contains(tip())).toBe(true);
});

test('an anchor inside a modal uses the modal’s own overlay', () => {
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <View testID="modal">
        <FlareProvider reducedMotion={still}>{tooltip({ trigger: 'press' })}</FlareProvider>
      </View>
    </FlareProvider>,
  );
  const modal = r.container.querySelector('[data-testid="modal"]')!;
  const rootOverlay = r.container.lastElementChild!;

  fire('onTouchEnd');
  expect(modal.lastElementChild!.contains(tip())).toBe(true);
  expect(rootOverlay.contains(tip())).toBe(false);
});
