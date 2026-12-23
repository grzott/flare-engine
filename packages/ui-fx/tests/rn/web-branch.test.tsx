import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ComponentProps, type ReactNode, StrictMode } from 'react';
import { emerge, fade, flip, press, slide } from '../../src/core/presets';
import type { PresetRef } from '../../src/core/registry';
import { FlarePresence } from '../../src/runtime/presence';
import { expectSameNode, installDom, type Rendered } from '../support/dom';
import { type FakeAnimation, installFakeAnimate } from '../support/fake-animate';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import {
  createMounts,
  hostOf,
  type Item,
  items,
  keyOf,
  renderRow,
  rows,
} from '../support/rn-harness';

installDom();
const waapi = installFakeAnimate();
// happy-dom's `CSS` has no `registerProperty`; with one, the shadow of an emerge has a moving edge.
Object.defineProperty(globalThis, 'CSS', { configurable: true, value: { registerProperty() {} } });
const rn = installRnMock();
const reanimated = installReanimatedMock();

// react-native-web: the wrappers read the platform once, when they are created at import.
rn.platform.OS = 'web';

const { createFlareComponent, FlareButton, FlareFlatList, FlarePressable, FlareView } =
  await import('../../src/index');
const { RecycleKeyContext } = await import('../../src/runtime/element');
const { View } = await import('react-native');

const { mount, unmountNow, unmountAll } = createMounts();

// The web driver samples a pose 60 times a second, and once more at the end.
const framesOf = (seconds: number): number => seconds * 60 + 1;

const find = (r: Rendered, testID: string): Element | null =>
  r.container.querySelector(`[data-testid="${testID}"]`);

/** Runs the animations to their end and lets the driver hear of it. */
const finish = async (animations: FakeAnimation[]): Promise<void> => {
  await act(async () => {
    for (const animation of animations) animation.finish();
  });
};

const fire = (node: Element | null, name: string, event: unknown = {}): void => {
  const handler = rn.props(node)[name];
  if (typeof handler !== 'function') throw new Error(`the host has no ${name}`);
  act(() => {
    handler(event);
  });
};

const touch = (x: number, y: number) => ({ nativeEvent: { locationX: x, locationY: y } });

/** A pointer event as react-native-web passes it on: the DOM event, in viewport coordinates. */
const pointer = (clientX: number, clientY: number) => ({ nativeEvent: { clientX, clientY } });

/**
 * A touch event as react-native-web passes it on: the DOM event, whose touches are in viewport
 * coordinates and which has no `locationX`.
 */
const domTouch = (clientX: number, clientY: number) => ({
  nativeEvent: { changedTouches: [{ clientX, clientY }] },
});

/** Gives a host node the box `getBoundingClientRect()` answers, in the viewport. */
const boxAt = (node: Element | null, left: number, top: number, width: number, height: number) => {
  if (node === null) throw new Error('no host to give a box');
  Reflect.set(node, 'getBoundingClientRect', () => ({ left, top, width, height }));
};

/** The `transformOrigin` of every part of the host's `style` that sets one. */
const originsOf = (node: Element | null): unknown[] =>
  [rn.props(node).style]
    .flat(Number.POSITIVE_INFINITY)
    .filter((part) => typeof part === 'object' && part !== null && 'transformOrigin' in part)
    .map((part) => (part as { transformOrigin: unknown }).transformOrigin);

beforeEach(() => {
  waapi.reset();
  reanimated.reset();
  rn.reset();
  // `rn.reset()` puts the platform back to Android.
  rn.platform.OS = 'web';
});

afterEach(unmountAll);

test('on the web a FlareView enters through the web driver, never through useAnimatedStyle', async () => {
  const onEntered = mock(() => {});
  const r = mount(
    <FlareView testID="box" enter={fade({ duration: 0.25 })} onEntered={onEntered} />,
  );
  const box = find(r, 'box')!;

  expect(reanimated.styleRenders).toBe(0);
  expect(reanimated.timings).toEqual([]);
  expect(waapi.animations).toHaveLength(2);
  const [transform, paint] = waapi.animations;
  expectSameNode(transform!.target, box);
  expectSameNode(paint!.target, box);
  expect(transform!.keyframes).toHaveLength(framesOf(0.25));
  expect(transform!.options.composite).toBe('add');
  expect(paint!.options.composite).toBe('replace');
  expect(paint!.keyframes[0]!.opacity).toBe(0);
  expect(onEntered).not.toHaveBeenCalled();

  await finish(waapi.animations);
  expect(onEntered).toHaveBeenCalledTimes(1);
  expect(reanimated.styleRenders).toBe(0);
});

