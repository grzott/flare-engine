import type { SFXPool } from './sfx-pool.js';

/** The names, as registered in the `SFXPool`, of the sounds of a chain. Only the loop is required. */
export interface SoundChain {
  /** Plays once, at once. */
  start?: string;
  /** Loops from the moment the start ends, or at once without a start, until release. */
  loop: string;
  /** Plays once on release. */
  stop?: string;
}

/** Options for `playChain`. */
export interface PlayChainOptions {
  /** Volume (0-1) of each sound of the chain. Default: 1. */
  volume?: number;
}

/** A handle to a playing chain. */
export interface ChainHandle {
  /**
   * Stops the start and the loop, whichever is sounding, and plays the stop sound,
   * if there is one, once. A second call does nothing.
   */
  release(): void;
}

/**
 * Plays a start sound once and a loop that takes over when it ends, until `release`
 * plays a stop sound: an engine that starts, runs and shuts down.
 *
 * - `startDuration` is the length of the start sound in seconds, the `duration` of
 *   its buffer. The loop is scheduled that long from now on the context clock,
 *   through the `delay` option of `SFXPool.play`, so it begins at the start's last
 *   sample and no timer is involved. A value that is not finite and positive begins
 *   the loop at once, and a chain without a start ignores it.
 * - Returns null, with nothing left playing, when the start or the loop cannot be
 *   played: a name that is not registered, or a pool that is not connected.
 * - The sounds are voices of the pool. They count toward its polyphony, so in a full
 *   pool the loop can take the start's voice and cut it off, and `SFXPool.stopAll`
 *   stops them.
 * - A stop name that is not registered makes `release` only stop the chain.
 */
export function playChain(
  pool: SFXPool,
  chain: SoundChain,
  startDuration = 0,
  opts?: PlayChainOptions,
): ChainHandle | null {
  const volume = opts?.volume;
  const { start: startName, stop: stopName } = chain;
  const start = startName === undefined ? null : pool.play(startName, { volume });
  if (startName !== undefined && !start) return null;
  const loop = pool.play(chain.loop, { volume, loop: true, delay: start ? startDuration : 0 });
  if (!loop) {
    start?.stop();
    return null;
  }

  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      start?.stop();
      loop.stop();
      if (stopName !== undefined) pool.play(stopName, { volume });
    },
  };
}
