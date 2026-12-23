import { createWebSurface, type WebSurface } from '@flare-engine/render-web';
import type { CanvasKit, Canvas as CKCanvas, Image as CKImage, Paint } from 'canvaskit-wasm';
import type { Vec2Out } from '../core/conventions';
import { isDevelopment } from '../core/dev';
import type { RectLike } from '../core/placement';
import type { SnapshotPreset } from '../core/presets';
import type {
  FxImage,
  FxRun,
  FxRunOptions,
  FxRuntime,
  FxTarget,
  ProgressSource,
} from '../runtime/contracts';
import { CAPTURE_MAX_PX } from '../runtime/element';
import { type AtlasPool, createAtlasPool } from './atlas';

/** What one run's effect draws from. Made once per run. */
export interface WebRunState {
  preset: SnapshotPreset;
  /** The element's box in window coordinates. */
  rect: RectLike;
  /** The capture. It reaches `image.padding` layout pixels beyond `rect` on every side. */
  image: FxImage;
  direction: 1 | -1;
  /** The press point in element pixels, or `null` without one. */
  press: Vec2Out | null;
  progress: ProgressSource | undefined;
  /** The run is a content swap: its capture is the old content, drawn over the new. */
  swap: boolean;
}

/**
 * How one snapshot preset draws on the web: as sprites cut from the capture, over what its
 * `paint` draws when it has one.
 */
export interface WebEffect {
  /**
   * Whether the effect can draw `preset` with `kit`, for an effect that has something to compile
   * first. Called once per run, when the kit has loaded and before the capture is uploaded or
   * `sprites` called. On `false` the run falls back, and the runtime warns of nothing: the
   * effect reports its own failure. It must not throw.
   */
  compile?(preset: SnapshotPreset, kit: CanvasKit): boolean;
  /**
   * How many sprites a run draws. Called once per run. Only an effect with a `paint` may return
   * 0: nothing but its `paint` is drawn then.
   */
  sprites(run: WebRunState): number;
  /**
   * The image the run's sprites are cut from, drawn from `capture`, the uploaded capture. Called
   * once per run, after `sprites`. The runtime deletes `capture` when this returns, and the image
   * it returned when the run ends. A throw makes the run fall back. Without `bake` the sprites
   * are cut from the capture itself.
   */
  bake?(run: WebRunState, kit: CanvasKit, capture: CKImage): CKImage;
  /**
   * Make what `paint` draws with. Called once per run, after `bake`, with the image the sprites
   * are cut from, which outlives the run's last `paint`. A throw makes the run fall back.
   */
  prepare?(run: WebRunState, kit: CanvasKit, image: CKImage): void;
  /**
   * Draw what the run shows under its sprites. Called on every frame that draws, after `frame`,
   * with `canvas` in layout pixels from the capture's top left corner. It has to leave the
   * canvas's matrix and clip as it found them. It runs every frame: allocate nothing that
   * CanvasKit does not make it allocate.
   */
  paint?(run: WebRunState, canvas: CKCanvas): void;
  /** Free what `prepare` made. Called once per run that `prepare` was called for. */
  release?(run: WebRunState): void;
  /**
   * Write the run's sprites into `pool` as they are `time` seconds after its first frame, and
   * return whether the effect is still playing. On `false` nothing is drawn and the run ends.
   *
   * Source rects are in pixels of the image the sprites are cut from. Transforms are in layout
   * pixels from the capture's top left corner, so the element's own box starts at (`image.padding`, `image.padding`), and a scale of
   * `1 / image.pixelRatio` draws the capture at rest. Sprites past the run's own count are drawn
   * at zero scale whatever is written to them.
   *
   * Runs share the pool, so every frame has to write each sprite's source rect, transform and
   * colour again. It runs every frame: allocate nothing.
   */
  frame(run: WebRunState, pool: AtlasPool, time: number): boolean;
}

/** The effect a preset plays with, or `null` when the web has none: the run then falls back. */
export type WebEffects = (preset: SnapshotPreset) => WebEffect | null;

