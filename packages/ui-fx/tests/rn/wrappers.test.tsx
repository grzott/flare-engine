import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import {
  act,
  type ComponentProps,
  createRef,
  type ReactNode,
  type Ref,
  type RefObject,
  StrictMode,
  useImperativeHandle,
  useState,
} from 'react';
import type { View as RNView } from 'react-native';
import { emerge, fade, flip, press, shatter, slide } from '../../src/core/presets';
import { createPresetRegistry } from '../../src/core/registry';
import { FlarePresence } from '../../src/runtime/presence';
import { FlareContext, useFlareContext } from '../../src/runtime/provider-context';
import { expectNotSameNode, expectSameNode, installDom, type Rendered } from '../support/dom';
import { createFakeFxRuntime } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import { createFakeCapture, createMounts, makeFlareContext } from '../support/rn-harness';
import { settle } from '../support/run';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const {
  createFlareComponent,
  FlareButton,
  FlareImage,
  FlarePressable,
  FlareProvider,
  FlareText,
  FlareView,
  useFlareFx,
} = await import('../../src/index');
const { Image, Pressable, Text, View } = await import('react-native');

/** What the entry made an animated component of while it loaded, before this file wrapped any. */
const createdAtImport = [...reanimated.created];

// What the driver gives `perspective` while nothing turns in 3D: far enough to be flat.
const NO_PERSPECTIVE = 100000;

interface Style {
  opacity: number;
  transform: Record<string, number | string>[];
}

const { mount, unmountNow, unmountAll } = createMounts();

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

const styleOf = (node: Element | null): Style =>
  reanimated.styleOf(rn.props(node).style) as unknown as Style;

const transformValue = (style: Style, key: string): number | string => {
  const entry = style.transform.find((candidate) => key in candidate);
  if (entry === undefined) throw new Error(`no ${key} in the transform list`);
  return entry[key]!;
};

/** Calls an event handler the host was rendered with, as React Native would. */
const fire = (node: Element | null, name: string, event: unknown = {}): void => {
  const handler = rn.props(node)[name];
  if (typeof handler !== 'function') throw new Error(`the host has no ${name}`);
  act(() => {
    handler(event);
  });
};

const touch = (x: number, y: number) => ({ nativeEvent: { locationX: x, locationY: y } });

/**
 * A touch as React Native reports one that landed on `target`, the host or a view inside it:
 * `locationX` and `locationY` are measured from `target`, `pageX` and `pageY` from the root view.
 */
const touchOn = (target: unknown, x: number, y: number, pageX: number, pageY: number) => ({
  target,
  nativeEvent: { locationX: x, locationY: y, pageX, pageY },
});

/** Gives a node the box `getBoundingClientRect()` answers on native. */
const boxAt = (node: Element | null, left: number, top: number, width: number, height: number) => {
  if (node === null) throw new Error('no node to give a box');
  Reflect.set(node, 'getBoundingClientRect', () => ({ left, top, width, height }));
};

beforeEach(() => {
  rn.reset();
  reanimated.reset();
});

afterEach(unmountAll);

test('a FlareView enter={fade()} is transparent at t = 0 and opaque after the flush', () => {
  const onEntered = mock(() => {});
  const r = mount(<FlareView testID="box" enter={fade()} onEntered={onEntered} />);

  expect(styleOf(find(r, 'box')).opacity).toBe(0);
  expect(onEntered).not.toHaveBeenCalled();

  act(() => reanimated.flush());
  expect(styleOf(find(r, 'box')).opacity).toBe(1);
  expect(onEntered).toHaveBeenCalledTimes(1);
});

/** The animated style each render handed the host, evaluated during that render. */
const renderStyles: Style[] = [];

function Recorder(props: { style?: unknown }): ReactNode {
  renderStyles.push(reanimated.styleOf(props.style) as unknown as Style);
  return <View testID="recorder" {...(props as object)} />;
}

const FlareRecorder = createFlareComponent(Recorder);

test('an element with an enter is hidden from its first render, so its rest pose never shows', () => {
  renderStyles.length = 0;
  const r = mount(<FlareRecorder enter={slide({ from: 'bottom', distance: 30 })} />);

  // The enter starts in a layout effect, after this first render has been committed.
  expect(renderStyles[0]!.opacity).toBe(0);

  const playing = styleOf(find(r, 'recorder'));
  expect(playing.opacity).toBe(1);
  expect(transformValue(playing, 'translateY')).toBe(30);
});

test('an element without an enter is visible from its first render', () => {
  renderStyles.length = 0;
  mount(<FlareRecorder />);
  expect(renderStyles[0]!.opacity).toBe(1);
});

test('the style keeps the stable seven-entry transform list', () => {
  const r = mount(<FlareView testID="box" enter={slide({ from: 'right' })} />);
  const keys = (): string[] =>
    styleOf(find(r, 'box')).transform.map((entry) => Object.keys(entry)[0]!);
  const expected = [
    'perspective',
    'translateX',
    'translateY',
    'rotateX',
    'rotateY',
    'rotate',
    'scale',
  ];
  expect(keys()).toEqual(expected);
  expect(transformValue(styleOf(find(r, 'box')), 'perspective')).toBe(NO_PERSPECTIVE);
  act(() => reanimated.flush());
  expect(keys()).toEqual(expected);
});

test("the caller's style comes before the animated one", () => {
  const own = { backgroundColor: 'red' };
  const r = mount(<FlareView testID="box" style={own} />);
  const style = rn.props(find(r, 'box')).style;
  expect(Array.isArray(style)).toBe(true);
  expect((style as unknown[])[0]).toBe(own);
  expect(styleOf(find(r, 'box')).opacity).toBe(1);
});

/** The `transformOrigin` of every part of the host's `style` that sets one. */
const originsOf = (node: Element | null): unknown[] =>
  [rn.props(node).style]
    .flat(Number.POSITIVE_INFINITY)
    .filter((part) => typeof part === 'object' && part !== null && 'transformOrigin' in part)
    .map((part) => (part as { transformOrigin: unknown }).transformOrigin);

test('a flip puts its origin on the host as transformOrigin, before the animated style', () => {
  const own = { backgroundColor: 'red' };
  const r = mount(
    <FlareView testID="box" style={own} enter={flip({ origin: { x: 0, y: 0.5 } })} />,
  );
  const box = find(r, 'box');
  expect(originsOf(box)).toEqual(['0% 50%']);

  const parts = [rn.props(box).style].flat(Number.POSITIVE_INFINITY);
  expect(parts[0]).toBe(own);
  expect(parts).toHaveLength(3);
  expect(parts[1]).toEqual({ transformOrigin: '0% 50%' });
  expect(transformValue(styleOf(box), 'perspective')).toBe(800);
  expect(transformValue(styleOf(box), 'rotateY')).toBe('90deg');
});

