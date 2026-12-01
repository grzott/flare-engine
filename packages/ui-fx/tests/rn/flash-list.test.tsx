import { afterEach, beforeEach, expect, test } from 'bun:test';
import {
  act,
  type ReactElement,
  type ReactNode,
  Suspense,
  startTransition,
  use,
  useEffect,
  useState,
} from 'react';
import { fade } from '../../src/core/presets';
import { createPresetRegistry } from '../../src/core/registry';
import type { FlareFlashListProps } from '../../src/rn/flare-flash-list';
import { RecycleKeyContext } from '../../src/runtime/element';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { installDom, type Rendered, render } from '../support/dom';
import { createFakeFxRuntime, staticReducedMotion } from '../support/fakes';
import { installFlashListMock } from '../support/mock-flash-list';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const flashList = await installFlashListMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or FlashList.
const { FlareFlashList } = await import('../../src/flash-list');
const { FlareView } = await import('../../src/index');
const { Text } = await import('react-native');

interface Item {
  id: string;
}

type ListOptions = Partial<
  Pick<FlareFlashListProps<Item>, 'enter' | 'exit' | 'stagger' | 'animateInitial' | 'ref'>
>;

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));
const keyOf = (item: Item): string => item.id;
const renderRow = ({ item }: { item: Item }): ReactElement => (
  <Text testID={`row-${item.id}`}>{item.id}</Text>
);

let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlashList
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

/** The ids of the rows the list last gave FlashList, without the instance suffix of a row id. */
const listed = (): string[] => flashList.renders.at(-1)!.keys.map((key) => key.split(':')[0]!);

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  flashList.reset();
  ctx = {
    registry: createPresetRegistry(),
    reducedMotion: staticReducedMotion(false),
    fx: createFakeFxRuntime(),
    capture: null,
    overlay: null,
    hostFactory: null,
    rtl: false,
  };
});

afterEach(() => {
  for (const r of rendered.splice(0)) r.unmount();
});

test('a recycled cell receiving a new key resets its phase to enter, not exit', () => {
  const options = { enter: fade(), exit: fade() };
  // One cell on screen.
  rn.listWindow = { first: 1, last: 1 };
  const r = mount(tree(items('a', 'b'), options));
  expect(rows(r)).toEqual(['b']);

  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('d', 'a'), options));
  expect(listed()).toEqual(['d', 'a', 'b']);
  expect(rows(r)).toEqual(['b']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(reanimated.timings).toHaveLength(1);

  // The list scrolls to its head: the cell that held the exiting row now holds the new one.
  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('d', 'a'), options));
  expect(rows(r)).toEqual(['d']);
  expect(rn.props(hostOf(r, 'd')).pointerEvents).not.toBe('none');
  expect(reanimated.timings).toHaveLength(2);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'd')).style).opacity).toBe(0);

  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'd')).style).opacity).toBe(1);
  // An exit would have released the row.
  expect(listed()).toEqual(['d', 'a']);
});

test('a recycled cell enters for a new row, and not for one that has been on screen', () => {
  const options = { enter: fade() };
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(0);

  // The cell held a row of the first render, which does not enter. The new row still does.
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  act(() => reanimated.flush());

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
});

let rowMounts = 0;

function CountedRow({ id }: { id: string }): ReactNode {
  useEffect(() => {
    rowMounts++;
  }, []);
  return <Text testID={`row-${id}`}>{id}</Text>;
}

const renderCounted = ({ item }: { item: Item }): ReactElement => <CountedRow id={item.id} />;

const countedTree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareFlashList
      testID="list"
      data={data}
      keyExtractor={keyOf}
      renderItem={renderCounted}
      {...options}
    />
  </FlareContext.Provider>
);

/** Scrolls the one cell on screen to the row at `index`. */
const scrollTo = (r: Rendered, index: number, data: Item[], options: ListOptions): void => {
  rn.listWindow = { first: index, last: index };
  r.rerender(countedTree(data, options));
};

test('the content of a cell stays mounted while the cell is recycled through other rows', () => {
  const options = { enter: fade(), exit: fade() };
  const data = items('a', 'b', 'c');
  rowMounts = 0;
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(countedTree(data, options));
  expect(rows(r)).toEqual(['a']);
  const host = hostOf(r, 'a');

  for (const [index, id] of [
    [1, 'b'],
    [2, 'c'],
    [0, 'a'],
  ] as const) {
    scrollTo(r, index, data, options);
    expect(rows(r)).toEqual([id]);
    expect(hostOf(r, id) === host).toBe(true);
  }
  expect(rowMounts).toBe(1);
});

