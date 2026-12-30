# Flare Engine — Architecture Reference

> Last updated: 2026-09-08

---

## Overview

Flare is a modular, TypeScript-first 2D engine for React Native + Web — animation, gamification, interactive UI, and games — built on `@shopify/react-native-skia` (native) and CanvasKit WASM (web). The architecture is organized into layered packages; the dependency rule is stated once in [AGENTS.md](../../AGENTS.md) and enforced by `scripts/check-deps-tiers.mjs`.

The engine grew in phases — a foundational core (Layers 0–4), then the OSS-launch horizontals (Layers 2.5 and 3.5, tooling, Tier-2 stubs), then extraction work that lifted proven, genre-agnostic game logic back into the engine (`iap-revenuecat`, `ui-shop`, `haptics`, `devtools`, `render-web`, `simulation`, `progression`, `shapes`, `dynamics`). The repository now holds **43 scoped `@flare-engine/*` packages**, the `@flare-engine/create` scaffolder included.

---

## Layer Diagram

```mermaid
graph TD
    subgraph "Layer 0 — Foundation (zero deps)"
        MATH["@flare-engine/math"]
        EVENTS["@flare-engine/events"]
    end

    subgraph "Layer 1 — Core"
        CORE["@flare-engine/core<br/>GameLoop, Clock, Coroutines, Pool, Screen"]
        ECS["@flare-engine/ecs<br/>World, Query, Systems, FSM"]
    end

    subgraph "Layer 2 — Systems"
        RENDER["@flare-engine/render<br/>SpriteBatch, Camera2D, SpriteFont, Effects"]
        INPUT["@flare-engine/input<br/>Pointer, VirtualJoystick, Gestures"]
        PHYSICS["@flare-engine/physics<br/>AABB, SpatialIndex, raycast"]
        DYNAMICS["@flare-engine/dynamics<br/>OBB rigid bodies, contact solver"]
        AUDIO["@flare-engine/audio<br/>SFXPool, Music, Channels"]
        ASSETS["@flare-engine/assets<br/>Loader, SpriteSheet, TilemapData"]
        SHAPES["@flare-engine/shapes<br/>ShapeSpec primitives, drawShape"]
        SIMULATION["@flare-engine/simulation<br/>NBody, Verlet/Leapfrog, RipplePool"]
        PROGRESSION["@flare-engine/progression<br/>UpgradeTrack, DropTable, UnlockDag"]
    end

    subgraph "Layer 2.5 — Persistence & reliability"
        STORAGE["@flare-engine/storage<br/>KV persistence adapters"]
        ERRORS["@flare-engine/errors<br/>Error boundary, crash payloads"]
        TESTING["@flare-engine/testing<br/>Fake clock, test world, mocks"]
        LOCALIZATION["@flare-engine/localization<br/>String tables, ICU plurals"]
        DEEPLINKS["@flare-engine/deep-links<br/>URL router, history"]
        SHARE["@flare-engine/share<br/>Screenshot + share sheet"]
        A11Y["@flare-engine/a11y<br/>Reduced-motion, contrast tokens"]
        HAPTICS["@flare-engine/haptics<br/>HapticsProvider interface"]
    end

    subgraph "Layer 3 — Features"
        SCENE["@flare-engine/scene<br/>Lifecycle, Transitions, Stack"]
        ANIM["@flare-engine/animation<br/>SpriteAnimator, Tween, Spring"]
        PARTICLES["@flare-engine/particles<br/>Emitters, Pool, GPU-batched"]
        TILEMAP["@flare-engine/tilemap<br/>Tiled/LDtk, Culling, Collision"]
        DEBUG["@flare-engine/debug<br/>Overlay, Stats, Time controls"]
        PATHFINDING["@flare-engine/pathfinding<br/>A*, JPS, navmesh"]
        DIALOGUE["@flare-engine/dialogue<br/>Branching dialogue graph"]
        DEVTOOLS["@flare-engine/devtools<br/>Entity inspector, time scrub"]
    end

    subgraph "Layer 3.5 — UI, Post-processing & Tier-2"
        UI["@flare-engine/ui<br/>Themed UI kit"]
        UISHOP["@flare-engine/ui-shop<br/>Shop UI on iap+ui"]
        POSTFX["@flare-engine/postfx<br/>RuntimeEffect stack, EffectChain"]
        LEADERBOARDS["@flare-engine/leaderboards<br/>Interface + NoopProvider"]
        ACHIEVEMENTS["@flare-engine/achievements<br/>Interface + NoopProvider"]
        IAP["@flare-engine/iap<br/>ProductCatalog, EntitlementStore"]
        ANALYTICS["@flare-engine/analytics<br/>Interface + NoopProvider"]
        IAPREVENUECAT["@flare-engine/iap-revenuecat<br/>Concrete RevenueCat adapter"]
    end

    subgraph "Layer 4 — Integration"
        REACT["@flare-engine/react<br/>Hooks, Components, Skia bindings"]
        RENDERWEB["@flare-engine/render-web<br/>CanvasKit backend + postfx bridge"]
        ENGINE["@flare-engine/engine<br/>createGame(), umbrella"]
        CLI["@flare-engine/cli<br/>pack-atlas, tiled-to-flare, new"]
        CREATE["@flare-engine/create<br/>npm create @flare-engine"]
    end

    MATH --> CORE
    EVENTS --> CORE
    MATH --> ECS
    EVENTS --> ECS

    CORE --> RENDER
    CORE --> INPUT
    MATH --> PHYSICS
    MATH --> DYNAMICS
    CORE --> AUDIO
    CORE --> ASSETS
    MATH --> PROGRESSION

    ECS --> SCENE
    RENDER --> SCENE
    MATH --> PARTICLES
    RENDER --> TILEMAP
    CORE --> DEBUG
    RENDER --> DEBUG
    CORE --> DEVTOOLS
    ECS --> DEVTOOLS

    IAP --> UISHOP
    UI --> UISHOP
    IAP --> IAPREVENUECAT

    RENDER --> REACT
    SCENE --> REACT
    ECS --> REACT

    RENDER --> RENDERWEB
    POSTFX --> RENDERWEB

    TILEMAP --> CLI

    REACT --> ENGINE
```