test('a flip about the centre says so, and a preset without an origin adds no transformOrigin', () => {
  const r = mount(
    <>
      <FlareView testID="flip" enter={flip()} />
      <FlareView testID="fade" enter={fade()} />
    </>,
  );
  expect(originsOf(find(r, 'flip'))).toEqual(['50% 50%']);
  expect(originsOf(find(r, 'fade'))).toEqual([]);
  expect(rn.props(find(r, 'fade')).style).toHaveLength(2);
});

test("a flip with origin 'press' turns about the press point, in pixels", () => {
  const r = mount(
    <FlareButton testID="button" label="Delete" exit={flip({ origin: 'press' })} exitOn="press" />,
  );
  expect(originsOf(find(r, 'button'))).toEqual([]);
  fire(find(r, 'button'), 'onPressIn', touch(12, 5));
  fire(find(r, 'button'), 'onPress');
  expect(originsOf(find(r, 'button'))).toEqual(['12px 5px']);
});

test("a flip with origin 'press' turns about the centre before any press", () => {
  const r = mount(<FlareView testID="box" enter={flip({ origin: 'press' })} />);
  expect(originsOf(find(r, 'box'))).toEqual(['50% 50%']);
  expect(transformValue(styleOf(find(r, 'box')), 'rotateY')).toBe('90deg');
});

/** The parts of a `style` prop that are plain objects, merged; the animated part is left out. */
const plainStyleOf = (node: Element | null): Record<string, unknown> =>
  Object.assign(
    {},
    ...[rn.props(node).style]
      .flat(Number.POSITIVE_INFINITY)
      .filter((part) => typeof part === 'object' && part !== null && !('opacity' in part)),
  );

test('a FlareView with a live emerge has a shadow overlay as its last child: absolute fill, no pointer events', () => {
  const r = mount(
    <FlareView testID="box" enter={emerge({ shadow: { color: 'navy', opacity: 0.5 } })}>
      <Text testID="content">Hello</Text>
    </FlareView>,
  );
  const box = find(r, 'box')!;
  expect(box.children).toHaveLength(2);
  expectSameNode(box.firstElementChild, find(r, 'content'));
  const overlay = box.lastElementChild;
  expect(plainStyleOf(overlay)).toEqual({
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: 'none',
  });

  // The overlay darkens alone: a brightness of 0.5 under a navy shadow of 0.5, as one layer.
  expect(reanimated.styleOf(rn.props(overlay).style)).toEqual({
    opacity: 0.75,
    backgroundColor: 'rgb(0, 0, 85)',
  });
  expect('filter' in styleOf(box)).toBe(false);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(overlay).style)).toEqual({
    opacity: 0,
    backgroundColor: 'rgb(0, 0, 0)',
  });
  expect('filter' in styleOf(box)).toBe(false);
});

test('a host with an overlay has no filter key before, during and after an emerge, or after one is interrupted', () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  const r = mount(<Player probe={(next) => (fx = next)} />);
  const filtered = (): boolean => 'filter' in styleOf(find(r, 'box'));
  expect(filtered()).toBe(false);

  act(() => {
    fx!.play(emerge({ duration: 2 }));
  });
  expect(filtered()).toBe(false);
  act(() => reanimated.advance(0.5));
  expect(filtered()).toBe(false);
  act(() => reanimated.flush());
  expect(filtered()).toBe(false);

  for (const interrupts of [fade({ opacity: 0.5 }), press()]) {
    act(() => {
      fx!.play(emerge({ duration: 2 }));
    });
    act(() => reanimated.advance(0.5));
    act(() => {
      fx!.play(interrupts);
    });
    expect(filtered()).toBe(false);
    act(() => reanimated.flush());
    expect(filtered()).toBe(false);
  }
});

test('the overlay reaches over the border of its host: insets of minus the border widths', () => {
  const r = mount(
    <>
      <FlareView testID="all" style={{ borderWidth: 3 }} enter={emerge()} />
      <FlareView testID="side" style={{ borderBottomWidth: 4 }} enter={emerge()} />
      <FlareView
        testID="mixed"
        style={[{ borderWidth: 2 }, { borderLeftWidth: 6 }]}
        enter={emerge()}
      />
      <FlareView
        testID="logical"
        style={{ borderStartWidth: 5, borderEndWidth: 1 }}
        enter={emerge()}
      />
      <FlareView testID="none" style={{ padding: 8 }} enter={emerge()} />
    </>,
  );
  const insetsOf = (id: string): Record<string, unknown> => {
    const { position, pointerEvents, ...insets } = plainStyleOf(find(r, id)!.lastElementChild);
    expect(position).toBe('absolute');
    expect(pointerEvents).toBe('none');
    return insets;
  };
  expect(insetsOf('all')).toEqual({ top: -3, right: -3, bottom: -3, left: -3 });
  expect(insetsOf('side')).toEqual({ top: 0, right: 0, bottom: -4, left: 0 });
  expect(insetsOf('mixed')).toEqual({ top: -2, right: -2, bottom: -2, left: -6 });
  expect(insetsOf('logical')).toEqual({ top: 0, right: 0, bottom: 0, left: 0, start: -5, end: -1 });
  expect(insetsOf('none')).toEqual({ top: 0, right: 0, bottom: 0, left: 0 });
});

test("the overlay has the host's corner radii, from its flattened style", () => {
  const r = mount(
    <>
      <FlareView
        testID="round"
        style={[{ borderRadius: 12, padding: 8 }, [{ borderTopLeftRadius: 4 }, null]]}
        enter={emerge()}
      />
      <FlareView
        testID="corners"
        style={{
          borderTopRightRadius: 1,
          borderBottomRightRadius: 2,
          borderBottomLeftRadius: 3,
          borderTopStartRadius: '50%',
        }}
        enter={emerge()}
      />
      <FlareView testID="square" style={{ padding: 8 }} enter={emerge()} />
    </>,
  );
  expect(plainStyleOf(find(r, 'round')!.lastElementChild)).toEqual({
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: 'none',
    borderRadius: 12,
    borderTopLeftRadius: 4,
  });
  expect(plainStyleOf(find(r, 'corners')!.lastElementChild)).toMatchObject({
    borderTopRightRadius: 1,
    borderBottomRightRadius: 2,
    borderBottomLeftRadius: 3,
    borderTopStartRadius: '50%',
  });
  const square = plainStyleOf(find(r, 'square')!.lastElementChild);
  expect(Object.keys(square).filter((key) => key.endsWith('Radius'))).toEqual([]);
});

test('a shadow overlay appears only for a live emerge', () => {
  const r = mount(
    <>
      <FlareView testID="fade" enter={fade()} />
      <FlareView testID="slide" enter={slide()} exit={emerge()} />
      <FlareView testID="plain" />
    </>,
  );
  for (const id of ['fade', 'slide', 'plain']) expect(find(r, id)!.children).toHaveLength(0);
});

