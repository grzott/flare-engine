// Type-level pins for the ecs public surface. Nothing here runs: `bun test`
// does not load this file. The gate is the root `bun run typecheck:tests`
// (tsconfig.json includes `packages/*/tests`), which stops compiling when a
// pin below no longer holds.

import type { Prefab } from '../src/prefab.js';
import type { Query, QueryBuilder } from '../src/query.js';
import type { World } from '../src/world.js';

// `readonly number[]` does not extend `number[]`, so a mutable `entities`
// getter turns this into `false` and the assignment stops compiling.
const readonlyWalk: Query['entities'] extends number[] ? false : true = true;

// `Query` is abstract, so `new Query(...)` does not compile.
const queryIsConstructible: typeof Query extends new (...args: never[]) => unknown ? true : false =
  false;

// An empty argument list must NOT satisfy the constructor, so a bare
// `new QueryBuilder()` is a compile error, not a silently orphaned query.
// Checked as `[] extends Params` rather than via `Params['length']`, because
// an optional parameter makes the length `0 | 1` and `1` would still be
// assignable — the pin would then pass while the trap had silently reopened.
const builderRequiresRegister: [] extends ConstructorParameters<typeof QueryBuilder>
  ? false
  : true = true;

// The old optional `overrides` of `Prefab.spawn` was never read. A
// `[World, X?]` tuple does not extend `[World]`, so reintroducing the
// parameter stops this line compiling.
const spawnTakesWorldOnly: Parameters<Prefab['spawn']> extends [World] ? true : false = true;

export const _pins = [
  readonlyWalk,
  queryIsConstructible,
  builderRequiresRegister,
  spawnTakesWorldOnly,
];
