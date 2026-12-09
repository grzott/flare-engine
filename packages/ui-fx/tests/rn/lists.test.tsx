import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { act, type ReactElement, type ReactNode, StrictMode } from 'react';
import { fade, shatter } from '../../src/core/presets';
import { createPresetRegistry, type PresetRef } from '../../src/core/registry';
import type { FlareFlatListProps } from '../../src/rn/flare-flat-list';
import type { ElementPlatform } from '../../src/runtime/element';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { expectSameNode, installDom, type Rendered, render } from '../support/dom';
import { createFakeFxRuntime, createFakeTarget, staticReducedMotion } from '../support/fakes';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();

/** The `enter` each element was mounted with, in mount order. */
const enters = new Map<ElementPlatform, PresetRef | undefined>();

const element = await import('../../src/runtime/element');
// Taken before the mock: bun patches the loaded module, so `element.useFlareElement` becomes the spy.
const useRealElement = element.useFlareElement;
mock.module('../../src/runtime/element', () => ({
  ...element,
  useFlareElement: (...args: Parameters<typeof useRealElement>) => {
    const [options, platform] = args;
    // The wrappers give an element no capture target, so the tests give it one.
    platform.target ??= createFakeTarget();
    if (!enters.has(platform)) enters.set(platform, options.enter);
    return useRealElement(...args);
  },
}));

// Loaded after the mocks, so the entry never reaches the real `react-native` or Reanimated.
const { FlareFlatList, FlareItem, FlareView } = await import('../../src/index');
const { Text, View } = await import('react-native');

interface Item {
  id: string;
}

type ListOptions = Partial<
  Pick<FlareFlatListProps<Item>, 'enter' | 'exit' | 'stagger' | 'animateInitial'>
>;

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));
const keyOf = (item: Item): string => item.id;
const renderRow = ({ item }: { item: Item }): ReactElement => (
  <Text testID={`row-${item.id}`}>{item.id}</Text>
);

let fx = createFakeFxRuntime();
let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlatList
      testID="list"
      data={data}
      keyExtractor={keyOf}
      renderItem={renderRow}
      {...options}
    />
  </FlareContext.Provider>
);

const rendered: Rendered[] = [];

const mount = (el: ReactNode): Rendered => {
  const r = render(el);
  rendered.push(r);
  return r;
};

/** The ids of the rows on screen, top to bottom. */
const rows = (r: Rendered): string[] =>
  [...r.container.querySelectorAll('[data-testid^="row-"]')].map((node) =>
    node.getAttribute('data-testid')!.slice('row-'.length),
  );

/** The host view of the row under `id`: the element the list animates. */
const hostOf = (r: Rendered, id: string): Element | null =>
  r.container.querySelector(`[data-testid="row-${id}"]`)!.parentElement;

/** Seconds an enter waits before it starts. */
const startOf = (enter: PresetRef | undefined): number => {
  if (enter === undefined || typeof enter === 'string') throw new Error('no enter to read');
  return enter.kind === 'timeline' ? enter.entries[0]!.start : (enter.delay ?? 0);
};

/** Lets the measure of a snapshot exit land, so its run starts. */
const settle = async (): Promise<void> => {
  await act(async () => {});
};

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  enters.clear();
  fx = createFakeFxRuntime();
  ctx = {
    registry: createPresetRegistry(),
    reducedMotion: staticReducedMotion(false),
    fx,
    capture: null,
    overlay: null,
    hostFactory: null,
    rtl: false,
  };
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('a standalone FlareItem enters once per mount, and again when its key changes', () => {
  const item = (key: string): ReactNode => (
    <FlareItem itemKey={key} enter={fade()}>
      <Text testID="row-x">x</Text>
    </FlareItem>
  );
  const r = mount(item('x'));
  expect(reanimated.timings).toHaveLength(1);

  r.rerender(item('x'));
  expect(reanimated.timings).toHaveLength(1);

  r.rerender(item('y'));
  expect(reanimated.timings).toHaveLength(2);
});

test('the rows of the first render do not enter, unless animateInitial is set', () => {
  mount(tree(items('a', 'b'), { enter: fade() }));
  expect(reanimated.timings).toHaveLength(0);

  mount(tree(items('a', 'b'), { enter: fade(), animateInitial: true }));
  expect(reanimated.timings).toHaveLength(2);
});

test('a row scrolled out and back does not enter again', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);
  act(() => reanimated.flush());

  rn.listWindow = { first: 0, last: 1 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b']);

  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
});

test('a row that arrives off screen enters when it is first scrolled to, and only then', () => {
  const options = { enter: fade() };
  rn.listWindow = { first: 0, last: 1 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.timings).toHaveLength(0);

  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);

  rn.listWindow = { first: 0, last: 1 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);
});

test('a removed row stays rendered until its exit releases it', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));

  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a row holding a Flare component with no exit stays until its own exit ends', () => {
  const nested = ({ item }: { item: Item }): ReactElement => (
    <View testID={`row-${item.id}`}>
      <FlareView testID={`inner-${item.id}`} />
    </View>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareFlatList data={data} keyExtractor={keyOf} renderItem={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));

  r.rerender(list(items('a')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
});

