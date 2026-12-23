import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { fade } from '../../src/core/presets';
import { FlareContext, type FlareContextValue } from '../../src/runtime/provider-context';
import { installDom } from '../support/dom';
import { installFlashListMock } from '../support/mock-flash-list';
import { installLegendListMock } from '../support/mock-legend-list';
import { installReanimatedMock } from '../support/mock-reanimated';
import { installRnMock } from '../support/mock-rn';
import {
  createMounts,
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
const flashList = await installFlashListMock();
const legendList = installLegendListMock();

// Loaded after the mocks, so no entry reaches the real `react-native` or a real list.
const { FlareFlatList } = await import('../../src/index');
const { FlareFlashList } = await import('../../src/flash-list');
const { FlareLegendList } = await import('../../src/legend-list');

const EXIT = fade();

const idsOf = (data: unknown): string[] => Array.from(data as Item[], keyOf);

interface Adapter {
  name: string;
  list(data: Item[], stagger?: number): ReactNode;
  /** The ids of the items the adapter gave the list it wraps at its last render. */
  given(): string[];
}

const adapters: Adapter[] = [
  {
    name: 'FlareFlatList',
    list: (data, stagger) => (
      <FlareFlatList
        data={data}
        keyExtractor={keyOf}
        renderItem={renderRow}
        exit={EXIT}
        stagger={stagger}
      />
    ),
    given: () => idsOf(reanimated.lists.at(-1)!.data),
  },
  {
    name: 'FlareFlashList',
    list: (data, stagger) => (
      <FlareFlashList
        data={data}
        keyExtractor={keyOf}
        renderItem={renderRow}
        exit={EXIT}
        stagger={stagger}
      />
    ),
    given: () => idsOf(flashList.renders.at(-1)!.props.data),
  },
  {
    name: 'FlareLegendList',
    list: (data, stagger) => (
      <FlareLegendList
        data={data}
        keyExtractor={keyOf}
        renderItem={renderRow}
        exit={EXIT}
        stagger={stagger}
      />
    ),
    given: () => idsOf(legendList.lists.at(-1)!.data),
  },
];

let ctx: FlareContextValue;

const { mount, unmountAll } = createMounts();

beforeEach(() => {
  rn.reset();
  reanimated.reset();
  flashList.reset();
  legendList.reset();
  ctx = makeFlareContext();
});

afterEach(unmountAll);

for (const adapter of adapters) {
  const staggered = (stagger: number | undefined, ...ids: string[]): ReactNode => (
    <FlareContext.Provider value={ctx}>
      {adapter.list(items(...ids), stagger)}
    </FlareContext.Provider>
  );
  const tree = (...ids: string[]): ReactNode => staggered(undefined, ...ids);

  describe(adapter.name, () => {
    test('a row deleted before the list ever mounted it leaves the data at once', () => {
      rn.listWindow = { first: 0, last: 0 };
      const r = mount(tree('a', 'b', 'c', 'd', 'e'));
      expect(rows(r)).toEqual(['a']);

      r.rerender(tree('a'));
      expect(adapter.given()).toEqual(['a']);
      expect(rows(r)).toEqual(['a']);
    });

    test('a row deleted after the list unmounted it leaves the data at once', () => {
      const r = mount(tree('a', 'b', 'c'));
      expect(rows(r)).toEqual(['a', 'b', 'c']);
      rn.listWindow = { first: 0, last: 0 };
      r.rerender(tree('a', 'b', 'c'));
      expect(rows(r)).toEqual(['a']);

      r.rerender(tree('a'));
      expect(adapter.given()).toEqual(['a']);
    });

    test('a row deleted after its place on screen went to another row leaves the data at once', () => {
      rn.listWindow = { first: 1, last: 1 };
      const r = mount(tree('a', 'b', 'c'));
      expect(rows(r)).toEqual(['b']);
      rn.listWindow = { first: 2, last: 2 };
      r.rerender(tree('a', 'b', 'c'));
      expect(rows(r)).toEqual(['c']);

      r.rerender(tree('a', 'c'));
      expect(adapter.given()).toEqual(['a', 'c']);
    });

    test('a row deleted while it is mounted stays in the data until its exit ends', () => {
      rn.listWindow = { first: 0, last: 1 };
      const r = mount(tree('a', 'b', 'c', 'd'));
      expect(rows(r)).toEqual(['a', 'b']);

      r.rerender(tree('a'));
      expect(adapter.given()).toEqual(['a', 'b']);
      expect(rows(r)).toEqual(['a', 'b']);

      act(() => reanimated.flush());
      expect(adapter.given()).toEqual(['a']);
      expect(rows(r)).toEqual(['a']);
    });

    test('a mounted row that exits stays through a change of stagger and a later deletion', () => {
      const r = mount(staggered(0.04, 'a', 'b', 'c'));
      r.rerender(staggered(0.04, 'a', 'c'));
      expect(adapter.given()).toEqual(['a', 'b', 'c']);

      r.rerender(staggered(0.1, 'a', 'c'));
      r.rerender(staggered(0.1, 'a'));
      expect(adapter.given()).toEqual(['a', 'b', 'c']);
      expect(rows(r)).toEqual(['a', 'b', 'c']);

      act(() => reanimated.flush());
      expect(adapter.given()).toEqual(['a']);
    });
  });
}