test('a recycled cell that keeps its content plays the enter of a new row once', () => {
  const options = { enter: fade() };
  const data = items('a', 'b', 'c');
  rowMounts = 0;
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(countedTree(items('a', 'b'), options));
  r.rerender(countedTree(data, options));
  expect(reanimated.timings).toHaveLength(0);

  scrollTo(r, 2, data, options);
  expect(rows(r)).toEqual(['c']);
  expect(hostOf(r, 'c')!.textContent).toBe('c');
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);

  scrollTo(r, 0, data, options);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  scrollTo(r, 2, data, options);
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
  expect(rowMounts).toBe(1);
});

test('a row that has been on screen is at rest in a cell whose last row was still entering', () => {
  const options = { enter: fade() };
  const data = items('a', 'b', 'c');
  rowMounts = 0;
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(countedTree(items('a', 'b'), options));
  r.rerender(countedTree(data, options));

  scrollTo(r, 2, data, options);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);

  // The enter of the row the cell held does not go on over the one it holds now.
  scrollTo(r, 0, data, options);
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  expect(reanimated.timings).toHaveLength(1);
  expect(rowMounts).toBe(1);
});

// A transition whose render suspends is thrown away by React, and a later urgent render starts
// again from what was committed. The row the thrown-away render gave the cell must not survive it.
const never = new Promise<void>(() => {});

function Suspends({ when }: { when: boolean }): ReactNode {
  if (when) use(never);
  return null;
}

const cell = {
  setRow: (_row: string): void => {},
  tick: (): void => {},
};

function Cell({ initial }: { initial: string }): ReactNode {
  const [row, setRow] = useState(initial);
  const [, setTick] = useState(0);
  cell.setRow = setRow;
  cell.tick = () => setTick((n) => n + 1);
  return (
    <FlareContext.Provider value={ctx}>
      <Suspense fallback={null}>
        <RecycleKeyContext.Provider value={row}>
          <FlareView enter={fade()}>
            <Text testID={`row-${row}`}>{row}</Text>
          </FlareView>
        </RecycleKeyContext.Provider>
        <Suspends when={row !== initial} />
      </Suspense>
    </FlareContext.Provider>
  );
}

test('a row a discarded render gave the cell does not replay the enter of the row it holds', async () => {
  const r = mount(<Cell initial="a" />);
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);

  await act(async () => startTransition(() => cell.setRow('b')));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);

  await act(async () => cell.tick());
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(1);
});

test('a row whose cell is recycled while it exits is released', () => {
  const options = { exit: fade() };
  rn.listWindow = { first: 1, last: 1 };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  expect(listed()).toEqual(['a', 'b', 'c']);

  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(items('a', 'c'), options));
  expect(listed()).toEqual(['a', 'c']);
});

test('prepareForLayoutAnimationRender is called exactly once per removal', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  expect(flashList.prepareCalls).toBe(0);

  // The row stays in the list while it exits, so nothing moves yet.
  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(flashList.prepareCalls).toBe(0);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
  expect(flashList.prepareCalls).toBe(1);

  r.rerender(tree(items('a', 'c'), options));
  expect(flashList.prepareCalls).toBe(1);

  r.rerender(tree(items('a'), options));
  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a']);
  expect(flashList.prepareCalls).toBe(2);
});

test('the call comes before FlashList renders without the row', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));
  r.rerender(tree(items('a', 'c'), options));
  act(() => reanimated.flush());

  const first = flashList.renders.findIndex((list) => list.keys.length === 2);
  expect(flashList.renders[first]!.prepared).toBe(true);
  expect(flashList.renders.slice(0, first).every((list) => !list.prepared)).toBe(true);
});

test('a removal without an exit is prepared once too', () => {
  const r = mount(tree(items('a', 'b', 'c')));
  r.rerender(tree(items('a', 'c')));
  expect(rows(r)).toEqual(['a', 'c']);
  expect(flashList.prepareCalls).toBe(1);
  expect(flashList.renders.at(-1)!.prepared).toBe(true);
});

test('an insert is prepared once, and a changed item or a new order is not', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(flashList.prepareCalls).toBe(1);
  expect(flashList.renders.at(-1)!.prepared).toBe(true);

  r.rerender(tree(items('c', 'a', 'b'), options));
  expect(rows(r)).toEqual(['c', 'a', 'b']);
  expect(flashList.prepareCalls).toBe(1);
});

test('the caller’s ref gets the FlashList handle, and the other props pass through', () => {
  const handles: unknown[] = [];
  const seen: string[] = [];
  const r = mount(
    <FlareFlashList
      ref={(handle) => {
        handles.push(handle);
      }}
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
  expect(flashList.renders.at(-1)!.props).toMatchObject({ testID: 'list', horizontal: true });
  expect(handles).toHaveLength(1);
  expect(handles[0]).toHaveProperty('prepareForLayoutAnimationRender');

  r.unmount();
  rendered.length = 0;
  expect(handles.at(-1)).toBeNull();
});