test('the overlay comes with a played emerge and goes with the next preset that is not one', () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  const r = mount(<Player probe={(next) => (fx = next)} />);
  const box = find(r, 'box')!;
  expect(box.children).toHaveLength(0);
  act(() => {
    fx!.play(emerge());
  });
  expect(box.children).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(box.lastElementChild).style).backgroundColor).toBe(
    'rgb(0, 0, 0)',
  );
  act(() => {
    fx!.play(fade({ opacity: 0.5 }));
  });
  expect(box.children).toHaveLength(0);
});

test('a FlareText and a FlareImage emerge without an overlay, and so does a pressable whose children are a function: they darken through filter', () => {
  const greeting = 'Hi';
  const dark = emerge({ shadow: { opacity: 0.5 } });
  const r = mount(
    <>
      <FlareText testID="text" enter={dark}>
        {greeting}
      </FlareText>
      <FlareImage testID="image" source={{ uri: 'https://example.test/a.png' }} enter={dark} />
      <FlarePressable testID="pressable" enter={dark}>
        {() => <Text testID="label">Go</Text>}
      </FlarePressable>
    </>,
  );
  expect(find(r, 'text')!.children).toHaveLength(0);
  expect(find(r, 'text')!.textContent).toBe('Hi');
  expect(find(r, 'image')!.children).toHaveLength(0);
  expect(find(r, 'pressable')!.children).toHaveLength(1);
  expectSameNode(find(r, 'pressable')!.firstElementChild, find(r, 'label'));
  const filterOf = (id: string): unknown =>
    (styleOf(find(r, id)) as Style & { filter?: unknown }).filter;
  for (const id of ['text', 'image', 'pressable']) {
    expect(filterOf(id)).toEqual([{ brightness: 0.5 }]);
  }
  act(() => reanimated.flush());
  for (const id of ['text', 'image', 'pressable']) {
    expect(filterOf(id)).toEqual([{ brightness: 1 }]);
  }
});

test('a pressable whose children are not a function has an overlay, and no filter', () => {
  const r = mount(
    <FlarePressable testID="pressable" enter={emerge()}>
      <Text testID="label">Go</Text>
    </FlarePressable>,
  );
  const pressable = find(r, 'pressable')!;
  expect(pressable.children).toHaveLength(2);
  expect(reanimated.styleOf(rn.props(pressable.lastElementChild).style).opacity).toBeGreaterThan(0);
  expect('filter' in styleOf(pressable)).toBe(false);
});

const filterOf = (node: Element | null): unknown =>
  (styleOf(node) as Style & { filter?: unknown }).filter;

test('a host that hides its overflow and has a border darkens through filter, and its overlay has the opacity of the shadow alone', () => {
  const dark = emerge({ shadow: { color: 'navy', opacity: 0.5 } });
  const r = mount(
    <>
      <FlareView testID="all" style={{ overflow: 'hidden', borderWidth: 2 }} enter={dark}>
        <Text testID="content">Hello</Text>
      </FlareView>
      <FlareView
        testID="side"
        style={[{ overflow: 'scroll' }, { borderTopWidth: 1 }]}
        enter={dark}
      />
      <FlareView testID="logical" style={{ overflow: 'hidden', borderEndWidth: 3 }} enter={dark} />
    </>,
  );
  const all = find(r, 'all')!;
  expect(all.children).toHaveLength(2);
  expectSameNode(all.firstElementChild, find(r, 'content'));
  for (const id of ['all', 'side', 'logical']) {
    const host = find(r, id)!;
    const overlay = host.lastElementChild;
    expect(filterOf(host)).toEqual([{ brightness: 0.5 }]);
    expect(plainStyleOf(overlay).backgroundColor).toBe('navy');
    expect(reanimated.styleOf(rn.props(overlay).style)).toEqual({ opacity: 0.5 });
  }
  act(() => reanimated.flush());
  for (const id of ['all', 'side', 'logical']) {
    const host = find(r, id)!;
    expect(filterOf(host)).toEqual([{ brightness: 1 }]);
    expect(reanimated.styleOf(rn.props(host.lastElementChild).style)).toEqual({ opacity: 0 });
  }
});

test('a host with only a hidden overflow, or only a border, has no filter: its overlay darkens it', () => {
  const dark = emerge({ shadow: { color: 'navy', opacity: 0.5 } });
  const r = mount(
    <>
      <FlareView testID="clipped" style={{ overflow: 'hidden' }} enter={dark} />
      <FlareView testID="bordered" style={{ borderWidth: 2 }} enter={dark} />
      <FlareView testID="visible" style={{ overflow: 'visible', borderWidth: 2 }} enter={dark} />
      <FlareView
        testID="no-width"
        style={{ overflow: 'hidden', borderWidth: 0, borderColor: 'red' }}
        enter={dark}
      />
      <FlareView
        testID="sides-off"
        style={{
          overflow: 'hidden',
          borderWidth: 2,
          borderTopWidth: 0,
          borderRightWidth: 0,
          borderBottomWidth: 0,
          borderLeftWidth: 0,
        }}
        enter={dark}
      />
    </>,
  );
  const ids = ['clipped', 'bordered', 'visible', 'no-width', 'sides-off'];
  for (const id of ids) {
    const host = find(r, id)!;
    expect('filter' in styleOf(host)).toBe(false);
    expect(reanimated.styleOf(rn.props(host.lastElementChild).style)).toEqual({
      opacity: 0.75,
      backgroundColor: 'rgb(0, 0, 85)',
    });
  }
  act(() => reanimated.flush());
  for (const id of ids) expect('filter' in styleOf(find(r, id))).toBe(false);
});

test('a pressable whose style function gives a hidden overflow and a border darkens through filter, pressed or not', () => {
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={({ pressed }) => ({ overflow: 'hidden', borderWidth: pressed ? 0 : 1 })}
      enter={emerge({ shadow: { opacity: 0.5 } })}
    >
      <Text>Go</Text>
    </FlarePressable>,
  );
  expect(filterOf(find(r, 'pressable'))).toEqual([{ brightness: 0.5 }]);
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect('filter' in styleOf(find(r, 'pressable'))).toBe(true);
});

test('a FlareButton exitOn="press" plays its exit on press, then calls onExited(true)', () => {
  const onExited = mock((_finished: boolean) => {});
  const onPress = mock(() => {});
  const r = mount(
    <FlareButton
      testID="button"
      label="Delete"
      exit={fade()}
      exitOn="press"
      onExited={onExited}
      onPress={onPress}
    />,
  );

  fire(find(r, 'button'), 'onPressIn', touch(12, 5));
  fire(find(r, 'button'), 'onPressOut');
  fire(find(r, 'button'), 'onPress');
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(onExited).not.toHaveBeenCalled();
  expect(styleOf(find(r, 'button')).opacity).toBe(1);
  expect(reanimated.timings.some((timing) => timing.finished === null)).toBe(true);

  act(() => reanimated.flush());
  expect(onExited.mock.calls).toEqual([[true]]);
  // Released: the button is gone, though its owner still renders it.
  expectSameNode(find(r, 'button'), null);
});

