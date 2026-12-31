import type { CanvasKit, Canvas as CKCanvas, Image as CKImage, Surface } from 'canvaskit-wasm';

/** One canvas call, or a surface's `flush`, in the order they happened. */
export type CallRecord = {
  method: string;
  args?: unknown[];
  /** Id of the surface that took the call, or whose canvas did (numbered in creation order, from 1). */
  surface?: number;
  /** drawRect only: the rect's values at call time; the source reuses one scratch rect. */
  rect?: number[];
};

export type FailStage =
  | 'none'
  | 'context'
  | 'grcontext'
  | 'surface'
  | 'offscreen' // throws, as canvaskit-wasm 0.42 does
  | 'offscreen-null';

export interface MockKitOptions {
  /** When true, RuntimeEffect.Make returns a working fake so multi-pass blit runs. */
  runtimeSupported?: boolean;
}

export interface MockKit {
  kit: CanvasKit;
  calls: CallRecord[];
  deletedSurfaces: number[];
  /** Labels of deleted paints; each paint has its own label, `paint-1`, `paint-2`, … */
  deletedPaints: string[];
  deletedShaders: string[];
  deletedSrcShaders: string[];
  deletedSnapshots: string[];
  childrenCounts: number[];
  /** Packed uniforms handed to makeShaderWithChildren, one copy per pass. */
  uniformsSeen: Float32Array[];
  blendModes: unknown[];
  /** How many on-screen surfaces `MakeOnScreenGLSurface` has made: one per successful build or resize. */
  onscreenCount: () => number;
  /** `[width, height]` of each on-screen surface, in creation order. */
  onscreenSizes: [number, number][];
  /** `[width, height]` of each offscreen surface made from an on-screen one, in creation order. */
  offscreenSizes: [number, number][];
  /** Id of the surface a canvas belongs to; undefined for anything that is not a mock canvas. */
  canvasSurfaceId: (canvas: unknown) => number | undefined;
  /** Id of the surface an image was snapshotted from; undefined for anything else. */
  snapshotSurfaceId: (image: unknown) => number | undefined;
  /** The colour last given to a paint's setColor, copied at call time. */
  paintColor: (paint: unknown) => number[] | undefined;
  deletedContexts: number[];
  deletedGrContexts: number[];
  /**
   * Make every build or resize from now on fail at a chosen stage, until set back to
   * `none`. `context` fails `GetWebGLContext`, `grcontext` fails `MakeWebGLContext`,
   * `surface` fails the on-screen surface; `offscreen` lets it succeed and fails the
   * surfaces made from it by throwing, as `Surface.makeSurface` of canvaskit-wasm 0.42
   * does: its glue writes a field on the result without checking it for null.
   * `offscreen-null` fails them with the `null` the typings describe.
   */
  failAt: (stage: FailStage) => void;
}

