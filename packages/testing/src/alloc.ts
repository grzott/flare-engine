import { heapStats } from 'bun:jsc';

/** Windows measured at most; the smallest count is returned. */
const WINDOWS = 20;

function objectsCreatedBy(fn: () => void, calls: number): number {
  Bun.gc(true);
  const before = heapStats().objectTypeCounts;
  for (let i = 0; i < calls; i++) fn();
  const after = heapStats().objectTypeCounts;
  let created = 0;
  for (const type in after) {
    const grown = (after[type] ?? 0) - (before[type] ?? 0);
    if (grown > 0) created += grown;
  }
  return created;
}

/**
 * Heap objects created by `calls` consecutive calls of `fn`: `0` for a path that allocates
 * nothing, `calls` for one that allocates one object per call.
 *
 * Bun only: it reads JavaScriptCore's per-type live object counts through `bun:jsc`, which is why
 * it is the `@flare-engine/testing/alloc` entry and not part of the package root.
 *
 * ```ts
 * import { countAllocations } from '@flare-engine/testing/alloc';
 *
 * // Reach steady state first: fill pools, let caches settle, let the JIT compile the path.
 * for (let i = 0; i < 600; i++) step(world, 1 / 120);
 * expect(countAllocations(() => step(world, 1 / 120))).toBe(0);
 * ```
 *
 * **How it counts.** It forces a collection, reads the count of every object type, runs the
 * window, and reads the counts again with no collection in between, so an object a call created
 * is still in the second reading even when nothing references it. The growth is summed per type.
 * The two readings create objects of their own; a window of zero calls measures that and is
 * subtracted.
 *
 * It measures up to 20 windows, stopping at the first that reads 0, and returns the smallest
 * count. An allocation made on every call is in every window. What the engine allocates for
 * itself, for example while it compiles a path that has become warm, is only in the windows
 * where that happens. So `fn` runs `calls` times at least and 20 times that at most.
 *
 * **Why this is not a `heapUsed` delta.** `process.memoryUsage().heapUsed` reports the footprint
 * of the heap's blocks. It moves when a collection runs and not when an object is created, so
 * it says nothing about whether a call allocated. This reads a count of objects, by type, over
 * a window too short for a collection to run.
 *
 * **Limits.**
 *
 * - Keep the window short. Over a long one the garbage the calls leave can itself start a
 *   collection inside the window, which removes that garbage from the second reading and
 *   under-reports. How long is too long depends on the size of the heap and of each allocation,
 *   so the default of 200 leaves a wide margin.
 * - An object that never leaves the function that created it may not be counted. The JIT removes
 *   such an allocation, so no object is created and there is nothing to count. That is the
 *   correct reading, but it depends on the tier the code is running in, so warm the path up
 *   before measuring.
 * - An allocation that is not made in every window is not reported: a pool that grows once, a
 *   cache that fills, a buffer that doubles every thousand calls. Measure in steady state, and
 *   test growth separately.
 *
 * @param fn The call to measure. Build its arguments outside it; a closure or an object literal
 * created inside `fn` can be counted as an allocation of the path.
 * @param calls Calls in each measured window. Defaults to 200.
 * @throws RangeError when `calls` is not a positive integer.
 */
export function countAllocations(fn: () => void, calls = 200): number {
  if (!Number.isInteger(calls) || calls <= 0) {
    throw new RangeError(`countAllocations: calls must be a positive integer, got ${calls}`);
  }
  let fewest = Number.POSITIVE_INFINITY;
  for (let window = 0; window < WINDOWS && fewest > 0; window++) {
    // The cost of a reading is not constant: it drops by about ten objects once, a few readings
    // into a process. So it is measured on both sides of the window and the lower one is taken;
    // a cost read too high would be subtracted from real allocations.
    const costBefore = objectsCreatedBy(fn, 0);
    const created = objectsCreatedBy(fn, calls);
    const readingCost = Math.min(costBefore, objectsCreatedBy(fn, 0));
    fewest = Math.min(fewest, created - readingCost);
  }
  return Math.max(0, fewest);
}