/**
 * The press point the runtime gave the snapshot run of the press exit of `pressed`, which is
 * rendered as under an FX host: its `exit` is a `shatter()` and its `exitOn` is `'press'`.
 */
const pressOfExit = async (
  pressed: ReactNode,
  pressIn: (r: Rendered) => void,
): Promise<unknown> => {
  const fx = createFakeFxRuntime();
  const ctx = makeFlareContext({ fx, capture: createFakeCapture().capture });
  const r = mount(<FlareContext.Provider value={ctx}>{pressed}</FlareContext.Provider>);
  pressIn(r);
  fire(find(r, 'pressed'), 'onPress');
  await settle();
  expect(fx.runs).toHaveLength(1);
  return fx.runs[0]!.options.press;
};

test('the press origin passed to the runtime is the locationX/Y of onPressIn', async () => {
  const point = await pressOfExit(
    <FlareButton testID="pressed" label="Delete" exit={shatter()} exitOn="press" />,
    (r) => fire(find(r, 'pressed'), 'onPressIn', touch(12, 5)),
  );
  expect(point).toEqual({ x: 12, y: 5 });
});

test('a FlareView reads the press origin from onTouchStart', async () => {
  const onTouchStart = mock((_event: unknown) => {});
  const event = touch(30, 8);
  const point = await pressOfExit(
    <FlareView testID="pressed" exit={shatter()} exitOn="press" onTouchStart={onTouchStart} />,
    (r) => fire(find(r, 'pressed'), 'onTouchStart', event),
  );
  expect(point).toEqual({ x: 30, y: 8 });
  expect(onTouchStart.mock.calls).toEqual([[event]]);
});

test('a FlarePressable does not also read the origin from onTouchStart', async () => {
  const point = await pressOfExit(
    <FlarePressable testID="pressed" exit={shatter()} exitOn="press" />,
    (r) => {
      expect(rn.props(find(r, 'pressed')).onTouchStart).toBeUndefined();
      fire(find(r, 'pressed'), 'onPressIn', touch(3, 4));
    },
  );
  expect(point).toEqual({ x: 3, y: 4 });
});

const labelled = (
  <FlareView testID="pressed" exit={shatter()} exitOn="press">
    <Text testID="label">Delete</Text>
  </FlareView>
);

// The host is 200 by 48 at (40, 300) in the root view, and the label 60 by 20 in its middle. On
// Android `getBoundingClientRect()` answers with the root view's offset in the window added, which
// the `pageX` and `pageY` of a touch do not have: under a status bar that is drawn over, 24 up.
test.each([
  ['in the root view', 0],
  ['moved by the offset of the root view in the window', -24],
])(
  'a touch on a child of a FlareView gives the press point in the pixels of the FlareView, the boxes %s',
  async (_name, offset) => {
    const point = await pressOfExit(labelled, (r) => {
      boxAt(find(r, 'pressed'), 40, 300 + offset, 200, 48);
      boxAt(find(r, 'label'), 110, 314 + offset, 60, 20);
      // The touch landed on the label, (30, 10) from the label's own corner.
      fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'label'), 30, 10, 140, 324));
    });
    expect(point).toEqual({ x: 100, y: 24 });
  },
);

test('a touch on the FlareView itself is its locationX/Y, whatever box the view answers', async () => {
  const point = await pressOfExit(labelled, (r) => {
    // As drawn while a preset has moved and scaled it, and under a root view that is offset.
    boxAt(find(r, 'pressed'), 65, 270, 150, 36);
    fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'pressed'), 30, 10, 70, 310));
  });
  expect(point).toEqual({ x: 30, y: 10 });
});

test('a press on a child of a FlareButton gives the press point in the pixels of the button', async () => {
  const point = await pressOfExit(
    <FlareButton testID="pressed" exit={shatter()} exitOn="press">
      <Text testID="label">Delete</Text>
    </FlareButton>,
    (r) => {
      boxAt(find(r, 'pressed'), 40, 276, 200, 48);
      boxAt(find(r, 'label'), 110, 290, 60, 20);
      fire(find(r, 'pressed'), 'onPressIn', touchOn(find(r, 'label'), 30, 10, 140, 324));
    },
  );
  expect(point).toEqual({ x: 100, y: 24 });
});

test("a flip with origin 'press' turns about the point of a touch on a child, in host pixels", () => {
  const r = mount(
    <FlareButton testID="button" exit={flip({ origin: 'press' })} exitOn="press">
      <Text testID="label">Delete</Text>
    </FlareButton>,
  );
  boxAt(find(r, 'button'), 40, 276, 200, 48);
  boxAt(find(r, 'label'), 110, 290, 60, 20);
  fire(find(r, 'button'), 'onPressIn', touchOn(find(r, 'label'), 30, 10, 140, 324));
  fire(find(r, 'button'), 'onPress');
  expect(originsOf(find(r, 'button'))).toEqual(['100px 24px']);
});

test('a host with no box keeps the locationX/Y of the touch', async () => {
  const point = await pressOfExit(labelled, (r) => {
    boxAt(find(r, 'pressed'), 0, 0, 0, 0);
    boxAt(find(r, 'label'), 110, 314, 60, 20);
    fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'label'), 30, 10, 140, 324));
  });
  expect(point).toEqual({ x: 30, y: 10 });
});

test('a touch on a child with no box keeps its locationX/Y', async () => {
  const point = await pressOfExit(labelled, (r) => {
    boxAt(find(r, 'pressed'), 40, 300, 200, 48);
    // What a view answers that has no layout of its own, as text inside a text.
    boxAt(find(r, 'label'), 0, 0, 0, 0);
    fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'label'), 30, 10, 140, 324));
  });
  expect(point).toEqual({ x: 30, y: 10 });
});

test.each([
  ['a view tag', 7],
  ['nothing', undefined],
  ['a view that cannot be measured', {}],
])('a touch whose target is %s keeps its locationX/Y', async (_name, target) => {
  const point = await pressOfExit(labelled, (r) => {
    boxAt(find(r, 'pressed'), 40, 300, 200, 48);
    fire(find(r, 'pressed'), 'onTouchStart', touchOn(target, 30, 10, 140, 324));
  });
  expect(point).toEqual({ x: 30, y: 10 });
});

test('a touch on a child whose box has no finite place keeps its locationX/Y', async () => {
  const point = await pressOfExit(labelled, (r) => {
    boxAt(find(r, 'pressed'), 40, 300, 200, 48);
    boxAt(find(r, 'label'), Number.NaN, Number.NaN, 60, 20);
    fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'label'), 30, 10, 140, 324));
  });
  expect(point).toEqual({ x: 30, y: 10 });
});

function Handle({ ref, ...rest }: { ref?: Ref<object>; style?: unknown }): ReactNode {
  useImperativeHandle(ref, () => ({}), []);
  return (
    <View testID="pressed" {...(rest as object)}>
      <Text testID="label">Delete</Text>
    </View>
  );
}

