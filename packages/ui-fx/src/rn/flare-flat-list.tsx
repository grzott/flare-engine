import { type ReactNode, useCallback, useMemo } from 'react';
import { FlatList, type FlatListProps, type ListRenderItem, Platform } from 'react-native';
import Animated, { LinearTransition } from 'react-native-reanimated';
import type { PresetRef } from '../core/registry';
import { useFlarePresenceList } from '../runtime/list-presence';
import { ListRow, ListScopeContext, rowId, useListScope } from '../runtime/list-rows';
import { FlareItem } from './flare-item';

export type FlareFlatListProps<T> = FlatListProps<T> & {
  keyExtractor: (item: T, index: number) => string;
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
 * A `FlatList` whose rows enter and exit: every row is a `FlareItem` keyed by `keyExtractor`.
 *
 * A row whose key left `data` stays in the list while it plays `exit`, and `renderItem` is still
 * called for it with the item it last had. It counts as a row until then, so the `index` given
 * to `renderItem`, `getItemLayout` and the rest includes it. A live exit releases the row when it
 * ends, a snapshot exit at handoff, while its overlay still plays. A key that comes back before
 * the release keeps its row; one that comes back after is a new row, which enters. A row the
 * list does not have mounted when its key leaves, as one outside the render window, plays no exit
 * and leaves in that commit.
 *
 * On native the list is Reanimated's `Animated.FlatList` with `LinearTransition` as its
 * `itemLayoutAnimation`, which moves the other rows into the gap. That works in a single column
 * only, and a `CellRendererComponent` is not passed on. On react-native-web it is a plain
 * `FlatList` and the gap closes at once.
 *
 * The rows are rebuilt whenever `data` or `keyExtractor` changes identity, so keep `keyExtractor`
 * stable across renders.
 */
export function FlareFlatList<T>(props: FlareFlatListProps<T>): ReactNode {
  const {
    data,
    keyExtractor,
    renderItem,
    enter,
    exit,
    stagger,
    animateInitial,
    CellRendererComponent,
    ...rest
  } = props;

  const keyed = useMemo(
    () =>
      Array.from(data ?? [], (item, index): Keyed<T> => ({ key: keyExtractor(item, index), item })),
    [data, keyExtractor],
  );
  const entries = useFlarePresenceList(keyed, keyOfKeyed, { animateInitial });
  const scope = useListScope(entries, stagger);
  const items = useMemo(() => entries.map((entry) => entry.item.item), [entries]);
  const rowIds = useMemo(() => entries.map(rowId), [entries]);
  const idAt = useCallback((_: T, index: number) => rowIds[index] ?? String(index), [rowIds]);

  const renderRow: ListRenderItem<T> = (info) => {
    const entry = entries[info.index];
    const id = rowIds[info.index];
    if (entry === undefined || id === undefined) return null;
    return (
      <ListRow isPresent={entry.phase !== 'exit'} release={entry.release}>
        <FlareItem itemKey={id} enter={entry.phase === 'idle' ? undefined : enter} exit={exit}>
          {renderItem?.(info)}
        </FlareItem>
      </ListRow>
    );
  };

  return (
    <ListScopeContext.Provider value={scope}>
      {Platform.OS === 'web' ? (
        <FlatList
          {...rest}
          CellRendererComponent={CellRendererComponent}
          data={items}
          keyExtractor={idAt}
          renderItem={renderRow}
        />
      ) : (
        // Reanimated's list animates the rows through a cell renderer of its own, so it takes none.
        <Animated.FlatList
          {...rest}
          data={items}
          keyExtractor={idAt}
          renderItem={renderRow}
          itemLayoutAnimation={LinearTransition}
        />
      )}
    </ListScopeContext.Provider>
  );
}
