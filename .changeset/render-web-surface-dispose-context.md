---
'@flare-engine/render-web': patch
---

`WebSurface.dispose()` now releases the GPU context and the WebGL context handle its surface was made on, as well as the surface. Before, `createWebSurface` made the surface with CanvasKit's `MakeWebGLCanvasSurface`, which makes a context handle and a GPU context on every call and returns neither, so `dispose()` could delete only the surface: each surface made and disposed left one of each behind for the life of the page. That includes every resize, since a `WebSurface` is resized by disposing it and making a new one.

`createWebSurface` now makes the three itself (`GetWebGLContext`, `MakeWebGLContext`, `MakeOnScreenGLSurface`), as `createPostFxSurface` does. A second `dispose()` is still a no-op, and a disposed surface's `<canvas>` can be given to `createWebSurface` again. Two cases that used to be CanvasKit's now follow what `createWebSurface` documents, a `null` return:

- A canvas that gives no WebGL context returns `null`. `MakeWebGLCanvasSurface` threw there.
- A WebGL context no surface can be made on returns `null`, with the context released. `MakeWebGLCanvasSurface` replaced the `<canvas>` in the document with a copy and returned a CPU surface on the copy.

The surface is made in `ColorSpace.SRGB`, the colour space `MakeWebGLCanvasSurface` documents as its default (#1025).

<!-- symbols-ok: MakeWebGLCanvasSurface, MakeWebGLContext, MakeOnScreenGLSurface, ColorSpace.SRGB -->
