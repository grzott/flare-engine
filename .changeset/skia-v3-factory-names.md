---
'@flare-engine/assets': patch
'@flare-engine/postfx': patch
'@flare-engine/react': patch
'@flare-engine/render': patch
'@flare-engine/shapes': patch
'@flare-engine/ui-fx': patch
---

The Skia factory calls now also work with the names and the failure mode of `@shopify/react-native-skia` 3, which renames some factories and throws where version 2 returns `null`. The peer range has not moved, and this is not yet support for version 3: the exported module types still declare the version 2 names, and the two places that call the synchronous `makeNonTextureImage` do not use its asynchronous replacement.

- A module that has no `Surface.Make` is asked for `Surface.MakeRaster` by `createProceduralAtlas`, `bakeShapeAtlas`, `renderShapesToImage` and the downscale step of `captureView` in `@flare-engine/ui-fx/fx`. One that has no `Image.MakeImageFromEncoded` is asked for `Image.MakeFromEncoded` by `decodeImage`. A module that has the version 2 name is called through it, as before.
- A factory that throws gets the outcome its `null` already had. `createProceduralAtlas` and `bakeShapeAtlas` throw the error they threw for `null`, with the same message. `renderShapesToImage` returns `null`. `captureView` resolves `null`. `createSceneSurfaceCache` and `createSceneCapture` return `null` for that frame and ask again on the next, and so does the native capture of `GameView`. `createPostFxRuntime` warns once for that effect and skips its pass. The frame renderer draws a water, fog or fire sprite without its shader and skips a zone background.

Two things change on version 2, both on native, where `Path.MakeFromSVGString` and `RuntimeEffect.Make` throw already while the web returns `null`:

- A `PathSpec` whose `d` is malformed is skipped, as it is on the web. Before, it threw out of `drawShape`, so one such path failed the whole `bakeShapeAtlas`. Its cell is still in the atlas, and stays transparent.
- A built-in shader that does not compile is skipped by `createPostFxRuntime` and by the frame renderer, as it is on the web. Before, the error left `compile` or the draw call (#835).

<!-- symbols-ok: Surface.Make, Surface.MakeRaster, Image.MakeImageFromEncoded, Image.MakeFromEncoded, Path.MakeFromSVGString, RuntimeEffect.Make -->
