import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { fade } from '../../src/core/presets';
import type { FlareLegendListProps } from '../../src/rn/flare-legend-list';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { installDom } from '../support/dom';
import { installLegendListMock } from '../support/mock-legend-list';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import {
  createMounts,
  hostOf,
  type Item,
  items,
  keyOf,
  makeFlareContext,
  renderRow,
  rows,
} from '../support/rn-harness';

installDom();
const rn = installRnMock();
const reanimated = installReanimatedMock();
const legendList = installLegendListMock();

// Loaded after the mocks, so the entry never reaches the real `react-native` or Legend List.
const { FlareLegendList } = await import('../../src/legend-list');
const { Text } = await import('react-native');

type ListOptions = Partial<
  Pick<
    FlareLegendListProps<Item>,
    | 'enter'
    | 'exit'
    | 'stagger'
    | 'animateInitial'
    | 'itemLayoutAnimation'
    | 'recycleItems'
    | 'extraData'
  >
>;

let ctx: FlareContextValue;

const tree = (data: Item[], options: ListOptions = {}): ReactNode => (
  <FlareContext.Provider value={ctx}>
    <FlareLegendList data={data} keyExtractor={keyOf} renderItem={renderRow} {...options} />
  </FlareContext.Provider>
);

const { mount, unmountAll } = createMounts();

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  legendList.reset();
  ctx = makeFlareContext();
});

afterEach(unmountAll);

test('the list is an AnimatedLegendList with LinearTransition as its item layout animation', () => {
  const r = mount(tree(items('a', 'b')));
  expect(rows(r)).toEqual(['a', 'b']);
  expect(legendList.lists.at(-1)!.itemLayoutAnimation).toBe(reanimated.LinearTransition);
  expect(reanimated.lists).toEqual([]);
});

test('an itemLayoutAnimation of undefined leaves LinearTransition in place', () => {
  mount(tree(items('a'), { itemLayoutAnimation: undefined }));
  expect(legendList.lists.at(-1)!.itemLayoutAnimation).toBe(reanimated.LinearTransition);
});

