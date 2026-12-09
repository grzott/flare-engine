import { describe, expect, test } from 'bun:test';
import { findPath } from '../src/astar.js';
import type { Grid } from '../src/grid.js';
import { findPathJPS } from '../src/jps.js';
import { acquireScratch, releaseScratch } from '../src/scratch.js';
import { expectLegalPath } from './support/fixtures.js';

/**
 * OSS-B18 — the open-set heap was allocated at `min(total, 4096)` and never
 * grew, while `heapPush` incremented `size` and wrote unconditionally.
 *
 * A typed array does not throw on an out-of-range write; the store is silently
 * dropped. So past 4096 entries the heap kept counting, wrote nothing, and every
 * later comparison read `undefined`. **Nothing crashed and no NaN reached the
 * caller** — the search simply lost its ordering guarantee and returned a
 * valid-looking, contiguous, but non-optimal path. That is why these tests
 * assert on *cost* rather than on validity: validity never broke.
 *
 * Both fixtures are deterministic (weights from a fixed hash) and sized from a
 * measurement, not a guess: cost diverges precisely when the true peak heap size
 * crosses 4096. Measured peaks for the A* fixture when the bug was fixed —
 * 512: 2623, 640: 4843, 768: 3132, 896: 3866 — and the returned cost differed
 * from optimal at exactly the sizes that exceed the cap. Each test now asserts
 * the grown heap capacity, so a fixture that stops crossing the cap fails.
 */

function hashWeights(n: number, modulo: number): Uint8Array {
  const d = new Uint8Array(n * n);
  for (let i = 0; i < d.length; i++) d[i] = 1 + (((i * 2654435761) >>> 0) % modulo);
  return d;
}

/** Capacity the open-set heap of `grid`'s stored scratch has grown to. */
function heapCapacity(grid: Grid): number {
  const scratch = acquireScratch(grid);
  releaseScratch(scratch);
  return scratch.heap.f.length;
}

describe('open-set heap growth (B18)', () => {
  test('A* past the old 4096 cap returns the recorded cost on a legal path', () => {
    const n = 640;
    const data = hashWeights(n, 200);
    const grid: Grid = { width: n, height: n, data };
    const result = findPath(grid, 0, 0, n - 1, n - 1, {
      heuristic: () => 0, // zero heuristic: plain Dijkstra, so the heap order alone decides
    });
    expect(result).not.toBeNull();
    // The heap starts at 4096 entries and doubles, so this fixture did outgrow it.
    expect(heapCapacity(grid)).toBeGreaterThan(4096);

    // Recorded from this search, not derived by hand. The search minimises
    // step length x tile cost (sqrt2 on diagonals).
    expect(result!.cost).toBeCloseTo(24281.905683966936, 6);
    // Endpoints, one finite cell per step, and `cost` re-summed over the path.
    expectLegalPath(grid, result!.path, result!.cost, { x: 0, y: 0 }, { x: n - 1, y: n - 1 });

    // Plain tile sum of that path, also recorded: a property of the route, not the
    // quantity minimised. The capped heap returned a path summing to 21201.
    let tileSum = 0;
    for (let i = 1; i < result!.path.length; i++) {
      const p = result!.path[i]!;
      tileSum += data[p.y * n + p.x]!;
    }
    expect(tileSum).toBe(20706);
  });

  test('JPS past the old 4096 cap returns the cost A* finds on the same grid', () => {
    const n = 2048;
    const data = new Uint8Array(n * n).fill(1);
    for (let i = 0; i < data.length; i++) if (((i * 2654435761) >>> 0) % 5 === 0) data[i] = 0;
    data[0] = 1;
    data[n * n - 1] = 1;
    const grid: Grid = { width: n, height: n, data };

    const result = findPathJPS(grid, 0, 0, n - 1, n - 1);
    expect(result).not.toBeNull();
    // Checked before A* runs on the same grid and shares the scratch.
    expect(heapCapacity(grid)).toBeGreaterThan(4096);

    // Recorded under #507's corner rule.
    expect(result!.cost).toBeCloseTo(3222.3498, 3);
    const astar = findPath(grid, 0, 0, n - 1, n - 1);
    expect(astar).not.toBeNull();
    expect(result!.cost).toBeCloseTo(astar!.cost, 6);
    // A* over 4M cells takes under a second alone but nears the 5 s default when
    // every package's tests run at once.
  }, 30_000);
});