const FlareHandle = createFlareComponent(Handle);

test('a host whose ref is not a view keeps the locationX/Y of the touch', () => {
  const r = mount(<FlareHandle exit={flip({ origin: 'press' })} exitOn="press" />);
  boxAt(find(r, 'label'), 110, 314, 60, 20);
  fire(find(r, 'pressed'), 'onTouchStart', touchOn(find(r, 'label'), 30, 10, 140, 324));
  fire(find(r, 'pressed'), 'onPress');
  expect(originsOf(find(r, 'pressed'))).toEqual(['30px 10px']);
});

test('a touch whose event has no coordinates gives the runtime no press point', async () => {
  const point = await pressOfExit(
    <FlareView testID="pressed" exit={shatter()} exitOn="press" />,
    (r) => fire(find(r, 'pressed'), 'onTouchStart', { nativeEvent: {} }),
  );
  expect(point).toBeNull();
});

test("on native the pointer handlers of a FlareView are the caller's own", () => {
  const onPointerDown = mock((_event: unknown) => {});
  const r = mount(<FlareView testID="box" press={press()} onPointerDown={onPointerDown} />);
  const props = rn.props(find(r, 'box'));
  expect(props.onPointerDown).toBe(onPointerDown);
  expect('onPointerUp' in props).toBe(false);
  expect('onPointerCancel' in props).toBe(false);
  expect('onPointerLeave' in props).toBe(false);
});

test('without a press there is no press origin for the runtime', async () => {
  const point = await pressOfExit(
    <FlareButton testID="pressed" label="Delete" exit={shatter()} exitOn="press" />,
    () => {},
  );
  expect(point).toBeNull();
});

test('press feedback scales a FlarePressable to 0.96 while it is pressed', () => {
  const onPressIn = mock((_event: unknown) => {});
  const onPressOut = mock((_event: unknown) => {});
  const r = mount(
    <FlarePressable
      testID="pressable"
      press={press({ scale: 0.96 })}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
    />,
  );
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  act(() => reanimated.flush());
  expect(transformValue(styleOf(find(r, 'pressable')), 'scale')).toBeCloseTo(0.96, 6);
  expect(onPressIn).toHaveBeenCalledTimes(1);

  fire(find(r, 'pressable'), 'onPressOut');
  act(() => reanimated.flush());
  expect(transformValue(styleOf(find(r, 'pressable')), 'scale')).toBe(1);
  expect(onPressOut).toHaveBeenCalledTimes(1);
});

test.each(['onTouchEnd', 'onTouchCancel'])(
  '%s releases the press feedback of a FlareView',
  (release) => {
    const r = mount(<FlareView testID="box" press={press({ scale: 0.9 })} />);
    fire(find(r, 'box'), 'onTouchStart', touch(1, 1));
    act(() => reanimated.flush());
    expect(transformValue(styleOf(find(r, 'box')), 'scale')).toBeCloseTo(0.9, 6);

    fire(find(r, 'box'), release);
    act(() => reanimated.flush());
    expect(transformValue(styleOf(find(r, 'box')), 'scale')).toBe(1);
  },
);

const list = (show: boolean, props: Partial<ComponentProps<typeof FlareView>> = {}): ReactNode => (
  <View testID="parent">
    <FlarePresence>
      {show ? <FlareView key="a" testID="row" exit={fade()} {...props} /> : null}
    </FlarePresence>
  </View>
);

test('an exiting FlareView renders pointerEvents="none", and drops it when it re-presents', () => {
  const onExited = mock((_finished: boolean) => {});
  const props = { pointerEvents: 'box-only', onExited } as const;
  const r = mount(list(true, props));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('box-only');

  r.rerender(list(false, props));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('none');

  r.rerender(list(true, props));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('box-only');
  expect(onExited.mock.calls).toEqual([[false]]);
});

test('an exiting FlareView without a pointerEvents of its own drops the prop again', () => {
  const r = mount(list(true));
  expect(rn.props(find(r, 'row')).pointerEvents).toBeUndefined();
  r.rerender(list(false));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('none');
  r.rerender(list(true));
  expect(rn.props(find(r, 'row')).pointerEvents).toBeUndefined();
});

test('an exiting FlareView leaves the accessibility tree, and returns when it re-presents', () => {
  const r = mount(list(true));
  expect(rn.props(find(r, 'row')).importantForAccessibility).toBeUndefined();
  expect(rn.props(find(r, 'row')).accessibilityElementsHidden).toBeUndefined();

  r.rerender(list(false));
  expect(rn.props(find(r, 'row')).importantForAccessibility).toBe('no-hide-descendants');
  expect(rn.props(find(r, 'row')).accessibilityElementsHidden).toBe(true);

  r.rerender(list(true));
  expect(rn.props(find(r, 'row')).importantForAccessibility).toBeUndefined();
  expect(rn.props(find(r, 'row')).accessibilityElementsHidden).toBeUndefined();
});

test('a removed FlareView unmounts once its exit ends', () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(true, { onExited }));
  r.rerender(list(false, { onExited }));
  expect(find(r, 'row')).not.toBeNull();

  act(() => reanimated.flush());
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('on iOS a FlareButton exitOn="press" moves accessibility focus to its parent once, before it is hidden', () => {
  rn.platform.OS = 'ios';
  const r = mount(
    <View testID="parent">
      <FlareButton testID="button" label="Delete" exit={fade()} exitOn="press" />
    </View>,
  );
  const button = find(r, 'button');
  const opacityAtFocus: number[] = [];
  rn.onFocus = () => opacityAtFocus.push(styleOf(button).opacity);

  fire(button, 'onPressIn', touch(2, 2));
  expect(rn.focused).toEqual([]);
  fire(button, 'onPress');
  expect(rn.focused).toEqual([rn.tagOf(find(r, 'parent')!)]);
  expect(opacityAtFocus).toEqual([1]);

  fire(button, 'onPress');
  act(() => reanimated.flush());
  expect(rn.focused).toHaveLength(1);
});

test('on Android a press exit moves no focus, and still leaves the accessibility tree', () => {
  const r = mount(
    <View testID="parent">
      <FlareButton testID="button" label="Delete" exit={fade()} exitOn="press" />
    </View>,
  );
  const button = find(r, 'button');
  fire(button, 'onPressIn', touch(2, 2));
  fire(button, 'onPress');

  expect(rn.props(button).pointerEvents).toBe('none');
  expect(rn.props(button).importantForAccessibility).toBe('no-hide-descendants');
  act(() => reanimated.flush());
  expectSameNode(find(r, 'button'), null);
  expect(rn.focused).toEqual([]);
});

