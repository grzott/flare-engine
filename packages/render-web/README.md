# @flare-engine/render-web

CanvasKit-backed web renderer for `@flare-engine/render`. Provides a WebGL surface, a frame-renderer module wired to CanvasKit primitives, and a post-processing surface with a full ping-pong shader pipeline.

## Install

```sh
bun add @flare-engine/render-web canvaskit-wasm
```

`canvaskit-wasm` is an optional peer dependency — only required in web environments.

## Entry points

### `loadCanvasKit` — `loader.ts`

Loads the CanvasKit WASM binary and returns a ready `CanvasKit` instance. Takes the URL/path to the `canvaskit.wasm` binary (required), an optional `onProgress(fraction)` download callback, and an optional `LoadCanvasKitOptions` (`stallMs`, default 15000; `deadlineMs`, default 45000) bounding the load.

The URL must serve the **full** binary, `canvaskit-wasm/bin/full/canvaskit.wasm`. The loader imports the full glue (`canvaskit-wasm/bin/full/canvaskit.js`), and the package's other binary, `canvaskit-wasm/bin/canvaskit.wasm`, does not load with it.

```ts
import { loadCanvasKit } from '@flare-engine/render-web';

// '/canvaskit.wasm' serves a copy of canvaskit-wasm/bin/full/canvaskit.wasm.
const kit = await loadCanvasKit('/canvaskit.wasm', undefined, { stallMs: 10_000, deadlineMs: 30_000 });
```

With Vite, import the binary's URL instead of copying the file:

```ts no-check
import wasmUrl from 'canvaskit-wasm/bin/full/canvaskit.wasm?url';
import { loadCanvasKit } from '@flare-engine/render-web';

const kit = await loadCanvasKit(wasmUrl);
```

If the load rejects with a value that is not an `Error` — the full glue rejected with the number `Infinity` when given the non-full binary — `loadCanvasKit` rejects with an `Error` instead. Its message names the likely cause (the served `canvaskit.wasm` does not match the full glue) and the file to serve, and its `cause` is the original value. A rejection that is already an `Error` is passed through unchanged.

If the server answers with a status that is not 2xx, `loadCanvasKit` rejects with an `Error` naming the URL and the status (for example `loadCanvasKit: GET /canvaskit.wasm returned 404`), without calling `onProgress` or retrying through CanvasKit's own loader.

A successful load is cached — later calls with the same URL return the same instance. A later call with a different URL, while a load is in flight or has succeeded, rejects with an `Error` naming both URLs; the URLs are compared as exact strings. A **failed** load is not cached: a later call, with any URL, retries from scratch instead of being stranded on the earlier rejection.

### `createWebSurface` — `web-surface.ts`

