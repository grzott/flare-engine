import type { CanvasKit, Canvas as CKCanvas, Image as CKImage, Surface } from 'canvaskit-wasm';
import { uniformReflection } from './sksl-uniforms';

/**
 * One call. `makeShaderWithChildren` also records `result`, what it returned, and `given`, the
 * arguments themselves: its `args` holds a copy of each `Float32Array`, made at the call, since an
 * effect packs every frame's uniforms into one buffer. Every other call's `args` are the arguments
 * themselves.
 */
export type CallRecord = { method: string; args: unknown[]; result?: unknown; given?: unknown[] };

/** A stand-in for a CanvasKit `Paint`. */
export interface MockKitPaint {
  /** What `setShader` was last given, or `null` before it was called. */
  shader: unknown;
}

/** A stand-in for a CanvasKit `Image` made from a capture. */
export interface MockKitImage {
  source: unknown;
  deleted: boolean;
}

/** One `MakeSurface` call and what was drawn into the surface it returned. */
export interface MockOffscreen {
  width: number;
  height: number;
  calls: CallRecord[];
  /** The image `makeImageSnapshot` returned, or `null` before it was called. */
  snapshot: MockKitImage | null;
  deleted: boolean;
}

/** A stand-in for a CanvasKit `Path` made by `Path.MakeFromCmds`. */
export interface MockKitPath {
  cmds: number[];
  deleted: boolean;
}

export interface MockKit {
  kit: CanvasKit;
  /** Every surface, canvas and image call, in call order. */
  calls: CallRecord[];
  /** The calls named `method`, in call order. */
  callsOf(method: string): CallRecord[];
  /** The canvas of each on-screen surface made, in the order they were made. */
  surfaces: unknown[];
  deletedSurfaces: number;
  /** The WebGL context handles made and not deleted yet. */
  liveContexts: number;
  /** The GPU contexts made and not deleted yet. */
  liveGrContexts: number;
  images: MockKitImage[];
  /** The raster surfaces `MakeSurface` made. Their calls are not in `calls`. */
  offscreen: MockOffscreen[];
  paths: MockKitPath[];
  /** `MakeSurface` returns `null`. */
  failOffscreen: boolean;
  paints: number;
  deletedPaints: number;
  /** `GetWebGLContext` returns no handle, as it does without WebGL. */
  failSurface: boolean;
  /** `MakeImageFromCanvasImageSource` throws this, as it does for a tainted canvas. */
  uploadError: unknown;
  /** The SkSL of every `RuntimeEffect.Make` call. */
  effects: string[];
  /**
   * `RuntimeEffect.Make` returns `null`, as it does for SkSL that does not compile, after giving
   * its error callback the compiler's text.
   */
  failEffect: boolean;
  /** The shaders made, by an image or by a runtime effect, and not deleted yet. */
  liveShaders: number;
}

/**
 * The shader the latest `drawRect` on `mock` was filled with: the one the latest
 * `makeShaderWithChildren` made. Throws unless the paint that `drawRect` was given holds that
 * shader, and was given it before the rect was drawn. A paint holds only its latest shader, so
 * call this after each frame to be checked, before the next one is drawn.
 *
 * It compares by identity and throws a short error, since a shader record reaches the capture's
 * canvas, which a failed `toBe` would print in full.
 */
export function lastRectShader(mock: MockKit): unknown {
  const { calls } = mock;
  const lastCall = (matches: (call: CallRecord) => boolean): CallRecord | undefined => {
    for (let i = calls.length - 1; i >= 0; i--) {
      const call = calls[i];
      if (call !== undefined && matches(call)) return call;
    }
    return undefined;
  };
  const rect = lastCall((call) => call.method === 'drawRect');
  const made = lastCall((call) => call.method === 'makeShaderWithChildren');
  if (rect === undefined || made === undefined) {
    throw new Error('mock-kit: no rect was drawn, or no shader made');
  }
  const paint = rect.args[1] as MockKitPaint | null | undefined;
  if (paint === null || paint === undefined || paint.shader !== made.result) {
    throw new Error('mock-kit: the paint of the latest drawRect does not hold the latest shader');
  }
  const set = lastCall((call) => call.method === 'setShader' && call.args[0] === made.result);
  if (set === undefined || calls.indexOf(set) > calls.indexOf(rect)) {
    throw new Error('mock-kit: the latest drawRect was drawn before its paint had the shader');
  }
  return made.result;
}

/**
 * A CanvasKit that records what the web FX runtime draws. Modelled on
 * `packages/render-web/tests/support/mock-kit.ts`.
 */
