import {
  type ComponentType,
  type JSX,
  type ReactNode,
  type Ref,
  useCallback,
  useLayoutEffect,
  useRef,
} from 'react';
import type { PresetRef } from '../core/registry';
import { type PresenceEntry, useFlarePresenceList } from '../runtime/list-presence';
import { ListRow, type ListScope, rowId, useListScope, useRowEnter } from '../runtime/list-rows';
import { flipReflow } from '../web/flip';
import { FlareDiv, FlareLi } from './wrappers';

export interface FlareListProps<T> {
  items: readonly T[];
  keyOf: (item: T) => string;
  /** The content of one row. `key` is `keyOf(item)`. */
  render: (item: T, key: string) => ReactNode;
  /** The container's tag. Defaults to `'ul'`. */
  as?: keyof JSX.IntrinsicElements;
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
  enter: PresetRef | undefined;
  exit: PresetRef | undefined;
  /** Record where the rows are, before this one leaves the document. */
  measure(): void;
  children: ReactNode;
}

function Row<T>(props: RowProps<T>): ReactNode {
  const { entry, id, scope, host: Host, enter, exit, measure, children } = props;
  const { release } = entry;
  const leave = useCallback(() => {
    measure();
    release();
  }, [measure, release]);
  const played = useRowEnter(scope, id, entry.phase === 'idle' ? undefined : enter);
  return (
    <ListRow isPresent={entry.phase !== 'exit'} release={leave}>
      <Host enter={played} exit={exit}>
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
 */
export function FlareList<T>(props: FlareListProps<T>): ReactNode {
  const { items, keyOf, render, as = 'ul', enter, exit, stagger, animateInitial } = props;
  const entries = useFlarePresenceList(items, keyOf, { animateInitial });
  const scope = useListScope(entries, stagger);
  const container = useRef<HTMLElement | null>(null);
  const commits = useRef(0);
  const before = useRef<{ rects: Map<Element, DOMRect>; commit: number } | null>(null);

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

  const Container = as as unknown as ComponentType<{
    ref: Ref<HTMLElement>;
    children: ReactNode;
  }>;
  const host = as === 'ul' || as === 'ol' || as === 'menu' ? FlareLi : FlareDiv;

  return (
    <Container ref={container}>
      {entries.map((entry) => {
        const id = rowId(entry);
        return (
          <Row
            key={id}
            entry={entry}
            id={id}
            scope={scope}
            host={host}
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
