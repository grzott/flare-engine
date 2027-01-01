# @flare-engine/particles

## 0.5.4

### Patch Changes

- @flare-engine/core@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- a78a756: Source layout only: nothing a consumer sees changes.

  The union types `SoundSource`, `EmitterShape`, `JustifyContent` and `SpringSpec` are written so that two versions of the code formatter print them the same way. Three of them carry a new line comment, and `SpringSpec` has its two object shapes on separate lines. The types themselves, the built declaration files and the runtime code are the same as before; only the source maps carry the new source text.

  - @flare-engine/core@0.5.3
  - @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 1184634: The JSDoc of `EmitterConfig.startColor` and `EmitterConfig.endColor` and the README now state their defaults: each is white, independently of the other. An emitter with a `startColor` and no `endColor` fades from that colour to white over each particle's life, which shows since 0.5.0 because `drawParticles` applies particle colour by default. For a constant colour, set `endColor` to the same value as `startColor`. Nothing about what an emitter draws has changed (#1028).
- Updated dependencies [7bcc3ba]
- Updated dependencies [1bd9f3f]
  - @flare-engine/core@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/core@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Minor Changes

- 169304d: **Breaking:** `drawParticles`' `color` option now defaults to `true` (#426, ADR-0012 row 9). This
  was announced in 0.4.19. A call that does not pass `color` now hands each particle's interpolated
  `startR/G/B → endR/G/B` to `drawRaw` as its trailing `color` argument, as `{ color: true }` already
  did. Nothing fails to compile. Three things change for such a call:

  - An emitter with a non-white `startColor` or `endColor` draws tinted. Before, its colour was not
    applied. A particle left at the default white draws the same pixels.
  - With a `@flare-engine/render` `SpriteBatch`, the particles are coloured sprites. They flush as one
    run per image whatever their colours and alphas, where each distinct alpha was its own run. They
    no longer share a run with uncoloured sprites queued next to them.
  - A coloured run carries each particle's alpha in its colour. A custom `flush` callback that
    ignores its `colors` argument and reads one alpha for the run draws every particle in it at that
    alpha. A `DrawSurfaceLike` whose `drawAtlas` ignores `blendMode` and `colors` draws them fully
    opaque and untinted.

  **Migration:** pass `drawParticles(pool, batch, image, frame, { color: false })` to keep the old
  draw: the same 14-argument `drawRaw` call, with no colour. Keep the default if your emitters are
  white or you want the tint, and make a custom `flush` callback or `DrawSurfaceLike` read each
  sprite's colour and opacity from `colors`.

### Patch Changes

- 0f940e0: **Fixed:** `ParticleEmitter` treats an explicit `0` in `speedMax`, `lifetimeMax` or
  `angularVelocityMax` as the other end of the range. `{ angularVelocity: -2, angularVelocityMax: 0 }`
  now gives each particle a random spin in [-2, 0]; previously a `0` bound was read as unset and
  every particle got the base value. **An emitter whose config sets one of these to `0` changes:**
  its particles draw from the range (a `lifetimeMax: 0` gives lifetimes between `0` and `lifetime`),
  and each such field takes one more random draw per particle, so that emitter's seeded sequence
  differs from before. Leave the field out to keep the fixed value. Configs that omit the field or
  set it non-zero are unaffected.

  The `lifetimeMax` doc comment said "Min lifetime"; it now says max.

- Updated dependencies [52cbaf5]
- Updated dependencies [35ef71d]
- Updated dependencies [119138a]
- Updated dependencies [03ea65d]
- Updated dependencies [333fdb0]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/core@0.5.0
  - @flare-engine/math@0.5.0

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

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/core@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/core@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/core@0.4.17
- @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/core@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/core@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/core@0.4.14
- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- b12959f: A sprite can now carry its own colour through the batched `drawAtlas` path, and `drawParticles` can opt into it.

  **`@flare-engine/render`.** `SpriteBatch.draw` and `SpriteBatch.drawRaw` take an optional trailing `color`: a packed-ARGB multiplier (`0xAARRGGBB`) applied to every texel of that sprite, so `0xFFFFFFFF` changes nothing. A sprite drawn with a `color` has its `alpha` multiplied into the colour's alpha byte, and `alpha` then no longer splits batch runs: consecutive coloured sprites that share image, effect, stretch, blend and flip are one run whatever their colours and alphas. A coloured sprite and an uncoloured one never share a run. `SpriteBatch.flush`'s callback receives a third argument for a coloured run, `colors: Uint32Array` (`colors[i]` belongs to `commands[i]`; the buffer is reused and may be longer than `commands`), and `FrameRenderer.drawAtlas(image, commands, colors?)` accepts it, so `batch.flush(renderer.drawAtlas)` needs no change. The renderer draws a coloured run with Skia's Modulate blend, passed explicitly because the two backends default differently. `DrawSurfaceLike.drawAtlas`'s `blendMode` and `colors` parameters, previously typed `undefined`, are now `number` and `Float32Array[]`. `SpriteDrawCommand` is unchanged.

  Sprites drawn without a `color` are batched and drawn exactly as before, with the same surface call.

  Limits: on the stretch, flip and zone-background paths, which are not atlas draws, only the colour's alpha applies and its RGB is ignored.

  **`@flare-engine/render-web`.** `createWebSkiaModule`'s `drawAtlas` forwards a coloured run's colours to CanvasKit as a reused `Uint32Array` with `BlendMode.Modulate`. An uncoloured run still passes `null` for both.

  **`@flare-engine/particles`.** `drawParticles` takes a new option, `color` (default `false`). With `{ color: true }` it passes each particle's interpolated colour to `drawRaw` as that trailing `color` argument, with alpha still the separate `alpha` argument, so with a `SpriteBatch` the particles of one call form a single run per image instead of one run per distinct alpha, and an emitter's `startColor` / `endColor` tint the particles. Without the option, `drawParticles` makes exactly the call it made before. `ParticleBatchLike.drawRaw` declares the extra optional trailing parameters (`blend?`, `flipX?`, `flipY?`, `color?`).

  Nothing changes for existing code: coloured runs, the `colors` flush argument and the filled `blendMode` / `colors` surface parameters appear only when a caller passes a `color` to `SpriteBatch` or `color: true` to `drawParticles`. A custom `flush` callback or `DrawSurfaceLike` that opts in must read each sprite's opacity from `colors` for those runs. The `drawParticles` default is planned to flip to `true` in 0.5.0, behind an ADR.

  - @flare-engine/core@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- Updated dependencies [e30c4fa]
