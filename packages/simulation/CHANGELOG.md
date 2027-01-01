# @flare-engine/simulation

## 0.5.4

### Patch Changes

- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `ScalarField.erode` and `ScalarField.localMean` visit each cell of their disc once.

  - On a `'clamp'` field every offset of the disc that fell outside the field was moved onto the edge cell, so `erode` multiplied that cell once per offset: with `mul` 0.5, a disc of three cells centred in column 0 of a field of 16s left 1 there, where its other cells read 8. `localMean` counted the edge cell the same number of times. The part of a disc outside a clamped field is now dropped. `localMean` is the mean of the cells inside the field, and 0 when the disc covers none of them, where it used to return a mean of edge cells.
  - On a `'toroidal'` field a disc wider than the field wrapped onto cells it had already visited. It now reaches each cell once, by the shorter way round.

  `erode` with `mul` 0 clears the same cells as before when its centre is inside the field; centred outside a clamped field it used to reach edge cells its disc did not cover. `localMean` of a uniform field is still that value wherever the disc covers a cell.

  `RipplePool` keeps a front's birth time at full precision. It was stored as a 32-bit float, so a large clock value was rounded: a front emitted at 1,700,000,037.3 (seconds since the epoch) was recorded 37.3 s early, so `heightAt` returned 0 at its origin at that moment and 0 on its ring a second later. A clock that starts near 0 loses far less to the rounding.

- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 9493187: **Fixed:** `ScalarField.localMean(x, y, radiusPx)` now averages a disc of cells, as its JSDoc said.
  It used to average the whole `(2·cr + 1)²` square of cells around `(x, y)`, where
  `cr = max(1, ceil(radiusPx / cell))`. It now skips the cells with `dx² + dy² > cr²` — the same
  cells `erode` skips — and divides by the number of cells it summed, so a one-cell radius averages 5
  cells instead of 9 and a two-cell radius 13 instead of 25. The result changes wherever the field is
  not uniform across that square; a uniform field reads the same as before. Edge handling is
  unchanged.
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19

## 0.4.18

### Patch Changes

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

- 0a67420: `NBodySystem.step` now advances the system by calling the exported `verletStep` instead of carrying
  its own copy of the same drift / acceleration / half-kick loops, so the package has one
  velocity-Verlet implementation. No behaviour change: `verletStep` itself is untouched, and a seeded
  8-body run of 200 steps (with and without the `gr` precession term) produces bit-identical
  `px/py/vx/vy` to the previous integrator. The step still allocates nothing.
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
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
  - @flare-engine/math@0.3.0

## 0.2.1

### Patch Changes

- Fix two `ScalarField` edge cases: `toRGBA` now clamps each channel to `[0, 255]` before storing (previously an out-of-range palette value wrapped to a wrong colour), and `maxValue` seeds at `-Infinity` (returning `0` for an empty field) so an all-negative field reports its true maximum instead of `0`.

- Updated dependencies []:
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Initial release — n-body gravity (Plummer softening), velocity-Verlet / leapfrog integrators, wave-packet ripple pool, scalar field, and agent stigmergy.
