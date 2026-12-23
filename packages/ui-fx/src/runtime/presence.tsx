import {
  Children,
  createContext,
  isValidElement,
  type ReactNode,
  useContext,
  useInsertionEffect,
  useLayoutEffect,
  useReducer,
  useRef,
} from 'react';
import { isDevelopment } from '../core/dev';

export interface PresenceValue {
  isPresent: boolean;
  release(): void;
  /**
   * Counts one more reader of the presence and returns the function that takes it back. Only a
   * `FlarePresence` gives one: it lets a removed child go once nothing below it reads the presence.
   */
  attach?(): () => void;
}

/** The mounted instance of a child that can be retained. */
interface Instance {
  /** How many mounted components below the child read its presence. */
  readers: number;
}

interface Entry {
  /** The child's key, or `null` for a child that is not an element and so cannot be retained. */
  key: string | null;
  /** The React key it renders under. A key that returns after its release gets a new one. */
  id: string;
  node: ReactNode;
  value: PresenceValue;
  /** The mounted instance the entry belongs to; `null` for a child that is not retained. */
  instance: Instance | null;
  /** Whether `key` is only the element's place among its siblings: it was given none. */
  unkeyed: boolean;
}

/**
 * What `usePresence` reads. A list gives each of its rows one, in place of a `FlarePresence`. A
 * Flare component that reads one answers `null` to everything below it.
 */
export const PresenceContext: import('react').Context<PresenceValue | null> =
  createContext<PresenceValue | null>(null);

const noop = (): void => {};

let warnedUnkeyed = false;

function warnUnkeyed(): void {
  if (warnedUnkeyed) return;
  if (!isDevelopment()) return;
  warnedUnkeyed = true;
  console.warn(
    'ui-fx: a child of <FlarePresence> was removed, and it had no `key`. It unmounted at once, without an exit. Give each child a `key` to keep it mounted until it is released.',
  );
}

/**
 * Whether the nearest `FlarePresence` still has this child among its children, and the function
 * that lets it unmount once it does not. Outside a `FlarePresence`, and inside a Flare component
 * that is itself below one, the child is always present and `release` does nothing.
 */
export function usePresence(): [isPresent: boolean, release: () => void] {
  const value = useContext(PresenceContext);
  const attach = value?.attach;
  useLayoutEffect(() => attach?.(), [attach]);
  return value === null ? [true, noop] : [value.isPresent, value.release];
}

/**
 * Keeps a removed keyed child mounted, with `usePresence()[0]` false, until its `release` runs.
 * A key that comes back before then keeps its instance; one that comes back after mounts anew.
 * A removed child is not kept when nothing below it reads the presence, or when it had no `key`.
 *
 * A render derives its entries from the last committed ones and changes nothing; they are recorded
 * when the render commits, in an insertion effect. A render React discards (an interrupted or
 * suspended transition) therefore leaves no trace: no child it saw arrive or leave outlives it.
 * Readers are counted in their layout effects, so a discarded render counts none either.
 */
export function FlarePresence({ children }: { children?: ReactNode }): ReactNode {
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const committed = useRef<readonly Entry[]>([]);
  const releasedRef = useRef<WeakSet<object> | null>(null);
  releasedRef.current ??= new WeakSet();
  const released = releasedRef.current;
  // Only ever increases, so an id a discarded render took is simply never used.
  const serial = useRef(0);

  const previous = committed.current.filter(
    (entry) => entry.instance === null || !released.has(entry.instance),
  );
  const merged: Entry[] = [];
  const present = new Set<string>();

  // `Children.toArray` gives every element a key, so whether one was given is read here. Both
  // walk the same children in the same order, and `toArray` leaves out the empty ones.
  const unkeyed: boolean[] = [];
  Children.forEach(children, (child) => {
    if (child === null || child === undefined) return;
    unkeyed.push(isValidElement(child) && child.key === null);
  });

  Children.toArray(children).forEach((node, index) => {
    if (!isValidElement(node) || node.key === null) {
      merged.push({
        key: null,
        id: `text:${merged.length}`,
        node,
        value: { isPresent: true, release: noop },
        instance: null,
        unkeyed: false,
      });
      return;
    }
    const key = node.key;
    present.add(key);
    const kept = previous.find((entry) => entry.key === key);
    if (kept !== undefined) {
      const value = kept.value.isPresent ? kept.value : { ...kept.value, isPresent: true };
      merged.push({ ...kept, node, value });
      return;
    }
    const instance: Instance = { readers: 0 };
    merged.push({
      key,
      id: `${key}:${serial.current++}`,
      node,
      value: {
        isPresent: true,
        release() {
          // Only a committed removed child can be released; a present one stays whatever it asks.
          const entry = committed.current.find((e) => e.instance === instance);
          if (entry === undefined || entry.value.isPresent || released.has(instance)) return;
          released.add(instance);
          rerender();
        },
        attach() {
          instance.readers++;
          return () => {
            instance.readers--;
            if (instance.readers > 0 || released.has(instance)) return;
            // This can run before the commit it is part of has recorded its entries, so the
            // entry found may be the one before. It only asks for a render: the render decides.
            const entry = committed.current.find((e) => e.instance === instance);
            if (entry !== undefined && !entry.value.isPresent) rerender();
          };
        },
      },
      instance,
      unkeyed: unkeyed[index] === true,
    });
  });

  // A removed child stays right after the nearest earlier child that is still rendered.
  let after = -1;
  let unkeyedLeft = false;
  for (const entry of previous) {
    if (entry.key === null || entry.instance === null) continue;
    if (!present.has(entry.key)) {
      if (entry.unkeyed) unkeyedLeft = true;
      // Nothing would release it, or its key says only where it was: it is not kept.
      if (entry.unkeyed || entry.instance.readers === 0) continue;
      const value = entry.value.isPresent ? { ...entry.value, isPresent: false } : entry.value;
      merged.splice(after + 1, 0, { ...entry, value });
    }
    after = merged.findIndex((e) => e.instance === entry.instance);
  }

  // An insertion effect runs before every layout effect of the commit, so a child that asks for
  // its release from its own layout effect in this commit (a press exit whose key the caller just
  // dropped) already sees this render's entries.
  useInsertionEffect(() => {
    committed.current = merged;
    if (unkeyedLeft) warnUnkeyed();
  });

  // A kept child whose last reader unmounted in this very commit: the render still counted it.
  useLayoutEffect(() => {
    if (merged.some((e) => e.instance?.readers === 0 && !e.value.isPresent)) rerender();
  });

  return merged.map((entry) => (
    <PresenceContext.Provider key={entry.id} value={entry.value}>
      {entry.node}
    </PresenceContext.Provider>
  ));
}
