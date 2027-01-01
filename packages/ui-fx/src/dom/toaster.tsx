import { type CSSProperties, type ReactNode, type RefObject, useEffect, useRef } from 'react';
import type { PresetRef } from '../core/registry';
import type { PresenceEntry } from '../runtime/list-presence';
import { ListRow, rowId } from '../runtime/list-rows';
import { useFlareContext } from '../runtime/provider-context';
import type { ToastRecord, ToastStore } from '../runtime/toast-store';
import {
  type FlareToasterProps,
  TOASTER_DEFAULTS,
  useToastCountdown,
  useVisibleToasts,
} from '../runtime/toaster';
import { BodyPortal } from './body-portal';
import { FlareDiv } from './wrappers';

// Above whatever the page stacks: the largest z-index a browser takes.
const Z_INDEX = 2147483647;

const TOAST_STYLE: CSSProperties = { pointerEvents: 'auto' };

/** `px` pixels in from `edge`, inside the safe area of a display with a notch or rounded corners. */
const inset = (px: number, edge: 'top' | 'right' | 'bottom' | 'left'): string =>
  `calc(${px}px + env(safe-area-inset-${edge}, 0px))`;

// In the accessibility tree and out of sight: a pixel, clipped away, that takes no pointer.
const REGION_STYLE: CSSProperties = {
  position: 'fixed',
  top: 0,
  left: 0,
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
  pointerEvents: 'none',
};

/**
 * The text under `node`, with a space between one piece and the next: `textContent` runs a title
 * and the paragraph after it together into one word.
 */
function textOf(node: Node): string {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  let text = '';
  for (let piece = walker.nextNode(); piece !== null; piece = walker.nextNode()) {
    const words = piece.textContent?.trim() ?? '';
    if (words !== '') text = text === '' ? words : `${text} ${words}`;
  }
  return text;
}

/** What keeps a toast's countdown stopped. It runs on only when neither does. */
interface Holds {
  pointer: boolean;
  focus: boolean;
}

interface ToastProps {
  store: ToastStore;
  entry: PresenceEntry<ToastRecord>;
  duration: number;
  enter: PresetRef;
  exit: PresetRef;
  /** The live region the toast's message is written into. */
  region: RefObject<HTMLDivElement | null>;
}

function Toast({ store, entry, duration, enter, exit, region }: ToastProps): ReactNode {
  const record = entry.item;
  const present = entry.phase !== 'exit';
  const countdown = useToastCountdown(store, record, record.duration ?? duration, present);
  const element = useRef<HTMLDivElement>(null);
  const holds = useRef<Holds | null>(null);
  holds.current ??= { pointer: false, focus: false };
  const held = holds.current;

  const hold = (by: keyof Holds, on: boolean): void => {
    held[by] = on;
    if (held.pointer || held.focus) countdown.pause();
    else countdown.resume();
  };

  // React reports no blur for a control that its own commit removes, so an update that takes the
  // focused one out of the toast ends the hold here.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an update is a new record
  useEffect(() => {
    if (held.focus && !element.current?.contains(document.activeElement)) hold('focus', false);
  }, [record]);

  // A region reads what is added to it. So each message is a node of its own, added once the
  // toast shows and again for each update of it, and taken out when the toast is dismissed.
  // biome-ignore lint/correctness/useExhaustiveDependencies: an update is a new record
  useEffect(() => {
    if (!present || region.current === null || element.current === null) return;
    const text = textOf(element.current);
    if (text === '') return;
    const note = document.createElement('div');
    note.textContent = text;
    region.current.appendChild(note);
    return () => note.remove();
  }, [present, record, region]);

  return (
    <ListRow isPresent={present} release={entry.release}>
      <FlareDiv
        ref={element}
        style={TOAST_STYLE}
        enter={record.enter ?? enter}
        exit={record.exit ?? exit}
        onPointerEnter={() => hold('pointer', true)}
        onPointerLeave={() => hold('pointer', false)}
        onFocus={() => hold('focus', true)}
        onBlur={(event) => {
          // Focus that goes from one control of the toast to another has not left it.
          if (!event.currentTarget.contains(event.relatedTarget)) hold('focus', false);
        }}
      >
        {record.message}
      </FlareDiv>
    </ListRow>
  );
}

