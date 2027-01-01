# @flare-engine/postfx

## 0.5.4

## 0.5.3

## 0.5.2

### Patch Changes

- 260daea: A shader that fails to compile is no longer compiled again on every frame. `createPostFxRuntime` cached only the shaders that compiled, so `buildPass` asked `RuntimeEffect.Make` for a failing effect kind on each call for as long as the effect stayed enabled. `compile` now remembers the kinds that failed and returns `null` for them without calling `Make`. `reset()` clears that record with the compiled shaders, so the next `compile` or `buildPass` after it tries again. The warning is still printed once per kind, and the pass is still skipped.

  <!-- symbols-ok: RuntimeEffect.Make -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- 5b58d0d: The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

  - A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
  - A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

  Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

  - A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
  - A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

  <!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->

## 0.5.1

## 0.5.0

### Patch Changes

- bde62b5: **Fixed:** `EffectChain.globalIntensity` now scales a `composite` effect's `crtScanlineIntensity`,
  as it already scales the standalone `crt` effect's `scanlineIntensity`. Before, the composite pass
  scaled its vignette, bloom, flash, chromatic-aberration and weather strengths but packed the
  scanline strength unscaled. **A composite chain with `crtEnabled: true` changes:** its scanlines
  now dim with `globalIntensity` and disappear at `0` (the value `setMotionScale(0)` sets), where
  they used to stay at full strength. `crtCurvature` and `crtEnabled` are not scaled, so the screen
  curvature stays. At `globalIntensity` `1`, the default, nothing changes.

  The `globalIntensity` doc comment now lists every field it scales: it had left out `god-rays`,
  `color-grading-lut`, the four `weather-*` intensities and the `composite` strengths.

## 0.4.19

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

### Patch Changes

- 5fd35c2: `runtime.buildPass` (and `PostFxController.buildPass`, which delegates to it) no longer allocates on a frame where the chain's enabled set is unchanged. Each runtime now returns the same array on every call and rewrites its pass objects and their packed `uniforms` buffers in place, walking the chain by index instead of through the `chain.enabled()` generator. It allocates only when a pass slot is added, when a slot needs a `uniforms` buffer of a different length, or when a `color-grading-lut` effect is given a different image (its `children` array is replaced, never written into). An absent optional `color` on a vignette or weather-rain effect no longer allocates a default array.

  Behaviour change to be aware of: the array, the pass objects and the `uniforms` buffers returned by one `buildPass` call are overwritten by the next call on the same runtime, including a call with a different chain. Code that keeps a result to compare against a later one must copy it first. `runtime.packUniforms` still returns a new `Float32Array` per call.

## 0.4.12

### Patch Changes

- d9a3bb5: `COMPOSITE_SKSL`'s weather branches (rain, sun-shaft, dark-vignette, clouds) are now built from the same source fragments as the standalone `WEATHER_RAIN_SKSL`, `WEATHER_SUN_SHAFT_SKSL`, `WEATHER_DARK_VIGNETTE_SKSL` and `WEATHER_CLOUDS_SKSL` shaders, so an edit to one effect reaches both. Before, the composite carried hand-kept copies.

  The standalone `WEATHER_*_SKSL` strings are byte-identical to 0.4.11, as is every other standalone `*_SKSL` export; a test now pins them.

  The text of `COMPOSITE_SKSL` changed; its uniforms, their order and its behaviour did not. The differences are three shader-local variable names in the sun-shaft and dark-vignette branches, now spelled as in the standalones; the rain branch declaring its aspect ratio before its rotation angle; and comments. It is meant to render identically. No test compiles SkSL, so that is still to be checked visually.

