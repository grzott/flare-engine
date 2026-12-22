# @flare-engine/shapes

## 0.5.1

### Patch Changes

- @flare-engine/assets@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Minor Changes

- de48b09: **Breaking:** `createFocusManager`'s `refocusOnUnregister` option now defaults to `false`, and
  `ShapeSpec`'s `glow` no longer takes the `'friendly'` and `'hazard'` strings (#236, ADR-0012 rows
  7-8). Both were announced in 0.4.19.

  - **ui.** When the focused node unregisters, a manager created without the option clears focus to
    `null` and notifies subscribers once. Before, it moved focus to the first node in tab order. The
    next `next()` or `prev()` starts from the first or last node. Nothing fails to compile. A
    `FocusProvider` given no `manager` creates one with the default, so a focused `Button` that
    unmounts under it now leaves no control focused.
  - **shapes.** `glow` is a `GlowSpec` (`{ color, width }`) only, so a spec that passes either string
    fails to compile. Untyped code that still passes one gets no glow ring from `drawShape` and no glow
    reach from `shapeBoundsRadius`, `shapeBoundsBox` or `bakeShapeAtlas`; nothing throws.
    `friendlyGlowArgb`, `hazardGlowArgb`, `applyFriendlyGlow` and `applyHazardGlow` are still
    exported and draw what they drew.

  **Migration:** pass `createFocusManager({ refocusOnUnregister: true })`, and hand that manager to
  `FocusProvider`'s `manager` prop, to keep the old focus behaviour. Replace `glow: 'friendly'` with
  `glow: { color: friendlyGlowArgb(), width: 3 }`: it issues the same draw call with the same paint,
  and the bounds are the same. Replace `glow: 'hazard'` with
  `glow: { color: hazardGlowArgb(), width: 1 }`. That one is not identical: it keeps the colour and
  the 1 px of stroke, but paints one 1 px ring centred 3 px outside the shape's radius where the
  string painted two 0.5 px rings at 1 px and 2 px. The inner edge moves from 0.75 px to 2.5 px
  outside the radius, and the bounds helpers widen by 3.5 instead of 2.25, so a baked atlas cell
  grows. To keep the two rings, call `applyHazardGlow` yourself before drawing the body.

### Patch Changes

- 6ee6234: **Fixed:** `hazardGlowArgb()` now returns `0x99e84b2a` (`2582137642`). It used to return the same 32
  bits as a signed integer, `-1712829654`, because its alpha byte `0x99` sets the top bit of the
  bitwise OR that builds the value. Code that compares the result with `0x99e84b2a`, uses it as a map
  key or prints it as hex now gets the unsigned value. The painted colour is unchanged: the colour
  conversion reads both forms as the same four channels. `friendlyGlowArgb()` gets the same unsigned
  conversion and still returns `0x406fa66b`.
- Updated dependencies [0f940e0]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/assets@0.5.0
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
  - @flare-engine/assets@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/assets@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- ce48489: The published types no longer import `@shopify/react-native-skia`, so they resolve in a project that does not have that optional peer installed.

  `drawShape`, `applyGlow`, `applyFriendlyGlow` and `applyHazardGlow` declared their parameters with react-native-skia's `Skia`, `SkCanvas` and `SkPaint`, which put an import of that package at the top of the emitted `.d.ts`. They are now declared with the package's own structural types: the canvas is a `ShapeAtlasCanvas`, the paint a `ShapeAtlasPaint`, and the `Skia` handle of `drawShape` a `ShapeDrawSkia`.

  `ShapeDrawSkia` is a new exported type: the `Path`, optional `PathBuilder` and `XYWHRect` members that used to be declared on `ShapeAtlasSkia`. `ShapeAtlasSkia` now extends it and adds `Surface` and `Paint()`, so it has the same members as before.

  react-native-skia's `Skia`, `SkCanvas` and `SkPaint` are assignable to the new parameter types, so native call sites compile unchanged. The value returned by `createWebShapeSkia(kit)` from `@flare-engine/render-web`, and the canvas and paint it hands out, now pass to these functions with no cast.

  This is a type-only change; the calls made at runtime are the same. It does not add per-frame drawing on the web: the only canvas a `createWebShapeSkia` handle provides belongs to the offscreen surface it creates for the bake. The README now says so, and names `bakeShapeAtlas` followed by `drawBakedShape` as the per-frame path there.

  Covered by type-level checks against the installed `@shopify/react-native-skia` and `canvaskit-wasm` typings.

  <!-- Third-party names: react-native-skia's SkCanvas and SkPaint. -->
  <!-- symbols-ok: SkCanvas, SkPaint -->