test('on the web no host is made an animated component', () => {
  expect(reanimated.created).toEqual([]);
});

test("on the web the host gets the caller's style, with no animated style after it", () => {
  const own = { backgroundColor: 'red' };
  const r = mount(<FlareView testID="box" style={own} />);
  expect(rn.props(find(r, 'box')).style).toBe(own);
  expect(waapi.animations).toHaveLength(0);
});

test("on the web the origin of a flip follows the caller's style, and the flip plays in 3D", () => {
  const own = { backgroundColor: 'red' };
  const r = mount(
    <FlareView testID="box" style={own} enter={flip({ origin: { x: 0, y: 0.5 } })} />,
  );
  expect(rn.props(find(r, 'box')).style).toEqual([own, { transformOrigin: '0% 50%' }]);
  expect(waapi.animations[0]!.keyframes[0]!.transform).toBe(
    'perspective(800px) translate(0px, 0px) rotateX(0deg) rotateY(90deg) rotate(0deg) scale(1)',
  );
  expect(reanimated.styleRenders).toBe(0);
});

test('on the web a live emerge gets a plain overlay view, drawn by the web driver', () => {
  const r = mount(
    <>
      <FlareView testID="box" enter={emerge({ angle: 90 })}>
        <View testID="content" />
      </FlareView>
      <FlareView testID="fade" enter={fade()} />
    </>,
  );
  const box = find(r, 'box')!;
  expect(box.children).toHaveLength(2);
  expectSameNode(box.firstElementChild, find(r, 'content'));
  const overlay = box.lastElementChild as HTMLElement;
  expect(rn.props(overlay).style).toEqual({
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    pointerEvents: 'none',
  });
  expect(waapi.liveOn(box)).toHaveLength(2);
  expect(waapi.liveOn(overlay)).toHaveLength(1);
  expect(waapi.liveOn(overlay)[0]!.keyframes[0]).toEqual({ '--flare-edge': '0%', offset: 0 });

  expect(find(r, 'fade')!.children).toHaveLength(0);
  expect(reanimated.created).toEqual([]);
  expect(reanimated.styleRenders).toBe(0);
});

test('an entering slide starts from its distance', () => {
  mount(<FlareView testID="box" enter={slide({ from: 'right', distance: 48 })} />);
  expect(waapi.animations[0]!.keyframes[0]!.transform).toBe(
    'translate(48px, 0px) rotate(0deg) scale(1)',
  );
});

const list = (show: boolean, props: Partial<ComponentProps<typeof FlareView>> = {}): ReactNode => (
  <FlarePresence>
    {show ? <FlareView key="a" testID="row" exit={fade()} {...props} /> : null}
  </FlarePresence>
);

test('a removed FlareView plays its exit on the web driver and unmounts when both end', async () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(true, { onExited }));
  expect(waapi.animations).toHaveLength(0);

  r.rerender(list(false, { onExited }));
  expect(waapi.animations).toHaveLength(2);
  expect(waapi.animations[1]!.keyframes.at(-1)!.opacity).toBe(0);
  expect(rn.props(find(r, 'row')).pointerEvents).toBe('none');

  await finish([waapi.animations[0]!]);
  expect(find(r, 'row')).not.toBeNull();
  await finish([waapi.animations[1]!]);
  expectSameNode(find(r, 'row'), null);
  expect(onExited.mock.calls).toEqual([[true]]);
});

test('a row that comes back during its exit reverses both animations', () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(list(true, { onExited }));
  r.rerender(list(false, { onExited }));
  r.rerender(list(true, { onExited }));

  expect(waapi.animations).toHaveLength(2);
  expect(waapi.animations[0]!.calls).toEqual(['reverse']);
  expect(waapi.animations[1]!.calls).toEqual(['reverse']);
  expect(onExited.mock.calls).toEqual([[false]]);
  expect(rn.props(find(r, 'row')).pointerEvents).toBeUndefined();
});

