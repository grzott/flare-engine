// Entry point `alloc-and-recursion.test.ts` bundles and runs under Node (V8, no tail calls).
// It is not a test file: a stack overflow in the jump scan ends the process with a non-zero exit.
import { createGrid } from '../../src/grid.js';
import { findPathJPS } from '../../src/jps.js';

const N = 1 << 16;

function corridor(width: number, height: number) {
  const result = findPathJPS(createGrid({ width, height }), 0, 0, width - 1, height - 1);
  return result && { length: result.path.length, cost: result.cost, explored: result.explored };
}

console.log(
  JSON.stringify({
    bun: process.versions.bun ?? null,
    n: N,
    horizontal: corridor(N, 1),
    vertical: corridor(1, N),
  }),
);