test('the caller’s itemLayoutAnimation replaces LinearTransition', () => {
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

test('with recycleItems a container given a new row plays its enter, and one given a seen row is at rest', () => {
  const options = { enter: fade(), recycleItems: true };
  const data = items('a', 'b', 'c');
  // One container on screen.
  rn.listWindow = { first: 0, last: 0 };
  const r = mount(tree(items('a', 'b'), options));
  r.rerender(tree(data, options));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.timings).toHaveLength(0);

  // The container held a row of the first render, which does not enter. The new row does.
  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(data, options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(0);

  // Given a row that has been on screen while the last one still enters, it is at rest.
  rn.listWindow = { first: 0, last: 0 };
  r.rerender(tree(data, options));
  expect(rows(r)).toEqual(['a']);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);
  act(() => reanimated.flush());
  expect(reanimated.styleOf(rn.props(hostOf(r, 'a')).style).opacity).toBe(1);

  rn.listWindow = { first: 2, last: 2 };
  r.rerender(tree(data, options));
  expect(rows(r)).toEqual(['c']);
  expect(reanimated.timings).toHaveLength(1);
  expect(reanimated.styleOf(rn.props(hostOf(r, 'c')).style).opacity).toBe(1);
});

test('a removed row stays rendered until its exit releases it', () => {
  const options = { exit: fade() };
  // The items an app keeps: the rows that stay are the same objects after the removal.
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const r = mount(tree([a, b, c], options));

  r.rerender(tree([a, c], options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
  expect((legendList.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'c']);
});

test('with recycleItems a removed row exits too', () => {
  const options = { exit: fade(), recycleItems: true };
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const r = mount(tree([a, b, c], options));

  r.rerender(tree([a, c], options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'c']);
});

test('a row that comes back before its exit ends is present again and stays', () => {
  const options = { exit: fade() };
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const r = mount(tree([a, b, c], options));
  const atRest = rn.props(hostOf(r, 'b')).pointerEvents;
  expect(atRest).not.toBe('none');

  r.rerender(tree([a, c], options));
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');

  // The same item under the same key: only the list's `extraData` has Legend List render it.
  r.rerender(tree([a, b, c], options));
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe(atRest);

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect((legendList.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'b', 'c']);
});

test('a row that comes back while another starts to exit is present again, and the other exits', () => {
  const options = { exit: fade() };
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const r = mount(tree([a, b, c], options));
  const atRest = rn.props(hostOf(r, 'b')).pointerEvents;
  expect(atRest).not.toBe('none');

  r.rerender(tree([a, c], options));
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe('none');
  expect(rn.props(hostOf(r, 'c')).pointerEvents).toBe(atRest);

  // One row is exiting before and after, so only which row it is tells the two apart.
  r.rerender(tree([a, b], options));
  expect(rows(r)).toEqual(['a', 'b', 'c']);
  expect(rn.props(hostOf(r, 'b')).pointerEvents).toBe(atRest);
  expect(rn.props(hostOf(r, 'c')).pointerEvents).toBe('none');

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'b']);
  expect((legendList.lists.at(-1)!.data as Item[]).map(keyOf)).toEqual(['a', 'b']);
});

/** A list that records the row of every `renderItem` call, and what the call was given. */
const counted = () => {
  const calls: string[] = [];
  const given: { index: number }[] = [];
  const of = (data: Item[], options: ListOptions = {}): ReactNode => (
    <FlareContext.Provider value={ctx}>
      <FlareLegendList
        data={data}
        keyExtractor={keyOf}
        renderItem={(info) => {
          calls.push(info.item.id);
          given.push(info);
          return <Text testID={`row-${info.item.id}`}>{info.item.id}</Text>;
        }}
        {...options}
      />
    </FlareContext.Provider>
  );
  return { calls, given, of };
};

test('a new data array renders only the rows whose item is new', () => {
  const data = items('a', 'b', 'c', 'd');
  const { calls, of } = counted();
  const r = mount(of(data));
  expect(calls).toEqual(['a', 'b', 'c', 'd']);
  calls.length = 0;

  r.rerender(of([...data]));
  expect(calls).toEqual([]);

  const replaced = [data[0]!, { id: 'b' }, data[2]!, data[3]!];
  r.rerender(of(replaced));
  expect(calls).toEqual(['b']);
  calls.length = 0;

  r.rerender(of([...replaced, { id: 'e' }]));
  expect(calls).toEqual(['e']);
});

test('a row that starts to exit renders every row again, and so does its release', () => {
  const options = { exit: fade() };
  const data = items('a', 'b', 'c');
  const { calls, of } = counted();
  const r = mount(of(data, options));
  calls.length = 0;

  r.rerender(of(data.slice(0, 2), options));
  expect(new Set(calls)).toEqual(new Set(['a', 'b', 'c']));
  calls.length = 0;

  act(() => reanimated.flush());
  expect(rows(r)).toEqual(['a', 'b']);
  expect(calls).toEqual(['a', 'b']);
});

test('the index given to renderItem answers a read after the render with the row’s index then', () => {
  const [a, b, c] = items('a', 'b', 'c') as [Item, Item, Item];
  const { given, of } = counted();
  const r = mount(of([b, c]));
  // What a handler made in the first render closed over.
  const [ofB, ofC] = given as [{ index: number }, { index: number }];

  r.rerender(of([a, b, c]));
  expect(ofB.index).toBe(1);
  expect(ofC.index).toBe(2);

  r.rerender(of([c]));
  expect(ofC.index).toBe(0);
});

test('the extraData of the list changes only when a row starts or stops exiting, or the caller’s extraData changes', () => {
  const data = items('a', 'b');
  const own = { selected: 'a' };
  const r = mount(tree(data, { exit: fade(), extraData: own }));
  const first = legendList.lists.at(-1)!.extraData;

  r.rerender(tree(data, { exit: fade(), extraData: own }));
  expect(legendList.lists.at(-1)!.extraData).toBe(first);

  const other = { selected: 'b' };
  r.rerender(tree(data, { exit: fade(), extraData: other }));
  const second = legendList.lists.at(-1)!.extraData;
  expect(second).not.toBe(first);

  r.rerender(tree(data.slice(0, 1), { exit: fade(), extraData: other }));
  expect(legendList.lists.at(-1)!.extraData).not.toBe(second);
});

test('the caller’s extraData reaches renderItem, and a change to it renders the rows again', () => {
  const data = items('a', 'b');
  const seen: string[] = [];
  const list = (extraData: string): ReactNode => (
    <FlareLegendList
      data={data}
      keyExtractor={keyOf}
      extraData={extraData}
      renderItem={(info) => {
        seen.push(`${info.item.id}:${String(info.extraData)}`);
        return <Text testID={`row-${info.item.id}`}>{info.item.id}</Text>;
      }}
    />
  );
  const r = mount(list('one'));
  expect(seen).toEqual(['a:one', 'b:one']);

  r.rerender(list('one'));
  expect(seen).toEqual(['a:one', 'b:one']);

  r.rerender(list('two'));
  expect(seen).toEqual(['a:one', 'b:one', 'a:two', 'b:two']);
});

test('without an extraData of the caller, renderItem gets undefined for it', () => {
  let given: unknown = 'unset';
  mount(
    <FlareLegendList
      data={items('a')}
      keyExtractor={keyOf}
      renderItem={(info) => {
        given = info.extraData;
        return <Text testID={`row-${info.item.id}`}>{info.item.id}</Text>;
      }}
    />,
  );
  expect(given).toBeUndefined();
});

test('the caller’s overrideItemLayout gets the caller’s extraData', () => {
  const calls: unknown[][] = [];
  const data = items('a');
  mount(
    <FlareLegendList
      data={data}
      keyExtractor={keyOf}
      renderItem={renderRow}
      extraData="own"
      overrideItemLayout={(...args) => {
        calls.push(args);
      }}
    />,
  );
  const props = legendList.lists.at(-1)!;
  const layout = { span: 1 };
  (props.overrideItemLayout as (...args: unknown[]) => void)(
    layout,
    data[0],
    0,
    2,
    props.extraData,
  );
  expect(calls).toEqual([[layout, data[0], 0, 2, 'own']]);
});

test('without an overrideItemLayout of the caller, the list gets none', () => {
  mount(tree(items('a')));
  expect(legendList.lists.at(-1)!.overrideItemLayout).toBeUndefined();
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