test('a FlareButton exitOn="press" exits on the web driver and is released at its end', async () => {
  const onExited = mock((_finished: boolean) => {});
  const r = mount(
    <FlareButton testID="button" label="Delete" exit={fade()} exitOn="press" onExited={onExited} />,
  );
  fire(find(r, 'button'), 'onPressIn', touch(12, 5));
  fire(find(r, 'button'), 'onPress');
  expect(waapi.animations).toHaveLength(2);

  await finish(waapi.animations);
  expect(onExited.mock.calls).toEqual([[true]]);
  expectSameNode(find(r, 'button'), null);
});

test('on the web a press exit asks for no native tag', () => {
  const r = mount(
    <View testID="parent">
      <FlareButton testID="button" label="Delete" exit={fade()} exitOn="press" />
    </View>,
  );
  fire(find(r, 'button'), 'onPress');
  expect(rn.props(find(r, 'button')).pointerEvents).toBe('none');
  expect(rn.focused).toEqual([]);
});

// A mouse sends no touches: on the web a host that is not a pressable reads its press from the
// pointer, and from a touch only when no pointer event came before it.
test.each(['onPointerUp', 'onPointerCancel', 'onPointerLeave'])(
  'press feedback is an added scale animation on the host, from onPointerDown to %s',
  (release) => {
    const r = mount(<FlareView testID="box" press={press({ scale: 0.5 })} />);
    fire(find(r, 'box'), 'onPointerDown', pointer(1, 1));
    expect(waapi.animations).toHaveLength(1);
    expectSameNode(waapi.animations[0]!.target, find(r, 'box')!);
    expect(waapi.animations[0]!.options.composite).toBe('add');
    expect(waapi.animations[0]!.keyframes).toEqual([
      { transform: 'scale(1)' },
      { transform: 'scale(0.5)' },
    ]);

    fire(find(r, 'box'), release);
    expect(waapi.animations).toHaveLength(2);
    expect(waapi.animations[1]!.keyframes[1]).toEqual({ transform: 'scale(1)' });
    expect(reanimated.timings).toEqual([]);

    // The pointer leaves the element after it was lifted, with nothing left to release.
    fire(find(r, 'box'), 'onPointerLeave');
    expect(waapi.animations).toHaveLength(2);
  },
);

test('on the web a pointer that only passes over a FlareView releases nothing', () => {
  const r = mount(<FlareView testID="box" press={press({ scale: 0.5 })} />);
  fire(find(r, 'box'), 'onPointerLeave');
  expect(waapi.animations).toHaveLength(0);
});

// A component that passes on the touch handlers alone, which is all `createFlareComponent` asked
// of it before the press was read from the pointer, hears no pointer event.
test.each(['onTouchEnd', 'onTouchCancel'])(
  'on the web a touch that no pointer came before presses a FlareView, from onTouchStart to %s',
  (release) => {
    const r = mount(<FlareView testID="box" press={press({ scale: 0.5 })} />);
    fire(find(r, 'box'), 'onTouchStart', domTouch(1, 1));
    expect(waapi.animations).toHaveLength(1);
    expect(waapi.animations[0]!.keyframes).toEqual([
      { transform: 'scale(1)' },
      { transform: 'scale(0.5)' },
    ]);

    fire(find(r, 'box'), release);
    expect(waapi.animations).toHaveLength(2);
    expect(waapi.animations[1]!.keyframes[1]).toEqual({ transform: 'scale(1)' });
  },
);

// A browser sends a finger's `pointerdown` before its `touchstart`, and its `pointerup` before
// its `touchend`.
test('on the web a finger heard as a pointer and as a touch presses and releases once', () => {
  const r = mount(<FlareView testID="box" press={press({ scale: 0.5 })} />);
  fire(find(r, 'box'), 'onPointerDown', pointer(1, 1));
  fire(find(r, 'box'), 'onTouchStart', domTouch(1, 1));
  expect(waapi.animations).toHaveLength(1);

  fire(find(r, 'box'), 'onPointerUp');
  expect(waapi.animations).toHaveLength(2);
  fire(find(r, 'box'), 'onTouchEnd');
  expect(waapi.animations).toHaveLength(2);
});

