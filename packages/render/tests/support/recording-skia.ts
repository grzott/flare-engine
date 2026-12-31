/**
 * One recording `FrameRendererModule` stub for the frame-renderer tests, plus
 * the `SpriteDrawCommand` builder they share.
 *
 * Every canvas call and every paint setter lands in ONE ordered log
 * (`rec.calls`), so a test can assert how a paint change is placed relative to
 * a draw. The renderer pools its rects, transforms, colours and uniform
 * buffers and rewrites them on the next run, so each call also carries copies
 * of the values it saw; `args` holds the live objects, for identity checks.
 */
import type { SkImageLike } from '@flare-engine/assets';
import type {
  DrawSurfaceLike,
  FrameRendererModule,
  PaintLike,
  RectLike,
  RSXformLike,
  RuntimeEffectLike,
} from '../../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../../src/sprite-batch.js';

/**
 * Shape of `Skia.RuntimeEffect`: missing, present but failing to compile, or compiling. A failed
 * compile returns `null` on CanvasKit and throws on native react-native-skia.
 */
export type RuntimeEffectMode = 'absent' | 'make-null' | 'make-throws' | 'compiled';

/** Skia's numeric `BlendMode.SrcOver` — what a new paint blends with. */
const SRC_OVER = 3;

export interface RectSnapshot {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface XformSnapshot {
  scos: number;
  ssin: number;
  tx: number;
  ty: number;
}

export interface PaintState {
  alpha: number;
  blend: number;
  shader: unknown;
  colorFilter: unknown;
  imageFilter: unknown;
}

/** A paint whose current state is readable. A new one is opaque, SrcOver, with nothing set. */
export interface RecordingPaint extends PaintLike {
  readonly state: PaintState;
}

export type CanvasMethod =
  | 'save'
  | 'restore'
  | 'translate'
  | 'scale'
  | 'rotate'
  | 'clear'
  | 'drawAtlas'
  | 'drawImageRect'
  | 'drawImageRectOptions'
  | 'drawRect';

export type PaintMethod =
  | 'setAlphaf'
  | 'setColor' // recorded, but not kept in PaintState
  | 'setColorFilter'
  | 'setShader'
  | 'setImageFilter'
  | 'setBlendMode';

export interface RecordedCall {
  target: 'canvas' | 'paint';
  method: CanvasMethod | PaintMethod;
  /** The arguments exactly as passed. Pooled objects in here are live, not copies. */
  args: unknown[];
  /** A draw call's paint argument, or the receiver of a paint setter. */
  paint?: RecordingPaint;
  /** That paint's state when a draw call was made. */
  paintState?: PaintState;
  /** `clear`: the colour's four floats. */
  color?: number[];
  /** `drawRect`: the rect. */
  rect?: RectSnapshot;
  /** `drawImageRect` / `drawImageRectOptions`: the source and destination rects. */
  src?: RectSnapshot;
  dst?: RectSnapshot;
  /** `drawAtlas`: the source rects, the transforms and, for a coloured run, the colours. */
  srcs?: RectSnapshot[];
  xforms?: XformSnapshot[];
  colors?: number[][];
}

export interface ShaderCall {
  /** SkSL the effect that built this shader was compiled from. */
  sksl: string;
  /** The array instance handed to `makeShader` — the renderer's own buffer. */
  buffer: number[];
  /** Its contents at call time. */
  values: number[];
}

export interface SkiaRecording {
  calls: RecordedCall[];
  /** Every paint the renderer created, in creation order — [0] is its default paint. */
  paints: RecordingPaint[];
  /** SkSL handed to each `RuntimeEffect.Make`, in call order. */
  makeCalls: string[];
  /** One entry per `makeShader` on an effect this module compiled. */
  shaderCalls: ShaderCall[];
  /** Blend mode handed to each `ColorFilter.MakeBlend`, in call order. */
  blendFilterModes: number[];
  factoryCalls: {
    rect: number;
    xform: number;
    paint: number;
    blendFilter: number;
    matrixFilter: number;
  };
}

export interface RecordingSkiaOptions {
  /** Default `'absent'`: the minimal module, as on a surface without SkSL. */
  runtimeEffect?: RuntimeEffectMode;
  /** Whether the canvas has the optional `drawImageRectOptions`. Default `false`. */
  drawImageRectOptions?: boolean;
}

function snapRect(rect: RectLike): RectSnapshot {
  return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
}

function snapXform(xform: RSXformLike): XformSnapshot {
  return { scos: xform.scos, ssin: xform.ssin, tx: xform.tx, ty: xform.ty };
}

export function makeRecordingSkia(options: RecordingSkiaOptions = {}): {
  module: FrameRendererModule;
  rec: SkiaRecording;
} {
  const mode = options.runtimeEffect ?? 'absent';
  const rec: SkiaRecording = {
    calls: [],
    paints: [],
    makeCalls: [],
    shaderCalls: [],
    blendFilterModes: [],
    factoryCalls: { rect: 0, xform: 0, paint: 0, blendFilter: 0, matrixFilter: 0 },
  };

  function makePaint(): RecordingPaint {
    const state: PaintState = {
      alpha: 1,
      blend: SRC_OVER,
      shader: undefined,
      colorFilter: undefined,
      imageFilter: undefined,
    };
    const paint: RecordingPaint = {
      state,
      setAlphaf(alpha) {
        state.alpha = alpha;
        rec.calls.push({ target: 'paint', method: 'setAlphaf', args: [alpha], paint });
      },
      setColor(color) {
        rec.calls.push({ target: 'paint', method: 'setColor', args: [color], paint });
      },
      setColorFilter(filter) {
        state.colorFilter = filter;
        rec.calls.push({ target: 'paint', method: 'setColorFilter', args: [filter], paint });
      },
      setShader(shader) {
        state.shader = shader;
        rec.calls.push({ target: 'paint', method: 'setShader', args: [shader], paint });
      },
      setImageFilter(filter) {
        state.imageFilter = filter;
        rec.calls.push({ target: 'paint', method: 'setImageFilter', args: [filter], paint });
      },
      setBlendMode(blend) {
        state.blend = blend;
        rec.calls.push({ target: 'paint', method: 'setBlendMode', args: [blend], paint });
      },
    };
    rec.paints.push(paint);
    return paint;
  }

  // Every paint the renderer passes comes from `Paint()` above.
  function drawn(paint: PaintLike | null | undefined): {
    paint?: RecordingPaint;
    paintState?: PaintState;
  } {
    const recording = rec.paints.find((p) => p === paint);
    return recording === undefined ? {} : { paint: recording, paintState: { ...recording.state } };
  }

  const canvas: DrawSurfaceLike = {
    save() {
      rec.calls.push({ target: 'canvas', method: 'save', args: [] });
      return 0;
    },
    restore() {
      rec.calls.push({ target: 'canvas', method: 'restore', args: [] });
    },
    translate(...args) {
      rec.calls.push({ target: 'canvas', method: 'translate', args });
    },
    scale(...args) {
      rec.calls.push({ target: 'canvas', method: 'scale', args });
    },
    rotate(...args) {
      rec.calls.push({ target: 'canvas', method: 'rotate', args });
    },
    clear(...args) {
      rec.calls.push({ target: 'canvas', method: 'clear', args, color: Array.from(args[0]) });
    },
    drawAtlas(...args) {
      const [, srcs, xforms, paint, , colors] = args;
      rec.calls.push({
        target: 'canvas',
        method: 'drawAtlas',
        args,
        ...drawn(paint),
        srcs: srcs.map(snapRect),
        xforms: xforms.map(snapXform),
        colors: colors?.map((c) => Array.from(c)),
      });
    },
    drawImageRect(...args) {
      const [, src, dst, paint] = args;
      rec.calls.push({
        target: 'canvas',
        method: 'drawImageRect',
        args,
        ...drawn(paint),
        src: snapRect(src),
        dst: snapRect(dst),
      });
    },
    drawRect(...args) {
      const [rect, paint] = args;
      rec.calls.push({
        target: 'canvas',
        method: 'drawRect',
        args,
        ...drawn(paint),
        rect: snapRect(rect),
      });
    },
  };
  if (options.drawImageRectOptions === true) {
    canvas.drawImageRectOptions = (...args) => {
      const [, src, dst, , , paint] = args;
      rec.calls.push({
        target: 'canvas',
        method: 'drawImageRectOptions',
        args,
        ...drawn(paint),
        src: snapRect(src),
        dst: snapRect(dst),
      });
    };
  }

  function compile(sksl: string): RuntimeEffectLike {
    return {
      makeShader(uniforms) {
        rec.shaderCalls.push({ sksl, buffer: uniforms, values: uniforms.slice() });
        return {};
      },
      getUniformCount: () => 0,
      getUniformFloatCount: () => 0,
      getUniformName: () => '',
      getUniform: (index) => ({ columns: 1, rows: 1, slot: index }),
    };
  }

  const module: FrameRendererModule = {
    XYWHRect(x, y, w, h) {
      rec.factoryCalls.rect++;
      const rect: RectLike = {
        x,
        y,
        width: w,
        height: h,
        setXYWH(nx, ny, nw, nh) {
          rect.x = nx;
          rect.y = ny;
          rect.width = nw;
          rect.height = nh;
        },
      };
      return rect;
    },
    RSXform(scos, ssin, tx, ty) {
      rec.factoryCalls.xform++;
      const xform: RSXformLike = {
        scos,
        ssin,
        tx,
        ty,
        set(nscos, nssin, ntx, nty) {
          xform.scos = nscos;
          xform.ssin = nssin;
          xform.tx = ntx;
          xform.ty = nty;
        },
      };
      return xform;
    },
    Paint() {
      rec.factoryCalls.paint++;
      return makePaint();
    },
    PictureRecorder() {
      return {
        beginRecording: () => canvas,
        finishRecordingAsPicture: () => ({}),
      };
    },
    ColorFilter: {
      MakeBlend(_color, blend) {
        rec.factoryCalls.blendFilter++;
        rec.blendFilterModes.push(blend);
        return {};
      },
      MakeMatrix() {
        rec.factoryCalls.matrixFilter++;
        return {};
      },
    },
  };
  if (mode !== 'absent') {
    module.RuntimeEffect = {
      Make(sksl) {
        rec.makeCalls.push(sksl);
        if (mode === 'make-throws') throw new Error('recording-skia: the SkSL did not compile');
        return mode === 'compiled' ? compile(sksl) : null;
      },
    };
  }

  return { module, rec };
}

/** The recorded calls of the given methods, in call order. No method = every canvas call. */
export function callsOf(
  rec: SkiaRecording,
  ...methods: (CanvasMethod | PaintMethod)[]
): RecordedCall[] {
  if (methods.length === 0) return rec.calls.filter((call) => call.target === 'canvas');
  return rec.calls.filter((call) => methods.includes(call.method));
}

/** The method name of every canvas call, in call order — paint setters left out. */
export function canvasOps(rec: SkiaRecording): string[] {
  return callsOf(rec).map((call) => call.method);
}

/** Runs `run` with `console.warn` captured, and returns what it was called with. */
export function captureWarnings(run: () => void): string[] {
  const warnings: string[] = [];
  const originalWarn = console.warn;
  console.warn = (...args: unknown[]) => {
    warnings.push(args.map(String).join(' '));
  };
  try {
    run();
  } finally {
    console.warn = originalWarn;
  }
  return warnings;
}

export function mockImage(): SkImageLike {
  return { width: () => 64, height: () => 64, readPixels: () => null };
}

/** An unrotated, unflipped, opaque 32×32 sprite drawn 1:1 at the origin, overridden by `overrides`. */
export function makeCommand(overrides: Partial<SpriteDrawCommand> = {}): SpriteDrawCommand {
  return {
    image: {} as SkImageLike,
    srcX: 0,
    srcY: 0,
    srcW: 32,
    srcH: 32,
    dstX: 0,
    dstY: 0,
    dstW: 32,
    dstH: 32,
    effect: undefined,
    alpha: 1,
    rotation: 0,
    anchorX: 0,
    anchorY: 0,
    stretch: false,
    blend: 'normal',
    flipX: false,
    flipY: false,
    ...overrides,
  };
}