test('a list removal never moves accessibility focus', () => {
  rn.platform.OS = 'ios';
  const button = (show: boolean): ReactNode => (
    <View testID="parent">
      <FlarePresence>
        {show ? (
          <FlareButton key="a" testID="button" label="Row" exit={fade()} exitOn="press" />
        ) : null}
      </FlarePresence>
    </View>
  );
  const r = mount(button(true));
  r.rerender(button(false));
  expect(rn.props(find(r, 'button')).pointerEvents).toBe('none');
  // A press on a row that is already leaving starts nothing.
  fire(find(r, 'button'), 'onPress');
  act(() => reanimated.flush());
  expectSameNode(find(r, 'button'), null);
  expect(rn.focused).toEqual([]);
});

test('two FlareProvider mounts, one under StrictMode, add one reduceMotionChanged listener', () => {
  mount(
    <StrictMode>
      <FlareProvider>
        <FlareView testID="a" />
      </FlareProvider>
    </StrictMode>,
  );
  const second = mount(
    <FlareProvider>
      <FlareView testID="b" />
    </FlareProvider>,
  );
  second.rerender(
    <FlareProvider>
      <FlareView testID="b" />
    </FlareProvider>,
  );
  expect(rn.reduceMotionListeners()).toBe(1);
});

test('a reducedMotion source given to FlareProvider replaces the default one', () => {
  const r = mount(
    <FlareProvider reducedMotion={{ get: () => true, subscribe: () => () => {} }}>
      <FlareView testID="box" enter={slide({ from: 'right', distance: 48 })} />
    </FlareProvider>,
  );
  // Reduced: the slide plays as its fade fallback, so nothing moves.
  expect(transformValue(styleOf(find(r, 'box')), 'translateX')).toBe(0);
  expect(styleOf(find(r, 'box')).opacity).toBe(0);
});

test('the OS setting, heard by the default source, reduces motion', () => {
  mount(<FlareProvider />);
  act(() => rn.emit('reduceMotionChanged', true));
  // The default source is module state, shared by every provider of the file: put back whatever
  // the assertion does, so a failure here does not reduce motion for the tests after it.
  try {
    const r = mount(
      <FlareProvider>
        <FlareView testID="box" enter={slide({ from: 'right', distance: 48 })} />
      </FlareProvider>,
    );
    expect(transformValue(styleOf(find(r, 'box')), 'translateX')).toBe(0);
  } finally {
    act(() => rn.emit('reduceMotionChanged', false));
  }
});

test('FlareProvider resolves named presets through its registry', () => {
  const registry = createPresetRegistry();
  registry.register('pop', fade({ opacity: 0.25 }));
  const r = mount(
    <FlareProvider registry={registry}>
      <FlareView testID="box" enter="pop" />
    </FlareProvider>,
  );
  expect(styleOf(find(r, 'box')).opacity).toBeCloseTo(0.25, 6);
});

test.each([
  { rtl: true, isRTL: false, from: 48 },
  { rtl: false, isRTL: false, from: -48 },
  { rtl: undefined, isRTL: false, from: -48 },
  { rtl: undefined, isRTL: true, from: 48 },
])(
  'FlareProvider rtl=$rtl with I18nManager.isRTL=$isRTL slides from the start edge at $from px',
  ({ rtl, isRTL, from }) => {
    rn.i18n.isRTL = isRTL;
    const r = mount(
      <FlareProvider rtl={rtl}>
        <FlareView testID="box" enter={slide({ from: 'start', distance: 48 })} />
      </FlareProvider>,
    );
    expect(transformValue(styleOf(find(r, 'box')), 'translateX')).toBeCloseTo(from, 6);
  },
);

function Tip({ show }: { show: boolean }): ReactNode {
  const Overlay = useFlareContext().overlay;
  if (Overlay === null || !show) return null;
  return (
    <Overlay>
      <View testID="tip" />
    </Overlay>
  );
}

test('FlareProvider renders an overlay layer that children can portal into', () => {
  const tree = (show: boolean): ReactNode => (
    <FlareProvider>
      <View testID="app">
        <Tip show={show} />
      </View>
    </FlareProvider>
  );
  const r = mount(tree(true));
  const app = find(r, 'app')!;
  const layer = r.container.lastElementChild!;
  expectNotSameNode(layer, app);
  expect(rn.props(layer).pointerEvents).toBe('box-none');
  expect(rn.props(layer).style).toEqual({
    position: 'absolute',
    left: 0,
    top: 0,
    right: 0,
    bottom: 0,
  });

  const tip = find(r, 'tip');
  expect(tip).not.toBeNull();
  expect(layer.contains(tip)).toBe(true);
  expect(app.contains(tip)).toBe(false);

  r.rerender(tree(false));
  expectSameNode(find(r, 'tip'), null);
  expectSameNode(r.container.lastElementChild, layer);
});

test('content portalled into the overlay follows its updates', () => {
  function Label({ text }: { text: string }): ReactNode {
    const Overlay = useFlareContext().overlay;
    if (Overlay === null) return null;
    return (
      <Overlay>
        <Text testID="label">{text}</Text>
      </Overlay>
    );
  }
  const tree = (text: string): ReactNode => (
    <StrictMode>
      <FlareProvider>
        <Label text={text} />
      </FlareProvider>
    </StrictMode>
  );
  const r = mount(tree('one'));
  expect(r.container.querySelectorAll('[data-testid="label"]')).toHaveLength(1);
  expect(find(r, 'label')!.textContent).toBe('one');
  r.rerender(tree('two'));
  expect(find(r, 'label')!.textContent).toBe('two');
});

test('without a FlareProvider there is no overlay', () => {
  let overlay: unknown = 'unset';
  function Probe(): ReactNode {
    overlay = useFlareContext().overlay;
    return null;
  }
  mount(<Probe />);
  expect(overlay).toBeNull();
});

interface CardProps {
  title: string;
  ref?: Ref<RNView>;
  style?: unknown;
  pointerEvents?: 'none' | 'auto';
}

function Card({ title, ...host }: CardProps): ReactNode {
  return (
    <View testID="card" {...(host as object)}>
      <Text testID="title">{title}</Text>
    </View>
  );
}

const FlareCard = createFlareComponent(Card);

test('createFlareComponent(Custom) forwards ref to the host and passes props through', () => {
  const ref = createRef<RNView>();
  const r = mount(<FlareCard ref={ref} title="Hello" enter={fade()} />);
  const card = find(r, 'card');
  expect(card).not.toBeNull();
  expectSameNode(ref.current, card);
  expect(find(r, 'title')!.textContent).toBe('Hello');
  expect(styleOf(card).opacity).toBe(0);
  // The element options stay with the wrapper.
  expect(rn.props(card).enter).toBeUndefined();

  unmountNow(r);
  expectSameNode(ref.current, null);
});

test('createFlareComponent forwards a callback ref too', () => {
  const seen: unknown[] = [];
  const r = mount(<FlareCard ref={(node) => void seen.push(node)} title="Hello" />);
  expectSameNode(seen.at(-1), find(r, 'card'));
});