test('on the web a touch that ends with no press held releases nothing', () => {
  const r = mount(<FlareView testID="box" press={press({ scale: 0.5 })} />);
  fire(find(r, 'box'), 'onTouchEnd');
  fire(find(r, 'box'), 'onTouchCancel');
  expect(waapi.animations).toHaveLength(0);
});

test("on the web the caller's own touch handlers still hear every event", () => {
  const heard: string[] = [];
  const hear = (name: string) => (event: unknown) => {
    expect(event).toBe(sent);
    heard.push(name);
  };
  const sent = domTouch(1, 1);
  const r = mount(
    <FlareView
      testID="box"
      press={press()}
      onTouchStart={hear('start')}
      onTouchEnd={hear('end')}
      onTouchCancel={hear('cancel')}
    />,
  );
  // The second touch starts while a pointer is held, and so starts no press of its own.
  for (const name of [
    'onTouchStart',
    'onTouchEnd',
    'onPointerDown',
    'onTouchStart',
    'onTouchCancel',
  ]) {
    fire(find(r, 'box'), name, name === 'onPointerDown' ? pointer(1, 1) : sent);
  }
  expect(heard).toEqual(['start', 'end', 'start', 'cancel']);
});

test("on the web the caller's own pointer handlers still hear every event", () => {
  const heard: string[] = [];
  const hear = (name: string) => (event: unknown) => {
    expect(event).toBe(sent);
    heard.push(name);
  };
  const sent = pointer(1, 1);
  const r = mount(
    <FlareView
      testID="box"
      press={press()}
      onPointerDown={hear('down')}
      onPointerUp={hear('up')}
      onPointerCancel={hear('cancel')}
      onPointerLeave={hear('leave')}
    />,
  );
  for (const name of ['onPointerDown', 'onPointerUp', 'onPointerCancel', 'onPointerLeave']) {
    fire(find(r, 'box'), name, sent);
  }
  expect(heard).toEqual(['down', 'up', 'cancel', 'leave']);
});

const pressFlip = <FlareView testID="box" exit={flip({ origin: 'press' })} exitOn="press" />;

test("on the web a FlareView's press point is where the pointer is in its own box", () => {
  const r = mount(pressFlip);
  boxAt(find(r, 'box'), 40, 300, 200, 48);
  fire(find(r, 'box'), 'onPointerDown', pointer(140, 324));
  fire(find(r, 'box'), 'onPress');
  expect(originsOf(find(r, 'box'))).toEqual(['100px 24px']);
});

test("on the web a FlareView's press point is where a touch with no pointer is in its own box", () => {
  const r = mount(pressFlip);
  boxAt(find(r, 'box'), 40, 300, 200, 48);
  fire(find(r, 'box'), 'onTouchStart', domTouch(140, 324));
  fire(find(r, 'box'), 'onPress');
  expect(originsOf(find(r, 'box'))).toEqual(['100px 24px']);
});

// What react-native-web's own responder events carry, and a DOM touch event does not.
test.each([
  ['only a locationX and a locationY', { nativeEvent: { locationX: 12, locationY: 5 } }],
  ['no touches', { nativeEvent: {} }],
  ['a touch without coordinates', { nativeEvent: { changedTouches: [{}] } }],
])('on the web a touch event with %s leaves the press point at the centre', (_name, event) => {
  const r = mount(pressFlip);
  boxAt(find(r, 'box'), 40, 300, 200, 48);
  fire(find(r, 'box'), 'onTouchStart', event);
  fire(find(r, 'box'), 'onPress');
  expect(originsOf(find(r, 'box'))).toEqual(['50% 50%']);
});

test('on the web a pointer event without coordinates leaves the press point at the centre', () => {
  const r = mount(pressFlip);
  boxAt(find(r, 'box'), 40, 300, 200, 48);
  fire(find(r, 'box'), 'onPointerDown', { nativeEvent: {} });
  fire(find(r, 'box'), 'onPress');
  expect(originsOf(find(r, 'box'))).toEqual(['50% 50%']);
});