Note: the diagram groups packages by their `LAYER_MAP` tier (`scripts/check-deps-tiers.mjs`) but does not draw every dependency edge — only the edges already verified above. Layer 2.5 and the Layer-3.5 Tier-2/adapter packages have no inbound edges shown here for the same reason the pre-2.5 diagram never enumerated every edge.

---

## Module Summary

### Layer 0 — Foundation

| Package                | Purpose                                                                  | Size target | Deps |
| ---------------------- | ------------------------------------------------------------------------ | ----------- | ---- |
| `@flare-engine/math`   | Vec2, Rect, Circle, Transform2D, Mat3, Penner easings, random, intersections | < 5KB       | 0    |
| `@flare-engine/events` | EventEmitter\<EventMap\>, Signal\<T\>                                    | < 1KB       | 0    |

### Layer 1 — Core Runtime

| Package              | Purpose                                                                                        | Size target | Deps         |
| -------------------- | ---------------------------------------------------------------------------------------------- | ----------- | ------------ |
| `@flare-engine/core` | GameLoop (fixed+variable timestep), Clock, AppLifecycle, CoroutineManager, Pool, ScreenManager | < 3KB       | math, events |
| `@flare-engine/ecs`  | World, Query (bitmask-matched), defineComponent, defineSystem, Prefab, FSM                   | < 8KB       | math, events |

### Layer 2 — System Modules

| Package                 | Purpose                                                                                 | Size target  | Peer deps              |
| ----------------------- | --------------------------------------------------------------------------------------- | ------------ | ---------------------- |
| `@flare-engine/render`  | SpriteBatch (Skia atlas), Camera2D, sortByDrawOrder, SpriteEffect, BitmapFont text       | < 10KB       | — (deps: assets, ecs, math) |
| `@flare-engine/input`   | InputManager (polling+events), Pointer, Touch, VirtualJoystick, VirtualButton, Gestures | < 6KB        | —                      |
| `@flare-engine/physics` | AABB CollisionWorld, SpatialIndex (uniform grid), raycast                                | < 4KB        | —                      |
| `@flare-engine/dynamics` | OBB rigid bodies, SAT + face-clip contact manifolds, sequential-impulse solver          | < 8KB        | math                   |
| `@flare-engine/audio`   | AudioManager, SFXPool, Music, Channels, lifecycle integration                           | < 4KB        | react-native-audio-api |
| `@flare-engine/assets`  | AssetManager, SpriteSheet parser (TexturePacker, Aseprite), loaders, progress           | < 6KB        | —                      |
| `@flare-engine/shapes`  | 12 shape primitives (circle/rect/ngon/star/arc/annulus/trapezoid/…) + `ship` composite + SVG `path` escape hatch; `drawShape` Skia dispatcher, glow rings, ARGB helpers | < 4KB | react-native-skia (type-only) |
| `@flare-engine/simulation` | N-body gravity (Plummer softening), velocity-Verlet / leapfrog integrators, wave-packet ripple pool | < 5KB | 0 |
| `@flare-engine/progression` | Meta-progression primitives: geometric upgrade tracks, pity-aware weighted drop tables, prerequisite unlock DAG, tier resolution, collectible registry | < 5KB | math |