test('a callback ref that stays the same is called once per mount, then with null', () => {
  const seen: unknown[] = [];
  const ref = (node: RNView | null): void => void seen.push(node);
  const r = mount(<FlareCard ref={ref} title="Hello" />);
  const card = find(r, 'card');
  r.rerender(<FlareCard ref={ref} title="Again" />);
  expect(find(r, 'title')!.textContent).toBe('Again');
  expect(seen).toHaveLength(1);
  expectSameNode(seen[0], card);

  unmountNow(r);
  expect(seen).toHaveLength(2);
  expect(seen[1]).toBeNull();
});

test('a callback ref that returns a cleanup gets the cleanup called on unmount, never null', () => {
  const seen: unknown[] = [];
  const cleanup = mock(() => {});
  const ref = (node: RNView | null) => {
    seen.push(node);
    return cleanup;
  };
  const r = mount(<FlareCard ref={ref} title="Hello" />);
  const card = find(r, 'card');
  r.rerender(<FlareCard ref={ref} title="Again" />);
  expect(cleanup).not.toHaveBeenCalled();

  unmountNow(r);
  expect(cleanup).toHaveBeenCalledTimes(1);
  expect(seen).toHaveLength(1);
  expectSameNode(seen[0], card);
});

test('createAnimatedComponent is applied once per wrapped component, never during a render', () => {
  // One per wrapper the entry exports: FlareView, FlareText, FlareImage and FlarePressable.
  expect(createdAtImport).toHaveLength(4);
  expect(createdAtImport[0] === View).toBe(true);
  expect(createdAtImport[1] === Text).toBe(true);
  expect(createdAtImport[2] === Image).toBe(true);
  expect(createdAtImport[3] === Pressable).toBe(true);
  const before = reanimated.created.length;
  const r = mount(
    <FlareProvider>
      <FlareView testID="a" />
      <FlareView testID="b" />
      <FlareButton label="c" />
      <FlareCard title="d" />
    </FlareProvider>,
  );
  r.rerender(
    <FlareProvider>
      <FlareView testID="a" />
    </FlareProvider>,
  );
  expect(reanimated.created.length).toBe(before);
  expect(new Set(reanimated.created).size).toBe(reanimated.created.length);
});

test('FlareText, FlareImage and FlarePressable wrap their React Native hosts', () => {
  const r = mount(
    <>
      {/* biome-ignore lint/correctness/noReactNativeRawText: FlareText is a Text */}
      <FlareText testID="text">Hi</FlareText>
      <FlareImage testID="image" source={{ uri: 'https://example.test/a.png' }} />
      <FlarePressable testID="pressable">
        <Text>Go</Text>
      </FlarePressable>
    </>,
  );
  expect(find(r, 'text')!.tagName).toBe('SPAN');
  expect(find(r, 'text')!.textContent).toBe('Hi');
  expect(find(r, 'image')!.tagName).toBe('IMG');
  expect(rn.props(find(r, 'image')).source).toEqual({ uri: 'https://example.test/a.png' });
  expect(find(r, 'pressable')!.tagName).toBe('BUTTON');
  expect(find(r, 'pressable')!.textContent).toBe('Go');
  for (const id of ['text', 'image', 'pressable']) expect(styleOf(find(r, id)).opacity).toBe(1);
});

test('FlareButton renders its label as a Text, or its children', () => {
  const r = mount(
    <>
      <FlareButton testID="labelled" label="Save" />
      <FlareButton testID="custom">
        <View testID="icon" />
      </FlareButton>
    </>,
  );
  const labelled = find(r, 'labelled')!;
  expect(labelled.children).toHaveLength(1);
  expect(labelled.firstElementChild!.tagName).toBe('SPAN');
  expect(labelled.textContent).toBe('Save');
  expect(find(r, 'custom')!.contains(find(r, 'icon'))).toBe(true);
});

test('a FlareButton without exitOn="press" stays after a press', () => {
  const onPress = mock(() => {});
  const r = mount(<FlareButton testID="button" label="Save" exit={fade()} onPress={onPress} />);
  fire(find(r, 'button'), 'onPress');
  act(() => reanimated.flush());
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(find(r, 'button')).not.toBeNull();
  expect(rn.props(find(r, 'button')).pointerEvents).toBeUndefined();
});

function Player({ probe }: { probe(fx: ReturnType<typeof useFlareFx>): void }): ReactNode {
  const fx = useFlareFx();
  probe(fx);
  return <FlareView testID="box" ref={fx.ref} />;
}

test('useFlareFx plays a preset on the element its ref is on', async () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  const r = mount(<Player probe={(next) => (fx = next)} />);
  const ref: RefObject<RNView | null> = fx!.ref;
  expectSameNode(ref.current, find(r, 'box'));

  let played: Promise<boolean> | null = null;
  act(() => {
    played = fx!.play(fade({ opacity: 0.5 }));
  });
  expect(styleOf(find(r, 'box')).opacity).toBe(1);
  act(() => reanimated.flush());
  expect(styleOf(find(r, 'box')).opacity).toBeCloseTo(0.5, 6);
  expect(await played!).toBe(true);

  // No snapshot runtime is mounted, so there is nothing to capture for.
  expect(await fx!.prepare()).toBe(false);
});

test('the origin of a played flip is dropped by the next preset that has none', () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  const r = mount(<Player probe={(next) => (fx = next)} />);
  act(() => {
    fx!.play(flip({ origin: { x: 1, y: 1 } }));
  });
  expect(originsOf(find(r, 'box'))).toEqual(['100% 100%']);
  act(() => {
    fx!.play(fade({ opacity: 0.5 }));
  });
  expect(originsOf(find(r, 'box'))).toEqual([]);
});

test('useFlareFx is the same object on every render, and resolves false without an element', async () => {
  const seen: ReturnType<typeof useFlareFx>[] = [];
  function Unbound(): ReactNode {
    seen.push(useFlareFx());
    return null;
  }
  const r = mount(<Unbound />);
  r.rerender(<Unbound />);
  expect(seen.length).toBeGreaterThan(1);
  expect(seen.at(-1)).toBe(seen[0]!);
  expect(await seen[0]!.play(fade())).toBe(false);
  expect(await seen[0]!.prepare()).toBe(false);
});

test('useFlareFx swaps content: the preset plays out, update runs, and it plays back in', async () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  let setShade: (shade: string) => void = () => {};
  function Owner(): ReactNode {
    const [shade, set] = useState('old');
    setShade = set;
    fx = useFlareFx();
    return <FlareView testID="box" ref={fx.ref} accessibilityLabel={shade} />;
  }
  const r = mount(<Owner />);
  const labelOf = (): unknown => rn.props(find(r, 'box')).accessibilityLabel;

  let swapped: Promise<boolean> | null = null;
  await act(async () => {
    swapped = fx!.swap(() => setShade('new'), fade({ opacity: 0.5 }));
  });
  expect(labelOf()).toBe('old');
  expect(styleOf(find(r, 'box')).opacity).toBe(1);

  await act(async () => reanimated.flush());
  // The exit ended at the away pose, the change is in, and the enter starts from there.
  expect(labelOf()).toBe('new');
  expect(styleOf(find(r, 'box')).opacity).toBeCloseTo(0.5, 6);

  await act(async () => reanimated.flush());
  expect(styleOf(find(r, 'box')).opacity).toBe(1);
  expect(await swapped!).toBe(true);
});