test('on the web a press-in without a location leaves the press point at the centre', () => {
  const r = mount(
    <FlareButton testID="button" label="Delete" exit={flip({ origin: 'press' })} exitOn="press" />,
  );
  fire(find(r, 'button'), 'onPressIn', { nativeEvent: {} });
  fire(find(r, 'button'), 'onPress');
  expect(originsOf(find(r, 'button'))).toEqual(['50% 50%']);
});

test('on the web a pressable still reads its press point from the locationX/Y of onPressIn', () => {
  const r = mount(
    <FlareButton testID="button" label="Delete" exit={flip({ origin: 'press' })} exitOn="press" />,
  );
  boxAt(find(r, 'button'), 40, 300, 200, 48);
  // react-native-web measures `locationX` from the pressable, and `pageX` from the document.
  fire(find(r, 'button'), 'onPressIn', {
    nativeEvent: { locationX: 12, locationY: 5, pageX: 140, pageY: 1324 },
  });
  fire(find(r, 'button'), 'onPress');
  expect(originsOf(find(r, 'button'))).toEqual(['12px 5px']);
});

test('under StrictMode the enter is left with one pair of animations on the host', () => {
  const r = mount(
    <StrictMode>
      <FlareView testID="box" enter={slide({ from: 'right' })} />
    </StrictMode>,
  );
  // Added transforms stack, so a pair left over from the first effect pass would double the slide.
  expect(waapi.liveOn(find(r, 'box'))).toHaveLength(2);
});

test('unmounting removes the animations from the host', () => {
  const r = mount(<FlareView testID="box" enter={fade()} />);
  const box = find(r, 'box');
  expect(waapi.liveOn(box)).toHaveLength(2);
  unmountNow(r);
  expect(waapi.liveOn(box)).toHaveLength(0);
});

test('on the web a new recycle key starts the host over on a new driver, with its node kept', () => {
  const row = (id: string, enter?: PresetRef): ReactNode => (
    <RecycleKeyContext.Provider value={id}>
      <FlareView testID="box" enter={enter} />
    </RecycleKeyContext.Provider>
  );
  const r = mount(row('a', slide({ from: 'right' })));
  const box = find(r, 'box') as HTMLElement;
  expect(waapi.liveOn(box)).toHaveLength(2);
  // As a snapshot exit of the row leaves it.
  box.style.visibility = 'hidden';

  // A row that does not enter is at rest: nothing of the last row is left on the node.
  r.rerender(row('b'));
  expectSameNode(find(r, 'box'), box);
  expect(waapi.liveOn(box)).toHaveLength(0);
  expect(box.style.visibility).toBe('');

  r.rerender(row('c', fade()));
  expectSameNode(find(r, 'box'), box);
  const live = waapi.liveOn(box);
  expect(live).toHaveLength(2);
  expect(live[1]!.keyframes[0]!.opacity).toBe(0);

  r.rerender(row('c', fade()));
  expect(waapi.liveOn(box)).toHaveLength(2);
  expect(waapi.animations).toHaveLength(4);
});

function Card(props: { style?: unknown }): ReactNode {
  return <View testID="card" {...(props as object)} />;
}

const FlareCard = createFlareComponent(Card);

test('createFlareComponent(Custom) animates the host its ref reaches', () => {
  const r = mount(<FlareCard enter={fade()} />);
  expect(waapi.liveOn(find(r, 'card'))).toHaveLength(2);
  expect(reanimated.created).toEqual([]);
  expect(reanimated.styleRenders).toBe(0);
});

type ListOptions = Partial<
  Pick<ComponentProps<typeof FlareFlatList<Item>>, 'enter' | 'CellRendererComponent'>
>;

const flatList = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareFlatList
    testID="list"
    data={data}
    keyExtractor={keyOf}
    renderItem={renderRow}
    {...options}
  />
);

