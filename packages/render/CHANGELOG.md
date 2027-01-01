# @flare-engine/render

## 0.5.4

### Patch Changes

- @flare-engine/assets@0.5.4
- @flare-engine/ecs@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/assets@0.5.3
- @flare-engine/ecs@0.5.3
- @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 260daea: Four fixes to what the frame renderer and the camera give back. The first two change what a `fog()` or `fire()` sprite looks like.

  - **`fog()` and `fire()` now blend with what is drawn under them.** Their shaders returned straight colour with a coverage alpha, where a Skia runtime shader has to return premultiplied colour, so the whole colour was added to the background and only the background was scaled by the coverage. White fog at density 0.3 over mid grey came out solid white, and a fire sprite over anything opaque was a filled rectangle. Both shaders now multiply their colour by the coverage. On CanvasKit's CPU backend that white fog over grey 128 now reads 132 to 155, green fog at density 0.3 over black reads 8 to 54 in green, and a fire sprite leaves the background untouched where the flame is absent. With `blend: 'additive'` the colour that is added is scaled by the coverage too. `FOG_SKSL` and `FIRE_SKSL` have new text.
  - **`fire()` burns upward, as its documentation says.** The flame was densest along the top edge of the sprite, faded to nothing at the bottom, and its pattern travelled down the screen. It now stands on the bottom edge in `color`, thins out toward `tipColor` at the top, and its pattern travels up. A fire sprite that was turned over with `flipY` to compensate is now upside down: remove the `flipY`.
  - **`Camera2D.getBounds()` and `getBoundsInto()` take `rotation` into account.** They returned the unrotated viewport rect, which leaves out the corners of the screen once the camera is turned, and `TilemapRenderer` culls with that rect. Under a non-zero `rotation` the rect is now the axis-aligned box around the turned viewport: for an 800 by 600 viewport at a quarter of pi it is 989.95 wide and high, where it was 800 by 600. Its `width` and `height` are therefore no longer the viewport over the zoom while the camera is rotated. With `rotation` at 0 the result is unchanged.
  - **An additive outlined sprite has an additive halo even when it is the first outline a renderer draws.** A sprite with `outline()` and `blend: 'additive'` drew its eight silhouette passes with normal blending when it was the first run that renderer drew an outline for, because the blend was set before the outline paint existed. Any outlined run after that, additive or not, was already right, so a renderer that had drawn a normal outlined sprite first never showed it. A stretched or flipped sprite draws no outline and did not count as that first run.

  The TSDoc of `SpriteData.flipX` no longer says a flipped sprite cannot be rotated. It can: the sprite is mirrored about its centre and then turned about its anchor, and the TSDoc of `SpriteDrawCommand.flipX` now gives the two steps in that order. The TSDoc of `CustomShaderEffect` now says a `custom()` shader has to return premultiplied colour, and those of `FireEffect`, `RoofsCityEffect`, `RiverWaveEffect` and `MountainHillsEffect` say which way up the pattern is.

  Widens: render: const FIRE_SKSL
  Widens: render: const FOG_SKSL

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- 5b58d0d: The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

  - A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
  - A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

  Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

  - A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
  - A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

  <!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->

- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/assets@0.5.2
  - @flare-engine/ecs@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/assets@0.5.1
- @flare-engine/ecs@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Minor Changes