### Layer 3 — Feature Modules

| Package                   | Purpose                                                                                  | Size target |
| ------------------------- | ---------------------------------------------------------------------------------------- | ----------- |
| `@flare-engine/scene`     | Scene lifecycle, SceneManager (stack, transitions: fade/slide)                           | < 4KB       |
| `@flare-engine/animation` | SpriteAnimator (tick-based), Tween (Penner easings) + TweenManager, Spring, step sequences   | < 5KB       |
| `@flare-engine/particles` | Emitters, object-pooled, immediate-mode Skia rendering                                   | < 4KB       |
| `@flare-engine/tilemap`   | Tiled .tmj parser, LDtk parser, viewport culling, collision extraction                   | < 8KB       |
| `@flare-engine/debug`     | FPS/entity/draw-call overlay, collision bounds, time controls. Tree-shaken via `__DEV__` | < 3KB       |

### Layer 4 — Integration

| Package                    | Purpose                                                                          | Size target |
| -------------------------- | -------------------------------------------------------------------------------- | ----------- |
| `@flare-engine/react`      | `<GameView>`, `useGame()`, `useEntity()`, `<VirtualJoystick>`, `<VirtualButton>` | < 10KB      |
| `@flare-engine/render-web` | Web analog of `react`; composes `render` + `postfx` via CanvasKit (`loadCanvasKit`, `createWebSurface`, `createWebSkiaModule`, `createPostFxSurface`) | < 12KB |
| `@flare-engine/ui-fx`      | Animated RN/RNW/DOM component wrappers (Beta; see [ui-fx-2026-11.md](../plans/ui-fx-2026-11.md)) | —           |
| `@flare-engine/engine`     | `createGame()` convenience, curated re-exports (see api-specs § engine)          | < 2KB       |

---

## Game Loop Order (per frame)

`GameLoop.step(rawDt)` (`packages/core/src/game-loop.ts`), once per animation frame:

```
1. clock.update(min(rawDt, maxDt)) — maxDt defaults to 0.25 s; dt = capped × clock.timescale
2. onFixedUpdate(fixedDt)          — 0-N times: the accumulator gains dt and emits while it holds
                                     a whole fixedDt (default 1/60 s)
3. onUpdate(dt)                    — variable step: ECS systems, game logic
4. onLateUpdate(dt)                — after logic: camera follow
5. onPreRender()                   — draw here; read loop.alpha to interpolate
6. onPostRender()
```

The loop polls no input, steps no physics and draws nothing itself: each of those runs only where
something subscribes. Physics runs at the fixed rate when the caller subscribes it to
`onFixedUpdate`. `GameView` (`@flare-engine/react`) subscribes `onLateUpdate` to update the camera
and input, and `onPreRender` to draw the frame. Nothing interpolates on its own: the loop exposes
`alpha`, the fraction of a fixed step left in the accumulator (0 when no `fixedDt` was configured),
for the caller to blend the previous and current physics state with in `onPreRender`.

