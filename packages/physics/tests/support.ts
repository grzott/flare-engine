import type { CollisionPair, CollisionWorld } from '../src/collision-world.js';
import type { SpatialIndex } from '../src/spatial-index.js';

/** mulberry32 — a seeded stream, so a failure reproduces. */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Records every pair signal of `world`, in emission order, as
 * `<family>:<phase> <entityA>-<entityB>`: `collision:start`, `collision:end`,
 * `trigger:start` (onTriggerEnter) and `trigger:end` (onTriggerExit).
 */
export function pairLog(world: CollisionWorld): string[] {
  const log: string[] = [];
  const rec = (event: string) => (p: CollisionPair) =>
    log.push(`${event} ${p.entityA}-${p.entityB}`);
  world.onCollisionStart.add(rec('collision:start'));
  world.onCollisionEnd.add(rec('collision:end'));
  world.onTriggerEnter.add(rec('trigger:start'));
  world.onTriggerExit.add(rec('trigger:end'));
  return log;
}

type CellMap = Map<number, unknown>;

/**
 * The private packed-key cell map of a SpatialIndex, or of the grid behind a
 * CollisionWorld. The one place the tests name those private fields.
 */
export function cellMapOf<T>(owner: SpatialIndex<T> | CollisionWorld): CellMap {
  if ('step' in owner) {
    return (owner as unknown as { spatial: { _cells: CellMap } }).spatial._cells;
  }
  return (owner as unknown as { _cells: CellMap })._cells;
}

/** No real, in-range query ever needs this many cell lookups. */
export const CELL_LOOKUP_BUDGET = 200_000;

/**
 * Runs `fn` counting lookups in `cells`. A walk that would not terminate
 * throws once it passes the budget instead of hanging the test run.
 */
export function withCellLookupBudget<TReturn>(
  cells: CellMap,
  fn: () => TReturn,
): { result: TReturn; calls: number } {
  const realGet = cells.get.bind(cells);
  let calls = 0;
  cells.get = (key: number) => {
    if (++calls > CELL_LOOKUP_BUDGET) {
      throw new Error(`cell walk exceeded ${CELL_LOOKUP_BUDGET} lookups without terminating`);
    }
    return realGet(key);
  };
  try {
    return { result: fn(), calls };
  } finally {
    cells.get = realGet;
  }
}
