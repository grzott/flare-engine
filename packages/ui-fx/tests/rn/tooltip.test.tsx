import { afterEach, beforeEach, expect, jest, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { placeFloatingInto, type RectLike } from '../../src/core/placement';
import { fade } from '../../src/core/presets';
import { type FlareTooltipProps, TOOLTIP_PLACEMENT } from '../../src/runtime/tooltip';
import { expectSameNode, installDom } from '../support/dom';
import { advance } from '../support/fake-timers';
import { staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createMounts, layOutElements } from '../support/rn-harness';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlareProvider, FlareTooltip } = await import('../../src/index');
const { Text, View } = await import('react-native');

const BUBBLE = { width: 120, height: 40 };
/** The width the bubble measures when its slot is laid out at `left`. */
let bubbleWidth: (left: number) => number;
/** The height it measures when its slot is laid out at `top`. */
let bubbleHeight: (top: number) => number;
// The overlay layer, in window coordinates: below a status bar, as when the provider is.
const LAYER: RectLike = { x: 0, y: 24, width: 400, height: 800 };
/** What the overlay layer answers `getBoundingClientRect()` with. */
let layer: RectLike;

/** What the anchor answers `getBoundingClientRect()` with. */
let anchorRect: RectLike;

const holds = (node: Element, selector: string): boolean => node.querySelector(selector) !== null;

// The three boxes the tooltip measures: the anchor, the bubble and the overlay layer.
layOutElements((element) => {
  if (holds(element, ':scope > [data-testid="trigger"]')) {
    return new DOMRect(anchorRect.x, anchorRect.y, anchorRect.width, anchorRect.height);
  }
  if (holds(element, ':scope > * > [data-testid="tip"]')) {
    const { left, top } = rn.props(element).style as { left: number; top: number };
    return new DOMRect(0, 0, bubbleWidth(left), bubbleHeight(top));
  }
  if (holds(element, ':scope > * > * > [data-testid="tip"]')) {
    return new DOMRect(layer.x, layer.y, layer.width, layer.height);
  }
  return new DOMRect(0, 0, 0, 0);
});

const { mount, unmountAll } = createMounts();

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
  layer = LAYER;
  bubbleWidth = () => BUBBLE.width;
  bubbleHeight = () => BUBBLE.height;
});

afterEach(() => {
  // Unmounted on the fake clock: the cleanup clears handles that clock gave out.
  unmountAll();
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

test('a bubble whose width flips by a pixel with its position settles on one place', () => {
  // Android lays views out on whole pixels, so the width of a centred bubble depends on where
  // it starts: 193.90 puts it at 68.76, where it measures 193.52, which puts it at 68.95.
  anchorRect = { x: 145.71, y: 300, width: 40, height: 30 };
  bubbleWidth = (left) => (Math.abs(left - 68.76) < 0.01 ? 193.52 : 193.9);
  mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle().left).toBeCloseTo(68.76, 5);
  expect(slotStyle().top).toBe(300 - 8 - BUBBLE.height - LAYER.y);
});

test('a bubble that fits above its anchor at one height and not at the other settles', () => {
  // The room above is 82.3 less the offset and the padding, 66.30. The bubble measures 66.52
  // above the anchor, which does not fit, and 66.07 below it, which would.
  anchorRect = { x: 200, y: LAYER.y + 82.3, width: 80, height: 30 };
  bubbleHeight = (top) => (top < 82.3 ? 66.52 : 66.07);
  mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle().top).toBeCloseTo(82.3 + 30 + 8, 5);
});

test('a bubble on the left whose height flips by a pixel with its position settles', () => {
  // Centred on the anchor, 41 high puts it at 270.5, where it measures 40, which puts it at 271.
  bubbleHeight = (top) => (top === 270.5 ? 40 : 41);
  mount(tree({ trigger: 'press', side: 'left' }));
  fire('onTouchEnd');
  expect(slotStyle()).toMatchObject({ left: 200 - 8 - BUBBLE.width, top: 270.5 });
});