Input edge flags (`justPressed`, `justReleased`, `wasPressed`, `wasReleased` and the gamepad edges)
are per rendered frame: `input.update()` clears them once, in `onLateUpdate`. Read them in
`onUpdate`. `onFixedUpdate` runs 0-N times before that, so a reader there misses an edge on a frame
with no fixed step and sees it twice on a frame with two. Fixed-step logic that needs an edge stores
it in `onUpdate` and consumes it in the next fixed step; held state such as `isDown` is safe in
both. The pattern is in
[`packages/input/README.md`](../../packages/input/README.md#edges-and-the-fixed-step).

---

## Rendering Pipeline (per frame)

```
1. Camera.update()          — compute view matrix
2. Cull entities outside camera.getBounds()
3. Sort by z-index
4. Group by texture atlas (for batching)
5. Per group: SpriteBatch → single Skia <Atlas> draw call
6. Debug overlays (if __DEV__)
```

**Runtime model.** The simulation runs on the JS thread, driven by
`requestAnimationFrame` with a fixed-step accumulator, an interpolation `alpha`
and a `maxDt` clamp (default 0.25 s) — `packages/core/src/game-loop.ts`. Every
frame ends by recording an `SkPicture` (`bridge.endFrame()`), and the two targets
then diverge — `packages/react/src/game-view.tsx`:

- **Web** captures on the JS thread, because the web has one thread and the
  capture is same-context by construction. `createSceneCapture(...).capture(pic, …)`
  writes the resulting `SkImage` straight into a shared value.
- **Native** hops the capture to the UI thread: `scheduleOnUI(captureSceneOnUI, …)`
  from `react-native-worklets`. `captureSceneOnUI` is a `'worklet'` that caches an
  offscreen `SkSurface` keyed on pixel size, draws the picture into it, flushes and
  snapshots. This is **ADR-0002** (`docs/design/adr-0002-worklets-migration-and-new-arch-floor.md`),
  which also sets the New Architecture floor and replaced Reanimated's deprecated,
  curried `runOnUI` — `runOnUI(fn)` allocated a wrapper closure every frame inside
  `onPreRender`, the one place this repo forbids allocation.

The scene image lands in a Reanimated `SharedValue<SkImage>` that a Skia `<Image>`
reads directly, so **the per-frame path does not go through React state.** React
state is only touched when the post-FX pass list or the viewport size actually
changes, both guarded against redundant sets.

> **The engine does not use `useRSXformBuffer`, and never has.** Earlier revisions
> of this document said the retained path computed "transforms via `useRSXformBuffer`
> worklet on UI thread". No package on this render path makes that call, and
> transforms are computed on the JS thread in `ctx.batch.flush(bridge.drawAtlas, …)`.
> `useRSXformBuffer` is a real *Skia* API — see `ecosystem.md`. The one package that
> calls it is `@flare-engine/ui-fx`, for the sprite pool of its own native overlay,
> which is not this render path.
>
> Corrected 2026-09-08 at HEAD `7f32ad4`. **Worklets themselves are no longer absent:**
> the native capture above is a genuine UI-thread worklet, landed in Arc XR. If this
> paragraph and the code ever disagree again, read `game-loop.ts` and `game-view.tsx`
> — they are the answer, this document is not.

Two draw modes:

- **Retained (Atlas)** — fixed entity sprites, batched into a single `drawAtlas` call
- **Immediate (Picture)** — particles, debug, procedural graphics via `PictureRecorder`

---

## Key Design Decisions

| Decision                                                  | Rationale                                        |
| --------------------------------------------------------- | ------------------------------------------------ |
| Vec2 as `{x, y}` objects, not class instances             | Avoids GC pressure in hot loops                  |
| `vec2(x, y)` factory + `Vec2.add(a, b, out?)` static form | Zero-alloc output param for hot paths            |
| Custom ECS: numeric entities, Map-backed components, bitmask-matched queries | Good DX for <2K entities; SoA typed-array storage is deferred until a benchmark calls for it |
| Scene-scoped ECS Worlds                                   | Clean memory on scene switch, no entity leaks    |
| Coroutines via generators                                 | Eliminates callback hell for game sequences      |
| `__DEV__` guards for debug code                           | Tree-shaken in production                        |
| Peer deps for Skia, Reanimated, audio-api                 | User controls versions; engine stays thin        |
| Simulation on the JS thread; one UI-thread worklet        | See [ADR-0001](adr-0001-renderer-and-threading.md) |

**Architecture Decision Records** live in `docs/design/adr-NNNN-*.md`:

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](adr-0001-renderer-and-threading.md) | Renderer and threading model — JS-thread simulation on `requestAnimationFrame`, a single Reanimated worklet for the scene-texture handoff, no Reanimated animation API | Accepted 2026-09-01 |

---

## Gap Features (integrated into modules)

| Feature                                | Module        | Priority    | LOC estimate |
| -------------------------------------- | ------------- | ----------- | ------------ |
| Screen scaling (FIT/FILL/STRETCH)      | core          | Must-have   | ~200         |
| Coroutines (generator-based)           | core          | Must-have   | ~150         |
| Object pooling                         | core          | Must-have   | ~80          |
| Spatial partitioning (SpatialIndex)    | physics       | Must-have   | ~100         |
| Debug overlay                          | debug (new)   | Should-have | ~300         |
| SpriteEffects (tint, flash, grayscale) | render        | Should-have | ~150         |
| SpriteFont (BMFont)                    | render        | Should-have | ~300         |
| Accessibility hooks                    | core + render | Should-have | ~50          |
| Lightweight FSM                        | ecs           | Should-have | ~100         |

