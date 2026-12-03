/**
 * Pure-data scenario matrix for a World with more than 32 component types: no
 * World, no query, no closure. Consumed by `../ecs-wide.bench.ts`, which binds
 * each row to a real `World`.
 *
 * Its own suite, not rows of `ECS`: that suite is the frozen control whose
 * worlds all stay at 32 types or fewer, and these rows exist to record what the
 * same operations cost past that point.
 *
 * `innerIters` is an estimate, not a measurement: the rows have not been timed
 * on the pinned reference machine. The first capture's sample-window warning
 * says whether they need retuning.
 */

/** Component types registered in the World, in order, before any entity exists. */
export const ECS_WIDE_TYPES = 128;

/** Types per 32-bit archetype word; an entity holds one type from each of the four words. */
export const ECS_WIDE_WORD = 32;

/**
 * Per word, the stride that picks an entity's type in it: ring slot `s` holds
 * type `w * 32 + (s * stride[w]) % 32`. Each stride is odd, so every type of a
 * word is held by one slot in 32.
 */
export const ECS_WIDE_STRIDES: readonly number[] = [1, 7, 13, 5];

/**
 * Live queries. Query `k` requires type `k * 8` and excludes type
 * `(k * 8 + 67) % 128`, which sits two words away, so every match compares a
 * required and an excluded bit in different words.
 */
export const ECS_WIDE_QUERIES = 16;
export const ECS_WIDE_REQUIRED_STEP = 8;
export const ECS_WIDE_EXCLUDED_OFFSET = 67;

/**
 * - `churn`: destroy the oldest entity of the ring, spawn one in its place and
 *   add its four components.
 * - `toggle`: remove the last-word component of the next entity of the ring,
 *   then add it back.
 */
export type EcsWideKind = 'churn' | 'toggle';

export type EcsWideScenario = {
  readonly name: string;
  readonly kind: EcsWideKind;
  readonly n: number;
  /** Entities churned or toggled per op: 5% of `n`. */
  readonly changed: number;
  readonly innerIters: number;
};

const ROWS: readonly {
  readonly kind: EcsWideKind;
  readonly n: number;
  readonly innerIters: number;
}[] = [
  { kind: 'churn', n: 1000, innerIters: 60 },
  { kind: 'churn', n: 5000, innerIters: 12 },
  { kind: 'toggle', n: 1000, innerIters: 200 },
];

export const ECS_WIDE_SCENARIOS: readonly EcsWideScenario[] = ROWS.map(
  ({ kind, n, innerIters }) => ({
    name: `ecs.wide.${kind.padEnd(6)} ${n.toString().padStart(4)} entities / ${ECS_WIDE_TYPES} types, 5%/step`,
    kind,
    n,
    changed: Math.max(1, Math.floor(n / 20)),
    innerIters,
  }),
);
