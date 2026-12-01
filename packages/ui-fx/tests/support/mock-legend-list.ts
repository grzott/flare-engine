import { mock } from 'bun:test';
import { createElement, type ReactNode } from 'react';
import { MockFlatList } from './mock-rn';

/** What the tests read. */
export const legendList = {
  /** The props of every `AnimatedLegendList` render, oldest first. */
  lists: [] as Record<string, unknown>[],
  reset(): void {
    legendList.lists = [];
  },
};

function AnimatedLegendList(props: Record<string, unknown>): ReactNode {
  legendList.lists.push(props);
  return createElement(MockFlatList, props);
}

/**
 * Replaces `@legendapp/list/reanimated`. Call it before importing the module under test.
 *
 * `AnimatedLegendList` renders the `FlatList` of `mock-rn`: it mounts and unmounts its rows, as
 * Legend List does while `recycleItems` is off.
 */
export const installLegendListMock = (): typeof legendList => {
  mock.module('@legendapp/list/reanimated', () => ({ AnimatedLegendList }));
  return legendList;
};