---

## Phase 11 — OSS-launch additions

Phase 11 extends the core 16 packages with the horizontal concerns a full-stack, launchable engine needs. Detailed API contracts in [api-specs.md](api-specs.md); current work in [../plans/roadmap.md](../plans/roadmap.md).

### Layer 2.5 — Persistence & reliability

| Package                      | Purpose                                                                     |
| ---------------------------- | --------------------------------------------------------------------------- |
| `@flare-engine/storage`      | Typed KV persistence: MMKV (native) / IndexedDB (web) / in-memory adapters  |
| `@flare-engine/errors`       | React error boundary + structured crash payloads + pluggable transport      |
| `@flare-engine/testing`      | Deterministic fake clock, test world, mock input, scene snapshot assertions |
| `@flare-engine/localization` | String tables, ICU plurals, locale resolution                               |
| `@flare-engine/deep-links`   | URL → scene router + history API + `Linking` integration                    |
| `@flare-engine/share`        | `captureScreenshotAsync()` + Web Share API + `expo-sharing` fallback        |
| `@flare-engine/a11y`         | Reduced-motion + contrast tokens (full screen-reader coverage post-launch)  |

### Layer 3 — Genre packages

| Package                     | Purpose                                      |
| --------------------------- | -------------------------------------------- |
| `@flare-engine/pathfinding` | A\* grid pathfinding + JPS + navmesh         |
| `@flare-engine/dialogue`    | Branching dialogue graph + runtime evaluator |

### Layer 3.5 — UI, post-processing & Tier-2

| Package                        | Purpose                                                                               |
| ------------------------------- | ------------------------------------------------------------------------------------- |
| `@flare-engine/ui`             | Themed UI kit (Panel / Button / Label / List / Modal / HUDBar) + focus nav + layout   |
| `@flare-engine/ui-shop`        | Reusable shop UI on `ui` + `iap`: `ShopScreen`, `PaywallModal`, `RestorePurchasesButton` |
| `@flare-engine/postfx`         | Skia RuntimeEffect stack: CRT, bloom, chromatic aberration, vignette, grayscale-flash |
| `@flare-engine/leaderboards`   | Typed interface + `NoopProvider`. Concrete platform adapter (Game Center, Play Games) deferred post-launch. |
| `@flare-engine/achievements`   | Typed interface + `NoopProvider`. Concrete platform adapter deferred post-launch.     |
| `@flare-engine/iap`            | `ProductCatalog` + `EntitlementStore` + content gates, typed interface + `NoopProvider`. |
| `@flare-engine/analytics`      | Typed interface + `NoopProvider`. Concrete platform adapter (PostHog, …) deferred post-launch. |
| `@flare-engine/iap-revenuecat` | Concrete `iap` adapter — RevenueCat, lazy-imported, no-throw `purchase`/`restore` contract. |

### Layer 2.5 — Device feedback

| Package                  | Purpose                                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------ |
| `@flare-engine/haptics`  | Typed `HapticsProvider` interface + `NoopHapticsProvider` + React context (`HapticsContext` / `useHaptics`). React peer dep; no bundled native binding. |

### Tooling

`LAYER_MAP` tier per package: `cli` and `create` are 4, `devtools` is 3. The scaffolder was the unscoped, never-published `create-flare-app` until [ADR-0007](adr-0007-scaffolder-is-flare-engine-create.md); it now publishes with the rest of the scope.

| Package                  | Tier | Purpose                                                                                       |
| ------------------------ | ---- | ----------------------------------------------------------------------------------------------- |
| `@flare-engine/cli`      | 4    | `flare pack-atlas`, `flare tiled-to-flare`, `flare new` (sharp + maxrects-packer + commander) |
| `@flare-engine/devtools` | 3    | Entity inspector + time scrub + pause/step (partial slice; full panel post-launch)            |
| `@flare-engine/create`   | 4    | `npm create @flare-engine` — blank / topdown / shmup templates                                |

---

## Post-launch roadmap

Capabilities that appear in older design sketches but are **not shipping** in the launch surface. They are recorded here so the module docs above can stay honest about what exists today.