export function makeMockKit(): MockKit {
  const calls: CallRecord[] = [];
  const record =
    (method: string) =>
    (...args: unknown[]): void => {
      calls.push({ method, args });
    };

  // The record is the shader itself, so a test can tell which shader a call was given.
  const makeShader = <T extends object>(made: T): T & { delete(): void } => {
    mock.liveShaders++;
    return {
      ...made,
      delete() {
        mock.liveShaders--;
      },
    };
  };

  const makeSurface = (): Surface => {
    const canvas = {
      save: () => {
        calls.push({ method: 'save', args: [] });
        return 0;
      },
      restore: record('restore'),
      translate: record('translate'),
      scale: record('scale'),
      rotate: record('rotate'),
      clear: record('clear'),
      drawAtlas: record('drawAtlas'),
      drawRect: record('drawRect'),
    } as unknown as CKCanvas;
    return {
      getCanvas: () => canvas,
      flush: record('flush'),
      delete: () => {
        mock.deletedSurfaces++;
      },
    } as unknown as Surface;
  };

  const makeOffscreen = (width: number, height: number): Surface | null => {
    if (mock.failOffscreen) return null;
    const surface: MockOffscreen = { width, height, calls: [], snapshot: null, deleted: false };
    mock.offscreen.push(surface);
    const draw =
      (method: string) =>
      (...args: unknown[]): void => {
        surface.calls.push({ method, args });
      };
    const canvas = {
      save: () => {
        surface.calls.push({ method: 'save', args: [] });
        return 0;
      },
      restore: draw('restore'),
      translate: draw('translate'),
      scale: draw('scale'),
      clipPath: draw('clipPath'),
      drawImageOptions: draw('drawImageOptions'),
    } as unknown as CKCanvas;
    return {
      getCanvas: () => canvas,
      flush: draw('flush'),
      makeImageSnapshot: () => {
        // The record is the image itself, so a test can tell which image a draw was given.
        const image: MockKitImage & { delete(): void } = {
          source: surface,
          deleted: false,
          delete() {
            image.deleted = true;
          },
        };
        surface.snapshot = image;
        return image as unknown as CKImage;
      },
      delete: () => {
        surface.deleted = true;
      },
    } as unknown as Surface;
  };

  /** The canvas each context handle was made for: handle `n` is at index `n - 1`. */
  const contextCanvases: unknown[] = [];

  const kit = {
    MakeSurface: makeOffscreen,
    Path: {
      MakeFromCmds: (cmds: number[]) => {
        const path: MockKitPath & { delete(): void } = {
          cmds: [...cmds],
          deleted: false,
          delete() {
            path.deleted = true;
          },
        };
        mock.paths.push(path);
        return path;
      },
    },
    MOVE_VERB: 0,
    LINE_VERB: 1,
    CLOSE_VERB: 5,
    ClipOp: { Difference: { name: 'Difference' }, Intersect: { name: 'Intersect' } },
    FilterMode: { Nearest: { name: 'Nearest' }, Linear: { name: 'Linear' } },
    MipmapMode: { None: { name: 'None' } },
    // What `resolveCanvasKit` knows a loaded CanvasKit by. `createWebSurface` makes its surface
    // in the three steps below, so nothing may call this.
    MakeWebGLCanvasSurface: () => {
      throw new Error('mock-kit: MakeWebGLCanvasSurface was called');
    },
    ColorSpace: { SRGB: { name: 'SRGB' } },
    GetWebGLContext: (canvas: unknown) => {
      if (mock.failSurface) return 0;
      const handle = contextCanvases.push(canvas);
      mock.liveContexts++;
      return handle;
    },
    MakeWebGLContext: (handle: number) => {
      mock.liveGrContexts++;
      return {
        handle,
        delete: () => {
          mock.liveGrContexts--;
        },
      };
    },
    MakeOnScreenGLSurface: (context: { handle: number }) => {
      mock.surfaces.push(contextCanvases[context.handle - 1]);
      return makeSurface();
    },
    deleteContext: () => {
      mock.liveContexts--;
    },
    MakeImageFromCanvasImageSource: (source: unknown) => {
      if (mock.uploadError !== null) throw mock.uploadError;
      const image: MockKitImage = { source, deleted: false };
      mock.images.push(image);
      calls.push({ method: 'upload', args: [source] });
      return {
        makeShaderOptions: (...args: unknown[]) => {
          calls.push({ method: 'makeShaderOptions', args });
          return makeShader({ image, args });
        },
        delete: () => {
          image.deleted = true;
        },
      } as unknown as CKImage;
    },
    RuntimeEffect: {
      Make: (sksl: string, onError?: (error: string) => void) => {
        mock.effects.push(sksl);
        if (mock.failEffect) {
          onError?.('mock-kit: the SkSL did not compile');
          return null;
        }
        return {
          ...uniformReflection(sksl),
          delete: () => {},
          makeShaderWithChildren: (...args: unknown[]) => {
            const shader = makeShader({ sksl, args });
            calls.push({
              method: 'makeShaderWithChildren',
              args: args.map((arg) => (arg instanceof Float32Array ? arg.slice() : arg)),
              result: shader,
              given: args,
            });
            return shader;
          },
        };
      },
    },
    TileMode: { Clamp: { name: 'Clamp' }, Decal: { name: 'Decal' } },
    Paint: class implements MockKitPaint {
      // Kept so a test can tell which shader the paint given to a draw call holds.
      shader: unknown = null;
      constructor() {
        mock.paints++;
      }
      setShader(shader: unknown): void {
        this.shader = shader;
        calls.push({ method: 'setShader', args: [shader] });
      }
      delete(): void {
        mock.deletedPaints++;
      }
    },
    BlendMode: { Modulate: { name: 'Modulate' }, SrcOver: { name: 'SrcOver' } },
    TRANSPARENT: new Float32Array([0, 0, 0, 0]),
  } as unknown as CanvasKit;

  const mock: MockKit = {
    kit,
    calls,
    callsOf: (method) => calls.filter((call) => call.method === method),
    surfaces: [],
    deletedSurfaces: 0,
    liveContexts: 0,
    liveGrContexts: 0,
    images: [],
    offscreen: [],
    paths: [],
    failOffscreen: false,
    paints: 0,
    deletedPaints: 0,
    failSurface: false,
    uploadError: null,
    effects: [],
    failEffect: false,
    liveShaders: 0,
  };
  return mock;
}
