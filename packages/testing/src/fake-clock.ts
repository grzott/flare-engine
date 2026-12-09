/**
 * Fake monotonic clock for driving `GameLoop` deterministically in tests.
 *
 * Usage:
 *   const fake = createFakeClock();
 *   loop.tick = fake.requestFrame;
 *   loop.cancelTick = fake.cancelFrame;
 *   loop.start();
 *   fake.advance(1 / 60); // seeds the loop's last timestamp; no update runs
 *   fake.advance(1 / 60); // runs one frame with dt = 1/60
 *
 * The first `advance` after `loop.start()` or `loop.resume()` only gives the loop a
 * timestamp to measure from. It must be greater than zero: the loop reads a
 * timestamp of 0 as "not seeded yet".
 */
export interface FakeClock {
  /** Current fake timestamp in milliseconds. */
  readonly now: number;
  /** rAF-compatible request — stores the callback for the next `advance`. */
  requestFrame(callback: (time: number) => void): number;
  /** rAF-compatible cancel. */
  cancelFrame(id: number): void;
  /**
   * Advance time by `seconds` and fire every pending callback once. A callback
   * cancelled by an earlier callback in the same call does not fire, and one
   * requested during the call fires on the next `advance`.
   */
  advance(seconds: number): void;
  /** Reset time and cancel all pending callbacks. */
  reset(): void;
}

export function createFakeClock(): FakeClock {
  let nowMs = 0;
  let nextId = 1;
  let resets = 0;
  const pending = new Map<number, (time: number) => void>();

  const clock: FakeClock = {
    get now() {
      return nowMs;
    },
    requestFrame(callback) {
      const id = nextId++;
      pending.set(id, callback);
      return id;
    },
    cancelFrame(id) {
      pending.delete(id);
    },
    advance(seconds) {
      if (seconds < 0) throw new Error('[@flare-engine/testing] cannot advance backwards');
      nowMs += seconds * 1000;
      // rAF semantics without a snapshot: `pending` is walked live, so a callback
      // cancelled earlier in this flush is skipped. Ids ascend in insertion order,
      // so the first id at or past `end` was requested during this flush and it,
      // and everything after it, waits for the next advance.
      const end = nextId;
      const flushResets = resets;
      for (const [id, cb] of pending) {
        if (id >= end) break;
        pending.delete(id);
        cb(nowMs);
        // reset() restarts ids at 1, which would defeat the `end` check.
        if (resets !== flushResets) break;
      }
    },
    reset() {
      nowMs = 0;
      pending.clear();
      nextId = 1;
      resets++;
    },
  };
  return clock;
}