- cd21f4b: **Breaking:** `BitmapFont.kernings` is now keyed `first * 0x200000 + second` instead of
  `first << 16 | second` (#100, ADR-0012 row 12). The old key aliased glyph ids above 0xFFFF:
  `getKerning(font, 0x1F600, 65)` returned the amount of the pair `(0xF600, 65)`, and
  `parseBMFontJSON` stored both pairs in one entry.

  **Migration:** build and read `kernings` through `parseBMFontJSON` and `getKerning`; a map used only
  through them needs no edit, and every pair of glyphs at or below 0xFFFF kerns as before. A map you
  fill or read by hand has to use `first * 0x200000 + second`. With the old formula it finds no pairs:
  text still draws, without kerning, and `Map<number, number>` gives no compile error.

  **Fixed:** `measureText` and `drawText` read the string by code point instead of by UTF-16 unit. A
  glyph whose id is above 0xFFFF (an emoji, supplementary-plane CJK) was never matched before. It now
  counts its advance, draws once, and kerns against its neighbours. An unpaired surrogate is a missing
  glyph, and is skipped like any other. A string whose glyphs are all at or below 0xFFFF measures and
  draws as before.

### Patch Changes

- 1d64629: **Fixed:** `Renderer.begin()` called before `setCanvas()` still throws `Renderer: no canvas set`,
  but no longer leaves the renderer in-frame or resets `stats`. Previously the failed call set
  `inFrame` to `true`, so once a canvas was set the next `begin()` threw
  `begin() called while already in frame` until `end()` was called. Only code that drives `Renderer`
  directly could reach this; `<GameView>` was not affected.
- Updated dependencies [0f940e0]
- Updated dependencies [a676668]
- Updated dependencies [6dd0c9d]
- Updated dependencies [8c4ae4f]
- Updated dependencies [43f951f]
- Updated dependencies [737bb89]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/assets@0.5.0
  - @flare-engine/ecs@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- ab40c8f: Announces ADR-0012 row 12 (#100). In 0.5.0, `BitmapFont.kernings` is keyed `first * 0x200000 + second` instead of `first << 16 | second`, and `measureText` and `drawText` read text by code point. That lets glyph ids above 0xFFFF (emoji, supplementary-plane CJK) measure, draw and kern; today they are skipped. A map built by `parseBMFontJSON` and read through `getKerning` is unaffected. Code that fills or reads `kernings` by hand with today's formula has to switch to the new key in 0.5.0. Code that doesn't switch finds no pairs from then on: text still draws, but without kerning, and nothing fails to compile. Nothing changes in this release; the JSDoc of `BitmapFont.kernings` carries the note.
- f7b0b67: The shader sprite effects — `custom`, `water`, `fog` and `fire` — now show. The frame renderer set
  their shader on the paint of an image draw (`drawAtlas`, or `drawImageRect` for a stretched or
  flipped sprite), and Skia ignores a paint's shader when the draw is a colour image, so the plain
  sprite came out instead. A run with one of these effects is now drawn as one `drawRect` per sprite
  over its destination, with the shader on the paint. No exported symbol or signature changes.

  What a caller of these four effects sees change:

  - **The shader's output replaces the sprite.** The atlas frame is no longer drawn for such a sprite
    and is not passed to the shader; it only gives the draw its place in the batch. `water` returns an
    opaque colour, so it covers its whole rect.
  - **Coordinates are sprite-local.** The shader's `main(float2 xy)` receives `(0, 0)` at the top-left
    of the destination rect and `(dstW, dstH)` at its bottom-right, in the units the destination is
    given in, wherever the sprite is and whatever camera transform or pixel density is in force.
    Rotation (about the anchor) and `flipX` / `flipY` transform the rect and its coordinates together.
    A `custom` shader is not handed the size; pass it as one of its own uniforms. This is documented
    on `CustomShaderEffect`.
  - **Alpha and `blend: 'additive'` apply to the shader's output.** Of a per-sprite colour only the
    alpha is used; its rgb is not multiplied in. `stretch` and `setImageSampling` have no effect on
    these draws.
  - **`water`, `fog` and `fire` get their `resolution` per sprite.** A sprite whose size differs from
    the one before it in the same run gets a shader built for its own size, where the whole run used
    the first sprite's.
  - **Without a shader, nothing changes.** When `Skia.RuntimeEffect` is absent, or a built-in shader
    fails to compile, `water` / `fog` / `fire` still draw the plain sprite.

  A `FrameRendererModule` or `DrawSurfaceLike` implemented outside this repo receives `save`,
  `rotate`, `translate`, `scale`, `drawRect` and `restore` for these runs, all already required
  members of `DrawSurfaceLike`.

- Updated dependencies [7662231]
- Updated dependencies [193822a]
  - @flare-engine/math@0.4.19
  - @flare-engine/ecs@0.4.19
  - @flare-engine/assets@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/assets@0.4.18
- @flare-engine/ecs@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- a78517b: `Camera2D.shake()` now moves about the same whatever rate `update()` is called at.

  Before, every `update()` drew a new, unrelated jitter value, so the camera jumped once per call and a faster display shook harder. Measured as the mean path along X of one `shake(10, 1)`, over 32 runs with frames offset against the shake and frame times varied by up to 3%, it travelled about 201 units when stepped at 60 Hz, 393 at 120 Hz, 478 at 144 Hz and 549 at 165 Hz.

  The jitter is now a function of the shake's elapsed time: 30 values per second, eased (smoothstep) from one to the next. Measured the same way, the shake travels about 90 units at 60 Hz, 96 at 120 Hz, 97 at 144 Hz and 97 at 165 Hz. The rates agree within about 8% from 60 Hz up; 60 Hz is a little lower because some peaks fall between its frames. Below 60 Hz, more peaks fall between frames and the path is shorter.

  The shake looks different from before. It changes direction about 30 times a second at every rate, instead of once per update, so it is smoother and covers about half the ground per second that the old shake did at 60 Hz. The maximum offset is the same. The per-frame offsets of a given shake are different, so anything that compared `effectiveX` / `effectiveY` during a shake against recorded values needs new values. Intensity, duration, the linear decay and `setMotionScale` behave as before, and `shakePerlin` is unchanged.

- Updated dependencies [4ccd239]
  - @flare-engine/assets@0.4.17
  - @flare-engine/ecs@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/assets@0.4.16
- @flare-engine/ecs@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- 12d1b36: `SpriteBatch.draw` and `SpriteBatch.drawRaw` no longer do per-sprite colour bookkeeping while no coloured sprite is queued. Since 0.4.13 every sprite paid for it, coloured or not. In the node benchmark (Bun, so JavaScriptCore) that made uncoloured `render.flush` up to 16% slower than at 0.4.12 (#434); this restores the 0.4.12 figures. The bookkeeping starts at the first coloured sprite of a frame, and the sprites queued before it are marked uncoloured then. Runs, colours and the flush callback's arguments are unchanged.
  - @flare-engine/assets@0.4.15
  - @flare-engine/ecs@0.4.15
  - @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [ea64817]
- Updated dependencies [dc99446]
  - @flare-engine/ecs@0.4.14
  - @flare-engine/assets@0.4.14
  - @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- 28b1b40: `SpriteBatch.flush` no longer slows down for coloured sprites in a process that has already flushed many kinds of uncoloured run. No exported signature changes, and the flush callback is called exactly as before: `(image, commands)` for an uncoloured run, `(image, commands, colors)` for a coloured one.

  What changed, all inside `SpriteBatch`:

  - A queue that holds at least one sprite drawn with a `color` is flushed by its own loop; a queue with none is flushed by a loop that does no colour work. Both group runs by the same keys as before.
  - Returning the queued commands to the pool, in `flush` and in `clear`, is one shared indexed loop instead of a `for...of` at the end of each.

  Why: with one loop for both, the first coloured sprite sent that loop back to unoptimised code under JavaScriptCore. In a process that had already recompiled it several times for different uncoloured workloads, it stayed there for longer than a benchmark warm-up.

  Measured under Bun 1.3.11 on Linux x64, against the benchmark's counting Skia stub (no rasterization), on the `particles.draw 1000 coloured + fading / 1 atlas` row, median per frame, each reading in a fresh process:

  |        | alone                         | after the particles, render, integration and render-system suites |
  | ------ | ----------------------------- | ----------------------------------------------------------------- |
  | before | 75.1 - 76.3 µs (8 processes)  | 128.3 - 143.6 µs in 7 of 8, 63.6 µs in 1                          |
  | after  | 60.3 - 61.9 µs (32 processes) | 61.1 - 62.9 µs in 30 of 32, 71.8 and 72.9 µs in 2                 |

  The two slower readings that remain were not traced to a cause. The uncoloured `render.flush`, `integration.frame` and `render.system` rows, measured in three processes before and three after, moved by 2.4% at most and in both directions, which is about their run-to-run spread on that machine. Hermes, V8 and SpiderMonkey were not measured.

  `bun run bench:order` in `benchmarks/` repeats the comparison: it measures the row alone and after those suites, in fresh processes, and fails when an after-suites reading is more than 15% from the alone median.

- b12959f: A sprite can now carry its own colour through the batched `drawAtlas` path, and `drawParticles` can opt into it.

  **`@flare-engine/render`.** `SpriteBatch.draw` and `SpriteBatch.drawRaw` take an optional trailing `color`: a packed-ARGB multiplier (`0xAARRGGBB`) applied to every texel of that sprite, so `0xFFFFFFFF` changes nothing. A sprite drawn with a `color` has its `alpha` multiplied into the colour's alpha byte, and `alpha` then no longer splits batch runs: consecutive coloured sprites that share image, effect, stretch, blend and flip are one run whatever their colours and alphas. A coloured sprite and an uncoloured one never share a run. `SpriteBatch.flush`'s callback receives a third argument for a coloured run, `colors: Uint32Array` (`colors[i]` belongs to `commands[i]`; the buffer is reused and may be longer than `commands`), and `FrameRenderer.drawAtlas(image, commands, colors?)` accepts it, so `batch.flush(renderer.drawAtlas)` needs no change. The renderer draws a coloured run with Skia's Modulate blend, passed explicitly because the two backends default differently. `DrawSurfaceLike.drawAtlas`'s `blendMode` and `colors` parameters, previously typed `undefined`, are now `number` and `Float32Array[]`. `SpriteDrawCommand` is unchanged.

  Sprites drawn without a `color` are batched and drawn exactly as before, with the same surface call.

  Limits: on the stretch, flip and zone-background paths, which are not atlas draws, only the colour's alpha applies and its RGB is ignored.

  **`@flare-engine/render-web`.** `createWebSkiaModule`'s `drawAtlas` forwards a coloured run's colours to CanvasKit as a reused `Uint32Array` with `BlendMode.Modulate`. An uncoloured run still passes `null` for both.

  **`@flare-engine/particles`.** `drawParticles` takes a new option, `color` (default `false`). With `{ color: true }` it passes each particle's interpolated colour to `drawRaw` as that trailing `color` argument, with alpha still the separate `alpha` argument, so with a `SpriteBatch` the particles of one call form a single run per image instead of one run per distinct alpha, and an emitter's `startColor` / `endColor` tint the particles. Without the option, `drawParticles` makes exactly the call it made before. `ParticleBatchLike.drawRaw` declares the extra optional trailing parameters (`blend?`, `flipX?`, `flipY?`, `color?`).

  Nothing changes for existing code: coloured runs, the `colors` flush argument and the filled `blendMode` / `colors` surface parameters appear only when a caller passes a `color` to `SpriteBatch` or `color: true` to `drawParticles`. A custom `flush` callback or `DrawSurfaceLike` that opts in must read each sprite's opacity from `colors` for those runs. The `drawParticles` default is planned to flip to `true` in 0.5.0, behind an ADR.

- Updated dependencies [968f114]
  - @flare-engine/assets@0.4.13
  - @flare-engine/ecs@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- c0c5f1a: `@flare-engine/math` now exports `argbToFloat4Into(out, argb)`, which unpacks a packed `0xAARRGGBB` colour int into a `Float32Array` as `[r, g, b, a]`, each 0-1, without allocating. Five packages each carried their own copy of the same four lines. They now call this one instead: shapes' `argbTo`, which stays exported and delegates, the frame renderer's `clear`, the web surface's `clear`, `renderShapesToImage`, and `createProceduralAtlas`. Colours come out the same as before. `@flare-engine/shapes`, `@flare-engine/assets` and `@flare-engine/render-web` now depend on `@flare-engine/math`.
- 14ea816: The frame renderer's internal cache of atlas source-rect and transform slices is now keyed by run length instead of remembering only the most recent length, so a sprite run reuses the arrays built for an earlier run of the same length. Runs longer than 256 sprites keep a single most-recent-length slice, so the cache stays bounded. Cached entries are always copies of the pool, never the pool array itself. No API change.
- 240fa90: The frame renderer now reads a custom shader's uniform layout (uniform names, slots, sizes and float count) once per compiled shader and keeps it in an internal `WeakMap`, instead of asking the shader for it on every sprite run drawn with a `custom` effect. The uniform array handed to `makeShader` is unchanged, and `makeShader` itself still runs once per run. No behaviour or API change.
- e49f0fc: `Camera2D.shakePerlin` no longer reads past the end of its noise permutation table. The table held
  256 entries while the nested lookups reach index 511; an out-of-range read fell back to the first
  gradient direction, which biased the noise in the affected cells. The table now stores the same
  256-entry shuffle twice, so every lookup is in range.

  One visible difference: the Y offset of a Perlin shake (`effectiveY`) takes different values at some
  points in time. The X offset is unchanged, as are the offset range, the decay and the duration.

- 115ad3a: The `FrameRenderer` JSDoc now says who owns the picture `endFrame()` returns: the caller draws it and then releases it (with CanvasKit, `delete()`); the renderer never frees it. The `@flare-engine/render-web` README's frame loop now deletes the picture after drawing it, so code copied from it no longer leaks one WASM-side object per frame. Documentation only.
- 47dd32f: Internal refactor: the shader strings in this package now share one copy of each repeated helper
  snippet (the two-component and the one-component hash one-liners) instead of pasting it into every
  shader that uses it. Every exported `*_SKSL` string is byte-identical to its previous value, so the
  compiled shaders and everything drawn with them are unchanged.
- 8f3b7c0: `createRenderSystem` keeps its draw order from one frame to the next. It used to rebuild the list
  from `query.entities` and insertion-sort it from that order every frame, so entities whose spawn
  order disagreed with their `z` were re-sorted on every frame. It now follows the query through
  `onEntityAdded` / `onEntityRemoved`, refreshes each `z` in place and sorts the order it already
  holds: a frame in which no `z` changed and nothing joined costs `n - 1` comparisons for `n` sprites.

  The returned function now also has a `dispose()` method that drops those two subscriptions (new
  exported type `RenderSystem`); without it the system stays subscribed for as long as the query
  lives. Its storage stays bounded whether or not the system runs: removed entries are reclaimed on
  add as well as on each frame. The type is still assignable to `() => void`. A disposed system queues
  nothing. `GameView` calls `dispose()` when it unmounts.

  One visible difference: sprites with equal `z` now draw in the order they joined the query, and an
  entity that leaves and rejoins moves behind the others at its `z`. Before, equal `z` followed
  `query.entities` order as read each frame, which changes when another entity is removed. That order
  was never a documented guarantee.

- 43f814f: Internal refactor: the frame renderer's six zone-background effects (`roofsCity`, `forestCanopy`,
  `riverWave`, `moonCrater`, `caveInterior`, `mountainHills`) are now driven by one internal table and
  one code path instead of six copies of the same code. No exported symbol changes. Each effect
  compiles the same shader string and receives the same ten uniform values in the same order as
  before, and a run whose shader is unavailable is still skipped with a single `console.warn` per
  renderer.
- 2e9cc63: The frame renderer no longer fills opaque black rectangles for the six zone-background effects
  (`roofsCity`, `forestCanopy`, `riverWave`, `moonCrater`, `caveInterior`, `mountainHills`) when their
  shader is not available. If the Skia module has no `RuntimeEffect`, or `RuntimeEffect.Make` returns
  `null` for the effect's shader, that run of sprites is now skipped — nothing is drawn for it — and a
  single `console.warn` is emitted per renderer.

  This only arises with a shader compile failure or a custom Skia module that omits `RuntimeEffect`;
  `@flare-engine/render-web` always supplies it. Drawing with a compiled shader is unchanged, as is
  the plain-sprite fallback of the water, fog, fire and drop-shadow effects.

  <!-- symbols-ok: RuntimeEffect.Make -->

- Updated dependencies [750248a]
- Updated dependencies [9a25896]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/assets@0.4.12
  - @flare-engine/ecs@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/assets@0.4.11
- @flare-engine/ecs@0.4.11
- @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- 30fba17: `GameView` runs a bound postfx chain on web. The chain is compiled at physical pixels (w*pd × h*pd,
  the offscreen surface's size, so every SkSL resolution uniform matches the space the pass is drawn
  in) and composited imperatively inside the scene capture: each pass snapshots the one cached
  offscreen surface, binds that snapshot as its first child (extra sampler children such as the
  color-grading LUT follow positionally), and draws itself back over the same surface as one
  full-surface BlendMode.Src rect; the pass shader, every child shader and the snapshot are released
  the same frame. The filtered result reaches the plain Image node through the existing
  makeNonTextureImage() + retention ring, so no RN-Skia shader node is mounted on web, no second
  surface or WebGL context is created, and RuntimeShaderBuilder / MakeRuntimeShaderWithChildren are
  never called. The one-time "postfx chain skipped" warning is gone. Native is unchanged.
  `FrameRenderer.compilePostFxPasses(runtime, chain, width, height)` returns the runtime's compiled
  passes as built (packed Float32Array uniforms) with the same `runtime ?? bound`, `chain ?? bound`
  resolution and empty-array rules as `buildPostFxPasses`, which now derives its descriptors from it.
- 1d79926: A frame renderer now draws a flipped sprite with its `rotation`: it rotates about the anchor point,
  as the atlas path does, and then mirrors about the sprite centre — still one `drawImageRect` per
  flipped sprite. Before, a `flipX`/`flipY` command drew mirrored but unrotated, whatever its
  `rotation`. A flip with zero rotation draws exactly as before; stretch without flip is unchanged.
  Tiled's diagonal-only and all-three-bits tiles, which `TilemapRenderer` queues as a flip plus a
  quarter turn, now draw with the turn.
- d2339b2: A frame renderer can now set the texture sampling per image: `FrameRenderer.setImageSampling(image,
sampling)` takes `'nearest'` or `'linear'` (`ImageSampling`) and applies it to every draw of that
  image — an atlas or a texture — on both the atlas path and the stretch/flip path, so pixel art scaled
  through `drawAtlas` stops blurring. The last call wins; any other mode throws `RangeError`. An image
  with no setting draws exactly as before — linear on the atlas path, nearest on the stretch path — and
  its surface receives the same calls it did. For a surface implementing `DrawSurfaceLike`, `drawAtlas`
  now takes RN Skia's optional 5th–7th arguments (blend mode and colors, which the renderer always
  leaves `undefined`, then `SamplingOptionsLike`), and
  the optional `drawImageRectOptions` carries a sampled stretch draw, falling back to `drawImageRect`
  when the surface lacks it. `createWebSkiaModule` maps both onto CanvasKit's `drawAtlas` sampling
  argument and its `drawImageRectOptions`.
- Updated dependencies [89cc4cc]
  - @flare-engine/ecs@0.4.10
  - @flare-engine/assets@0.4.10
  - @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/assets@0.4.9
- @flare-engine/ecs@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/assets@0.4.8
- @flare-engine/ecs@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/assets@0.4.7
- @flare-engine/ecs@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/assets@0.4.6
- @flare-engine/ecs@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/assets@0.4.5
  - @flare-engine/ecs@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/assets@0.4.4
- @flare-engine/ecs@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/assets@0.4.3
- @flare-engine/ecs@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- 785a3b2: FREEZE-FIX-2: `tint` and `flash` keep the sprite's alpha, so a frame's transparent padding stays
  transparent instead of being painted with the effect colour. Per ADR-0009.

  Both effects are a constant-colour filter on the sprite paint, and the filter runs on every pixel of
  the quad. It blended with Skia's SrcOver, which over a fully transparent texel yields the constant
  itself, so any frame whose art does not fill its quad tinted or flashed as a rectangle — at full
  flash intensity an opaque one. The filter now blends with SrcATop (r = s·da + d·(1−sa)): the result
  keeps the art's own alpha and lerps its colour by the effect's alpha. Fully opaque pixels are
  byte-identical to before; transparent pixels stay transparent; anti-aliased edges and glows keep
  their coverage instead of being filled toward the effect colour, so a soft edge under `tint` reads
  slightly thinner and a `flash` over a soft-edged sprite is fainter at its edges than it was.

  `@flare-engine/render-web`'s CanvasKit adapter maps the new mode to `BlendMode.SrcATop` in its
  `ColorFilter.MakeBlend`; before, every mode other than 3 and 5 fell back to SrcOver, which would have
  made the render change a silent no-op on web. A consumer-written `FrameRendererModule` adapter that
  maps numeric blend modes itself now receives 9 for these two effects and should map it to the
  platform's SrcATop. No exported name, signature or type changes.

  <!-- symbols-ok: BlendMode.SrcATop, ColorFilter.MakeBlend -->
  <!-- reason: a Skia blend-mode enum entry and the colour-filter factory member on the structural
       `FrameRendererModule`, named because the change is which Skia mode the engine passes; neither
       is a top-level Flare export. -->

  - @flare-engine/assets@0.4.2
  - @flare-engine/ecs@0.4.2
  - @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/assets@0.4.1
- @flare-engine/ecs@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Minor Changes

- 599cd30: OSS-M10: additive blend, flipX/flipY, drawNineSlice, cullBounds — per ADR-0006.

  **Breaking (SpriteDrawCommand):** three new required fields — `blend: 'normal' | 'additive'`,
  `flipX: boolean`, `flipY: boolean` — have been added to `SpriteDrawCommand`. Code that
  constructs a `SpriteDrawCommand` literal must now provide all three. The scope is `restricted`
  with no public consumers, so the break is a controlled migration; it is the reason this ships as
  a `minor` and lands pre-freeze rather than post-flip.

  **Additive blend:** `SpriteData.blend?` / `SpriteBatch.draw()` / `SpriteBatch.drawRaw()` accept
  `'normal' | 'additive'`. The value is a batch-key field — sprites with different blend modes form
  separate runs. Additive uses Skia `BlendMode.Plus` (kPlus = 12). `PaintLike.setBlendMode?` is
  optional; mocks that omit it silently stay in SrcOver (the Skia default).

  **flipX / flipY:** `SpriteData.flipX? / .flipY?` mirror a sprite about its centre. Mirrored
  sprites are routed through `drawImageRect` with a canvas `scale(±1, ±1)` transform — one draw
  call per sprite (per-sprite cost, documented). Not compatible with rotation; combine only with
  `rotation = 0`. RSXform cannot express a one-axis mirror (negative-determinant transform);
  this path is the explicit workaround. flip + outline effect falls back to the plain stretch
  paint (outline's two-pass SRC_IN path is incompatible with the single-drawImageRect flip path).

  **drawNineSlice:** `drawNineSlice(batch, image, frame, x, y, w, h, inset, effect?, alpha?)`
  splits a source frame into a 3×3 grid and draws each non-degenerate slice via `drawImageRect`.
  Corners draw at natural size; edges and centre stretch. Reads `batch.cullBounds` for a coarse
  AABB precheck before drawing any slices.

  **SpriteBatch.cullBounds / setCullBounds / clearCullBounds:** opt-in viewport culling bounds on
  the batch. Read by `drawNineSlice`; set via `setCullBounds(minX, minY, maxX, maxY)` (zero-alloc
  in steady state — one object allocated on first call, mutated thereafter). Disabled with
  `clearCullBounds()`.

  <!-- symbols-ok: BlendMode.Plus -->
  <!-- reason: Skia's blend-mode enum member, named because additive blending maps onto it; not a
       Flare export. -->

### Patch Changes

- 9868562: PF-2a: settle three `ecs` contracts before the freeze. Per ADR-0004.

  `Query.entities` is the zero-alloc walk — the live `readonly number[]` of matching ids, for an
  indexed loop. The built-in systems and the render system now use it; `for...of` stays as the
  convenience form, which allocates an iterator per loop and, on Hermes, a result object per entity.

  `QueryBuilder` takes the World's registration hook as a required constructor argument, so a bare
  `new QueryBuilder()` no longer compiles and `build()` always returns a query the world keeps
  populated. `world.queryBuilder()` is unchanged. The internal `_WorldQueryBuilder` subclass and
  `World._registerQuery` are gone.

  `definePrefab` documents that plain-object data is stored by reference and shared by every spawn
  (pass `() => T` for per-entity mutable state), and `Prefab.spawn(world)` drops the `overrides`
  parameter it never read.

- 2afc6d9: PF-5: settle the render-web, postfx and render surface before the freeze. Per ADR-0004.

  `createWebSurface` now returns a `WebSurface` handle — `{ canvas, ckCanvas, flush(), dispose() }` — instead of a bare `CanvasLike`. The previous return hid the CanvasKit surface, so nothing drawn through it could be presented or freed; the README presentation example now goes through the function instead of around it.

  `PostFxSurface.composite(globalIntensity?)` takes its argument optionally and writes it into the chain only when given. Every frame it used to overwrite `chain.globalIntensity`, undoing a reduced-motion scale set through `PostFxController.setMotionScale` or the a11y bridge; the README recipe that taught `composite(1)` now calls `composite()`.

  `COMPOSITE_SKSL`'s clouds branch honours `weatherDirection` with the same rotated scroll as `WEATHER_CLOUDS_SKSL`; it had stayed on the X-only scroll when the standalone shader gained a direction. Rendering changes for anyone on the composite clouds path with a non-zero direction.

  `PostFxController.triggerTimed` is required on the interface (it was always implemented). `render` no longer exports `ColorLike`, an alias nothing referenced.

- Updated dependencies [da81c97]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [0ef1aec]
  - @flare-engine/math@0.4.0
  - @flare-engine/ecs@0.4.0
  - @flare-engine/assets@0.4.0

## 0.3.1

### Patch Changes

- 1645606: Widen `makeShaderWithChildren` uniforms parameter to `Float32Array | number[]` in both `SkiaRuntimeEffectLike` (postfx) and `FrameRendererCompiledPass.shader` (render), making `PostFxRuntime` structurally assignable to `FrameRendererPostFxRuntime` without a type bridge.
- Updated dependencies [1645606]
  - @flare-engine/ecs@0.3.1
  - @flare-engine/assets@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- e271eb2: render: shader-effect + z-order correctness. water/fog/fire SkSL are now source-free procedural overlays fed real sprite resolution (previously declared an unbound `uniform shader src` child and hardcoded resolution 0 → could not render on a real backend); `SpriteBatch.flush` groups maximal consecutive runs keyed on `(image, effect, alpha, stretch)`, preserving global z-order across interleaved textures; the stretch draw path now applies sprite effects (was alpha-only) with an outline fall-back; `Camera2D` dead-zone follow no longer double-counts the target offset. `GameView` (react) now forwards the real `GameLoop.clock.elapsed` to `beginFrame` so time-driven shaders animate (was hardcoded 0).
- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

- 268f246: perf-10: stop evaluating an unresolvable global in the per-item hot loops.

  JSC has no inline cache for an unresolvable global identifier, so `typeof __DEV__ !== 'undefined' && __DEV__` costs ~270 ns **per evaluation** wherever `__DEV__` is undeclared. Measured on one machine over 1e6 evaluations: undeclared 272.5 ns, declared-false 0.7 ns, declared-true 1.2 ns, and a `globalThis` property read of an absent property 0.46 ns.

  Two hot sites now read `globalThis.__DEV__` as a property instead:

  `createFrameRenderer` — `fillXforms` evaluated the guard once per sprite per transform pass, nine times over under an outline effect. `render.flush 1000 sprites / 1 atlas` in the undeclared configuration measured 412-450 µs before and 56-88 µs after, which is the same band the declared configuration occupies.

  `Pool.release()` — once per released object, so roughly 300 evaluations a frame in a particle-heavy scene. The `Pool` **constructor** keeps the identifier form deliberately: it runs once per pool, and it is the site a bundler can constant-fold for dead-code elimination.

  React Native always defines `__DEV__`, so **RN apps were never affected and see no change**. This is a win for web/CanvasKit bundles and for any Node or Bun consumer. Runtime toggling of `globalThis.__DEV__` behaves exactly as before, and the guards remain truthiness checks, so no value that enabled a dev check before disables one now. The one behavioural difference: a bundler `define` that substitutes a bare `__DEV__` identifier no longer reaches these two sites — set `globalThis.__DEV__`, which is the contract api-specs already documents for non-RN runtimes.

  No public API, signature, or type changed.

- a3c2376: perf-3: add observability counters for allocation and transform diagnostics.

  `Pool<T>`: add `get created(): number` — cumulative factory calls from `acquire()`/`tryAcquire()` only; `prewarm()` excluded. Delta across a frame asserts zero steady-state allocation.

  `ParticlePool`: add `get created(): number` forwarding the internal `Pool`'s counter (prewarm excluded).

  `SpriteBatch`: add `get allocCount(): number` — cumulative `SpriteDrawCommand` allocations on pool-miss; 0 in steady state after warm-up.

  `Renderer.stats.drawCalls`: document as SpriteBatch flush-run count, NOT raw canvas call count; one flush run fans into 9 `drawAtlas` calls (outline), n `drawImageRect` calls (stretch), or n `drawRect` calls (zone-bg); equal to `stats.batchCount` when `SpriteBatch.flush` is the only writer (`recordDrawCall()`/`recordBatch()` are public and can diverge them).

  `resetXformCounters()` / `getXformCounters()`: `__DEV__`-gated rotated/unrotated branch counters for the `fillXforms` path in `createFrameRenderer`; counts stay 0 when `__DEV__` is falsy; reset is unconditional. They count transform writes, not sprites — an outlined run passes through `fillXforms` 9 times — and are process-global across all `createFrameRenderer` instances.

- 938ef11: Fix unconditional web postfx warn and stale version literal (WEB-7).

  **Defect 1 — unconditional warn.** `GameView` emitted `"postfx chain skipped"` on every web load
  regardless of whether a postfx binding actually existed. The blank scaffolder template configures no
  chain and still logged the warning on every load.

  **Defect 2 — stale version literal.** The warning hardcoded `"RN-Skia 2.4.18"` while the
  templates ship RN-Skia 2.6.0, so it named a version the consumer does not have.

  **Fix — `hasPostFxBinding()` predicate (`@flare-engine/render`).** `FrameRenderer` gains a new
  method `hasPostFxBinding(): boolean`. It returns `true` only when a runtime is bound, its
  `supported` flag is truthy, its `buildPass` method is present, and a chain is also bound. Crucially,
  it never calls `runtime.buildPass` — `buildPass` is the call that throws `"Not implemented on React
Native Web"` in RN-Skia's `Skia.RuntimeShaderBuilder` and
  `ImageFilter.MakeRuntimeShaderWithChildren`. The predicate is therefore safe to call on web.

  **Fix — gated warn (`@flare-engine/react`).** `GameView`'s web branch now fires the
  `console.warn` only when `bridge.hasPostFxBinding()` is true. A template with no chain loads
  silently.

  **Fix — no version literal.** The warning message no longer contains a version number. It names
  both throwing call sites — `Skia.RuntimeShaderBuilder` and
  `ImageFilter.MakeRuntimeShaderWithChildren` — and the thrown message `"Not implemented on React
Native Web"`. Those are facts the code can stand behind; the version is not.

  **Behaviour change — per-instance warn-once.** The warn-once flag moved from a module-level
  variable to a `useRef` inside `<GameView>`. The observable difference: a page that mounts two
  `<GameView>` instances each with a postfx chain will now see two warnings (one per instance) rather
  than one. This is the intended behaviour: each instance is independently informative.

### Patch Changes

- 3ab5f93: render: fix the camera-rotation unit. `Camera2D.rotation` is radians, but both Skia backends (RN-Skia `SkCanvas`, CanvasKit) take degrees, so a nonzero camera rotation was applied ~57× too small (radians treated as degrees). The `CanvasLike` / `DrawSurfaceLike` `rotate` contract is now **degrees**, forwarded verbatim everywhere; `Renderer.applyCamera` converts radians→degrees once at the single camera seam.

  render-web: the CanvasKit bridges (`createWebSurface`, `createWebSkiaModule`) forward `rotate` verbatim — now correct under the degrees contract; dropped the stale "dormant mismatch" comments.

- Updated dependencies [6a10aa9]
- Updated dependencies [47ad74f]
- Updated dependencies [b113ca3]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [a920170]
  - @flare-engine/math@0.3.0
  - @flare-engine/ecs@0.3.0
  - @flare-engine/assets@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Remove per-frame allocations from the render hot path: zone-background draws now use a pre-allocated, grow-only rect pool instead of allocating a rect per sprite per frame, and `drawAtlas`/`drawOutlined` cache their exact-length atlas slices by count instead of re-slicing every frame.

- Updated dependencies []:
  - @flare-engine/assets@0.2.1
  - @flare-engine/ecs@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Add the `DropShadowEffect` data type and `dropShadow` factory.

## 0.1.0

### Minor Changes

- Initial release.
