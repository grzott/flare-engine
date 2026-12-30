import type { SkImageLike } from '@flare-engine/assets';
import type { FrameRendererCompiledPass } from '@flare-engine/render';
import { type ContextLossTarget, createContextLossWatch } from './context-loss.js';
import type { WebPostFxCompositor } from './web-postfx.js';

/**
 * Structural offscreen surface — the subset `GameView`'s scene capture needs.
 * Declared locally so this module does not depend on RN-Skia's concrete types.
 */
export interface SceneSurfaceLike<TImage = SkImageLike> {
  getCanvas(): SceneSurfaceCanvasLike;
  makeImageSnapshot(): TImage;
  flush(): void;
}

/** The canvas subset used when capturing a frame's picture and compositing postfx over it. */
export interface SceneSurfaceCanvasLike {
  drawPicture(picture: unknown): void;
  drawRect(rect: { x: number; y: number; width: number; height: number }, paint: unknown): void;
}

/** Structural Skia module — only the offscreen-surface factory is needed. */
export interface SceneSurfaceModuleLike<TImage = SkImageLike> {
  Surface: {
    MakeOffscreen(width: number, height: number): SceneSurfaceLike<TImage> | null;
  };
}

/** A size-keyed offscreen surface holder. */
export interface SceneSurfaceCache<TImage = SkImageLike> {
  /**
   * The surface for this viewport size, allocating only when the size actually
   * changed or the surface's WebGL context was lost. Returns null for a
   * zero-sized viewport, or when Skia refuses the allocation.
   */
  acquire(width: number, height: number): SceneSurfaceLike<TImage> | null;
  /** Release the live surface. Safe to call repeatedly. */
  dispose(): void;
}

/**
 * `Symbol.dispose` is not in this project's ES2022 lib, so the well-known
 * symbol is looked up at runtime instead of written as a computed key.
 */
const DISPOSE = (Symbol as unknown as { dispose?: symbol }).dispose;

/**
 * Release an RN-Skia wrapper through its `Symbol.dispose` method, or through its plain `dispose()`
 * when the runtime or the object has no such method; a no-op for null or non-disposable values.
 */
export function releaseSkiaObject(target: unknown): void {
  if (target === null || target === undefined) return;
  const bySymbol = DISPOSE === undefined ? undefined : (target as Record<symbol, unknown>)[DISPOSE];
  if (typeof bySymbol === 'function') {
    (bySymbol as () => void).call(target);
    return;
  }
  // RN-Skia's web wrappers keep a working dispose() in a browser without Symbol.dispose.
  const byName = (target as { dispose?: unknown }).dispose;
  if (typeof byName === 'function') {
    (byName as () => void).call(target);
  }
}

/** The CanvasKit calls through which RN-Skia's web `MakeOffscreen` turns its canvas into a context. */
interface WebGLContextMaker {
  GetWebGLContext(canvas: ContextLossTarget, ...rest: unknown[]): unknown;
  MakeWebGLContext?(...args: unknown[]): unknown;
  deleteContext?(handle: unknown): void;
}

/** The WebGL calls that give a context back to the browser. */
interface LosableContext {
  isContextLost?(): boolean;
  getExtension?(name: string): { loseContext?(): void } | null;
}

/**
 * What one `MakeOffscreen` call built besides its surface: the canvas, CanvasKit's handle for the
 * canvas's WebGL context, and the GPU context on that handle.
 */
interface CaptureContext {
  canvas: ContextLossTarget | null;
  handle: unknown;
  gpu: unknown;
}

/**
 * A copy of RN-Skia's web surface factory that records what each `MakeOffscreen` builds.
 *
 * `MakeOffscreen` keeps its canvas, context handle and GPU context in locals and returns only the
 * surface, but makes them through `this.CanvasKit.GetWebGLContext` and `MakeWebGLContext`. The copy
 * inherits everything and overrides only those two fields, so RN-Skia's own factory and the app's
 * CanvasKit stay as they are. A factory without the first field comes back unchanged: its surfaces
 * work, a loss of their context goes unseen, and nothing of theirs is released here.
 */