test('a Flare component inside a removed row does not play its own exit', () => {
  const onExited = mock((_finished: boolean) => {});
  const nested = ({ item }: { item: Item }): ReactElement => (
    <View testID={`row-${item.id}`}>
      <FlareView testID={`inner-${item.id}`} exit={fade()} onExited={onExited} />
    </View>
  );
  const list = (data: Item[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareFlatList data={data} keyExtractor={keyOf} renderItem={nested} exit={fade()} />
    </FlareContext.Provider>
  );
  const r = mount(list(items('a', 'b')));
  const inner = (): Element | null => r.container.querySelector('[data-testid="inner-b"]');

  r.rerender(list(items('a')));
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(rn.props(inner()).pointerEvents).toBeUndefined();
  expect(reanimated.timings).toHaveLength(1);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
  expectSameNode(inner(), null);
  expect(onExited).not.toHaveBeenCalled();
});

test('a row scrolled away while it exits is released, so it does not stay in the data', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  expect((reanimated.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'b', 'c']);

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'c'), options));
  expect((reanimated.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
});

test('a removed row without an exit leaves at once', () => {
  const r = mount(tree(items('a', 'b', 'c')));
  r.rerender(tree(items('a', 'c')));
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a snapshot exit releases the row at handoff, while the overlay still plays', async () => {
  const options = { exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));

  r.rerender(tree(items('a', 'c'), options));
  await settle();
  expect(fx.runs).toHaveLength(1);
  expect(rows(r)).toEqual(['a', 'b', 'c']);

  // No frame passes and the run has not ended: the list loses the row in the handoff's commit.
  act(() => fx.handoff());
  expect(rows(r)).toEqual(['a', 'c']);
  const list = reanimated.lists.at(-1)!;
  expect((list.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
  expect(list.itemLayoutAnimation).toBe(reanimated.LinearTransition);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'c']);
});

test('undo: a key re-added during a snapshot exit gives one row, which enters fresh', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  await settle();
  act(() => fx.handoff());
  const run = fx.runs[0]!;
  expect(reanimated.timings).toHaveLength(0);

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  // The new row plays its own enter, and nothing reaches the old overlay.
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(0);
  expect(run.cancelResults).toEqual([]);
  expect(fx.runs).toHaveLength(1);

  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(1);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(run.cancelResults).toEqual([]);
});

test('undo in the very commit of the handoff still gives one visible row', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  act(() => {
    fx.handoff();
    r.rerender(tree(items('a', 'b', 'c'), options));
  });
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings).toHaveLength(1);

  act(() => fx.end(true));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
});

test('undo before the handoff keeps the row and cancels its run', async () => {
  const options = { enter: fade(), exit: shatter() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  const host = hostOf(r, 'b');
  r.rerender(tree(items('a', 'c'), options));
  await settle();

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expectSameNode(hostOf(r, 'b'), host);
  expect(fx.runs[0]!.cancelResults).toEqual([true]);
  expect(reanimated.timings).toHaveLength(0);
});

test('stagger offsets are 0, 0.04, 0.08 for three appended rows', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const [first, ...appended] = [...enters.values()];
  expect(first).toBeUndefined();
  expect(appended).toHaveLength(3);
  const starts = appended.map(startOf);
  expect(starts[0]).toBe(0);
  expect(starts[1]).toBeCloseTo(0.04, 9);
  expect(starts[2]).toBeCloseTo(0.08, 9);
});

test('stagger counts from 0 again for the rows of a later commit', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));

  const starts = [...enters.values()].slice(1).map(startOf);
  expect(starts[0]).toBe(0);
  expect(starts[1]).toBeCloseTo(0.04, 9);
  expect(starts[2]).toBe(0);
});

test('StrictMode: rows enter once and stagger the same', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(<StrictMode>{tree(items('a'), options)}</StrictMode>);
  r.rerender(<StrictMode>{tree(items('a', 'b', 'c'), options)}</StrictMode>);

  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings.filter((timing) => timing.finished === null)).toHaveLength(2);
  const offsets = new Set([...enters.values()].filter((e) => e !== undefined).map(startOf));
  expect([...offsets].sort()).toEqual([0, 0.04]);
});

test('renderItem gets the item and the list keeps the caller’s other props', () => {
  const seen: string[] = [];
  const r = mount(
    <FlareFlatList
      testID="list"
      horizontal
      data={items('a', 'b')}
      keyExtractor={(item, index) => `${index}:${item.id}`}
      renderItem={({ item, index }) => {
        seen.push(`${index}:${item.id}`);
        return <Text testID={`row-${item.id}`}>{item.id}</Text>;
      }}
    />,
  );
  expect(seen).toEqual(['0:a', '1:b']);
  expect(rn.props(r.container.querySelector('[data-testid="list"]')).horizontal).toBe(true);
});

test('on the web the list is a plain FlatList, with no layout animation', () => {
  rn.platform.OS = 'web';
  const r = mount(tree(items('a', 'b')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.lists).toEqual([]);
  const list = rn.props(r.container.querySelector('[data-testid="list"]'));
  expect('itemLayoutAnimation' in list).toBe(false);
});

function OwnCell({ children }: { children?: ReactNode }): ReactNode {
  return <View>{children}</View>;
}

const withOwnCell = (data: Item[]): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlatList
      testID="list"
      data={data}
      keyExtractor={keyOf}
      renderItem={renderRow}
      CellRendererComponent={OwnCell}
    />
  </FlareContext.Provider>
);

test('on native a CellRendererComponent is not passed on to the Reanimated list', () => {
  const r = mount(withOwnCell(items('a', 'b')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(reanimated.lists).toHaveLength(1);
  const list = reanimated.lists[0]!;
  expect('CellRendererComponent' in list).toBe(false);
  expect(list.itemLayoutAnimation).toBe(reanimated.LinearTransition);
});

test('on the web the FlatList gets the caller’s CellRendererComponent', () => {
  rn.platform.OS = 'web';
  const r = mount(withOwnCell(items('a', 'b')));
  expect(reanimated.lists).toEqual([]);
  const list = rn.props(r.container.querySelector('[data-testid="list"]'));
  expect(list.CellRendererComponent).toBe(OwnCell);
});