| Capability | Home package | Status |
| ---------- | ------------ | ------ |
| planck.js rigid-body physics (`PhysicsWorld`, `RigidBody`, `applyForce` / `applyImpulse`) | — | Not planned. Rigid bodies ship in `dynamics`; see the decision in [dependencies.md](dependencies.md#physics-options-evaluated). |
| ~~Spatial-hash broadphase~~ — **shipped** | `physics` | **Landed 2026-09-03 as CW7-8 (`b617e49`), so this is no longer future work.** `SpatialIndex` is a uniform spatial hash keyed on a packed cell id, and the exported surface was deliberately kept byte-identical, which is why nothing in this table changed at the time. Measured 4.82 ms → 0.18 ms at 1000 sparse bodies. An **rbush**-style tree for very large or heavily-clustered scenes remains unbuilt and unmeasured; treat that, not the grid, as the open item. |
| Flow-field pathfinding | `pathfinding` | A\* + Jump-Point Search + a convex-polygon navmesh ship today; flow fields are not implemented. |

**Positioning notes**

- **Networking is deliberately out of scope.** Flare is a client-side 2D engine; multiplayer transport, netcode, and rollback are non-goals — consumers bring their own networking layer.
- **The API convention is factories returning plain objects.** New public API is factory-shaped (`createX(…)` + free functions over plain-object state, with zero-alloc `out`-param forms on hot paths). The Layer-3-era classes (`ParticleEmitter`, `ErrorBoundary`, and a few others) are grandfathered, not a pattern to extend — the class-vs-factory question is settled in favor of factories, decided before the public API freezes.

---

## Tooling

| Aspect        | Choice                                | Alternative considered  | Why chosen                                                   |
| ------------- | ------------------------------------- | ----------------------- | ------------------------------------------------------------ |
| Runtime + PM  | **Bun**                               | Node + pnpm             | Faster install/test, built-in test runner, TypeScript-native |
| Monorepo      | **Turborepo**                         | Nx, Bun workspaces only | Simple, fast, works with Bun; 43 packages need orchestration |
| Lint + Format | **Biome**                             | ESLint + Prettier       | Single Rust binary, ~100× faster, lint + format in one tool  |
| Commits       | **Conventional Commits** (commitlint) | No enforcement          | Clean changelogs, semantic-versioning automation             |
| Versioning    | **Changesets** (SemVer)               | semantic-release        | Manual control over coordinated multi-package releases       |
| Build         | **tsdown**                            | tsup, Bun bundler       | Rolldown-based; dual CJS+ESM + `.d.ts`. Replaced tsup in the C4 toolchain migration. |
| Testing       | **Bun test**                          | Vitest                  | Zero-config, fast, built into runtime. Enough for pure TS.   |
| CI            | **GitHub Actions**                    | —                       | Standard, free for OSS                                       |
| Git hooks     | **Husky** + lint-staged               | simple-git-hooks        | Ecosystem standard, reliable                                 |

### TypeScript configuration

Base (`tsconfig.base.json`) — `strict`, `target: ES2022`, `module: ESNext`, `moduleResolution: bundler`, `verbatimModuleSyntax`, `noUncheckedIndexedAccess`, `isolatedDeclarations`, declaration + sourcemaps on. Each package extends the base and sets its own `outDir: dist`, `rootDir: src`.

`isolatedDeclarations` makes every export of a package's `src` carry an explicit type, so a declaration can be emitted from one file alone. The configs that emit no declaration turn it off: the root `tsconfig.json` (tests, tsdown configs, scripts), `benchmarks/tsconfig.json` and `packages/create/tsconfig.templates.json`. Each `tsdown.config.ts` still sets `dts: { generator: 'tsc' }`: with the flag on, tsdown would otherwise emit through Oxc, which prints string literal types with other quotes, and the reports under `api/` hold the text as built.

### Commit rules

`<type>(<scope>): <description>` — max 72 chars, no emoji in subject. Types: `feat`, `fix`, `perf`, `refactor`, `test`, `docs`, `build`, `ci`, `chore`. Scope is the package name. Breaking: `feat(ecs)!: …` or `BREAKING CHANGE:` in body. Enforced by commitlint via Husky `commit-msg`.

### Turborepo pipeline

```jsonc
{
  "tasks": {
    "build": { "dependsOn": ["^build"], "outputs": ["dist/**"] },
    "test": { "dependsOn": ["build"] },
    "lint": {},
    "typecheck": { "dependsOn": ["^build"] }
  }
}
```

### Changesets

**Public** npm access (restricted until the 2026-10-26 flip), main branch, patch-bump consumers on internal dep change, **lockstep (`fixed`) versioning** across every `@flare-engine/*` package — never a single-package bump — and the built-in `@changesets/cli/changelog` format.