- Updated dependencies [78d7f8e]
- Updated dependencies [d61c2a8]
- Updated dependencies [c4fdd87]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/core@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/core@0.4.11
- @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/core@0.4.10
- @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/core@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/core@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/core@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/core@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/core@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/core@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/core@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/core@0.4.2
- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/core@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- 2740004: OSS-M8 (first half): emitter shapes.

  `EmitterConfig.shape` places newly emitted particles with a tagged union — `point` (default), `circle`, `ring`, `rect`, `cone`. Shapes sample **position** only, so `direction` and `spread` continue to govern velocity and the two compose; a shape with an outward normal can hand velocity over with `radial: true`, which is the difference between a ring of drifting particles and an explosion.

  `sampleEmitterShape(shape, rand, out, direction?)` is exported for placing non-particles. It writes into a caller-owned `ShapeSample` and allocates nothing, so it is safe per-particle in a steady-state loop.

  Fully backward compatible: `point` draws no random values and shape sampling precedes the velocity draws, so an emitter without a `shape` produces the identical sequence to one from before this change — asserted by test, not assumed.

- ddd8116: OSS-M8b: `drawParticles(pool, batch, image, frame, options?)` — queue every live particle into a caller-owned sprite batch.

  The batch and frame are typed structurally, so `@flare-engine/particles` still depends on nothing but `core` and `math` and remains usable with no renderer; a real `SpriteBatch` satisfies `ParticleBatchLike`, asserted by a runtime test rather than assumed. The loop allocates nothing per particle and skips particles whose interpolated size or alpha has reached zero.

  Alpha and rotation are applied per particle. Colour is not: a batch retains the effect reference until flush, so a reusable effect object would give every particle the last one's colour, and a per-particle object is the allocation this package exists to avoid.

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0
  - @flare-engine/core@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/core@0.3.1
- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 65358b8: core + particles: loop alpha, pool caps, seeds.

  `GameLoop`: add `get alpha(): number` — post-step accumulator residual fraction `[0, 1)` for physics interpolation; returns exact `0` when no `fixedDt` was configured.

  `Pool<T>`: add optional `capacity` via `PoolOptions` ctor argument; add `tryAcquire(): T | null` which returns `null` at cap (zero allocation) — `acquire()` semantics unchanged (uncapped). Add `live` getter (currently-out-of-pool count). Dev-mode double-release guard (throws when `__DEV__` is true; zero cost in production).

  `ParticleEmitter`: **BREAKING** — second constructor argument changes from `maxParticles?: number` to `opts?: EmitterOptions` (`{ maxParticles?, seed? }`). `maxParticles` is now the enforced pool cap (wired into both `update()` and `burst()` via `tryAcquire`; stops spawning at cap, zero allocation past cap). Add `reseed(seed: number)` to restart the deterministic LCG sequence. Default seed remains `1`.

  `ParticlePool`: add `tryAcquire(): Particle | null`; pool capacity is now enforced via `core.Pool`.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

- a3c2376: perf-3: add observability counters for allocation and transform diagnostics.

  `Pool<T>`: add `get created(): number` — cumulative factory calls from `acquire()`/`tryAcquire()` only; `prewarm()` excluded. Delta across a frame asserts zero steady-state allocation.

  `ParticlePool`: add `get created(): number` forwarding the internal `Pool`'s counter (prewarm excluded).

  `SpriteBatch`: add `get allocCount(): number` — cumulative `SpriteDrawCommand` allocations on pool-miss; 0 in steady state after warm-up.

  `Renderer.stats.drawCalls`: document as SpriteBatch flush-run count, NOT raw canvas call count; one flush run fans into 9 `drawAtlas` calls (outline), n `drawImageRect` calls (stretch), or n `drawRect` calls (zone-bg); equal to `stats.batchCount` when `SpriteBatch.flush` is the only writer (`recordDrawCall()`/`recordBatch()` are public and can diverge them).

  `resetXformCounters()` / `getXformCounters()`: `__DEV__`-gated rotated/unrotated branch counters for the `fillXforms` path in `createFrameRenderer`; counts stay 0 when `__DEV__` is falsy; reset is unconditional. They count transform writes, not sprites — an outlined run passes through `fillXforms` 9 times — and are process-global across all `createFrameRenderer` instances.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [076651e]
- Updated dependencies [65358b8]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
  - @flare-engine/math@0.3.0
  - @flare-engine/core@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/core@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