test('a swap without an element calls update at once and resolves false', async () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  function Unbound(): ReactNode {
    fx = useFlareFx();
    return null;
  }
  mount(<Unbound />);
  const update = mock(() => {});
  const swapped = fx!.swap(update, fade());
  expect(update).toHaveBeenCalledTimes(1);
  expect(await swapped).toBe(false);
});

test('useFlareFx resolves false once its element has unmounted', async () => {
  let fx: ReturnType<typeof useFlareFx> | null = null;
  const tree = (show: boolean): ReactNode => (
    <>{show ? <Player probe={(next) => (fx = next)} /> : null}</>
  );
  const r = mount(tree(true));
  const held = fx!;
  r.rerender(tree(false));
  expect(await held.play(fade())).toBe(false);
});

interface PressState {
  pressed: boolean;
}

const byPress = ({ pressed }: PressState) => ({
  width: 160,
  height: 80,
  backgroundColor: pressed ? 'red' : 'gold',
});

const AT_REST = byPress({ pressed: false });
const PRESSED = byPress({ pressed: true });

test('a FlarePressable gets the style its function gives: not pressed, pressed while it is pressed, and not pressed after a release and after a cancelled press', () => {
  const onPressIn = mock((_event: unknown) => {});
  const onPressOut = mock((_event: unknown) => {});
  const onPress = mock((_event: unknown) => {});
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={byPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={onPress}
    />,
  );
  const shown = (): unknown => plainStyleOf(find(r, 'pressable'));
  expect(shown()).toEqual(AT_REST);

  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(shown()).toEqual(PRESSED);

  fire(find(r, 'pressable'), 'onPressOut');
  fire(find(r, 'pressable'), 'onPress');
  expect(shown()).toEqual(AT_REST);

  // React Native ends a cancelled press with `onPressOut` and no `onPress`.
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(shown()).toEqual(PRESSED);
  fire(find(r, 'pressable'), 'onPressOut');
  expect(shown()).toEqual(AT_REST);

  expect(onPressIn).toHaveBeenCalledTimes(2);
  expect(onPressOut).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenCalledTimes(1);
});

test('what a style function gives comes first in style, the origin of a flip next and the animated style last', () => {
  const rest = { backgroundColor: 'gold' };
  const held = { backgroundColor: 'red' };
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={({ pressed }) => (pressed ? held : rest)}
      enter={flip({ origin: { x: 0, y: 0.5 } })}
      press={press({ scale: 0.96 })}
    />,
  );
  const parts = (): unknown[] =>
    [rn.props(find(r, 'pressable')).style].flat(Number.POSITIVE_INFINITY);
  const expectOrder = (own: object): void => {
    expect(parts()).toHaveLength(3);
    expect(parts()[0]).toBe(own);
    expect(parts()[1]).toEqual({ transformOrigin: '0% 50%' });
    // Only an animated style has a worklet to evaluate: `styleOf` throws for any other.
    expect('transform' in reanimated.styleOf([parts()[2]])).toBe(true);
  };
  expectOrder(rest);

  act(() => reanimated.flush());
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  act(() => reanimated.flush());
  expectOrder(held);
  expect(transformValue(styleOf(find(r, 'pressable')), 'scale')).toBeCloseTo(0.96, 6);
});

const { createFlarePressable } = await import('../../src/rn/create-flare-component');

let countedRenders = 0;

function CountedPressable(props: ComponentProps<typeof Pressable>): ReactNode {
  countedRenders++;
  return <Pressable {...props} />;
}

const FlareCounted = createFlarePressable(CountedPressable);

test('a press renders an element again only when its style is a function', () => {
  const r = mount(
    <>
      <FlareCounted testID="object" style={AT_REST} />
      <FlareCounted testID="none" />
    </>,
  );
  countedRenders = 0;
  for (const id of ['object', 'none']) {
    fire(find(r, id), 'onPressIn', touch(1, 1));
    fire(find(r, id), 'onPressOut');
  }
  expect(countedRenders).toBe(0);
  expect(rn.props(find(r, 'object')).style).toEqual([AT_REST, expect.anything()]);

  const fn = mount(<FlareCounted testID="function" style={byPress} />);
  countedRenders = 0;
  fire(find(fn, 'function'), 'onPressIn', touch(1, 1));
  expect(countedRenders).toBeGreaterThan(0);
});

const pressedRow = (show: boolean): ReactNode => (
  <FlarePresence>
    {show ? <FlarePressable key="a" testID="row" style={byPress} exit={fade()} /> : null}
  </FlarePresence>
);

test('an element that starts to exit while it is pressed gets the style of not pressed, and keeps it when it comes back', () => {
  const r = mount(pressedRow(true));
  fire(find(r, 'row'), 'onPressIn', touch(1, 1));
  expect(plainStyleOf(find(r, 'row'))).toEqual(PRESSED);

  r.rerender(pressedRow(false));
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('none');
  expect(plainStyleOf(find(r, 'row'))).toEqual(AT_REST);

  r.rerender(pressedRow(true));
  expect(rn.props(find(r, 'row')).pointerEvents).toBeUndefined();
  expect(plainStyleOf(find(r, 'row'))).toEqual(AT_REST);
});

test('a press exit that starts before onPressOut shows the style of not pressed, and the late onPressOut still reaches the caller', () => {
  const onPressOut = mock((_event: unknown) => {});
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={byPress}
      exit={fade()}
      exitOn="press"
      onPressOut={onPressOut}
    />,
  );
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  // React Native holds `onPressOut` back until the press has lasted its minimum duration.
  fire(find(r, 'pressable'), 'onPress');
  expect(rn.props(find(r, 'pressable')).pointerEvents).toBe('none');
  expect(plainStyleOf(find(r, 'pressable'))).toEqual(AT_REST);

  fire(find(r, 'pressable'), 'onPressOut');
  expect(onPressOut).toHaveBeenCalledTimes(1);
  expect(plainStyleOf(find(r, 'pressable'))).toEqual(AT_REST);
});

test('the overlay of a live emerge takes its insets and corner radii from what the style function gives', () => {
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={({ pressed }) => ({ borderWidth: 2, borderRadius: pressed ? 4 : 12 })}
      enter={emerge()}
    >
      <Text>Go</Text>
    </FlarePressable>,
  );
  const overlay = (): Record<string, unknown> =>
    plainStyleOf(find(r, 'pressable')!.lastElementChild);
  expect(overlay()).toEqual({
    position: 'absolute',
    top: -2,
    right: -2,
    bottom: -2,
    left: -2,
    pointerEvents: 'none',
    borderRadius: 12,
  });

  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(overlay().borderRadius).toBe(4);
});
