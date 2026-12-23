import type { LegendListRenderItemProps } from '@legendapp/list/react-native';
import { AnimatedLegendList, type AnimatedLegendListProps } from '@legendapp/list/reanimated';
import { type ReactNode, useCallback, useMemo } from 'react';
import { LinearTransition } from 'react-native-reanimated';
import type { PresetRef } from '../core/registry';
import { useFlarePresenceList } from '../runtime/list-presence';
import { ListRow, ListScopeContext, rowId, useListScope } from '../runtime/list-rows';
import { FlareItem } from './flare-item';

export type FlareLegendListProps<T> = Omit<
  AnimatedLegendListProps<T>,
  'data' | 'renderItem' | 'children' | 'keyExtractor'
> & {
  data: readonly T[];
  renderItem: (info: LegendListRenderItemProps<T>) => ReactNode;
  keyExtractor: (item: T, index: number) => string;
  /** The handle of the `AnimatedLegendList`. */
  ref?: Parameters<typeof AnimatedLegendList>[0]['ref'];
  /** Played by a row whose key arrives after the first render, the first time it is mounted. */
  enter?: PresetRef;
  /** Played by a row whose key left `data`. The row stays in the list until it releases. */
  exit?: PresetRef;
  /** Seconds between the enters of rows mounted in the same commit. Defaults to 0. */
  stagger?: number;
  /** Whether the rows of the first render enter too. Defaults to `false`. */
  animateInitial?: boolean;
};

interface Keyed<T> {
  key: string;
  item: T;
}

const keyOfKeyed = <T,>(keyed: Keyed<T>): string => keyed.key;

/**
 * A Legend List whose rows enter and exit, as the rows of a `FlareFlatList` do: the
 * `AnimatedLegendList` of `@legendapp/list/reanimated`, with every row a `FlareItem` keyed by
 * `keyExtractor`. It takes `data` and `renderItem`, not `children`.
 *
 * A row whose key left `data` stays in the list while it plays `exit`, and `renderItem` is still
 * called for it with the item it last had. It counts as a row until then, so the `index` and the
 * `data` given to `renderItem` and the rest include it. A live exit releases the row when it ends,
 * a snapshot exit at handoff, while its overlay still plays. A key that comes back before the
 * release keeps its row; one that comes back after is a new row, which enters. A row the list
 * does not have mounted when its key leaves, as one outside the render window, plays no exit and
 * leaves in that commit.
 *
 * `itemLayoutAnimation` defaults to Reanimated's `LinearTransition`, which moves the other rows
 * into the gap. With `recycleItems` a container that is given another row starts that row over.
 *
 * The list is given an `extraData` of the adapter's own, which changes when a row starts to exit,
 * when an exiting row is released or comes back, and when the `extraData` prop changes. Legend
 * List then calls `renderItem` for every row on screen. A new `data` array alone does not change
 * it, nor does a row that arrives. `renderItem` and `overrideItemLayout` are given the
 * `extraData` prop.
 *
 * The rows are rebuilt whenever `data` or `keyExtractor` changes identity, so keep `keyExtractor`
 * stable across renders.
 */
export function FlareLegendList<T>(props: FlareLegendListProps<T>): ReactNode {
  const {
    data,
    keyExtractor,
    renderItem,
    enter,
    exit,
    stagger,
    animateInitial,
    itemLayoutAnimation = LinearTransition,
    extraData,
    overrideItemLayout,
    ...rest
  } = props;

  const keyed = useMemo(
    () => data.map((item, index): Keyed<T> => ({ key: keyExtractor(item, index), item })),
    [data, keyExtractor],
  );
  const entries = useFlarePresenceList(keyed, keyOfKeyed, { animateInitial });
  const scope = useListScope(entries, stagger);
  const items = useMemo(() => entries.map((entry) => entry.item.item), [entries]);
  const rowIds = useMemo(() => entries.map(rowId), [entries]);
  const idAt = useCallback((_: T, index: number) => rowIds[index] ?? String(index), [rowIds]);

  // Legend List renders a row again only when its item, its key or `extraData` changes. A row
  // that starts to exit, or comes back while it exits, keeps its item and its key, so which rows
  // are exiting has to be part of `extraData`. `entries` itself is new with every `data` array.
  // Every row id ends in a serial of its own, so no two sets of rows join to the same string.
  const exiting = useMemo(
    () =>
      entries
        .filter((entry) => entry.phase === 'exit')
        .map(rowId)
        .join('\n'),
    [entries],
  );
  const listExtraData = useMemo(() => ({ exiting, extraData }), [exiting, extraData]);
  const overrideLayout = useMemo((): typeof overrideItemLayout => {
    if (overrideItemLayout === undefined) return undefined;
    return (layout, item, index, maxColumns) =>
      overrideItemLayout(layout, item, index, maxColumns, extraData);
  }, [overrideItemLayout, extraData]);

  const renderRow = (info: LegendListRenderItemProps<T>): ReactNode => {
    const entry = entries[info.index];
    const id = rowIds[info.index];
    if (entry === undefined || id === undefined) return null;
    const own: LegendListRenderItemProps<T> = {
      data: info.data,
      extraData,
      item: info.item,
      type: info.type,
      // Legend List answers a read after the render with the index the row has by then.
      get index() {
        return info.index;
      },
    };
    return (
      <ListRow isPresent={entry.phase !== 'exit'} release={entry.release}>
        <FlareItem itemKey={id} enter={entry.phase === 'idle' ? undefined : enter} exit={exit}>
          {renderItem(own)}
        </FlareItem>
      </ListRow>
    );
  };

  return (
    <ListScopeContext.Provider value={scope}>
      <AnimatedLegendList
        {...rest}
        data={items}
        keyExtractor={idAt}
        renderItem={renderRow}
        itemLayoutAnimation={itemLayoutAnimation}
        extraData={listExtraData}
        overrideItemLayout={overrideLayout}
      />
    </ListScopeContext.Provider>
  );
}