- 98e0d23: `createPostFxController().triggerTimed` called again while the effect was still timed overwrote the pre-trigger snapshot with the mid-trigger uniforms, so expiry restored those instead. A re-trigger now only restarts the countdown; expiry restores the uniforms the effect had before the first trigger.

  `controller.update(dt)` no longer allocates while a flash fades or a timed effect is pending. Once a flash has fired, the flash effect's `uniforms` is one controller-owned object rewritten in place each frame, instead of a new object per frame; the uniforms object the effect was created with is never written to. `EffectChain.get`, and `setEnabled` / `setUniforms` through it, no longer allocate a closure per call.

  `runtime.buildPass` still allocates on every frame (#303), so the postfx frame as a whole is not zero-alloc yet.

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

- 2afc6d9: PF-5: settle the render-web, postfx and render surface before the freeze. Per ADR-0004.

  `createWebSurface` now returns a `WebSurface` handle — `{ canvas, ckCanvas, flush(), dispose() }` — instead of a bare `CanvasLike`. The previous return hid the CanvasKit surface, so nothing drawn through it could be presented or freed; the README presentation example now goes through the function instead of around it.

  `PostFxSurface.composite(globalIntensity?)` takes its argument optionally and writes it into the chain only when given. Every frame it used to overwrite `chain.globalIntensity`, undoing a reduced-motion scale set through `PostFxController.setMotionScale` or the a11y bridge; the README recipe that taught `composite(1)` now calls `composite()`.

  `COMPOSITE_SKSL`'s clouds branch honours `weatherDirection` with the same rotated scroll as `WEATHER_CLOUDS_SKSL`; it had stayed on the X-only scroll when the standalone shader gained a direction. Rendering changes for anyone on the composite clouds path with a non-zero direction.

  `PostFxController.triggerTimed` is required on the interface (it was always implemented). `render` no longer exports `ColorLike`, an alias nothing referenced.

## 0.3.1

### Patch Changes

- 1645606: Widen `makeShaderWithChildren` uniforms parameter to `Float32Array | number[]` in both `SkiaRuntimeEffectLike` (postfx) and `FrameRendererCompiledPass.shader` (render), making `PostFxRuntime` structurally assignable to `FrameRendererPostFxRuntime` without a type bridge.

## 0.3.0

### Minor Changes

- cfa69ce: postfx: correctness slivers + public-surface scrub. `SkiaRuntimeEffectLike.makeShaderWithChildren` now types its uniforms parameter as `Float32Array` (was `ArrayLike<number>`), closing the type hole that let a caller pass a plain `number[]` that some CanvasKit builds silently truncate past index 4 — full-length uniform arrays (god-rays' 12 floats, etc.) now reach the shader by construction. Weather clouds gain a real `direction`: `WEATHER_CLOUDS_SKSL` takes a `direction` uniform and scrolls the cloud field along the rotated axis (`direction=0` reproduces the previous pure-horizontal scroll), and `direction` is packed into the effect's uniform buffer. The dead `speed` field is removed from `WeatherRainUniforms` and `WeatherCloudsUniforms` (and both factories) — it was declared but never reached any shader; per-frame phase advance stays a caller responsibility (`scrollOffset*`). `createPostFxRuntime` gains an optional second argument `{ verbose?: boolean }`; the first-compile diagnostic `console.info` is now gated behind `verbose` (compile-failure `console.warn` is unchanged), so a released build is silent by default. Shipped doc comments in `controller.ts` are rewritten project-neutral (no game/session/phase vocabulary in the public `.d.ts`).
- 5aecfb6: postfx: align `createColorGradingLut` to the `create*(id, uniforms)` parameter order shared by the 11 sibling effect factories (was `(uniforms, id?)`). Because `uniforms.lut` is required the `uniforms` argument cannot carry a default, so `id` leads and is now required — callers pass an explicit id (e.g. `createColorGradingLut('color-grading-lut', { lut })`). Behavior-preserving; the returned `Effect` is unchanged.
- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

## 0.2.1

### Patch Changes

- Mark the `@shopify/react-native-skia` peer dependency optional — the runtime is backend-neutral (via `SkiaPostFxModuleLike`) and never imports Skia, so web-only consumers of `@flare-engine/render-web` are no longer forced to install a native React Native peer. Also widen `SkiaRuntimeEffectLike.makeShaderWithChildren` uniforms to `ArrayLike<number>` so callers can pass a `Float32Array` without conversion.

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
