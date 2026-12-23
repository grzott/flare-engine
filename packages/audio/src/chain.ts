import type { SFXPool } from './sfx-pool.js';

/** The names, as registered in the `SFXPool`, of the three sounds of a chain. */
export interface SoundChain {
  /** Plays once, at once. */
  start: string;
  /** Loops from the moment the start ends until release. */
  loop: string;
  /** Plays once on release. */
  stop: string;
}

/** Options for `playChain`. */
export interface PlayChainOptions {
  /** Volume (0-1) of each of the three sounds. Default: 1. */
  volume?: number;
}

/** A handle to a playing chain. */
export interface ChainHandle {
  /**
   * Stops the start and the loop, whichever is sounding, and plays the stop sound
   * once. A second call does nothing.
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
 *   the loop at once.
 * - Returns null, with nothing left playing, when the start or the loop cannot be
 *   played: a name that is not registered, or a pool that is not connected.
 * - The three sounds are voices of the pool. They count toward its polyphony, and
 *   `SFXPool.stopAll` stops them.
 * - A stop name that is not registered makes `release` only stop the chain.
 */
export function playChain(
  pool: SFXPool,
  chain: SoundChain,
  startDuration: number,
  opts?: PlayChainOptions,
): ChainHandle | null {
  const volume = opts?.volume;
  const stopName = chain.stop;
  const start = pool.play(chain.start, { volume });
  const loop = pool.play(chain.loop, { volume, loop: true, delay: startDuration });
  if (!start || !loop) {
    start?.stop();
    loop?.stop();
    return null;
  }

  let released = false;
  return {
    release() {
      if (released) return;
      released = true;
      start.stop();
      loop.stop();
      pool.play(stopName, { volume });
    },
  };
}
