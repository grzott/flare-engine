export type FrameBudgetLimits = Record<string, number>;
export type FrameBudgetSnapshot = Record<string, number>;

export type FrameBudgetHandle = {
  /**
   * Record one frame. Pass the raw frame time in seconds (`clock.rawDt`), not
   * the scaled `dt` a `GameLoop` hands its update listeners: the scaled value
   * is 0 while the game is paused and is multiplied by the timescale otherwise,
   * so the average would read as a frame rate the display never had. A window
   * whose times do not add up to a positive number (every dt 0, or a NaN among
   * them) measured nothing and does not fire the watchdog.
   */
  recordFrame(dtSec: number): void;
  recordCounters(snapshot: FrameBudgetSnapshot): void;
  getSnapshot(): Readonly<FrameBudgetSnapshot>;
  /** Average fps over the ring. 0 until the ring is full, and while it holds no time. */
  getAvgFps(): number;
  resetFpsRing(): void;
};

export type FrameBudgetOpts = {
  limits: FrameBudgetLimits;
  fpsThreshold?: number;
  ringSize?: number;
  onWatchdog?: () => void;
  debug?: boolean;
};

export function createFrameBudget(opts: FrameBudgetOpts): FrameBudgetHandle {
  const { limits, onWatchdog, debug = false } = opts;
  const fpsThreshold = opts.fpsThreshold ?? 55;
  const ringSize = opts.ringSize ?? 180;

  const ring = new Float32Array(ringSize);
  const limitKeys = Object.keys(limits);
  const _lastSnapshot: Record<string, number> = {};
  for (const k of limitKeys) {
    _lastSnapshot[k] = 0;
  }

  let head = 0;
  let filled = 0;
  let sum = 0;
  let watchdogFired = false;

  function recordFrame(dtSec: number): void {
    const old = ring[head] as number;
    ring[head] = dtSec;
    // Add the f32 value the ring actually stored, so the later subtraction removes that same value.
    sum += (ring[head] as number) - old;
    head = (head + 1) % ringSize;
    if (filled < ringSize) filled += 1;

    // Re-sum once per revolution: bounds rounding drift and flushes a non-finite or huge dt
    // that would otherwise stay in the running sum after leaving the ring.
    if (head === 0) {
      sum = 0;
      for (let i = 0; i < ringSize; i++) {
        sum += ring[i] as number;
      }
    }

    // `sum > 0`: a window that measured no time (all zero dt, or a NaN) is not a low frame rate.
    if (filled === ringSize && !watchdogFired && sum > 0) {
      if (getAvgFps() < fpsThreshold) {
        watchdogFired = true;
        onWatchdog?.();
      }
    }
  }

  function recordCounters(snapshot: FrameBudgetSnapshot): void {
    for (let i = 0; i < limitKeys.length; i++) {
      const k = limitKeys[i] as string;
      const v = snapshot[k] ?? 0;
      _lastSnapshot[k] = v;
      if (debug && v > (limits[k] as number)) {
        console.warn(`[frame-budget] ${k} over limit: ${v} > ${limits[k]}`);
      }
    }
  }

  function getSnapshot(): Readonly<FrameBudgetSnapshot> {
    return _lastSnapshot;
  }

  function getAvgFps(): number {
    if (filled < ringSize) return 0;
    return sum > 0 ? ringSize / sum : 0;
  }

  function resetFpsRing(): void {
    ring.fill(0);
    sum = 0;
    head = 0;
    filled = 0;
    watchdogFired = false;
  }

  return { recordFrame, recordCounters, getSnapshot, getAvgFps, resetFpsRing };
}
