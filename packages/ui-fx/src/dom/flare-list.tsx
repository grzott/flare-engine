import {
  type AriaAttributes,
  type ComponentType,
  type CSSProperties,
  type HTMLAttributes,
  type JSX,
  type ReactNode,
  type Ref,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import { isDevelopment } from '../core/dev';
import type { PresetRef } from '../core/registry';
import { type PresenceEntry, useFlarePresenceList } from '../runtime/list-presence';
import { ListRow, type ListScope, rowId, useListScope, useRowEnter } from '../runtime/list-rows';
import { flipReflow } from '../web/flip';
import { FlareDiv, FlareLi } from './wrappers';

/**
 * What `rowProps` gives the element of a row: the attributes and handlers of an HTML element, and
 * `data-*`. The row's content comes from `render`, and its `enter` and `exit` from the list.
 */
export interface FlareListRowProps
  extends Omit<HTMLAttributes<HTMLElement>, 'children' | 'dangerouslySetInnerHTML'> {
  [data: `data-${string}`]: string | number | boolean | undefined;
  enter?: never;
  exit?: never;
  ref?: never;
  key?: never;
}

/** The list's own props. Every `aria-*` and `data-*` prop beside them goes to the container. */
export interface FlareListProps<T> extends AriaAttributes {
  [data: `data-${string}`]: string | number | boolean | undefined;
  items: readonly T[];
  /** The key of an item. Of two items with one key only the first gets a row. */
  keyOf: (item: T) => string;
  /** The content of one row. `key` is `keyOf(item)`. */
  render: (item: T, key: string) => ReactNode;
  /** The container's tag. Defaults to `'ul'`. */
  as?: keyof JSX.IntrinsicElements;
  /** The class of the container. */
  className?: string;
  /** The style of the container. */
  style?: CSSProperties;
  /**
   * Props for the element of each row, the same for every row or made from the row's item and its
   * key. `style` is the row's own style. While a row exits it is `aria-hidden` whatever these say.
   */
  rowProps?: FlareListRowProps | ((item: T, key: string) => FlareListRowProps);
  /** Played by a row whose key arrives after the first render. */
  enter?: PresetRef;
  /** Played by a row whose key left `items`. The row stays in the list until it releases. */
  exit?: PresetRef;
  /** Seconds between the enters of rows added in the same commit. Defaults to 0. */
  stagger?: number;
  /** Whether the rows of the first render enter too. Defaults to `false`. */
  animateInitial?: boolean;
}

/** Seconds a row takes to move into the place a removed one left. */
const REFLOW_DURATION = 0.3;

interface RowProps<T> {
  entry: PresenceEntry<T>;
  id: string;
  scope: ListScope;
  host: typeof FlareLi | typeof FlareDiv;
  /** What `rowProps` gave this row. */
  own: FlareListRowProps | undefined;
  enter: PresetRef | undefined;
  exit: PresetRef | undefined;
  /** Record where the rows are, before this one leaves the document. */
  measure(): void;
  children: ReactNode;
}

/**
 * `own` without what a row decides for itself. The type has none of the four, but a caller without
 * types can pass them, and React reads a `key` and a `ref` out of a spread.
 */
function withoutRowOwned(own: FlareListRowProps | undefined): FlareListRowProps | undefined {
  if (own === undefined) return undefined;
  const { enter, exit, ref, key, ...rest } = own;
  return rest;
}

function Row<T>(props: RowProps<T>): ReactNode {
  const { entry, id, scope, host: Host, own, enter, exit, measure, children } = props;
  const { release } = entry;
  const leave = useCallback(() => {
    measure();
    release();
  }, [measure, release]);
  const played = useRowEnter(scope, id, entry.phase === 'idle' ? undefined : enter);
  return (
    <ListRow isPresent={entry.phase !== 'exit'} release={leave}>
      <Host {...withoutRowOwned(own)} enter={played} exit={exit}>
        {children}
      </Host>
    </ListRow>
  );
}

/**
 * A keyed list whose rows enter and exit: an `as` element with one row per item, an `<li>` in a
 * `ul`, `ol` or `menu` and a `<div>` in anything else, around what `render` returns.
 *
 * A row whose key left `items` stays in the document while it plays `exit`, and `render` is still
 * called for it with the item it last had. A live exit releases the row when it ends, a snapshot
 * exit at handoff, while its overlay still plays. The rows that then move into the gap are
 * animated there, in the same frame. A key that comes back before the release keeps its row; one
 * that comes back after is a new row, which enters.
 *
 * `className`, `style` and every `aria-*` and `data-*` prop go to the container, so a class alone
 * can lay the rows out, as a grid for one, and the list can carry its accessible name. `rowProps`
 * go to the element of each row; they cannot set its `enter`, `exit`, `ref` or `key`.
 *
 * Of two items with one key only the first gets a row. In development that is warned about, once
 * per key for each list.
 */
export function FlareList<T>(props: FlareListProps<T>): ReactNode {
  const {
    items,
    keyOf,
    render,
    as = 'ul',
    enter,
    exit,
    stagger,
    animateInitial,
    rowProps,
    ...passed
  } = props;
  const entries = useFlarePresenceList(items, keyOf, { animateInitial });
  const scope = useListScope(entries, stagger);
  const container = useRef<HTMLElement | null>(null);
  const commits = useRef(0);
  const before = useRef<{ rects: Map<Element, DOMRect>; commit: number } | null>(null);
  const warnedKeys = useRef<Set<string> | null>(null);

  // In an effect: a render React discards, or runs twice under StrictMode, warns about nothing.
  useEffect(() => {
    if (!isDevelopment()) return;
    const seen = new Set<string>();
    for (const item of items) {
      const key = keyOf(item);
      if (!seen.has(key)) {
        seen.add(key);
        continue;
      }
      warnedKeys.current ??= new Set();
      if (warnedKeys.current.has(key)) continue;
      warnedKeys.current.add(key);
      console.warn(
        `ui-fx: two items of a <FlareList> have the key "${key}". Only the first is rendered. Make \`keyOf\` return a different key for each item.`,
      );
    }
  }, [items, keyOf]);

  const measure = useCallback(() => {
    const el = container.current;
    if (el === null) return;
    // Several rows can leave in one commit: the first to go has seen all of them in place.
    if (before.current !== null && before.current.commit === commits.current) return;
    const rects = new Map<Element, DOMRect>();
    for (let i = 0; i < el.children.length; i++) {
      const child = el.children[i]!;
      rects.set(child, child.getBoundingClientRect());
    }
    before.current = { rects, commit: commits.current };
  }, []);

  // On every commit. A row without an exit asks for its release from a layout effect, so the
  // commit that takes it away is a later one than the commit this runs in right after the measure.
  useLayoutEffect(() => {
    commits.current++;
    const el = container.current;
    const measured = before.current;
    if (el === null || measured === null) return;
    let left = false;
    for (const child of measured.rects.keys()) {
      if (child.parentNode !== el) {
        left = true;
        break;
      }
    }
    if (!left) return;
    before.current = null;
    flipReflow(el, measured.rects, REFLOW_DURATION);
  });

  const Container = as as unknown as ComponentType<
    typeof passed & { ref: Ref<HTMLElement>; children: ReactNode }
  >;
  const host = as === 'ul' || as === 'ol' || as === 'menu' ? FlareLi : FlareDiv;

  return (
    <Container {...passed} ref={container}>
      {entries.map((entry) => {
        const id = rowId(entry);
        return (
          <Row
            key={id}
            entry={entry}
            id={id}
            scope={scope}
            host={host}
            own={typeof rowProps === 'function' ? rowProps(entry.item, entry.key) : rowProps}
            enter={enter}
            exit={exit}
            measure={measure}
          >
            {render(entry.item, entry.key)}
          </Row>
        );
      })}
    </Container>
  );
}
