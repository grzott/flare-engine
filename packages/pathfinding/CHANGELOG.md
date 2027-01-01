# @flare-engine/pathfinding

## 0.5.4

### Patch Changes

- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `createGrid` stores `defaultCost` the way `setCost` stores a cost: cut to an integer and held to 0..255. The value used to be written to the byte grid as it was, so it wrapped: `defaultCost: 256` made every cell 0, a fully blocked grid on which `findPath` returns `null`, and 300 became 44. Both are now 255. A cost below 1 still blocks, as `setCost` has it.

  `createGrid` also throws its `RangeError` for a `width` or `height` that comes to no cells once cut to an integer: a fraction below 1, `NaN` or `Infinity`. Those passed the check, which read the value before it was cut, and returned a grid 0 wide or 0 high with no cells. 0 and negative sizes threw before and still do.

  <!-- symbols-ok: RangeError, NaN, Infinity -->

- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19

## 0.4.18

### Patch Changes

- 1860fcd: `findPathJPS` no longer cuts corners, so `findPath` and `findPathJPS` now share one rule (#507). A diagonal step is taken only when both cardinal neighbours it passes are walkable.

  **What was wrong.** On a uniform-cost grid, JPS stepped diagonally past a wall's tip, where `findPath` went round. JPS also switched to `findPath`'s rule whenever any tile cost more than 1, even a tile off the route. So a game that checked reachability with one function and moved units with the other could send units through a gap the check had reported as sealed.

  **What now holds.**

  - On a uniform grid, `findPathJPS` returns a path of the same cost as `findPath`.
  - Both return `null` for a start and goal that only a corner cut would connect.
  - Both docstrings and the README state the rule.

  **What can change for you.** A `findPathJPS` path on a uniform grid may be longer than before, by `2 - √2` for each corner it used to cut, and may go round where it used to squeeze through.

  **Speed.** Measured on 256×256 maps, JPS takes about 1.3-1.9× longer per search than before, because it no longer takes the shortcuts. It still searches 2.3× faster than A\* on a rooms-and-corridors map and 1.3-1.4× faster with 10-20% scattered walls.

  - @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- 0a4a195: `findNavMeshPath` keeps a per-mesh id index (rebuilt when the polygon list changes) and computes
  each polygon's centroid at most once per search into reused per-mesh scratch, instead of rebuilding
  the index per call and re-summing a centroid per visited polygon; a mesh edited between searches is
  seen by the next search, as before. `findPathJPS` collects each expanded node's jump points in an
  8-slot buffer kept in the per-grid scratch instead of allocating an array per node, and its jump
  scan is a loop instead of one recursive frame per cell, so a long open corridor no longer overflows
  the stack on engines without proper tail calls (V8, Hermes). Results are unchanged.
- 6fcebab: `findPath` and `findPathJPS` keep their search scratch (g scores, came-from links, generation
  stamps and the open-set heap) per `Grid` object in a WeakMap and reuse it on every later search of
  that grid, so a repeat search skips the per-call fill and allocates no typed arrays unless its open
  set outgrows the kept heap; results are unchanged. A heuristic that re-enters a search on the same grid gets its own temporary scratch, and
  a heuristic that throws leaves the stored one reusable. The open-set heap is now one shared module
  instead of a copy in each search.
  - @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- 911cb69: OSS-B18: grow the open-set heap instead of corrupting it past 4096 entries.

  Both `findPath` and `findPathJPS` allocated the heap at `min(width * height, 4096)` and pushed without a capacity check. A typed-array out-of-range write is silently dropped, so beyond the cap the heap kept incrementing `size`, stored nothing, and read `undefined` in later comparisons — the search lost its ordering guarantee and returned a valid-looking, contiguous, non-optimal path with no error and no NaN. The heap now doubles on demand (amortized O(1), allocation only at growth).

  Also documents that `findPath` and `findPathJPS` disagree about corner cutting — A\* refuses a diagonal whose two shared cardinal neighbours are blocked, JPS permits it — and labels the package "beta — no production consumer yet".

- 84c6268: PF-6: settle the published surface of `physics` and `pathfinding` before the 0.4.0 freeze. Per ADR-0004.

  - `findPathJPS` now does what its header and the API spec already promised: when any tile costs more than 1 it delegates to weighted A\* (`findPath` with `diagonal: true`, forwarding `maxIterations` and `heuristic`). Nothing in JPS read tile costs before, so a weighted grid got a path straight through expensive tiles with the cost reported as if every tile cost 1. Detection is one linear scan of `grid.data` per call.
  - `CollisionWorld.addCollider(entity, collider, x, y)` — additive; the seven-positional `add` is unchanged. The collider's `shape` / `isTrigger` / `layer` / `mask` are copied at add time (re-add to change them), so `createCollider` finally has a consumer and one collider can seed many entities. The README example had hard-coded `false` for `isTrigger` while passing the collider's other fields — copied under a trigger collider it silently produced a solid body — and now uses `addCollider`.
  - `NavMeshPolygon.neighbors` removed. Nothing read it; adjacency comes from `portals[].neighborId`, so every mesh author was filling a dead field.
  - `SpatialEntry<T>` is no longer exported. No public signature produced or accepted it.
  - `SolidGrid.solid` is a `Uint8Array` of `width * height` cells (`row * width + col`, non-zero = solid) instead of a `Set<number>`. `buildSolidGrid` and its `readonly SolidTile[]` input are unchanged. This is a type decision for bulk data; there is no solid-grid benchmark, so the runtime effect is unmeasured.

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
  - @flare-engine/math@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
