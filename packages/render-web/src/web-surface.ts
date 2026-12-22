import { argbToFloat4Into } from '@flare-engine/math';
import type { CanvasLike } from '@flare-engine/render';
import type { CanvasKit, Canvas as CKCanvas, Surface } from 'canvaskit-wasm';

/**
 * A WebGL-backed CanvasKit surface for one `<canvas>` element.
 *
 * `canvas` is the `CanvasLike` view for `Renderer.setCanvas()`; `ckCanvas` is
 * the same on-screen canvas as CanvasKit sees it, for presenting a frame
 * picture with `drawPicture`. Nothing appears on screen until `flush()`.
 */
export interface WebSurface {
  /** `CanvasLike` view of the on-screen canvas — pass to `Renderer.setCanvas()`. */
  readonly canvas: CanvasLike;
  /** The same on-screen canvas as CanvasKit's `Canvas`, for `drawPicture` and other CK draws. */
  readonly ckCanvas: CKCanvas;
  /** Present everything drawn since the last flush. */
  flush(): void;
  /**
   * Free the GPU surface, its GPU context and the context handle. `flush()` becomes a no-op; the
   * canvases must not be used afterwards. The `<canvas>` element can be given to
   * `createWebSurface` again.
   */
  dispose(): void;
}

// Pre-allocated scratch buffer for unpacking packed-ARGB → Float32Array [r,g,b,a].
const clearScratch = new Float32Array(4);

/**
 * Create a `WebSurface` for the given `<canvas>` element.
 *
 * Returns `null` when WebGL is unavailable (e.g. headless test environments).
 * Callers should fall back to a CPU surface in that case.
 *
 * Sizing is the caller's: the surface takes its size from `canvas.width` and
 * `canvas.height` (the backing store, in device pixels) at creation, and
 * nothing here watches `devicePixelRatio` or the element's size. Set the
 * backing store to the element's CSS size times `devicePixelRatio` first. A
 * `WebSurface` has no `resize()`: when the element's size or the ratio changes
 * (a `ResizeObserver`, a `matchMedia` resolution query), set the backing store
 * again, `dispose()` this surface and create a new one.
 */
export function createWebSurface(kit: CanvasKit, canvas: HTMLCanvasElement): WebSurface | null {
  // Made step by step rather than with `MakeWebGLCanvasSurface`: that makes the same context
  // handle and GPU context, and hands back neither, so `dispose()` could not release them.
  const ctxHandle = kit.GetWebGLContext(canvas);
  if (!ctxHandle) return null;
  const grContext = kit.MakeWebGLContext(ctxHandle);
  if (!grContext) {
    kit.deleteContext(ctxHandle);
    return null;
  }
  let surface: Surface | null = kit.MakeOnScreenGLSurface(
    grContext,
    canvas.width,
    canvas.height,
    kit.ColorSpace.SRGB,
  );
  if (!surface) {
    grContext.delete();
    kit.deleteContext(ctxHandle);
    return null;
  }
  const ck = surface.getCanvas();
  return {
    canvas: {
      save: () => ck.save(),
      restore: () => ck.restore(),
      translate: (x, y) => ck.translate(x, y),
      scale: (sx, sy) => ck.scale(sx, sy),
      // CanvasLike.rotate is degrees (contract); CanvasKit Canvas.rotate takes degrees — pass-through.
      rotate: (degrees, cx, cy) => ck.rotate(degrees, cx, cy),
      clear: (color) => {
        argbToFloat4Into(clearScratch, color);
        ck.clear(clearScratch);
      },
    },
    ckCanvas: ck,
    flush() {
      surface?.flush();
    },
    dispose() {
      if (!surface) return;
      surface.delete();
      surface = null;
      // The GPU context makes its handle current to delete itself, so the handle goes last.
      grContext.delete();
      kit.deleteContext(ctxHandle);
    },
  };
}
