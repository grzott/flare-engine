import {
  FlashList,
  type FlashListProps,
  type FlashListRef,
  type ListRenderItem,
  useRecyclingState,
} from '@shopify/flash-list';
import {
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
} from 'react';
import type { PresetRef } from '../core/registry';
import { RecycleKeyContext } from '../runtime/element';
import { useFlarePresenceList } from '../runtime/list-presence';
import { ListRow, ListScopeContext, rowEnter, rowId, useListScope } from '../runtime/list-rows';
import { useFlareContext } from '../runtime/provider-context';
import { FlareView } from './wrappers';

export type FlareFlashListProps<T> = FlashListProps<T> & {
  keyExtractor: (item: T, index: number) => string;
  ref?: Ref<FlashListRef<T>>;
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

interface RecycledItemProps {
  id: string;
  enter: PresetRef | undefined;
  exit: PresetRef | undefined;
  children?: ReactNode;
}

const keyOfKeyed = <T,>(keyed: Keyed<T>): string => keyed.key;

/** Whether `next` has a row that `previous` lacks, or lacks one that it has. */
function rowsDiffer(previous: readonly string[], next: readonly string[]): boolean {
  if (previous.length !== next.length) return true;
  const had = new Set(previous);
  return next.some((id) => !had.has(id));
}

/**
 * The row of a FlashList cell. FlashList gives a recycled cell another row without mounting it
 * again, so what the cell decided for its last row, the `enter` to play, is reset by row id. The
 * row's element starts over by row id too, through `RecycleKeyContext`, and what `renderItem`
 * gave stays mounted.
 */
function RecycledItem({ id, enter, exit, children }: RecycledItemProps): ReactNode {
  const scope = useContext(ListScopeContext);
  const { registry } = useFlareContext();
  const [played] = useRecyclingState(() => rowEnter(scope, registry, id, enter), [id]);
  useLayoutEffect(() => {
    scope?.mounted(id);
  }, [scope, id]);
  return (
    <RecycleKeyContext.Provider value={id}>
      <FlareView enter={played} exit={exit}>
        {children}
      </FlareView>
    </RecycleKeyContext.Provider>
  );
}

/**
 * A FlashList v2 whose rows enter and exit, as the rows of a `FlareFlatList` do.
 *
 * A row whose key left `data` stays in the list while it plays `exit`, and `renderItem` is still
 * called for it with the item it last had. It counts as a row until then, so the `index` given
 * to `renderItem` and the rest includes it. A live exit releases the row when it ends, a snapshot
 * exit at handoff, while its overlay still plays. A key that comes back before the release keeps
 * its row; one that comes back after is a new row, which enters. A row whose cell is recycled
 * while it exits is released then. A row the list does not have mounted when its key leaves, as
 * one outside the render window, plays no exit and leaves in that commit.
 *
 * A recycled cell keeps what `renderItem` rendered mounted, as in a plain FlashList, and only
 * the row around it starts over. State in it that belongs to one row needs `useRecyclingState`.
 *
 * On native every row is rendered inside one more view, outside the two an FX host adds. It is
 * `collapsable={false}`, has no layout style and lets touches through, and the row fills it. The
 * render that gives a recycled cell a row with an `enter` to play gives that view an opacity of 0,
 * so the row is hidden in the commit that shows its content. The opacity goes once the UI thread
 * has what that commit wrote to the row's driver and one whole frame has ended after that: the
 * frame in which Reanimated has run the row's animated style on those writes at the latest. The
 * driver hides or moves the row from there. The row's enter starts with the commit, so about its
 * first two frames play under the hide.
 *
 * Before every render that gives FlashList a row it did not have, or drops one it had, the list
 * calls `prepareForLayoutAnimationRender()` on it, which keeps FlashList from recycling cells in
 * that render. It starts no layout animation of its own: the other rows move into a gap at once,
 * when the row that left is released. That release is an update of the list's own, and there is
 * no callback for it. For rows that slide into the gap use `FlareLegendList` or, on native, a
 * single-column `FlareFlatList`.
 *
 * The rows are rebuilt whenever `data` or `keyExtractor` changes identity, so keep `keyExtractor`
 * stable across renders.
 */
export function FlareFlashList<T>(props: FlareFlashListProps<T>): ReactNode {
  const { ref, data, keyExtractor, renderItem, enter, exit, stagger, animateInitial, ...rest } =
    props;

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

  const list = useRef<FlashListRef<T> | null>(null);
  const attach = useCallback(
    (handle: FlashListRef<T> | null) => {
      list.current = handle;
      if (typeof ref === 'function') return ref(handle);
      if (ref != null) ref.current = handle;
    },
    [ref],
  );

  // FlashList reads the flag while it renders the new rows and clears it once it has committed,
  // so it is set here, during the render that comes first. Setting it twice changes nothing.
  const committed = useRef(rowIds);
  if (rowsDiffer(committed.current, rowIds)) list.current?.prepareForLayoutAnimationRender();
  useLayoutEffect(() => {
    committed.current = rowIds;
  }, [rowIds]);

  const renderRow: ListRenderItem<T> = (info) => {
    const entry = entries[info.index];
    const id = rowIds[info.index];
    if (entry === undefined || id === undefined) return null;
    return (
      <ListRow isPresent={entry.phase !== 'exit'} release={entry.release}>
        <RecycledItem id={id} enter={entry.phase === 'idle' ? undefined : enter} exit={exit}>
          {renderItem?.(info)}
        </RecycledItem>
      </ListRow>
    );
  };

  return (
    <ListScopeContext.Provider value={scope}>
      <FlashList {...rest} ref={attach} data={items} keyExtractor={idAt} renderItem={renderRow} />
    </ListScopeContext.Provider>
  );
}