function reportContexts<TFactory extends object>(
  factory: TFactory,
  made: CaptureContext,
  onCanvas: (canvas: ContextLossTarget) => void,
): WebGLContextMaker | null {
  const canvasKit = (factory as { CanvasKit?: Partial<WebGLContextMaker> }).CanvasKit;
  if (typeof canvasKit?.GetWebGLContext !== 'function') return null;
  const maker = canvasKit as WebGLContextMaker;
  return Object.create(maker, {
    GetWebGLContext: {
      value: (canvas: ContextLossTarget, ...rest: unknown[]): unknown => {
        made.canvas = canvas;
        onCanvas(canvas);
        made.handle = maker.GetWebGLContext(canvas, ...rest);
        return made.handle;
      },
    },
    MakeWebGLContext: {
      value: (...args: unknown[]): unknown => {
        made.gpu = maker.MakeWebGLContext?.(...args);
        return made.gpu;
      },
    },
  });
}

/**
 * Give back what `made` holds, and empty it. The GPU context makes its handle current to delete
 * itself, so the handle goes after it, as in `createWebSurface` of `@flare-engine/render-web`.
 * The browser counts a WebGL context until its canvas is collected or the context is lost, so the
 * context is lost last. A context that is already lost is left as it is.
 */
function releaseContext(maker: WebGLContextMaker | null, made: CaptureContext): void {
  const { canvas, handle, gpu } = made;
  made.canvas = null;
  made.handle = undefined;
  made.gpu = undefined;
  (gpu as { delete?(): void } | null | undefined)?.delete?.();
  if (!handle) return;
  maker?.deleteContext?.(handle);
  const getContext = (canvas as { getContext?(type: string): LosableContext | null } | null)
    ?.getContext;
  if (typeof getContext !== 'function') return;
  // A canvas answers with the context it already has, and with null for the other type.
  const gl = getContext.call(canvas, 'webgl2') ?? getContext.call(canvas, 'webgl');
  if (gl?.isContextLost?.() === false) gl.getExtension?.('WEBGL_lose_context')?.loseContext?.();
}

/**
 * Reuse one offscreen surface across frames instead of allocating per frame.
 *
 * On **web** this is a correctness requirement, not an optimisation. RN-Skia's
 * web `MakeOffscreen` builds a fresh `OffscreenCanvas` and a fresh WebGL
 * context on every call and releases neither; Chrome caps a page at 16 live
 * WebGL contexts and evicts the oldest, which is the on-screen `<Canvas>`.
 * A per-frame allocation therefore kills the visible canvas within ~16 frames
 * while the game loop keeps running — the app looks alive and paints nothing.
 * Measured and written up in docs/plans/web-target-2026-08.md §12.
 *
 * That cap can also take this surface's own context, as can a GPU reset. Everything drawn into it
 * then reads back blank, so the first `acquire` after a loss builds a new surface (#605).
 *
 * A new size needs a new surface too, so the cache releases the context of the surface it replaces
 * (#1104). It does so after the loss watch is off that canvas, or the release would look like a loss
 * and start a rebuild.
 */
export function createSceneSurfaceCache<TImage>(
  Skia: SceneSurfaceModuleLike<TImage>,
): SceneSurfaceCache<TImage> {
  let surface: SceneSurfaceLike<TImage> | null = null;
  let currentWidth = 0;
  let currentHeight = 0;
  const made: CaptureContext = { canvas: null, handle: undefined, gpu: undefined };

  const dispose = (): void => {
    lossWatch.detach();
    releaseSkiaObject(surface);
    surface = null;
    currentWidth = 0;
    currentHeight = 0;
    releaseContext(maker, made);
  };
  const lossWatch = createContextLossWatch(dispose);
  const maker = reportContexts(Skia.Surface, made, lossWatch.attach);
  const factory: SceneSurfaceModuleLike<TImage>['Surface'] =
    maker === null ? Skia.Surface : Object.create(Skia.Surface, { CanvasKit: { value: maker } });

  return {
    acquire(width: number, height: number): SceneSurfaceLike<TImage> | null {
      if (width <= 0 || height <= 0) return null;
      lossWatch.flush();
      if (surface !== null && currentWidth === width && currentHeight === height) {
        return surface;
      }
      dispose();
      // A refused allocation is null on react-native-skia 2 and a throw on 3.
      let next: SceneSurfaceLike<TImage> | null;
      try {
        next = factory.MakeOffscreen(width, height);
      } catch {
        next = null;
      }
      if (next === null) {
        // RN-Skia may have made a context before it gave up.
        dispose();
        return null;
      }
      surface = next;
      currentWidth = width;
      currentHeight = height;
      return surface;
    },
    dispose,
  };
}

