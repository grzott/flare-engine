import { mock } from 'bun:test';
import { createElement, Fragment, type ReactNode } from 'react';
import { MockFlatList, rn } from './mock-rn';

/** What the tests read. */
export const legendList = {
  /** The props of every `AnimatedLegendList` render, oldest first. */
  lists: [] as Record<string, unknown>[],
  reset(): void {
    legendList.lists = [];
  },
};

interface RecyclingProps {
  data?: ArrayLike<unknown> | null;
  renderItem?: ((info: { item: unknown; index: number }) => ReactNode) | null;
  testID?: string;
}

/**
 * The list with `recycleItems`: the n-th row on screen always renders in the n-th container, so a
 * container is given another row without being mounted again. It renders the rows inside
 * `rn.listWindow`.
 */
function RecyclingList({ data, renderItem, testID }: RecyclingProps): ReactNode {
  const window = rn.listWindow;
  const containers: ReactNode[] = [];
  Array.from(data ?? []).forEach((item, index) => {
    if (window !== null && (index < window.first || index > window.last)) return;
    containers.push(
      createElement(
        Fragment,
        { key: `container-${containers.length}` },
        renderItem?.({ item, index }),
      ),
    );
  });
  return createElement('div', { 'data-testid': testID }, containers);
}

function AnimatedLegendList(props: Record<string, unknown>): ReactNode {
  legendList.lists.push(props);
  return createElement(props.recycleItems === true ? RecyclingList : MockFlatList, props);
}

/**
 * Replaces `@legendapp/list/reanimated`. Call it before importing the module under test.
 *
 * `AnimatedLegendList` renders the `FlatList` of `mock-rn`: it mounts and unmounts its rows, as
 * Legend List does while `recycleItems` is off. With `recycleItems` it keeps its containers
 * mounted and hands each one the row now at its place, as `mock-flash-list` does with its cells.
 */
export const installLegendListMock = (): typeof legendList => {
  mock.module('@legendapp/list/reanimated', () => ({ AnimatedLegendList }));
  return legendList;
};