- Updated dependencies [4ccd239]
  - @flare-engine/assets@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- 7114afc: `drawShape` and `bakeShapeAtlas` build paths on `Skia.PathBuilder` when the handle has one, so they work with react-native-skia 2.14.

  react-native-skia 2.6 added `Skia.PathBuilder` and deprecated the path mutators; 2.14 removed them. `drawShape` called `moveTo` / `lineTo` / `close` / `addArc` on the result of `Skia.Path.Make()` for seven kinds: `triangle`, `ngon`, `star`, `polyline`, `arc`, `trapezoid` and an `annulus` with `startAngle` and `endAngle`. Against a handle whose paths have no mutators those calls throw a `TypeError`, and `bakeShapeAtlas` throws with them because it draws through `drawShape`. The other kinds were not affected.

  Those seven kinds now start from `Skia.PathBuilder.Make()` and draw the path its `detach()` returns whenever the handle has a `PathBuilder`. That includes 2.6 to 2.13, where the mutators still exist, so they are no longer called there. A handle without `PathBuilder` (react-native-skia before 2.6, and `createWebShapeSkia` from `@flare-engine/render-web`) is driven through `Skia.Path.Make()` exactly as before. The calls made and their arguments are the same on both routes.

  `ShapeAtlasSkia` follows: `Path.Make()` is now declared to return `unknown`, and there is a new optional `PathBuilder` member. A handle typed like react-native-skia 2.14's `Skia`, whose paths have no mutators, is now assignable to it, so it can be passed to `bakeShapeAtlas` with no cast. Handles that were assignable before still are. Code that reads `Path.Make()` from a value typed `ShapeAtlasSkia` and calls the mutators on the result no longer typechecks; build the path on the handle's own `Skia` type instead.

  Covered by unit tests against stub handles shaped like each version range and by a type-level check; not run on a device.

  <!-- symbols-ok: Path.Make -->

  - @flare-engine/assets@0.4.16
  - @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/assets@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/assets@0.4.14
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

- Updated dependencies [968f114]
  - @flare-engine/assets@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- c0c5f1a: `@flare-engine/math` now exports `argbToFloat4Into(out, argb)`, which unpacks a packed `0xAARRGGBB` colour int into a `Float32Array` as `[r, g, b, a]`, each 0-1, without allocating. Five packages each carried their own copy of the same four lines. They now call this one instead: shapes' `argbTo`, which stays exported and delegates, the frame renderer's `clear`, the web surface's `clear`, `renderShapesToImage`, and `createProceduralAtlas`. Colours come out the same as before. `@flare-engine/shapes`, `@flare-engine/assets` and `@flare-engine/render-web` now depend on `@flare-engine/math`.
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- e69bb2b: Internal refactor: the triangle, ngon, star, arc, trapezoid and path renderers now share one module-private fill-then-stroke helper instead of six copies of the same block. Draw output and exports are unchanged.

## 0.4.10

### Patch Changes

- b9a8785: `shapeBoundsBox(specs)` and the zero-alloc `shapeBoundsBoxInto(specs, out)` return a `ShapeBoundsBox`
  `{ minX, minY, maxX, maxY }` in the composition-local frame: the union of every spec's extents at its
  `ox`/`oy`, each widened by the same `+2` + stroke + glow margin `shapeBoundsRadius` adds. Unrotated
  geometry is exact (a `ship` unions its hull, weapons and engine); a spec with a non-zero `rot` falls
  back to its radial reach, so the box never exceeds the radius on any axis. Empty `specs` give zeros.
- f172545: `BaseSpec.glow` also takes a `GlowSpec` `{ color, width }`: `drawShape` paints one `width` px ring in
  `color` (ARGB) with its inner edge 2.5 px outside the body, so `{ color: friendlyGlowArgb(), width: 3 }`
  paints exactly what `'friendly'` paints. `shapeBoundsRadius` and `shapeBoundsBox` widen by `2.5 + width`
  for the object form; a non-finite or negative `width` paints no ring and adds no reach. `applyGlow(canvas,
paint, cx, cy, r, color, width)` draws the ring directly. `'friendly'` and `'hazard'` are unchanged.
- be02a9c: Renames the file-local alias for the Skia module type that `drawShape` and its helpers take, so the
  emitted declaration file no longer carries a generated dollar-one-suffixed copy of that alias as the
  type of the first parameter. No exported symbol changes.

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

- 3ec412a: PF-4: settle the published surface of `shapes` before the 0.4.0 freeze. Per ADR-0004.

  `drawShip`'s engine block now routes through `drawShape` instead of calling `drawRect` directly, so
  `ShipSpec.engine`'s `ox`/`oy`/`rot` are actually applied and its `glow` ring is actually drawn — both
  were silently dropped before, painting the engine on the hull centre regardless of its offset.

  `shapeBoundsRadius` adds a stroke-width margin (`max(2, strokeWidth / 2)`, on top of the existing
  `+2`, only where a stroke is actually painted — always for `ring`/`polyline`, otherwise only when
  `stroke` is set) and the full extent of a `glow` ring (+5.5 friendly, +2.25 hazard). The documented
  contract already promised stroke widths were counted; they weren't, and neither was the glow ring
  `drawShape` paints, so a tile sized from the old value could clip a stroke or lose the glow ring
  entirely. The no-stroke, no-glow case is unchanged.

  `applyFriendlyGlow` / `applyHazardGlow` drop their unused leading `Skia` parameter.

## 0.3.1

## 0.3.0

### Minor Changes

- a33ad4a: shapes: ShipSpec bounds now include weapons and the engine, not just the hull.

  `singleShapeRadius('ship')` and the atlas-tile `boundsR('ship')` returned the hull radius alone, so a wing `RectSpec` mounted at an `ox`/`oy` beyond the hull (or the offset engine `SquareSpec`) was rasterized into a hull-sized atlas tile and clipped by its `drawShape` glow ring. Both now return the max reach across the hull, every weapon (`hypot(ox, oy) + weapon radius`), and the engine, so a wing-weapon ship's atlas tile and glow ring contain the full silhouette.

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.

## 0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