/** A snapshot that can be detached from its GL context (RN-Skia web SkImage). */
interface DetachableImage<TImage> {
  makeNonTextureImage?(): TImage;
}

/** Per-frame scene capture over a reused surface. */
export interface SceneCapture<TImage> {
  /**
   * Draw `picture` into the reused surface, run `passes` over it in place when
   * a compositor was supplied, and return an image detached from that surface's
   * GL context. Returns null for a zero-sized viewport, and for the frames a new
   * size is held back; the caller keeps showing the image it has.
   */
  capture(
    picture: unknown,
    width: number,
    height: number,
    passes?: readonly FrameRendererCompiledPass[],
  ): TImage | null;
  /** Release the surface, the frame images still held, and the compositor. */
  dispose(): void;
}

/**
 * Options for `createSceneCapture`.
 *
 * `nonTextureImage` defaults to `true` (web semantics: call
 * `makeNonTextureImage()` to copy the snapshot off the surface's GL context so
 * the on-screen canvas can sample it).
 *
 * **This factory is web-only since XR-1c.** An earlier revision said the
 * snapshot "is a true copy on native", so `false` was safe there. That is
 * wrong: the native snapshot is GPU-backed and belongs to whichever context
 * created the surface. What actually makes it sampleable is building the
 * surface on the **UI thread**, which `game-view.tsx` does through
 * `scheduleOnUI`, not through a call into this module. Passing `false` here on native
 * yields a black frame; passing `true` fixes it only by forcing a per-frame
 * GPU→CPU readback. Verified on a Pixel 7 — external-review-2026-08.md §11.4b.
 *
 * `retentionDepth` defaults to 3 — the web-measured minimum, and the only
 * platform this runs on.
 *
 * `postfx` runs the passes `capture` receives over the surface before the
 * snapshot; the capture owns it and `dispose()` disposes it.
 */
export interface SceneCaptureOptions<TImage = SkImageLike> {
  nonTextureImage?: boolean;
  retentionDepth?: number;
  postfx?: WebPostFxCompositor<TImage>;
}

