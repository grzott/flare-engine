import { mock } from 'bun:test';
import { createElement, type ReactNode, useMemo } from 'react';
import { rn } from './mock-rn';

/** What the tests read. */
export const legendList = {
  /** The props of every `AnimatedLegendList` render, oldest first. */
  lists: [] as Record<string, unknown>[],
  reset(): void {
    legendList.lists = [];
  },
};

interface RowInfo {
  data: readonly unknown[];
  extraData: unknown;
  item: unknown;
  readonly index: number;
}

interface ListProps {
  data?: ArrayLike<unknown> | null;
  renderItem?: ((info: RowInfo) => ReactNode) | null;
  keyExtractor?: (item: unknown, index: number) => string;
  extraData?: unknown;
  recycleItems?: boolean;
  testID?: string;
}

interface ContainerProps {
  itemKey: string;
  item: unknown;
  index: number;
  data: readonly unknown[];
  extraData: unknown;
  renderItem: ListProps['renderItem'];
}

interface RenderCache {
  rendered: boolean;
  readsIndex: boolean;
  index: number;
  value: ReactNode;
}

/**
 * One container, which calls `renderItem` as the `Container` of Legend List does: again only when
 * its key, its item or `extraData` changes, or when its index changes and `renderItem` read
 * `index` the last time. A new `renderItem` or a new `data` array alone renders nothing again.
 */
function Container(props: ContainerProps): ReactNode {
  const { itemKey, item, index, data, extraData, renderItem } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: a change in any of the three empties the cache
  const cache = useMemo<RenderCache>(
    () => ({ rendered: false, readsIndex: false, index: -1, value: null }),
    [itemKey, item, extraData],
  );
  if (!cache.rendered || (cache.index !== index && cache.readsIndex)) {
    cache.rendered = true;
    cache.readsIndex = false;
    cache.index = index;
    cache.value = renderItem?.({
      data,
      extraData,
      item,
      get index() {
        cache.readsIndex = true;
        return index;
      },
    });
  }
  return cache.value;
}

/**
 * The rows inside `rn.listWindow`, one container each. Without `recycleItems` a container is keyed
 * by its row, so it mounts and unmounts with it. With `recycleItems` the n-th row on screen always
 * renders in the n-th container, so a container is given another row without being mounted again.
 */
function Rows(props: ListProps): ReactNode {
  const { renderItem, keyExtractor, extraData, recycleItems, testID } = props;
  const data = Array.from(props.data ?? []);
  const window = rn.listWindow;
  const containers: ReactNode[] = [];
  data.forEach((item, index) => {
    if (window !== null && (index < window.first || index > window.last)) return;
    const itemKey = keyExtractor === undefined ? String(index) : keyExtractor(item, index);
    containers.push(
      createElement(Container, {
        key: recycleItems === true ? `container-${containers.length}` : itemKey,
        itemKey,
        item,
        index,
        data,
        extraData,
        renderItem,
      }),
    );
  });
  return createElement('div', { 'data-testid': testID }, containers);
}

function AnimatedLegendList(props: Record<string, unknown>): ReactNode {
  legendList.lists.push(props);
  return createElement(Rows, props);
}

/**
 * Replaces `@legendapp/list/reanimated`. Call it before importing the module under test.
 *
 * `AnimatedLegendList` mounts and unmounts its rows, as Legend List does while `recycleItems` is
 * off. With `recycleItems` it keeps its containers mounted and hands each one the row now at its
 * place, as `mock-flash-list` does with its cells. Either way a row whose key and item are the
 * ones it had is rendered again only when `extraData` changes, or when its index changes and
 * `renderItem` read it.
 */
export const installLegendListMock = (): typeof legendList => {
  mock.module('@legendapp/list/reanimated', () => ({ AnimatedLegendList }));
  return legendList;
};