test('on the web the list is a plain FlatList, with no layout animation', () => {
  const r = mount(flatList(items('a', 'b')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.lists).toEqual([]);
  const list = rn.props(find(r, 'list'));
  expect('itemLayoutAnimation' in list).toBe(false);
});

test('on the web a row added to the list enters through the web driver', () => {
  const options = { enter: fade() };
  const r = mount(flatList(items('a'), options));
  expect(waapi.animations).toHaveLength(0);

  r.rerender(flatList(items('a', 'b'), options));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(waapi.liveOn(hostOf(r, 'a'))).toHaveLength(0);
  const live = waapi.liveOn(hostOf(r, 'b'));
  expect(live).toHaveLength(2);
  expect(live[1]!.keyframes[0]!.opacity).toBe(0);
  expect(reanimated.timings).toEqual([]);
  expect(reanimated.styleRenders).toBe(0);
});

function OwnCell({ children }: { children?: ReactNode }): ReactNode {
  return <View>{children}</View>;
}

test('on the web the FlatList gets the caller’s CellRendererComponent', () => {
  const r = mount(flatList(items('a', 'b'), { CellRendererComponent: OwnCell }));
  expect(reanimated.lists).toEqual([]);
  const list = rn.props(find(r, 'list'));
  expect(list.CellRendererComponent).toBe(OwnCell);
});

interface WebPressState {
  pressed: boolean;
  hovered?: boolean;
  focused?: boolean;
}

test('on the web a FlarePressable with a style function and a flip gets what the function gives, then the origin', () => {
  const states: WebPressState[] = [];
  const byPress = (state: WebPressState) => {
    states.push(state);
    return { width: 160, height: 80, backgroundColor: state.pressed ? 'red' : 'gold' };
  };
  const atRest = [byPress({ pressed: false }), { transformOrigin: '0% 50%' }];
  const pressed = [byPress({ pressed: true }), { transformOrigin: '0% 50%' }];
  const onPressIn = mock((_event: unknown) => {});
  const onPressOut = mock((_event: unknown) => {});
  const onPress = mock((_event: unknown) => {});
  const r = mount(
    <FlarePressable
      testID="pressable"
      style={byPress}
      enter={flip({ origin: { x: 0, y: 0.5 } })}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      onPress={onPress}
    />,
  );
  const shown = (): unknown => rn.props(find(r, 'pressable')).style;
  expect(shown()).toEqual(atRest);

  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(shown()).toEqual(pressed);

  fire(find(r, 'pressable'), 'onPressOut');
  fire(find(r, 'pressable'), 'onPress');
  expect(shown()).toEqual(atRest);

  // A cancelled press ends with `onPressOut` and no `onPress`.
  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(shown()).toEqual(pressed);
  fire(find(r, 'pressable'), 'onPressOut');
  expect(shown()).toEqual(atRest);

  expect(onPressIn).toHaveBeenCalledTimes(2);
  expect(onPressOut).toHaveBeenCalledTimes(2);
  expect(onPress).toHaveBeenCalledTimes(1);
  // The state is the pressable's own, so the function still hears of a hover and of focus.
  expect(states.at(-1)).toEqual({ hovered: false, focused: false, pressed: false });
  expect(reanimated.styleRenders).toBe(0);
});

test('on the web a style function reaches the pressable as it is while no preset sets an origin', () => {
  const states: WebPressState[] = [];
  const byPress = (state: WebPressState) => {
    states.push(state);
    return { opacity: state.pressed ? 0.5 : 1 };
  };
  const r = mount(<FlarePressable testID="pressable" style={byPress} enter={fade()} />);
  expect(rn.props(find(r, 'pressable')).style).toEqual({ opacity: 1 });
  // The state is the pressable's own, so the function still hears of a hover and of focus.
  expect(states.at(-1)).toEqual({ hovered: false, focused: false, pressed: false });

  fire(find(r, 'pressable'), 'onPressIn', touch(1, 1));
  expect(rn.props(find(r, 'pressable')).style).toEqual({ opacity: 0.5 });
  expect(states.at(-1)).toEqual({ hovered: false, focused: false, pressed: true });
  // The wrapper never calls the function itself, with a state of `pressed` alone.
  expect(states.filter((state) => !('hovered' in state && 'focused' in state))).toEqual([]);
});