test('a bubble that grows slowly is placed again once it is over a pixel larger', () => {
  const r = mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle().top).toBe(252 - LAYER.y);

  bubbleHeight = () => BUBBLE.height + 0.6;
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle().top).toBe(252 - LAYER.y);

  // 0.6 more than it last measured, and 1.2 more than it was placed with.
  bubbleHeight = () => BUBBLE.height + 1.2;
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle().top).toBeCloseTo(252 - 1.2 - LAYER.y, 5);
});

test('an anchor that moved by a pixel moves the bubble', () => {
  const r = mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle()).toMatchObject({ left: 180, top: 252 - LAYER.y });

  anchorRect = { ...anchorRect, x: anchorRect.x + 1 };
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle()).toMatchObject({ left: 181, top: 252 - LAYER.y });

  anchorRect = { ...anchorRect, y: anchorRect.y + 1 };
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle()).toMatchObject({ left: 181, top: 253 - LAYER.y });
});

test('another side, align or offset moves the open bubble', () => {
  const r = mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle()).toMatchObject({ left: 180, top: 252 - LAYER.y });

  r.rerender(tree({ trigger: 'press', side: 'bottom' }));
  expect(slotStyle()).toMatchObject({ left: 180, top: 300 + 30 + 8 - LAYER.y });

  r.rerender(tree({ trigger: 'press', side: 'bottom', align: 'start' }));
  expect(slotStyle()).toMatchObject({ left: 200, top: 300 + 30 + 8 - LAYER.y });

  r.rerender(tree({ trigger: 'press', side: 'bottom', align: 'start', offset: 20 }));
  expect(slotStyle()).toMatchObject({ left: 200, top: 300 + 30 + 20 - LAYER.y });
});

test('an overlay layer at another place or of another size moves the open bubble', () => {
  const r = mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(slotStyle()).toMatchObject({ left: 180, top: 252 - LAYER.y });

  // The bubble stays where it is in the window, so it is 20 nearer the layer's corner.
  layer = { ...LAYER, y: LAYER.y + 20 };
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle()).toMatchObject({ left: 180, top: 252 - LAYER.y - 20 });

  // Centred on the anchor it ends at 300, which a layer 280 wide has no room for.
  layer = { ...layer, width: 280 };
  r.rerender(tree({ trigger: 'press' }));
  expect(slotStyle()).toMatchObject({ left: 280 - 8 - BUBBLE.width, top: 252 - LAYER.y - 20 });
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

test('under trigger="focus" a focus opens it and a blur closes it, and a hover does nothing', () => {
  mount(tree({ trigger: 'focus' }));
  fire('onPointerEnter');
  expectSameNode(tip(), null);
  fire('onFocus');
  expect(tip()).not.toBeNull();
  fire('onBlur');
  expect(exiting()).toBe(true);
});

test('under trigger="hover" a hover opens it after openDelay', () => {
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

test('a tooltip that names no enter plays fade(): from transparent, with no movement and no shadow', () => {
  mount(tree({ trigger: 'press' }));
  fire('onTouchEnd');

  const entering = reanimated.styleOf(rn.props(bubble()).style);
  expect(entering.opacity).toBe(0);
  expect(entering.transform).toContainEqual({ translateX: 0 });
  expect(entering.transform).toContainEqual({ translateY: 0 });
  // A live emerge darkens the bubble twice: with a brightness, and with an overlay child.
  expect(entering.filter).toBeUndefined();
  expect([...bubble().children]).toEqual([tip()!]);

  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(bubble()).style).opacity).toBe(1);
  expect([...bubble().children]).toEqual([tip()!]);
});

test('without a provider the bubble is drawn in place', () => {
  const r = mount(tooltip({ trigger: 'press' }));
  fire('onTouchEnd');
  expect(r.container.contains(tip())).toBe(true);
});

test('a tooltip under a nested FlareProvider draws in that provider’s overlay', () => {
  const r = mount(
    <FlareProvider reducedMotion={still}>
      <View testID="nested">
        <FlareProvider reducedMotion={still}>{tooltip({ trigger: 'press' })}</FlareProvider>
      </View>
    </FlareProvider>,
  );
  const nested = r.container.querySelector('[data-testid="nested"]')!;
  const rootOverlay = r.container.lastElementChild!;

  fire('onTouchEnd');
  expect(nested.lastElementChild!.contains(tip())).toBe(true);
  expect(rootOverlay.contains(tip())).toBe(false);
});
