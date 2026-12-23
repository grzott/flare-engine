import type { GameLoop } from '@flare-engine/core';
import type { SnapshotRingBuffer } from './ring-buffer.js';

/**
 * Restore callback invoked by `TimeScrubber.rewind()` to apply a historical
 * snapshot back to world state. Consumers implement deserialize semantics
 * here — the scrubber itself never touches ECS state.
 */
export type RestoreCallback<T> = (snapshot: T) => void;

export interface TimeScrubberOptions<T> {
  loop: GameLoop;
  buffer: SnapshotRingBuffer<T>;
  /** Optional restore callback. If omitted, `rewind()` is a no-op beyond pausing the loop. */
  restore?: RestoreCallback<T>;
}

// Scrubbers whose own `pause()` or `rewind()` stopped a running loop and has not
// been resumed since. Kept outside the class so that `DevtoolsProvider` can undo
// such a pause on unmount without a new public member. The three functions
// below are package-internal: none is exported from the package entry.
const pauseOwners = new WeakSet<object>();

/**
 * Resume `scrubber` if its own pause is what holds the loop stopped: it paused
 * a running loop, nothing has resumed it, and the timescale is still 0. A pause
 * the game made itself is left alone, because the scrubber never saved a speed
 * for it.
 */
export function releaseOwnedPause<T>(scrubber: TimeScrubber<T>): void {
  if (!pauseOwners.delete(scrubber)) return;
  if (scrubber.paused) scrubber.resume();
}

/**
 * Forget `scrubber`'s pause when its loop is running. The game ended that
 * pause by writing the timescale itself, which calls nothing here, so whatever
 * pause comes next is the game's own. `DevtoolsProvider` calls this on every
 * loop update; it allocates nothing.
 */
export function dropEndedPause<T>(scrubber: TimeScrubber<T>): void {
  if (!scrubber.paused) pauseOwners.delete(scrubber);
}

/**
 * Move a pause that `from` holds to `to`, a scrubber on the same loop, so
 * that `to` resumes at the speed `from` saved. The loop stays paused: the
 * timescale is back at 0 before anything can read it.
 */
export function handOverOwnedPause<T>(from: TimeScrubber<T>, to: TimeScrubber<T>): void {
  if (!pauseOwners.has(from) || !from.paused) return;
  from.resume();
  to.pause();
}

/**
 * TimeScrubber — imperative controller binding a `GameLoop` to a snapshot
 * ring buffer. Exposes pause / step / resume plus `rewind(framesAgo)` which
 * pauses the loop and hands the historical snapshot to the restore callback.
 */
export class TimeScrubber<T> {
  private readonly loop: GameLoop;
  private readonly buffer: SnapshotRingBuffer<T>;
  private readonly restore: RestoreCallback<T> | undefined;
  private _stepRequested = false;
  private _scrubFrames = 0;
  /** Timescale captured at `pause()`, restored by `resume()`. Defaults to 1. */
  private _savedTimescale = 1;

  constructor(options: TimeScrubberOptions<T>) {
    this.loop = options.loop;
    this.buffer = options.buffer;
    this.restore = options.restore;
  }

  /** Whether the loop is currently paused. */
  get paused(): boolean {
    return this.loop.clock.timescale === 0;
  }

  /** Whether the scrubber is currently displaying a historical snapshot. */
  get scrubbing(): boolean {
    return this._scrubFrames > 0;
  }

  /** Current scrub offset (0 = latest, N = N frames back). */
  get scrubOffset(): number {
    return this._scrubFrames;
  }

  /** Pause the loop (timescale → 0), remembering the running speed.
   *  The `!== 0` guard means a double pause (e.g. `rewind()` calls `pause()`
   *  while already paused) keeps the first saved value instead of storing 0. */
  pause(): void {
    if (this.loop.clock.timescale !== 0) {
      this._savedTimescale = this.loop.clock.timescale;
      pauseOwners.add(this);
    }
    this.loop.clock.timescale = 0;
  }

  /** Resume the loop at its pre-pause speed and clear any scrub state.
   *  While the loop is paused (timescale 0) this restores the timescale
   *  captured at `pause()` (1 if this scrubber never paused a running loop),
   *  so resuming an active slow-mo returns to that rate, not 1×. A loop that
   *  is already running keeps its current timescale: only the scrub state and
   *  a pending step are cleared. */
  resume(): void {
    if (this.loop.clock.timescale === 0) this.loop.clock.timescale = this._savedTimescale;
    pauseOwners.delete(this);
    this._scrubFrames = 0;
    this._stepRequested = false;
  }

  /** Request a single-frame step. This only sets a flag: nothing in the engine
   *  advances the simulation. The host polls `consumeStep()` each frame and
   *  runs one tick itself when it returns true. */
  step(): void {
    this._stepRequested = true;
  }

  /** Ring-buffer depth available for rewind. */
  get available(): number {
    return this.buffer.length;
  }

  /**
   * Pause the loop and restore the snapshot from `framesAgo` captures back.
   * Clamps to available history. Returns the snapshot applied, or `null`
   * when the buffer is empty.
   */
  rewind(framesAgo: number): T | null {
    if (framesAgo < 0 || !Number.isFinite(framesAgo)) return null;
    const max = this.buffer.length - 1;
    if (max < 0) return null;
    const offset = Math.min(Math.floor(framesAgo), max);
    const snap = this.buffer.rewind(offset);
    if (snap === null) return null;
    this.pause();
    this._scrubFrames = offset;
    if (this.restore) this.restore(snap);
    return snap;
  }

  /**
   * Returns true once per `step()` call, then resets. Frame-driver code is
   * expected to advance the simulation by one fixed tick when this is true.
   */
  consumeStep(): boolean {
    if (!this._stepRequested) return false;
    this._stepRequested = false;
    return true;
  }
}