/** A run from the frame its capture is uploaded until it ends. */
interface Drawing {
  state: WebRunState;
  effect: WebEffect;
  count: number;
  pool: AtlasPool;
  atlas: CKImage;
  /** The timestamp of the run's first frame in milliseconds, or -1 before it. */
  startedAt: number;
  /** A swap that has not been resumed: every frame is its first. */
  held: boolean;
  /** The effect reported its end on the frame just drawn. */
  over: boolean;
  /** The frame just drawn threw. */
  failed: boolean;
  /** Once the frame is flushed: hand off, and end the run when it is over or failed. */
  settle(): void;
  /** The surface is gone: fall back before handoff, end unfinished after it. */
  interrupt(): void;
}

const NO_EFFECTS: WebEffects = () => null;

const warned = new Set<string>();

function warnOnce(key: string, message: string): void {
  if (warned.has(key)) return;
  if (!isDevelopment()) return;
  warned.add(key);
  console.warn(`ui-fx: ${message} Snapshot effects play their live fallback.`);
}

/**
 * The snapshot runtime of one web FX host: it draws every run of the host on `canvas` through
 * CanvasKit, in one `requestAnimationFrame` loop that runs only while a run is drawing.
 *
 * `kit` is called on the first run that has something to draw, and again by a later run when it
 * rejected. The WebGL surface is made then too, so a host whose elements play only live presets
 * loads no CanvasKit and holds no context. The canvas's backing store is kept at the size of the
 * canvas's own box in device pixels, which is the window less a scrollbar that takes room, or at
 * the window's size while the canvas is not laid out.
 *
 * A run measures, captures at 2048 px, uploads the capture and waits for a frame. In that frame's
 * callback it draws, flushes, hides the target and calls `onHandoff`, in that order, so `cancel()`
 * of an exit returns `false` exactly from `onHandoff` on. `cancel()` of an enter ends it at any
 * stage: it is drawn no more, and its target is shown. A swap run never hides its target, and
 * every frame it draws is its first, at time 0, until `resume()`. When the capture, the kit or
 * WebGL is missing, or the effect cannot compile what the preset needs, the run calls
 * `onFallback`. A lost WebGL context ends every run that was handed off with `onEnd(false)`; the
 * canvas is cleared when the context comes back.
 *
 * When the last run ends with a frame of its own still on the canvas, the canvas is cleared and
 * flushed there and then, since no frame follows to do it.
 */
