import {
  createContext,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PresetRef, PresetRegistry } from '../core/registry';
import { delay, sequence } from '../core/timeline';
import type { PresenceEntry } from './list-presence';
import { PresenceContext, type PresenceValue } from './presence';
import { useFlareContext } from './provider-context';

/** What a list remembers about its rows, so that a row enters once however often it mounts. */
export interface ListScope {
  /** Whether the row under `id` has been mounted in this list before. */
  appeared(id: string): boolean;
  /**
   * Seconds the enter of the row under `id` waits: the list's stagger for every row that asked
   * before it in the same commit. Asking again in that commit gives the same answer.
   */
  waitOf(id: string): number;
  /** The row under `id` has mounted. */
  mounted(id: string): void;
  /** The row under `id` has unmounted, or its cell now holds another row. */
  unmounted(id: string): void;
}

interface ListStore {
  appeared: Set<string>;
  /** The rows that are mounted now. */
  live: Set<string>;
  batch: Map<string, number>;
  /** The entries whose rows `batch` counts. */
  counted: unknown;
}

/** The scope of the nearest list, or `null` outside one. */
export const ListScopeContext: import('react').Context<ListScope | null> =
  /* @__PURE__ */ createContext<ListScope | null>(null);

const ids = new WeakMap<() => void, string>();
let serial = 0;

/**
 * A name for the row instance behind `entry`, to key it by. A key that comes back after its
 * release is a new row and gets a new name, so React mounts it anew even when the old row left in
 * the same commit.
 */
export function rowId<T>(entry: PresenceEntry<T>): string {
  // `release` is made once per instance and kept by every later entry of it.
  let id = ids.get(entry.release);
  if (id === undefined) {
    id = `${entry.key}:${serial++}`;
    ids.set(entry.release, id);
  }
  return id;
}

/**
 * The scope of a list with these rows. `stagger` is in seconds.
 *
 * An exiting row that is not mounted is released in the commit that finds it so: a virtualized
 * list has not mounted it, or unmounted it before its key left the data, and nothing would play
 * its exit.
 */
export function useListScope<T>(entries: readonly PresenceEntry<T>[], stagger = 0): ListScope {
  const store = useRef<ListStore | null>(null);
  store.current ??= { appeared: new Set(), live: new Set(), batch: new Map(), counted: null };
  const { appeared, live, batch } = store.current;

  // A render React discards runs no effect, so the rows it counted would stay in the batch and
  // delay the rows of the next commit. A new array of entries is a new render of the rows, and
  // its count starts from 0.
  if (store.current.counted !== entries) {
    store.current.counted = entries;
    batch.clear();
  }

  // The rows' own layout effects come first, so a row mounted in this commit is live by now.
  useLayoutEffect(() => {
    const rendered = new Set<string>();
    for (const entry of entries) {
      const id = rowId(entry);
      rendered.add(id);
      if (entry.phase === 'exit' && !live.has(id)) entry.release();
    }
    // A released row is forgotten, so the sets do not grow with every row the list ever had.
    for (const id of appeared) if (!rendered.has(id)) appeared.delete(id);
    for (const id of live) if (!rendered.has(id)) live.delete(id);
  }, [entries, appeared, live]);

  return useMemo(
    () => ({
      appeared: (id) => appeared.has(id),
      waitOf(id) {
        let order = batch.get(id);
        if (order === undefined) {
          order = batch.size;
          batch.set(id, order);
        }
        return order * stagger;
      },
      mounted(id) {
        appeared.add(id);
        live.add(id);
        // Every render of a commit comes before its first effect, so the commit's rows have all
        // asked by now, and the next commit counts from 0.
        batch.clear();
      },
      unmounted(id) {
        live.delete(id);
      },
    }),
    [appeared, live, batch, stagger],
  );
}

/**
 * The `enter` the row under `id` plays when it mounts now: `enter` on its first mount in `scope`,
 * after the scope's stagger, and none on a later one. Without a scope it is `enter`.
 */
export function rowEnter(
  scope: ListScope | null,
  registry: PresetRegistry,
  id: string,
  enter: PresetRef | undefined,
): PresetRef | undefined {
  if (enter === undefined || scope === null) return enter;
  if (scope.appeared(id)) return undefined;
  const wait = scope.waitOf(id);
  return wait > 0 ? sequence(delay(wait), registry.resolve(enter)) : enter;
}

/**
 * The `enter` a row plays at this mount, as `rowEnter` gives it. It is decided once per mount, so
 * key the component by `id`.
 */
export function useRowEnter(
  scope: ListScope | null,
  id: string,
  enter: PresetRef | undefined,
): PresetRef | undefined {
  const { registry } = useFlareContext();
  const [played] = useState(() => rowEnter(scope, registry, id, enter));
  useLayoutEffect(() => {
    scope?.mounted(id);
    return () => scope?.unmounted(id);
  }, [scope, id]);
  return played;
}

/**
 * Gives `children` the presence of one list row: `usePresence` below it answers with `isPresent`
 * and `release`. A row unmounted while it exits, as a virtualized list does to one scrolled away,
 * is released then: nothing is left to play its exit.
 *
 * Under a `ListScopeContext`, and given the `release` of a list entry, it also tells the scope
 * when the row is gone: at its unmount, or when a recycled cell hands it the `release` of another
 * row. Whatever told the scope that the row mounted need not take that back, and does so again
 * when the scope itself changes, since it is keyed by the scope too.
 */
export function ListRow({
  isPresent,
  release,
  children,
}: PresenceValue & { children?: ReactNode }): ReactNode {
  const value = useMemo(() => ({ isPresent, release }), [isPresent, release]);
  const scope = useContext(ListScopeContext);
  // `release` does nothing for a row the data still holds.
  useLayoutEffect(() => release, [release]);
  useLayoutEffect(() => {
    const id = ids.get(release);
    if (scope === null || id === undefined) return;
    return () => scope.unmounted(id);
  }, [scope, release]);
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
