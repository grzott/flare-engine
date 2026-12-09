import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, type ReactElement, type ReactNode } from 'react';
import { fade } from '../../src/core/presets';
import { createPresetRegistry } from '../../src/core/registry';
import type { FlareLegendListProps } from '../../src/rn/flare-legend-list';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { installDom, type Rendered, render } from '../support/dom';
import { createFakeFxRuntime, staticReducedMotion } from '../support/fakes';
import { installLegendListMock } from '../support/mock-legend-list';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const legendList = installLegendListMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Legend List.
const { FlareLegendList } = await import('../../src/legend-list');
const { Text } = await import('react-native');

interface Item {
  id: string;
}

type ListOptions = Partial<
  Pick<
    FlareLegendListProps<Item>,
    'enter' | 'exit' | 'stagger' | 'animateInitial' | 'itemLayoutAnimation'
  >
>;

const items = (...ids: string[]): Item[] => ids.map((id) => ({ id }));
const keyOf = (item: Item): string => item.id;
const renderRow = ({ item }: { item: Item }): ReactElement => (
  <Text testID={`row-${item.id}`}>{item.id}</Text>
);

let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareLegendList data={data} keyExtractor={keyOf} renderItem={renderRow} {...options} />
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

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  legendList.reset();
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

test('the list is an AnimatedLegendList with LinearTransition as its item layout animation', () => {
  const r = mount(tree(items('a', 'b')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(legendList.lists.at(-1)!.itemLayoutAnimation).toBe(reanimated.LinearTransition);
  expect(reanimated.lists).toEqual([]);
});

test('the caller’s itemLayoutAnimation replaces LinearTransition', () => {
  mount(tree(items('a'), { itemLayoutAnimation: undefined }));
  expect(legendList.lists.at(-1)!.itemLayoutAnimation).toBe(reanimated.LinearTransition);

  const own = () => ({ initialValues: {}, animations: {} });
  mount(tree(items('a'), { itemLayoutAnimation: own }));
  expect(legendList.lists.at(-1)!.itemLayoutAnimation).toBe(own);
});

test('the rows of the first render do not enter, and a later one does', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  expect(reanimated.timings).toHaveLength(0);

  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);
});

test('with animateInitial the rows of the first render enter too', () => {
  const r = mount(tree(items('a', 'b'), { enter: fade(), animateInitial: true }));
  expect(reanimated.timings.map((timing) => timing.duration)).toEqual([250, 250]);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(0);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'b')).style).opacity).toBe(0);
});

test('rows appended in one commit wait a stagger apart, and a later commit waits from 0', () => {
  const options = { enter: fade(), stagger: 0.04 };
  const r = mount(tree(items('a'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd'), options));
  r.rerender(tree(items('a', 'b', 'c', 'd', 'e'), options));

  // A `fade()` runs 250 ms, after the wait of its row.
  const ran = reanimated.timings.map((timing) => timing.duration ?? Number.NaN);
  expect(ran).toHaveLength(4);
  expect(ran[0]).toBe(250);
  expect(ran[1]).toBeCloseTo(290, 6);
  expect(ran[2]).toBeCloseTo(330, 6);
  expect(ran[3]).toBe(250);
});

test('a row scrolled out and back does not enter again', () => {
  const options = { enter: fade() };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(items('a', 'b', 'c'), options));
  act(() => reanimated.flush());

  rn.listWindow = { first: 0, last: 1 };
  r.rerender(tree(items('a', 'b', 'c'), options));
  rn.listWindow = null;
  r.rerender(tree(items('a', 'b', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(reanimated.timings).toHaveLength(1);
});

test('a removed row stays rendered until its exit releases it', () => {
  const options = { exit: fade() };
  const r = mount(tree(items('a', 'b', 'c'), options));

  r.rerender(tree(items('a', 'c'), options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
  expect((legendList.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
});

test('renderItem gets what Legend List gives it, and the other props pass through', () => {
  const seen: string[] = [];
  mount(
    <FlareLegendList
      horizontal
      recycleItems
      data={items('a', 'b')}
      keyExtractor={(item, index) => `${index}:${item.id}`}
      renderItem={({ item, index }) => {
        seen.push(`${index}:${item.id}`);
        return <Text testID={`row-${item.id}`}>{item.id}</Text>;
      }}
    />,
  );
  expect(seen).toEqual(['0:a', '1:b']);
  expect(legendList.lists.at(-1)).toMatchObject({ horizontal: true, recycleItems: true });
});
