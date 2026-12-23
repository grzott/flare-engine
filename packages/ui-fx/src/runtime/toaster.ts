import { useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
// From the `core` entry and not `core/presets`: the built declaration chunks follow this edge.
import type { FadePreset, PresetCommon, SlidePreset } from '../core';
import { fade, slide } from '../core/presets';
import type { PresetRef } from '../core/registry';
import type { ToastStackOptions } from '../core/toast-layout';
import { type PresenceEntry, useFlarePresenceList } from './list-presence';
import { getDefaultToastStore, type ToastRecord, type ToastStore } from './toast-store';

export interface FlareToasterProps {
  /** The edge the stack grows from, and the side it keeps to. Defaults to `'bottom'`. */
  position?: ToastStackOptions['position'];
  /** How many toasts show at once. The rest wait in the store. Defaults to 3. */
  visibleToasts?: number;
  /** Pixels between neighbouring toasts. Defaults to 14. */
  gap?: number;
  /** Pixels between the stack and the edges it keeps to, inside the safe area. Defaults to 16. */
  offset?: number;
  /** Seconds a toast shows before it is dismissed, unless it has its own. Defaults to 4. */
  duration?: number;
  /** Played by a toast that has no `enter` of its own. Defaults to `slide({ from: 'bottom' })`. */
  enter?: PresetRef;
  /** Played by a toast that has no `exit` of its own. Defaults to `fade()`. */
  exit?: PresetRef;
  /** The toasts to render. Defaults to the store behind `toast()`. */
  store?: ToastStore;
}

export const TOASTER_DEFAULTS: {
  readonly position: 'bottom';
  readonly visibleToasts: 3;
  readonly gap: 14;
  readonly offset: 16;
  readonly duration: 4;
  readonly enter: SlidePreset & PresetCommon;
  readonly exit: FadePreset & PresetCommon;
} = {
  position: 'bottom',
  visibleToasts: 3,
  gap: 14,
  offset: 16,
  duration: 4,
  enter: /* @__PURE__ */ slide({ from: 'bottom' }),
  exit: /* @__PURE__ */ fade(),
} as const satisfies FlareToasterProps;

const idOf = (record: ToastRecord): string => record.id;

/**
 * The toasts a toaster renders: the first `visible` records of `store`, and those that left that
 * window and stay, in phase `'exit'`, until their `release` runs. A toast that waits further back
 * gets its row once one in the window is dismissed, whether or not that one has finished exiting.
 */
export function useVisibleToasts(
  store: ToastStore | undefined,
  visible: number,
): { store: ToastStore; entries: readonly PresenceEntry<ToastRecord>[] } {
  const used = store ?? getDefaultToastStore();
  const records = useSyncExternalStore(used.subscribe, used.snapshot, used.snapshot);
  const shown = useMemo(
    () => records.slice(0, Math.max(0, Math.floor(visible))),
    [records, visible],
  );
  const entries = useFlarePresenceList(shown, idOf, { animateInitial: true });
  return { store: used, entries };
}

export interface ToastCountdown {
  /** Stops the countdown where it is. */
  pause(): void;
  /** Lets it run on, for the time that was left. */
  resume(): void;
}

interface Countdown {
  /** Milliseconds left as of `since`. */
  left: number;
  since: number;
  handle: ReturnType<typeof setTimeout> | null;
  paused: boolean;
  fire: (() => void) | null;
}

function run(c: Countdown): void {
  // A duration of `Infinity` never dismisses. `setTimeout` would take it for 0.
  if (c.handle !== null || c.paused || c.fire === null || !Number.isFinite(c.left)) return;
  c.since = Date.now();
  c.handle = setTimeout(c.fire, Math.max(0, c.left));
}

function halt(c: Countdown): void {
  if (c.handle === null) return;
  clearTimeout(c.handle);
  c.handle = null;
  c.left -= Date.now() - c.since;
}

/**
 * Dismisses `record` from `store` once it has been shown for `seconds` while `running`, not
 * counting the time between a `pause` and the next `resume`. An update of the record, which
 * replaces it, starts the count again.
 */
export function useToastCountdown(
  store: ToastStore,
  record: ToastRecord,
  seconds: number,
  running: boolean,
): ToastCountdown {
  const state = useRef<Countdown | null>(null);
  state.current ??= { left: 0, since: 0, handle: null, paused: false, fire: null };
  const c = state.current;

  useEffect(() => {
    if (!running) return;
    c.left = seconds * 1000;
    c.fire = () => {
      c.handle = null;
      c.fire = null;
      store.dismiss(record.id);
    };
    run(c);
    return () => {
      halt(c);
      c.fire = null;
    };
  }, [c, store, record, seconds, running]);

  return useMemo(
    () => ({
      pause() {
        c.paused = true;
        halt(c);
      },
      resume() {
        c.paused = false;
        run(c);
      },
    }),
    [c],
  );
}
