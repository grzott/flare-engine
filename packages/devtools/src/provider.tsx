import type { GameLoop } from '@flare-engine/core';
import type { World } from '@flare-engine/ecs';
import { type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { type DevtoolsConfig, DevtoolsContext, type DevtoolsContextValue } from './context.js';
import { createSnapshotRingBuffer, type SnapshotSource } from './ring-buffer.js';
import {
  dropEndedPause,
  handOverOwnedPause,
  type RestoreCallback,
  releaseOwnedPause,
  TimeScrubber,
} from './time-scrubber.js';

export interface DevtoolsProviderProps<T = unknown> {
  world: World;
  loop: GameLoop;
  /** Snapshot producer. Called on every capture tick. Must be cheap. */
  snapshot: SnapshotSource<T>;
  /** Optional restore callback for `TimeScrubber.rewind()`. */
  restore?: RestoreCallback<T>;
  config?: DevtoolsConfig;
  children?: ReactNode;
}

const DEFAULT_CONFIG: Required<DevtoolsConfig> = {
  ringSize: 120,
  captureInterval: 1,
  enabledOnNative: true,
};

/**
 * DevtoolsProvider — mounts a devtools session for a given `World` + `GameLoop`.
 * Subscribes to `loop.onUpdate` and captures snapshots into a pre-allocated
 * ring buffer; exposes scrubber controls via `DevtoolsContext`.
 *
 * Nothing is captured while the loop's timescale is 0, and such updates do not
 * count towards `captureInterval`, so the buffer keeps the frames that led up
 * to a pause for as long as the pause lasts. On unmount, and when the `loop`
 * prop changes, a pause the scrubber made (`pause()` or `rewind()`) is resumed
 * at the pre-pause speed; a pause the game made itself is left as it is. Once
 * the loop has run an update with a non-zero timescale, the scrubber's pause
 * counts as ended, whoever ended it.
 */
export function DevtoolsProvider<T>({
  world,
  loop,
  snapshot,
  restore,
  config,
  children,
}: DevtoolsProviderProps<T>): ReactNode {
  const ringSize = config?.ringSize ?? DEFAULT_CONFIG.ringSize;
  const captureInterval = config?.captureInterval ?? DEFAULT_CONFIG.captureInterval;
  const enabled =
    Platform.OS === 'web' || (config?.enabledOnNative ?? DEFAULT_CONFIG.enabledOnNative);
  const [selectedEntity, select] = useState<number | null>(null);

  // Capture snapshot + restore in refs so the buffer/scrubber identity is
  // stable across renders — the live callbacks are read each tick.
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const restoreRef = useRef(restore);
  restoreRef.current = restore;

  const { buffer, scrubber } = useMemo(() => {
    const buf = createSnapshotRingBuffer<T>(ringSize, () => snapshotRef.current());
    const scrub = new TimeScrubber<T>({
      loop,
      buffer: buf,
      restore: (s: T) => restoreRef.current?.(s),
    });
    return { buffer: buf, scrubber: scrub };
  }, [loop, ringSize]);

  useEffect(() => {
    if (!enabled) return;
    let ticks = 0;
    const unsub = loop.onUpdate.add(() => {
      // A paused loop still emits onUpdate, with a dt of 0. Capturing those
      // would fill the ring with copies of the frozen frame.
      if (loop.clock.timescale === 0) return;
      ticks++;
      if (ticks % captureInterval === 0) buffer.capture();
    });
    return () => {
      unsub();
    };
  }, [loop, buffer, captureInterval, enabled]);

  // A new `ringSize` makes a new scrubber on the same loop. A pause the old
  // one holds moves to it, so the loop stays paused and Resume, or the unmount
  // below, still returns to the pre-pause speed. A scrubber left behind with
  // its loop gives its pause up instead.
  const pauseHolder = useRef(scrubber);
  const pausedLoop = useRef(loop);
  useEffect(() => {
    const previous = pauseHolder.current;
    if (previous === scrubber) return;
    pauseHolder.current = scrubber;
    if (pausedLoop.current === loop) handOverOwnedPause(previous, scrubber);
    else releaseOwnedPause(previous);
    pausedLoop.current = loop;
  }, [loop, scrubber]);

  // Without the cleanup an unmount while paused leaves the loop stopped with
  // no control left to resume it. Keyed on the loop alone, so that a change of
  // `captureInterval`, `enabled` or `ringSize` during a pause does not resume.
  // The listener is separate from the capture one, which is not there when
  // `enabled` is false: when the game restarts the loop itself, the scrubber's
  // pause is over, and a pause the game makes later must survive the unmount.
  useEffect(() => {
    const unsub = loop.onUpdate.add(() => dropEndedPause(pauseHolder.current));
    return () => {
      unsub();
      releaseOwnedPause(pauseHolder.current);
    };
  }, [loop]);

  const value: DevtoolsContextValue = {
    world,
    loop,
    buffer: buffer as SnapshotRingBufferUnknown,
    scrubber: scrubber as TimeScrubberUnknown,
    selectedEntity,
    select,
    enabled,
  };

  return <DevtoolsContext.Provider value={value}>{children}</DevtoolsContext.Provider>;
}

// Narrow aliases so the context value type stays concrete without exposing the
// provider's generic parameter in every downstream import.
type SnapshotRingBufferUnknown = DevtoolsContextValue['buffer'];
type TimeScrubberUnknown = DevtoolsContextValue['scrubber'];