/**
 * Renders the toasts of a store, the one behind `toast()` unless it is given another: the first
 * `visibleToasts` of them, each a `FlareDiv` around its message, with no styling of its own.
 *
 * The stack is a fixed container portalled into `document.body`, or into the overlay of the
 * nearest provider when that one has its own, as inside a modal. It keeps `offset` pixels from
 * the edges `position` names, inside the safe area, and lets clicks through between the toasts.
 * The toast nearest the edge is the store's first.
 *
 * A toast enters when it shows and is dismissed `duration` seconds later, not counting the time
 * the pointer is over it or focus is inside it. A dismissed toast plays its exit in place, and the
 * next one waiting shows meanwhile. The rest move up once the exit has released it.
 *
 * Assistive technology reads a toast from one of two live regions, which are in the document, by
 * the same portal, from the toaster's first render on and whether or not it has a toast: one
 * `role="status"` and polite, one `role="alert"` and assertive, both out of sight. The text of a
 * toast's message is written into the assertive one when the toast is `assertive` and into the
 * polite one otherwise, when the toast shows and on each update of it, and is taken out when the
 * toast is dismissed. The toast itself has no role.
 *
 * Two toasters given the same store both render its toasts, each with timers of its own.
 */
export function FlareToaster({
  position = TOASTER_DEFAULTS.position,
  visibleToasts = TOASTER_DEFAULTS.visibleToasts,
  gap = TOASTER_DEFAULTS.gap,
  offset = TOASTER_DEFAULTS.offset,
  duration = TOASTER_DEFAULTS.duration,
  enter = TOASTER_DEFAULTS.enter,
  exit = TOASTER_DEFAULTS.exit,
  store,
}: FlareToasterProps): ReactNode {
  const { overlay } = useFlareContext();
  const { store: used, entries } = useVisibleToasts(store, visibleToasts);
  const polite = useRef<HTMLDivElement>(null);
  const assertive = useRef<HTMLDivElement>(null);

  const fromTop = position.startsWith('top');
  const style: CSSProperties = {
    position: 'fixed',
    zIndex: Z_INDEX,
    left: inset(offset, 'left'),
    right: inset(offset, 'right'),
    [fromTop ? 'top' : 'bottom']: inset(offset, fromTop ? 'top' : 'bottom'),
    display: 'flex',
    flexDirection: fromTop ? 'column' : 'column-reverse',
    alignItems: position.endsWith('left')
      ? 'flex-start'
      : position.endsWith('right')
        ? 'flex-end'
        : 'center',
    gap,
    pointerEvents: 'none',
  };
  const Portal = overlay ?? BodyPortal;

  return (
    <Portal>
      {/* Before the stack, and never unmounted: a region that enters the document together with
          its text is not read reliably. `aria-atomic` is off so that only the message added is
          read, not the ones still showing with it. */}
      <div
        ref={polite}
        data-flare-toast-region="polite"
        role="status"
        aria-live="polite"
        aria-atomic="false"
        style={REGION_STYLE}
      />
      <div
        ref={assertive}
        data-flare-toast-region="assertive"
        role="alert"
        aria-live="assertive"
        aria-atomic="false"
        style={REGION_STYLE}
      />
      {entries.length > 0 && (
        <div data-flare-toaster={position} style={style}>
          {entries.map((entry) => (
            <Toast
              key={rowId(entry)}
              store={used}
              entry={entry}
              duration={duration}
              enter={enter}
              exit={exit}
              region={entry.item.assertive ? assertive : polite}
            />
          ))}
        </div>
      )}
    </Portal>
  );
}