Creates a WebGL-backed `CanvasKit` surface from an `HTMLCanvasElement` and returns a `WebSurface` handle: `canvas` (a `CanvasLike` for `Renderer.setCanvas()`), `ckCanvas` (the same on-screen canvas as CanvasKit's `Canvas`, for `drawPicture`), `flush()` and `dispose()`. Nothing appears on screen until `flush()`. Returns `null` when WebGL is unavailable.

```ts
import type { CanvasKit } from 'canvaskit-wasm';
import { createWebSurface } from '@flare-engine/render-web';

declare const kit: CanvasKit;
declare const canvasEl: HTMLCanvasElement;

const web = createWebSurface(kit, canvasEl);
if (!web) throw new Error('WebGL unavailable');

// ...draw through web.canvas / web.ckCanvas each frame...
web.flush();    // present

// Teardown:
web.dispose();
```

### `createWebFrameRenderer` — `web-frame-renderer.ts`

Returns a `FrameRenderer` backed by CanvasKit — the web counterpart of `createSkiaFrameRenderer` from `@flare-engine/react`. It is `createFrameRenderer(createWebSkiaModule(kit))` from `@flare-engine/render` in one call. It records a frame and stops there: replaying the `endFrame()` picture onto a surface, flushing, and deleting the picture are yours. Pair it with `createWebSurface` or `createPostFxSurface`.

```ts
import type { CanvasKit } from 'canvaskit-wasm';
import type { SkImageLike } from '@flare-engine/assets';
import type { SpriteDrawCommand } from '@flare-engine/render';
import { createWebFrameRenderer, createWebSurface } from '@flare-engine/render-web';

declare const kit: CanvasKit;
declare const width: number;
declare const height: number;
declare const atlasImage: SkImageLike;
declare const commands: SpriteDrawCommand[];
declare const canvasEl: HTMLCanvasElement;

// Once:
const renderer = createWebFrameRenderer(kit);
const web = createWebSurface(kit, canvasEl);
if (!web) throw new Error('WebGL unavailable');
const canvas = web.ckCanvas;

// Each frame:
renderer.beginFrame(width, height, 0, 1);
renderer.drawAtlas(atlasImage, commands);
const picture = renderer.endFrame();
// endFrame() returns the backend-neutral PictureLike; cast to CanvasKit's Picture to present.
// The caller owns the picture: delete it once drawn, or each frame leaks a WASM-side object.
if (picture) {
  const ckPicture = picture as Parameters<typeof canvas.drawPicture>[0];
  canvas.drawPicture(ckPicture);
  ckPicture.delete();
}
web.flush();
```

### `createWebSkiaModule` — `web-skia-module.ts`

Adapts a `CanvasKit` instance into the `FrameRendererModule` interface consumed by `@flare-engine/render`'s `createFrameRenderer`. Wraps `PictureRecorder`, `Paint`, `RSXform`, `XYWHRect`, and shader helpers.

`createWebFrameRenderer(kit)` does the composition below for you. Compose by hand, as here, only when you need the `FrameRendererModule` itself — to wrap it before it reaches `createFrameRenderer`, say.

```ts
import type { CanvasKit } from 'canvaskit-wasm';
import type { SkImageLike } from '@flare-engine/assets';
import type { SpriteDrawCommand } from '@flare-engine/render';
import { createWebSkiaModule, createWebSurface } from '@flare-engine/render-web';
import { createFrameRenderer } from '@flare-engine/render';

declare const kit: CanvasKit;
declare const width: number;
declare const height: number;
declare const atlasImage: SkImageLike;
declare const commands: SpriteDrawCommand[];
declare const canvasEl: HTMLCanvasElement;

const mod = createWebSkiaModule(kit);
const renderer = createFrameRenderer(mod);

// Present onto a WebGL-backed CanvasKit surface.
const web = createWebSurface(kit, canvasEl);
if (!web) throw new Error('WebGL unavailable');
const canvas = web.ckCanvas;

renderer.beginFrame(width, height, 0, 1);
renderer.drawAtlas(atlasImage, commands);
const picture = renderer.endFrame();
// endFrame() returns the backend-neutral PictureLike; cast to CanvasKit's Picture to present.
// The caller owns the picture: delete it once drawn, or each frame leaks a WASM-side object.
if (picture) {
  const ckPicture = picture as Parameters<typeof canvas.drawPicture>[0];
  canvas.drawPicture(ckPicture);
  ckPicture.delete();
}
web.flush();
```

### `createWebShapeSkia` — `web-shape-skia.ts`

Adapts a `CanvasKit` instance into the `Skia` handle `@flare-engine/shapes` draws through, so `bakeShapeAtlas` can rasterize a shape atlas on web. Its `Surface.Make(width, height)` is CanvasKit's offscreen CPU surface (`kit.MakeSurface`), so the bake needs no WebGL context.

```ts
import type { CanvasKit } from 'canvaskit-wasm';
import { createWebShapeSkia } from '@flare-engine/render-web';
import { bakeShapeAtlas, type ShapeSpec } from '@flare-engine/shapes';

declare const kit: CanvasKit;
declare const specs: ShapeSpec[];

const atlas = bakeShapeAtlas(createWebShapeSkia(kit), specs, window.devicePixelRatio);
// atlas.image / atlas.sheet draw through SpriteBatch like any other atlas.
```

CanvasKit objects are not garbage-collected. The handle keeps track of the paints and paths it creates and frees them when a surface is disposed, which `bakeShapeAtlas` does after taking its snapshot; the atlas image is yours to `delete()` when you drop the atlas. The handle is meant for baking: calling `drawShape` with it every frame, with no surface to dispose, accumulates those objects.

### `createPostFxSurface` — `postfx-surface.ts`

Creates a `PostFxSurface` that owns an offscreen scene canvas, a ping-pong intermediate, and an onscreen WebGL surface. At `composite()` time it runs the caller-supplied `EffectChain` through compiled SkSL shaders and blits the result to screen.

```ts
import type { Canvas, CanvasKit } from 'canvaskit-wasm';
import { createPostFxSurface } from '@flare-engine/render-web';
import { EffectChain, createVignette, createBloom } from '@flare-engine/postfx';

declare const kit: CanvasKit;
declare const canvasEl: HTMLCanvasElement;
declare const newW: number;
declare const newH: number;
declare function drawHud(canvas: Canvas): void;

const chain = new EffectChain();
chain.add(createVignette('vig', { intensity: 0.6, radius: 0.8 }));
chain.add(createBloom('bloom', { threshold: 0.5, intensity: 0.9 }));

const surface = createPostFxSurface(kit, canvasEl, chain);
if (!surface) throw new Error('WebGL unavailable');

// Game loop:
surface.clear([0, 0, 0]);
// ...draw to surface.sceneCanvas()...
surface.composite();        // runs the shader chain at chain.globalIntensity, presents to onscreenCanvas()

// Draw crisp overlays AFTER composite() but BEFORE flush(). Null while the context is lost.
const overlay = surface.onscreenCanvas();
if (overlay) drawHud(overlay);

surface.flush();            // present the frame

// On resize — newW / newH are device pixels you measure yourself; see "Sizing" below:
surface.resize(newW, newH);
surface.clear([0, 0, 0]);

// Teardown:
surface.dispose();
```

Pass an empty `new EffectChain()` for a zero-overhead passthrough (no shader compilation).

`composite()` reads `chain.globalIntensity` — the value `EffectChain.setGlobalIntensity`, `PostFxController.setMotionScale` and the `@flare-engine/a11y` bridge write — so a reduced-motion scale holds from frame to frame. Pass `composite(k)` only when you mean to write a new global intensity into the chain; calling `composite(1)` every frame would undo the a11y setting before the pass reads it.

### Context loss and restore

`sceneCanvas()` and `onscreenCanvas()` return `Canvas | null` — both are `null` while the WebGL context is lost. `PostFxSurface` self-heals: on `webglcontextlost` it marks itself lost and stops touching GPU objects (`clear`/`fadeTrail`/`composite`/`flush` become no-ops); on `webglcontextrestored` it rebuilds the context and surfaces on the same canvas and re-clears to the last background. Poll `isLost()` to drive a host-side fallback while recovery is pending:

```ts
import type { PostFxSurface } from '@flare-engine/render-web';

declare const surface: PostFxSurface;
declare function showStaticFallback(): void;

if (surface.isLost()) showStaticFallback();
```

`isLost()` is also `true` after a `resize()` to a size the GPU cannot allocate, such as a backing store larger than its largest render target. No restore event follows that one: the surface holds no GPU objects until a later `resize()` to a size the GPU can allocate, which rebuilds them and re-clears to the last background. `createPostFxSurface` returns `null` when the size it is created at cannot be allocated.

`dispose()` frees the GPU objects and removes the context listeners; a second call does nothing.

## Sizing

The caller owns the canvas size. Nothing in this package watches `devicePixelRatio` or the element's size.

Both surfaces take their size from the canvas's backing store — `canvas.width` and `canvas.height`, in device pixels — at the moment they are created. Size the backing store to the element's CSS size times `window.devicePixelRatio` before creating a surface; a backing store left at the CSS size is stretched by the browser and looks blurry on a HiDPI screen. Draw coordinates are backing-store pixels too.

Give the element its CSS size from your layout (`width: 100%`, say). A canvas with no CSS size takes its layout size from its backing store, so resizing the backing store would resize the element.

After that, keep the backing store in step yourself: watch the element with a `ResizeObserver`, watch `devicePixelRatio` with a `matchMedia` resolution query (it changes on browser zoom and when the window moves to another screen), and call `resize()`:

```ts
import type { PostFxSurface } from '@flare-engine/render-web';

declare const surface: PostFxSurface;
declare const canvasEl: HTMLCanvasElement;

function syncSize(): void {
  const dpr = window.devicePixelRatio;
  const w = Math.max(1, Math.round(canvasEl.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvasEl.clientHeight * dpr));
  if (w === surface.width && h === surface.height) return;
  surface.resize(w, h);       // sets canvasEl.width / height and rebuilds the surfaces
  surface.clear([0, 0, 0]);   // resize() does not clear
}

const observer = new ResizeObserver(syncSize);
observer.observe(canvasEl);

// A resolution query matches one ratio, so build a new query after each change.
let stopDprWatch = (): void => {};
function watchDpr(): void {
  const query = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  const onChange = (): void => {
    syncSize();
    watchDpr();
  };
  query.addEventListener('change', onChange, { once: true });
  stopDprWatch = () => query.removeEventListener('change', onChange);
}
watchDpr();
syncSize();

// Teardown:
observer.disconnect();
stopDprWatch();
```

`PostFxSurface.resize(width, height)` takes device pixels, floors them, and treats anything below 1 as 1. `WebSurface` has no `resize()`: set `canvas.width` and `canvas.height`, `dispose()` the old surface, and call `createWebSurface` again.

## Architecture notes

- `@flare-engine/postfx` is backend-neutral; `render-web` provides the CanvasKit shim (`SkiaPostFxModuleLike`) that routes `RuntimeEffect.Make` to CanvasKit.
- The ping-pong loop is allocation-free in the hot path: the children array and rect scratch buffer are pre-allocated at surface creation.
- `buildPass` is called every frame (no memoization) because `EffectChain` has no mutation signal. The runtime returns the same pass array and rewrites its uniform buffers in place, so that call allocates nothing while the set of enabled effects is unchanged.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md) and [architecture](https://github.com/grzott/flare-engine/blob/main/docs/design/architecture.md) for the full rendering pipeline.

## License

Apache-2.0
