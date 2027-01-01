# @flare-engine/haptics

## 0.5.4

## 0.5.3

## 0.5.2

### Patch Changes

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).

## 0.5.1

## 0.5.0

## 0.4.19

### Patch Changes

- dde3cbc: Importing only a React-free export from these five packages no longer pulls `react` into the bundle
  (#506). Each package was published as a single `dist/index.mjs` that imported `react` and created
  its context (`LeaderboardsContext`, `AchievementsContext`, `AnalyticsContext`, `HapticsContext`,
  `IAPContext`) with an unannotated top-level `createContext` call, so that call and the `react`
  import stayed in a consumer's bundle even when the context was unused.

  Two changes:

  - The `createContext` call is annotated `/* @__PURE__ */`. On its own this removed the call from the
    bundle but left the `react` import behind.
  - The packages are now built one output file per source module (`dist/context.mjs`,
    `dist/provider.mjs`, … next to `dist/index.mjs`, and the same for CJS and the type declarations),
    so the module that imports `react` can be dropped as a whole.

  Checked with Bun's bundler against each package's built `dist/index.mjs`, with `react` external: a
  bundle importing only `createMemoryLeaderboards`, `createMemoryAchievements`,
  `createMemoryAnalytics`, `createWebVibrationProvider` or `createEntitlementStore` now has no `react`
  import and no `createContext` call. Other bundlers were not tested. A test in each package keeps it
  that way.

  The entry points in each package's `exports` map are unchanged; the extra files under `dist/` are
  not exported subpaths. No exported symbol or signature changes.

  <!-- React's function, named for context; not a Flare export. -->
  <!-- symbols-ok: createContext -->

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

### Patch Changes

- 628d860: `createExpoHapticsProvider` takes a second, optional argument `ExpoHapticsOptions` (`{ platform?: string }`, a new exported type), and `ExpoHapticsModule` gains the optional member `performAndroidHapticsAsync`. With `{ platform: 'android' }` (the value of react-native's Platform.OS) and a module that has that function, cues play Android system haptic effects through it instead of expo's vibrator calls: `selection` plays `clock-tick`, `impact` plays `keyboard-tap` (`light`, `soft`), `virtual-key` (`medium`, omitted) or `long-press` (`heavy`, `rigid`), and `notification` plays `confirm` (`success`, omitted), `long-press` (`warning`) or `reject` (`error`). If the module rejects an effect, the cue falls back to the original expo call with the original argument and resolves, and that provider does not try the effect again. Without the option, with any other platform, or with a module that lacks the function, the provider makes the same calls as before.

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

## 0.3.1

## 0.3.0

### Minor Changes

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

- 7637296: haptics ships concrete providers via injection, replacing the interface-only stub and the phantom `@flare-engine/haptics-expo`@0.2.0 promise.

  - `createExpoHapticsProvider(expo)` over the structural `ExpoHapticsModule` shape (`{ impactAsync, notificationAsync, selectionAsync }`) — no `expo-haptics` dependency; cue kinds forward onto expo's string enums 1:1.
  - `createWebVibrationProvider(vibrate?)` over structural `navigator.vibrate` (`WebVibrate`); impact scales the buzz with intensity, each notification category has a distinct pulse pattern, selection is a short tick. Absent `vibrate` returns the inert `NoopHapticsProvider`.
  - `createNoopHapticsProvider(enabled?)` — a no-op provider with a REAL enabled gate, so a consumer's haptics toggle is unit-testable without a native backend. `NoopHapticsProvider` stays the immutable, inert context default.

## 0.2.1

## 0.2.0

### Minor Changes

- Initial release — typed haptics provider interface with a `NoopProvider` and a React context.