export function makeMockKit(opts: MockKitOptions = {}): MockKit {
  const calls: CallRecord[] = [];
  const deletedSurfaces: number[] = [];
  const deletedPaints: string[] = [];
  const deletedShaders: string[] = [];
  const deletedSrcShaders: string[] = [];
  const deletedSnapshots: string[] = [];
  const childrenCounts: number[] = [];
  const uniformsSeen: Float32Array[] = [];
  const blendModes: unknown[] = [];
  const onscreenSizes: [number, number][] = [];
  const offscreenSizes: [number, number][] = [];
  const canvasSurfaceIds = new WeakMap<object, number>();
  const snapshotSurfaceIds = new WeakMap<object, number>();
  const paintColors = new WeakMap<object, number[]>();
  let surfaceId = 0;
  let paintId = 0;
  let shaderIdx = 0;
  let snapshotIdx = 0;
  let onscreenCount = 0;
  const deletedContexts: number[] = [];
  const deletedGrContexts: number[] = [];
  let ctxId = 0;
  let failStage: FailStage = 'none';

  const makeSnapshot = (label: string): CKImage =>
    ({
      makeShaderOptions: () => ({
        delete: () => deletedSrcShaders.push(`src-${label}`),
      }),
      delete: () => deletedSnapshots.push(label),
    }) as unknown as CKImage;

  function makeSurface(): Surface {
    const id = ++surfaceId;
    const canvas = {
      save: () => 0,
      restore: () => {},
      translate: () => {},
      scale: () => {},
      rotate: () => {},
      concat: () => {},
      clear: (c: unknown) => calls.push({ method: 'clear', args: [c], surface: id }),
      drawImage: (img: unknown, x: number, y: number) =>
        calls.push({ method: 'drawImage', args: [img, x, y], surface: id }),
      drawRect: (r: ArrayLike<number>, p: unknown) =>
        calls.push({ method: 'drawRect', args: [r, p], surface: id, rect: Array.from(r) }),
    };
    canvasSurfaceIds.set(canvas, id);
    return {
      getCanvas: () => canvas as unknown as CKCanvas,
      flush: () => calls.push({ method: 'flush', surface: id }),
      delete: () => deletedSurfaces.push(id),
      makeImageSnapshot: () => {
        const snapshot = makeSnapshot(`snap-${++snapshotIdx}`);
        snapshotSurfaceIds.set(snapshot, id);
        return snapshot;
      },
      makeSurface: (info: { width: number; height: number }) => {
        if (failStage === 'offscreen') {
          throw new TypeError("Cannot set properties of null (setting 'Gd')");
        }
        if (failStage === 'offscreen-null') return null;
        offscreenSizes.push([info.width, info.height]);
        return makeSurface();
      },
    } as unknown as Surface;
  }

  const fakeEffect = {
    makeShaderWithChildren: (uniforms: ArrayLike<number>, children: unknown[]) => {
      uniformsSeen.push(Float32Array.from(uniforms));
      childrenCounts.push(children.filter((c) => c != null).length);
      const label = `shader-${++shaderIdx}`;
      return { delete: () => deletedShaders.push(label) };
    },
  };

  const kit = {
    GetWebGLContext: () => (failStage === 'context' ? 0 : ++ctxId),
    MakeWebGLContext: (handle: number) => {
      if (failStage === 'grcontext') return null;
      const id = handle;
      return { delete: () => deletedGrContexts.push(id) };
    },
    MakeOnScreenGLSurface: (_ctx: unknown, width: number, height: number) => {
      if (failStage === 'surface') return null;
      onscreenCount++;
      onscreenSizes.push([width, height]);
      return makeSurface();
    },
    deleteContext: (handle: number) => deletedContexts.push(handle),
    ColorType: { RGBA_8888: 0 },
    AlphaType: { Premul: 1 },
    ColorSpace: { SRGB: null },
    BlendMode: { SrcOver: { name: 'SrcOver' }, Src: { name: 'Src' } },
    TileMode: { Clamp: 0 },
    FilterMode: { Linear: 0 },
    MipmapMode: { None: 0 },
    Paint: class {
      private _label = `paint-${++paintId}`;
      setColor(color: ArrayLike<number>) {
        paintColors.set(this, Array.from(color));
      }
      setBlendMode(m: unknown) {
        blendModes.push(m);
      }
      setShader() {}
      delete() {
        deletedPaints.push(this._label);
      }
    },
    RuntimeEffect: { Make: () => (opts.runtimeSupported ? fakeEffect : null) },
    Color4f: (r: number, g: number, b: number, a: number) => new Float32Array([r, g, b, a]),
    LTRBRect: (l: number, t: number, r: number, b: number) => new Float32Array([l, t, r, b]),
  } as unknown as CanvasKit;

  return {
    kit,
    calls,
    deletedSurfaces,
    deletedPaints,
    deletedShaders,
    deletedSrcShaders,
    deletedSnapshots,
    childrenCounts,
    uniformsSeen,
    blendModes,
    onscreenCount: () => onscreenCount,
    onscreenSizes,
    offscreenSizes,
    canvasSurfaceId: (canvas: unknown) =>
      typeof canvas === 'object' && canvas !== null ? canvasSurfaceIds.get(canvas) : undefined,
    snapshotSurfaceId: (image: unknown) =>
      typeof image === 'object' && image !== null ? snapshotSurfaceIds.get(image) : undefined,
    paintColor: (paint: unknown) =>
      typeof paint === 'object' && paint !== null ? paintColors.get(paint) : undefined,
    deletedContexts,
    deletedGrContexts,
    failAt: (stage: FailStage) => {
      failStage = stage;
    },
  };
}
