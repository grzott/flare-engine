# @flare-engine/assets

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3
  - @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 260daea: `parseAseprite` now reads a frame tag whose direction is `pingpong_reverse`, the fourth direction Aseprite exports. Such a tag was played forward, like any direction the parser did not know: a tag over frames 0 to 2 gave `[0, 1, 2]`. It now gives `[2, 1, 0, 1]`, which is `pingpong` started from the last frame. `forward`, `reverse` and `pingpong` tags are read as before, and any other value still plays forward.

  <!-- symbols-ok: pingpong_reverse -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- 5b58d0d: The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

  - A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
  - A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

  Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

  - A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
  - A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

  <!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->

- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 0f940e0: **Fixed:** `decodeImage` returns `null` when `Skia.Data.fromBytes` or
  `Skia.Image.MakeImageFromEncoded` throws, as its documentation already said. Previously the throw
  escaped to the caller. A caller that caught it must check for `null` instead; the thrown value is
  not reported.
- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/events@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/events@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/events@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- 4ccd239: A CanvasKit `Image` is now assignable to `SkImageLike`, so it can be passed to `createTexture` and returned from a `decodeImage` callback with no cast.

  `SkImageLike.readPixels` was declared with no parameters. CanvasKit's `Image.readPixels` requires three (`srcX`, `srcY`, `imageInfo`), so TypeScript rejected a CanvasKit `Image` with TS2322 / TS2345. The member is now declared as `readPixels(srcX?: number, srcY?: number, imageInfo?: SkImageInfoLike)`, with the same return type. A react-native-skia `SkImage` was assignable before and still is, and objects written against the old declaration (`readPixels: () => null`) still are.

  `SkImageInfoLike` is a new exported type: `{ width: number; height: number; colorType: unknown; alphaType: unknown; colorSpace?: unknown }`.

  This is a type-only change. The arguments are not portable between backends: react-native-skia accepts a call with no arguments, while CanvasKit requires all three, with its own enum values and a `colorSpace`. For pixel read-back, call `readPixels` on the backend's own image type.

  Covered by a type-level check against the installed `canvaskit-wasm` and `@shopify/react-native-skia` typings.

  <!-- Third-party names: CanvasKit's Image.readPixels and react-native-skia's SkImage. -->
  <!-- symbols-ok: Image.readPixels, SkImage -->

  - @flare-engine/events@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/events@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/events@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/events@0.4.14
- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- 968f114: `ShapeSpec`s can now be baked once into an atlas and drawn as sprites, so N shape-built entities are one `SpriteBatch` run instead of several Skia draws each.

  **`@flare-engine/shapes`.** `bakeShapeAtlas(Skia, specs, scale, options?)` draws each distinct spec object once, through `drawShape` and with its own fill, stroke and glow colours, into one image, and returns a `ShapeAtlas`: the `image` and `sheet` a `SpriteBatch` draws, plus `cells`, one `ShapeAtlasCell` per spec. `scale` is the raster scale in atlas pixels per spec unit and must be passed, because the bake cannot see the device scale. Cells are sized from `shapeBoundsBoxInto` and separated by `padding` (default 2 px); `maxWidth` (default 2048) is where rows wrap.

  `drawBakedShape(batch, atlas, index, x, y, rot?, scale?, color?, alpha?)` queues one instance with the spec's origin at `(x, y)`, rotated about it and scaled uniformly. `color` is the per-sprite colour multiplier `SpriteBatch.draw` takes. It allocates nothing.

  `shapeAtlasNeedsRebake(atlas, scale)` is `true` once `scale` is below 0.75x or above 1.5x of the scale the atlas was baked at. `rebakeShapeAtlas(Skia, atlas, scale)` returns the atlas it was given while `scale` is inside that band, and otherwise bakes the same specs at the new scale; cell indices are unchanged by a re-bake, and so are each spec's origin and drawn size; a cell's `width`/`height` and fractional anchors can differ by the rounding margin of either bake, because each cell is rounded up to whole pixels.

  A cell is never rasterized larger than `SHAPE_ATLAS_MAX_CELL` (2048 px) on its longer side. A spec that would need more is baked at a lower scale of its own, reported as `cell.scale`, and still draws at the same size. It does not throw.

  Limits: a spec whose parameters animate should stay on `drawShape`, since the bake is a snapshot. A baked instance's stroke and glow widths scale with the instance. `drawBakedShape` rotates the whole cell rigidly, where `drawShape`'s `rot` leaves each part's `ox`/`oy` unrotated. Colours are baked in, so `color` multiplies them and cannot recolour one part.

  The bake takes a `ShapeAtlasSkia`, a narrow interface that react-native-skia's `Skia` satisfies. The package now depends on `@flare-engine/assets`.

  **`@flare-engine/assets`.** `packAtlasRows(sizes, maxWidth, padding)` exports the row layout `createProceduralAtlas` already used, with its result types `AtlasRowLayout` and `AtlasRowPosition`. `createProceduralAtlas` is unchanged.

  **`@flare-engine/render-web`.** `createWebShapeSkia(kit)` returns a `WebShapeSkia`, a CanvasKit-backed `Skia` handle for `bakeShapeAtlas` and `drawShape`. Its surface factory makes CanvasKit's offscreen CPU surface, so the bake needs no WebGL context. It builds paths on CanvasKit's PathBuilder where there is one (0.41 and later) and on the mutable Path of 0.40 otherwise, and frees the paints and paths it created when a surface is disposed.

  Nothing changes for existing code.

  - @flare-engine/events@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- 750248a: `parseAseprite` now names the frames of an Aseprite hash export (`--format json-hash`, where `frames` is an object keyed by frame name) after their keys, so `getFrame(sheet, name)` and `sheet.frameMap` resolve them. Before, the parser read the name from a `filename` field that hash-export values do not carry: every `SpriteFrame.name` was `undefined`, `frameMap` held a single `undefined` key, and `getFrame` returned `undefined` for every frame name. Frame rectangles, frame order and tag animations were unaffected, since they are index-based. A hash value that does carry `filename` keeps that as its name, and array exports (`--format json-array`) are unchanged.
- c0c5f1a: `@flare-engine/math` now exports `argbToFloat4Into(out, argb)`, which unpacks a packed `0xAARRGGBB` colour int into a `Float32Array` as `[r, g, b, a]`, each 0-1, without allocating. Five packages each carried their own copy of the same four lines. They now call this one instead: shapes' `argbTo`, which stays exported and delegates, the frame renderer's `clear`, the web surface's `clear`, `renderShapesToImage`, and `createProceduralAtlas`. Colours come out the same as before. `@flare-engine/shapes`, `@flare-engine/assets` and `@flare-engine/render-web` now depend on `@flare-engine/math`.
- Updated dependencies [ad28054]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/events@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/events@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/events@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/events@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/events@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/events@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/events@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/events@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/events@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/events@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/events@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/events@0.4.1

## 0.4.0

### Patch Changes

- @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/events@0.3.1

## 0.3.0

### Minor Changes

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

- a920170: Default asset loaders + partial-failure loading + rotated-frame warning. `createFetchAssetLoader({ decodeImage, fetch? })` (web) and `createFileAssetLoader({ readFile, decodeImage })` (native, structural injection — no RN import) satisfy the existing `AssetLoader` type: per manifest `type`, `texture` decodes to a `Texture`, `binary` yields a `Uint8Array`, `json`/`spritesheet` yield parsed JSON. `fetch` is typed structurally (`FetchLike`), keeping the package DOM/Bun-free. `AssetManager.loadManifestSettled()` adds an allSettled path returning `{ loaded, failed: { key, error }[] }` alongside the fail-fast `load()`. TexturePacker frames exported with `rotated: true` now emit a dev-mode `console.warn` naming the frame (rotation is still unsupported — full support is post-launch). README shows real two-platform wiring (CanvasKit `MakeImageFromEncoded` + expo-file-system).

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.
- Updated dependencies [6d439f7]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
  - @flare-engine/events@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Updated dependencies []:
  - @flare-engine/events@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
