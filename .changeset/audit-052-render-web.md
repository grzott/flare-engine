---
'@flare-engine/render-web': patch
---

Three fixes to `PostFxSurface` and one to `createWebShapeSkia`.

- **A size the GPU cannot allocate no longer throws out of `createPostFxSurface` or `resize()`.** Both make their offscreen surfaces with CanvasKit's `Surface.makeSurface` and expected `null` from it on failure, but in canvaskit-wasm 0.42 it throws. `createPostFxSurface` threw where it documents `null`, without releasing the WebGL context it had made. `resize()` threw with two deleted surfaces still held, so `isLost()` stayed `false` and the next `sceneCanvas()` threw too. A throw is now treated as the `null` it stands for: `createPostFxSurface` returns `null` with everything released, and a failed `resize()` leaves the surface with `isLost()` true and no GPU objects.
- **A `resize()` that could not allocate is no longer permanent.** After one, every later `resize()` returned early, waiting for a `webglcontextrestored` event that never comes, because the context was released and not lost. The next `resize()` to a size the GPU can allocate now rebuilds the context and the surfaces and clears the scene to the last `clear()` colour, as a restore does. The same holds after a restore that could not allocate. While the browser has the context lost, `resize()` still only records the size for the restore.
- **A second `PostFxSurface.dispose()` does nothing.** It deleted its two paints again, which CanvasKit refuses with a `BindingError`. `WebSurface.dispose()` already allowed a second call.
- **`createWebShapeSkia` frees the pixels of the surface a bake is drawn on.** Its `Surface.Make` uses CanvasKit's `MakeSurface`, which allocates the pixel buffer itself, and the surface was freed with `delete()`, which leaves that buffer on the WASM heap. Every `bakeShapeAtlas` left 4 bytes per atlas pixel behind for the life of the page. The surface is now freed with CanvasKit's own `dispose()`, which frees the buffer too, or with `delete()` on a CanvasKit that has no `dispose()`. The atlas image is a copy and is not affected.

<!-- symbols-ok: Surface.makeSurface, Surface.Make, MakeSurface, BindingError -->
