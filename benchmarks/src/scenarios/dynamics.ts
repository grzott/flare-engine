/**
 * Pure-data scenario matrix for `@flare-engine/dynamics`: no World, no Body, no
 * closure. Consumed by `../dynamics.bench.ts`, which binds each row to a real
 * `World`.
 *
 * Every row is the same pile at a different width: boxes dropped from a grid
 * eight rows deep into a walled trough and stepped until they have settled. The
 * trough widens with the body count, so the pile's depth, and with it the
 * contacts per box, stays about the same from row to row. What grows faster
 * than the body count is the pair loop.
 *
 * `innerIters` is an estimate, not a measurement: the rows have not been timed
 * on the pinned reference machine. The first capture's sample-window warning
 * says whether they need retuning.
 */

/** Rows of the spawn grid. The trough is as wide as the grid, so the settled pile is a few boxes deep. */
export const DYNAMICS_SPAWN_ROWS = 8;

/** Edge of one spawn cell in px; wider than the diagonal of the largest box plus its jitter. */
export const DYNAMICS_CELL = 48;

/** A box's half-extents are drawn per axis from this range, in px. */
export const DYNAMICS_HALF_MIN = 8;
export const DYNAMICS_HALF_MAX = 14;

/** Largest offset of a box from the centre of its spawn cell, per axis, in px. */
export const DYNAMICS_SPAWN_JITTER = 4;

/** Steps of 1/60 s run in setup, before any measurement, so the boxes have landed and piled up. */
export const DYNAMICS_SETTLE_STEPS = 600;

export type DynamicsScenario = {
  readonly name: string;
  /** Dynamic boxes. The floor and the two walls are three static bodies on top. */
  readonly n: number;
  readonly innerIters: number;
};

const SWEEP: readonly { readonly n: number; readonly innerIters: number }[] = [
  { n: 50, innerIters: 40 },
  { n: 100, innerIters: 20 },
  { n: 200, innerIters: 8 },
  { n: 400, innerIters: 3 },
];

export const DYNAMICS_SCENARIOS: readonly DynamicsScenario[] = SWEEP.map(({ n, innerIters }) => ({
  name: `dynamics.step  ${n.toString().padStart(3)} boxes, settled pile`,
  n,
  innerIters,
}));
