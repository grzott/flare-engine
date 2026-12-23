import { createContext, type ReactNode, useLayoutEffect, useMemo, useRef, useState } from 'react';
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

/** The scope of a list with these rows. `stagger` is in seconds. */
export function useListScope<T>(entries: readonly PresenceEntry<T>[], stagger = 0): ListScope {
  const store = useRef<{ appeared: Set<string>; batch: Map<string, number> } | null>(null);
  store.current ??= { appeared: new Set(), batch: new Map() };
  const { appeared, batch } = store.current;

  // A released row is forgotten, so the set does not grow with every row the list ever had.
  useLayoutEffect(() => {
    if (appeared.size === 0) return;
    const rendered = new Set<string>();
    for (const entry of entries) rendered.add(rowId(entry));
    for (const id of appeared) if (!rendered.has(id)) appeared.delete(id);
  }, [entries, appeared]);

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
        // Every render of a commit comes before its first effect, so the commit's rows have all
        // asked by now, and the next commit counts from 0.
        batch.clear();
      },
    }),
    [appeared, batch, stagger],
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
  }, [scope, id]);
  return played;
}

/**
 * Gives `children` the presence of one list row: `usePresence` below it answers with `isPresent`
 * and `release`. A row unmounted while it exits, as a virtualized list does to one scrolled away,
 * is released then: nothing is left to play its exit.
 */
export function ListRow({
  isPresent,
  release,
  children,
}: PresenceValue & { children?: ReactNode }): ReactNode {
  const value = useMemo(() => ({ isPresent, release }), [isPresent, release]);
  // `release` does nothing for a row the data still holds.
  useLayoutEffect(() => release, [release]);
  return <PresenceContext.Provider value={value}>{children}</PresenceContext.Provider>;
}
