import type { CSSProperties, ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
import { FlareDiv } from './wrappers';

// Above whatever the page stacks: the largest z-index a browser takes.
const Z_INDEX = 2147483647;

const TOAST_STYLE: CSSProperties = { pointerEvents: 'auto' };

// It renders nothing on the server, where there is no document to portal into.
function BodyPortal({ children }: { children: ReactNode }): ReactNode {
  return typeof document === 'undefined' ? null : createPortal(children, document.body);
}

/** `px` pixels in from `edge`, inside the safe area of a display with a notch or rounded corners. */
const inset = (px: number, edge: 'top' | 'right' | 'bottom' | 'left'): string =>
  `calc(${px}px + env(safe-area-inset-${edge}, 0px))`;

interface ToastProps {
  store: ToastStore;
  entry: PresenceEntry<ToastRecord>;
  duration: number;
  enter: PresetRef;
  exit: PresetRef;
}

function Toast({ store, entry, duration, enter, exit }: ToastProps): ReactNode {
  const record = entry.item;
  const present = entry.phase !== 'exit';
  const countdown = useToastCountdown(store, record, record.duration ?? duration, present);
  return (
    <ListRow isPresent={present} release={entry.release}>
      <FlareDiv
        role="status"
        style={TOAST_STYLE}
        enter={record.enter ?? enter}
        exit={record.exit ?? exit}
        onPointerEnter={countdown.pause}
        onPointerLeave={countdown.resume}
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
 * the pointer is over it. A dismissed toast plays its exit in place, and the next one waiting
 * shows meanwhile. The rest move up once the exit has released it.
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
  if (entries.length === 0) return null;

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
      <div data-flare-toaster={position} style={style}>
        {entries.map((entry) => (
          <Toast
            key={rowId(entry)}
            store={used}
            entry={entry}
            duration={duration}
            enter={enter}
            exit={exit}
          />
        ))}
      </div>
    </Portal>
  );
}