export function createWebFxRuntime(o: {
  kit: () => Promise<CanvasKit>;
  canvas: HTMLCanvasElement;
  /** How each preset draws. Without it every run falls back. */
  effects?: WebEffects;
}): FxRuntime & { dispose(): void } {
  const { canvas } = o;
  const effects = o.effects ?? NO_EFFECTS;
  let kit: CanvasKit | null = null;
  let surface: WebSurface | null = null;
  let paint: Paint | null = null;
  let lost = false;
  let disposed = false;
  let frameId = 0;
  /** A run may have drawn on the canvas since it was last cleared. */
  let painted = false;
  /** Device pixels per layout pixel. */
  let scale = 1;
  const drawing: Drawing[] = [];
  /** One per run that has not ended: ends it unfinished, for when the runtime goes away. */
  const aborts = new Set<() => void>();

  /**
   * Size the backing store to the canvas's box. `true` when it changed, which empties the canvas.
   *
   * The box and not the window: `innerWidth` counts a scrollbar that the box of a fixed canvas
   * ends at, and a backing store wider than its box is drawn squeezed into it. The box has to
   * come from CSS, as the host's does: one that followed the backing store would grow with it.
   */
  const fit = (): boolean => {
    scale = typeof devicePixelRatio === 'number' && devicePixelRatio > 0 ? devicePixelRatio : 1;
    const width = Math.max(1, Math.round((canvas.clientWidth || innerWidth) * scale));
    const height = Math.max(1, Math.round((canvas.clientHeight || innerHeight) * scale));
    if (canvas.width === width && canvas.height === height) return false;
    canvas.width = width;
    canvas.height = height;
    return true;
  };

  // A `WebSurface` has the size its canvas had when it was made, so a new size needs a new one.
  const open = (k: CanvasKit): WebSurface | null => {
    surface?.dispose();
    surface = createWebSurface(k, canvas);
    return surface;
  };

  const interruptAll = (): void => {
    for (let i = drawing.length - 1; i >= 0; i--) drawing[i]?.interrupt();
  };

  const draw = (d: Drawing, ck: CKCanvas, k: CanvasKit, p: Paint, now: number): void => {
    if (d.startedAt < 0 || d.held) d.startedAt = now;
    const { state, pool } = d;
    try {
      d.over = !d.effect.frame(state, pool, (now - d.startedAt) / 1000);
      if (d.over) return;
      // The pool is as long as its tier, and `drawAtlas` draws all of it.
      pool.xforms.fill(0, d.count * 4);
    } catch (error) {
      d.failed = true;
      warnOnce('frame', `An effect threw while drawing. ${String(error)}`);
      return;
    }
    painted = true;
    ck.save();
    ck.scale(scale, scale);
    ck.translate(state.rect.x - state.image.padding, state.rect.y - state.image.padding);
    try {
      d.effect.paint?.(state, ck);
      if (d.count > 0) {
        // CanvasKit's default blend is SrcOver, which would ignore the colours.
        ck.drawAtlas(d.atlas, pool.srcs, pool.xforms, p, k.BlendMode.Modulate, pool.colors);
      }
    } catch (error) {
      d.failed = true;
      warnOnce('frame', `A capture could not be drawn. ${String(error)}`);
    }
    ck.restore();
  };

  function tick(now: number): void {
    frameId = 0;
    if (kit === null || paint === null || surface === null || lost) return;
    let target: WebSurface | null = surface;
    if (fit()) target = open(kit);
    if (target === null) {
      interruptAll();
      return;
    }
    const ck = target.ckCanvas;
    ck.clear(kit.TRANSPARENT);
    painted = false;
    for (let i = 0; i < drawing.length; i++) draw(drawing[i]!, ck, kit, paint, now);
    target.flush();
    // Backwards, so a run that ends, and one it cancels, leave the rest of the walk alone.
    for (let i = drawing.length - 1; i >= 0; i--) drawing[i]?.settle();
    schedule();
  }

  function schedule(): void {
    if (frameId !== 0 || drawing.length === 0 || lost || disposed) return;
    frameId = requestAnimationFrame(tick);
  }

  const unschedule = (): void => {
    if (frameId === 0) return;
    cancelAnimationFrame(frameId);
    frameId = 0;
  };

  // The frame loop stops with the last run, so no later frame clears what that run left. A lost
  // context is cleared when it comes back, and a disposed runtime is freeing its surface.
  const wipe = (): void => {
    if (!painted || kit === null || surface === null || lost || disposed) return;
    surface.ckCanvas.clear(kit.TRANSPARENT);
    surface.flush();
    painted = false;
  };

  /** The kit, with a surface and a paint to draw with, or `null` when there is none to be had. */
  const ready = async (): Promise<CanvasKit | null> => {
    if (kit === null) {
      try {
        const loaded = await o.kit();
        kit ??= loaded;
      } catch (error) {
        // The full glue rejects with a bare value, seen as `Infinity`, when the wasm it was
        // served is not the full build (C37).
        if (error instanceof Error) warnOnce('kit', `CanvasKit did not load: ${error.message}.`);
        else {
          warnOnce(
            'binary',
            'CanvasKit did not start. The wasm it was served is likely not the full binary: serve canvaskit-wasm/bin/full/canvaskit.wasm.',
          );
        }
        return null;
      }
    }
    if (disposed || lost) return null;
    if (surface === null) {
      fit();
      if (open(kit) === null) {
        warnOnce('webgl', 'No WebGL surface could be made.');
        return null;
      }
    }
    paint ??= new kit.Paint();
    return kit;
  };

  function run(t: FxTarget, p: SnapshotPreset, options: FxRunOptions): FxRun {
    let stage: 'capturing' | 'ready' | 'handed' | 'ended' = 'capturing';
    let cancelled = false;
    let mine: Drawing | null = null;
    const swap = options.swap === true;
    let held = swap;

    const leave = (): void => {
      stage = 'ended';
      aborts.delete(abort);
      if (mine === null) return;
      const index = drawing.indexOf(mine);
      if (index >= 0) drawing.splice(index, 1);
      mine.effect.release?.(mine.state);
      mine.atlas.delete();
      mine = null;
      if (drawing.length > 0) return;
      unschedule();
      wipe();
    };

    const end = (finished: boolean): void => {
      if (stage === 'ended') return;
      // An enter hid its element at handoff, and nothing else is left to show it.
      const reveal = stage === 'handed' && options.direction === 1;
      leave();
      if (reveal) {
        t.hidden.value = 0;
        t.hideSync();
      }
      options.onEnd(finished);
    };

    function abort(): void {
      end(false);
    }

    const fallBack = (): void => {
      if (stage === 'ended') return;
      leave();
      options.onFallback();
    };

    const settle = (): void => {
      if (mine === null || mine.startedAt < 0) return;
      if (mine.failed) {
        if (stage === 'ready') fallBack();
        else end(false);
        return;
      }
      const over = mine.over;
      if (stage === 'ready') {
        stage = 'handed';
        // A swap draws the old content over the element, which stays as it is.
        if (!swap) {
          t.hidden.value = 1;
          t.hideSync();
        }
        options.onHandoff();
      }
      if (over) end(true);
    };

    const interrupt = (): void => {
      if (stage === 'ready') fallBack();
      else end(false);
    };

    const play = async (): Promise<void> => {
      let rect: RectLike | null = null;
      let image: FxImage | null = null;
      try {
        rect = await t.measure();
        if (rect !== null && rect.width > 0 && rect.height > 0) {
          image = await t.capture(CAPTURE_MAX_PX);
        }
      } catch {
        image = null;
      }
      if (cancelled || disposed) {
        end(false);
        return;
      }
      const effect = rect === null || image === null ? null : effects(p);
      if (rect === null || image === null || effect === null) {
        fallBack();
        return;
      }

      const k = await ready();
      if (cancelled || disposed) {
        end(false);
        return;
      }
      if (k === null || effect.compile?.(p, k) === false) {
        fallBack();
        return;
      }

      const state: WebRunState = {
        preset: p,
        rect,
        image,
        direction: options.direction,
        press: options.press,
        progress: options.progress,
        swap,
      };
      try {
        const count = effect.sprites(state);
        // A run that only paints still hands `frame` a pool.
        const pool = createAtlasPool(k, effect.paint === undefined ? count : Math.max(1, count));
        // `captureView` puts a canvas or a bitmap in `handle`. A tainted one throws here.
        let atlas = k.MakeImageFromCanvasImageSource(image.handle as CanvasImageSource);
        if (effect.bake !== undefined) {
          const uploaded = atlas;
          try {
            atlas = effect.bake(state, k, uploaded);
          } finally {
            uploaded.delete();
          }
        }
        if (effect.prepare !== undefined) {
          try {
            effect.prepare(state, k, atlas);
          } catch (error) {
            effect.release?.(state);
            atlas.delete();
            throw error;
          }
        }
        mine = {
          state,
          effect,
          count,
          pool,
          atlas,
          startedAt: -1,
          held,
          over: false,
          failed: false,
          settle,
          interrupt,
        };
      } catch (error) {
        warnOnce('upload', `A capture could not be uploaded or baked. ${String(error)}`);
        fallBack();
        return;
      }
      stage = 'ready';
      drawing.push(mine);
      schedule();
    };

    aborts.add(abort);
    play();

    return {
      cancel() {
        if (cancelled || stage === 'ended') return false;
        // An exit that was handed off has no live view to cut back to. An enter still has its own.
        if (stage === 'handed' && options.direction !== 1) return false;
        cancelled = true;
        // A capture or a kit still on its way ends the run when it lands.
        if (stage !== 'capturing') abort();
        return true;
      },
      resume() {
        held = false;
        if (mine !== null) mine.held = false;
      },
    };
  }

  // preventDefault() keeps the context restorable. Nothing touches a dead context: the runs end
  // here, and the frame loop stops until the context is back.
  const onContextLost = (event: Event): void => {
    event.preventDefault();
    lost = true;
    unschedule();
    interruptAll();
  };
  const onContextRestored = (): void => {
    lost = false;
    if (kit === null || surface === null) return;
    fit();
    const restored = open(kit);
    if (restored === null) return;
    // Whatever frame the old context last showed must not come back with the new one.
    restored.ckCanvas.clear(kit.TRANSPARENT);
    restored.flush();
    painted = false;
  };
  canvas.addEventListener('webglcontextlost', onContextLost, false);
  canvas.addEventListener('webglcontextrestored', onContextRestored, false);
  fit();

  return {
    run,
    dispose() {
      if (disposed) return;
      disposed = true;
      unschedule();
      for (const abort of [...aborts]) abort();
      canvas.removeEventListener('webglcontextlost', onContextLost, false);
      canvas.removeEventListener('webglcontextrestored', onContextRestored, false);
      paint?.delete();
      paint = null;
      surface?.dispose();
      surface = null;
    },
  };
}