/**
 * Capture the scene into a reused offscreen surface, releasing Skia objects as
 * it goes.
 *
 * Two leaks have to be avoided here, and both were measured in a browser
 * (docs/plans/web-target-2026-08.md §12):
 *
 * 1. **Per-frame surfaces.** RN-Skia's web `MakeOffscreen` builds an
 *    `OffscreenCanvas` + WebGL context per call and releases neither; Chrome
 *    caps a page at 16 live contexts and evicts the on-screen canvas. Hence the
 *    surface cache.
 * 2. **Per-frame images.** `makeNonTextureImage()` reads the whole viewport back
 *    into the wasm heap. Leaving old CPU images unreleased exhausts that heap.
 *    A single-slot release strategy is not enough: RN-Skia's web `<Canvas>`
 *    paints on its own rAF, which fires *after* the capture, so the image handed
 *    to React on frame N is still in use when frame N+1 runs. Releasing it
 *    immediately causes `BindingError: Cannot pass deleted object as a pointer of
 *    type Image const*` from `JsiSkImage.width` every frame and a blank canvas.
 *    Measured at 2560×1215 / Chrome (WEB-3):
 *      hold=1 (one slot — what shipped at WEB-2) → blank, BindingError every frame
 *      hold=2                                     → blank
 *      hold=3                                     → 1378 frames, zero errors
 *    A FIFO ring of depth 3 is the measured minimum.
 *
 * The snapshot is released as soon as it has been copied. Frame images are
 * released once the ring exceeds depth 3, ensuring the canvas's rAF always has
 * a live image to paint from.
 *
 * The postfx chain runs **here, in place**, for the same reasons: the `postfx`
 * compositor draws each pass back over this one surface between the picture
 * and the snapshot (Skia's copy-on-write keeps each pass's snapshot valid), so
 * the chain costs no second surface or WebGL context, and the image RN-Skia's
 * `<Image>` draws is already filtered — no shader node (the per-paint leak of
 * §14) is ever mounted on web.
 *
 * **A new size is held back** (#1104). Dragging a window edge gives a new size on most frames, and
 * each one would cost a surface and a WebGL context. While a surface exists, `capture` returns null
 * for a different size until that size has come for `RESIZE_STABLE_FRAMES` more frames in a row, and
 * for at most `RESIZE_MAX_HELD_FRAMES` frames while the size keeps changing. The first surface, and
 * one rebuilt at the same size after a lost context, are made at once.
 */
const RESIZE_STABLE_FRAMES = 2;
const RESIZE_MAX_HELD_FRAMES = 10;

export function createSceneCapture<TImage>(
  Skia: SceneSurfaceModuleLike<TImage>,
  opts?: SceneCaptureOptions<TImage>,
): SceneCapture<TImage> {
  const useNonTexture = opts?.nonTextureImage ?? true;
  const retentionDepth = opts?.retentionDepth ?? 3;
  const postfx = opts?.postfx ?? null;
  const surfaces = createSceneSurfaceCache(Skia);
  const ring: TImage[] = [];
  // The size of the surface in use (0 when there is none), then the size waiting to replace it.
  let surfaceWidth = 0;
  let surfaceHeight = 0;
  let nextWidth = 0;
  let nextHeight = 0;
  let stableFrames = 0;
  let heldFrames = 0;

  return {
    capture(
      picture: unknown,
      width: number,
      height: number,
      passes?: readonly FrameRendererCompiledPass[],
    ): TImage | null {
      if (width <= 0 || height <= 0) return null;
      if (surfaceWidth !== 0 && (width !== surfaceWidth || height !== surfaceHeight)) {
        stableFrames = width === nextWidth && height === nextHeight ? stableFrames + 1 : 0;
        nextWidth = width;
        nextHeight = height;
        if (stableFrames < RESIZE_STABLE_FRAMES && heldFrames < RESIZE_MAX_HELD_FRAMES) {
          heldFrames++;
          return null;
        }
      }
      nextWidth = 0;
      nextHeight = 0;
      heldFrames = 0;
      const surface = surfaces.acquire(width, height);
      surfaceWidth = surface === null ? 0 : width;
      surfaceHeight = height;
      if (surface === null) return null;

      surface.getCanvas().drawPicture(picture);
      surface.flush();
      if (postfx !== null && passes !== undefined && passes.length > 0) {
        postfx.composite(surface, passes, width, height);
      }

      const snapshot = surface.makeImageSnapshot();
      const detachable = snapshot as DetachableImage<TImage>;
      const detached =
        useNonTexture && detachable.makeNonTextureImage
          ? detachable.makeNonTextureImage()
          : snapshot;

      if (detached !== snapshot) releaseSkiaObject(snapshot);
      ring.push(detached);
      if (ring.length > retentionDepth) {
        releaseSkiaObject(ring.shift()!);
      }
      return detached;
    },
    dispose(): void {
      for (const img of ring) {
        releaseSkiaObject(img);
      }
      ring.length = 0;
      surfaceWidth = 0;
      nextWidth = 0;
      heldFrames = 0;
      surfaces.dispose();
      postfx?.dispose();
    },
  };
}
