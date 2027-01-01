# @flare-engine/math

## 0.5.4

## 0.5.3

## 0.5.2

### Patch Changes

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).

## 0.5.1

## 0.5.0

### Minor Changes

- 05daddc: **Breaking:** `springIn`, `springOut` and `springInOut` are removed (#176, ADR-0012 row 5). They
  were `@deprecated` since 0.4.19. `@flare-engine/math` no longer exports them, so importing one fails
  to compile, and untyped code reads `undefined`. They were Back curves under a second name, not
  damped springs.

  **Migration:** replace `springIn` with `easeInBack`, `springOut` with `easeOutBack` and
  `springInOut` with `easeInOutBack`. The first two return the same values, because the removed
  functions called them. `easeInOutBack` is the same curve as `springInOut` and returns the same
  values across `[0, 1]`, except that the two round differently where the result is subnormal (`t`
  below about `6e-155`). Far outside that range, around `t = -2e102`, `easeInOutBack` overflows to
  `-Infinity` a little sooner than `springInOut` did.

### Patch Changes

- b84db77: **Docs:** the `hashU32` JSDoc and the `api-specs.md` Random row named the wrong algorithm and cited
  a source for constants the function does not use. Both now describe what it does: two rounds of
  xor-shift right by 16 and multiply by `0x45d9f3b`, then a final xor-shift right by 16, returning an
  unsigned 32-bit integer. No origin is named. `hashU32` and `seededIndex` are unchanged and return
  the same values.

## 0.4.19

### Patch Changes

- 7662231: Announces the 0.5.0 changes that had not been announced yet ([ADR-0012](https://github.com/grzott/flare-engine/blob/main/docs/design/adr-0012-0-5-0-breaking-set.md), rows 5-11). Nothing changes behaviour in this release. The one addition is `createStatsTracker()`.

  - **math:** `springIn`, `springOut` and `springInOut` are `@deprecated` and are removed in 0.5.0. Use `easeInBack`, `easeOutBack` and `easeInOutBack`, which return the same values. (`springInOut` and `easeInOutBack` round differently only where the result is subnormal.)
  - **debug:** new `createStatsTracker()`, which returns a `StatsTrackerHandle`. It has the same members as the `StatsTracker` class (`stats`, `updateFromClock`, `setEntityCount`, `setDrawCalls`, `reset`) and allocates nothing after creation. The `StatsTracker` class is `@deprecated` and is removed in 0.5.0. To migrate, replace `new StatsTracker()` with `createStatsTracker()`, and change any `StatsTracker` type annotation to `StatsTrackerHandle`.
  - **ui:** in 0.5.0, `FocusManagerOptions.refocusOnUnregister` defaults to `false`: when the focused node unregisters, focus clears to `null`. Pass `refocusOnUnregister: true` to keep re-homing to the first node in tab order.
  - **shapes:** the `glow: 'friendly'` and `glow: 'hazard'` strings are deprecated and are removed in 0.5.0. Pass a `GlowSpec` instead.
    - `'friendly'` becomes `{ color: friendlyGlowArgb(), width: 3 }`, which paints the same pixels.
    - `'hazard'` becomes `{ color: hazardGlowArgb(), width: 1 }`. It keeps the colour and the 1 px of stroke, but it is one ring instead of two, and its inner edge sits 2.5 px outside the shape's radius instead of 0.75 px.
    - `applyHazardGlow` stays exported, for drawing the two-ring look yourself.
    - The strings are deprecated in the `glow` JSDoc and the README, not with a `@deprecated` tag: TypeScript cannot attach one to a single member of a string union.
  - **particles:** in 0.5.0, the `color` option of `drawParticles` defaults to `true`. Pass `color: false` to keep drawing without colour.
  - **audio:** in 0.5.0, `AudioContextLike.createBufferSource` returns `AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>`, so the asynchronous `react-native-audio-api` web context type-checks. A context that returns a node at once still satisfies the new type. Code that calls `createBufferSource()` itself has to await the result, or narrow it.
  - **react, engine:** in 0.5.0, the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0`. Reanimated 4.0.x supports only worklets 0.4.x, but both packages already require worklets `>=0.7.0`, and 4.1.x is the first Reanimated line that supports it. Expo SDK 58 pins Reanimated 4.7.1.

  `SceneManager.pop()` keeps destroying the popped scene by default; ADR-0012 declines that flip (#179).

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

### Patch Changes

- c0c5f1a: `@flare-engine/math` now exports `argbToFloat4Into(out, argb)`, which unpacks a packed `0xAARRGGBB` colour int into a `Float32Array` as `[r, g, b, a]`, each 0-1, without allocating. Five packages each carried their own copy of the same four lines. They now call this one instead: shapes' `argbTo`, which stays exported and delegates, the frame renderer's `clear`, the web surface's `clear`, `renderShapesToImage`, and `createProceduralAtlas`. Colours come out the same as before. `@flare-engine/shapes`, `@flare-engine/assets` and `@flare-engine/render-web` now depend on `@flare-engine/math`.
- ee7781a: `pointInRect`, `pointInCircle`, `rectVsRect`, `rectVsCircle` and `circleVsCircle` now call `Rect.contains`, `Circle.contains`, `Rect.intersects`, `Circle.intersectsRect` and `Circle.intersects` instead of repeating the same expressions, so each predicate has one body. Internal only: no exported name, signature or result changes.
- 2b3c047: `lineVsRect` no longer allocates four edge objects and an iterator on every call. It clips against the same four edges in the same order with the same parallel-edge tolerance, so its result is unchanged for every input, including non-finite coordinates.
- e0be221: `rayVsRect`: an axis-parallel ray (`dirX === 0` or `dirY === 0`) whose origin lies exactly on the rect's min or max on that axis returned `NaN` instead of `number | null`. It now returns a finite `t` or `null`: rect edges are inclusive, so a ray running exactly along an edge hits (`rayVsRect(0, -5, 0, 1, { x: 0, y: 0, width: 10, height: 10 })` is `5`), and one pointing away from the rect returns `null`. A zero direction (`dirX === 0 && dirY === 0`) now returns `null`; before, it returned `Infinity` from strictly inside the rect and `NaN` from an edge. Results for every other input are unchanged.
- e3474bc: `springIn`, `springOut` and `springInOut` are now documented as what they are: the Back curves under a second name — one overshoot, no oscillation, not damped springs. `springIn` and `springOut` call `easeInBack` and `easeOutBack` instead of repeating their expressions; `springInOut` keeps its own body. All three names stay exported and no result changes.
- 636a8eb: `Vec2.slerp`: antiparallel unit inputs no longer collapse. `Vec2.slerp({ x: 1, y: 0 }, { x: -1, y: 0 }, 0.5)` returned `{ x: 0, y: 0 }`, and `t = 0.25` on the same pair returned a vector along `a` instead of 45° from it; an input `1e-7` rad short of antiparallel returned length `1.0002` at `t = 0.25`. When the angle between `a` and `b` is within `1e-6` rad of π, `slerp` now rotates `a` by `t·π`, turning toward `Vec2.perp(a)` (`(-y, x)`, clockwise in y-down screen space), so the result is a unit vector and `t = 0.5` is `Vec2.perp(a)`. In that band `t = 0` returns `a` and `t = 1` returns `b` exactly, and the `out` form writes the same values. Results for every other input are unchanged.

## 0.4.11

## 0.4.10

## 0.4.9

## 0.4.8

## 0.4.7

## 0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.

## 0.4.4

## 0.4.3

## 0.4.2

## 0.4.1

## 0.4.0

### Patch Changes

- da81c97: OSS-M9: curves, segment intersection points, and RNG state.

  New `curves.ts` — `bezier2` / `bezier3` / `catmullRom` point sampling with `…Into` twins for per-frame use, plus `bezier2Length` / `bezier3Length` / `catmullRomLength` chord-approximated arc length. Control points are loose numbers rather than `Vec2`, so coordinates already in a `Float32Array` sample without temporaries; `t` is clamped rather than extrapolating.

  `intersection.ts` could previously only answer _whether_ things intersect. `segmentIntersection` / `segmentIntersectionInto` now answer _where_ two segments cross, returning `null` when there is no single point (missing, parallel or collinear) and leaving `out` untouched in that case. `segmentsIntersect` is the boolean companion and reports collinear overlap as `true`.

  `SeededRNG.getState()` / `setState(state)` expose the generator's whole state as one JSON-safe int32, so a save file or replay can resume the exact sequence.

- fb5a0c5: PF-2b: settle the `core` coroutine contract and the `math` zero-alloc names before the freeze. Per
  ADR-0004.

  A coroutine now ends exactly one of three ways, and `CoroutineHandle` says which: completed,
  `cancelled`, or `failed` (all imply `done`; `cancelled` and `failed` are mutually exclusive).
  `cancel()` and `clear()` both set `cancelled` and close the generator, so a coroutine's `finally`
  blocks run on cancel and on scene teardown — `clear()` is a cancel from every coroutine's point of
  view — instead of leaking whatever they guard. A cancel issued from inside the running body is
  applied, and reports the same `cancelled` state, once the body next suspends. A rejected
  `yield Promise` is thrown into the generator: catch it and the coroutine keeps running, with the
  next yield dispatched as usual; let it propagate and the coroutine ends with the new
  `CoroutineHandle.failed` set and `CoroutineHandle.error` holding what the generator threw. Before,
  a rejection silently flipped `done` and dropped the reason, so asset and network failures inside
  coroutines vanished, and a cancelled coroutine was indistinguishable from a completed one. Failures
  are never re-raised as unhandled rejections; the handle is the channel.

  `Vec2.normalizeOut(dx, dy, speed, out)` is renamed `Vec2.scaleToLengthInto(dx, dy, length, out)` —
  it was the repo's only `…Out` zero-alloc name against nineteen `…Into` siblings, and it scales to
  `length` rather than normalising. `Vec2.turnVelocityToward` becomes `Vec2.turnVelocityTowardInto`
  for the same reason. Neither body changed: a bit-level sweep of 1.22M inputs (denormals, the 1e-6
  guard boundary, overflow magnitudes) shows zero mismatches against the old names, so `atan2`
  consumers see identical angles.

## 0.3.1

## 0.3.0

### Minor Changes

- 6a10aa9: Add `Vec2.perp` and `Vec2.crossSV` rigid-body solver primitives, both with `out` forms.
- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

- 84fd0a3: docs: OSS-D5 design-docs honesty pass — correct the easing-function count to 35 and drop the stale hard-coded count from the `easings.ts` header comment.

  No runtime or API change to `@flare-engine/math`. This changeset exists because the header-comment edit touches `packages/math/src/`, and covers the wider design-docs truth pass (architecture.md + api-specs.md re-derived against `src/index.ts`: planck/rbush/flow-fields moved to a Post-launch roadmap, `@flare-engine/shapes` documented, stale api-specs sections for animation/dialogue/errors/testing/devtools/iap corrected, and stale `0.2.0` forward-promises swept).

## 0.2.1

## 0.2.0

### Minor Changes

- Add `weighted-pick`, `hashU32`, and reward helpers.

- Add `angleDelta`, `rotateTowards`, and `turnVelocityToward`.

## 0.1.0

### Minor Changes

- Initial release.
