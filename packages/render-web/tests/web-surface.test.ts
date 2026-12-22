import { describe, expect, it } from 'bun:test';
import type { CanvasKit } from 'canvaskit-wasm';
import { createWebSurface } from '../src/web-surface.js';

interface Call {
  method: string;
  args: unknown[];
}

interface MockCanvas {
  save(): number;
  restore(): void;
  translate(x: number, y: number): void;
  scale(sx: number, sy: number): void;
  rotate(deg: number, cx: number, cy: number): void;
  clear(color: Float32Array): void;
}

function makeCanvas(calls: Call[]): MockCanvas {
  return {
    save() {
      calls.push({ method: 'save', args: [] });
      return 0;
    },
    restore() {
      calls.push({ method: 'restore', args: [] });
    },
    translate(x, y) {
      calls.push({ method: 'translate', args: [x, y] });
    },
    scale(sx, sy) {
      calls.push({ method: 'scale', args: [sx, sy] });
    },
    rotate(deg, cx, cy) {
      calls.push({ method: 'rotate', args: [deg, cx, cy] });
    },
    clear(color) {
      // Copied at call time: the source reuses one scratch buffer.
      calls.push({ method: 'clear', args: [Array.from(color)] });
    },
  };
}

type FailStage = 'none' | 'context' | 'grcontext' | 'surface';

const SRGB = { name: 'SRGB' };

/**
 * A kit that makes a WebGL surface in the three steps `createWebSurface` takes: a context handle
 * for the canvas, a GPU context for the handle, an on-screen surface for the GPU context. The
 * surface's `flush`/`delete` go to the same call log as its canvas, and so do the two releases:
 * `deleteGrContext` and `deleteContext`, each with the handle it belongs to. Handles count from 1.
 * The two calls that make something go to `made` instead. It has no `MakeWebGLCanvasSurface`, so
 * a call to that throws.
 */
function makeSurfaceKit(
  calls: Call[],
  failAt: FailStage = 'none',
): { kit: CanvasKit; canvas: MockCanvas; made: Call[] } {
  const made: Call[] = [];
  const canvas = makeCanvas(calls);
  let handles = 0;
  const kit = {
    ColorSpace: { SRGB },
    GetWebGLContext: (target: unknown) => {
      if (failAt === 'context') return 0;
      made.push({ method: 'GetWebGLContext', args: [target] });
      return ++handles;
    },
    MakeWebGLContext: (handle: number) => {
      if (failAt === 'grcontext') return null;
      return {
        handle,
        delete: () => {
          calls.push({ method: 'deleteGrContext', args: [handle] });
        },
      };
    },
    MakeOnScreenGLSurface: (
      context: { handle: number },
      width: number,
      height: number,
      colorSpace: unknown,
    ) => {
      if (failAt === 'surface') return null;
      made.push({
        method: 'MakeOnScreenGLSurface',
        args: [context.handle, width, height, colorSpace],
      });
      return {
        getCanvas: () => canvas,
        flush: () => {
          calls.push({ method: 'flush', args: [] });
        },
        delete: () => {
          calls.push({ method: 'delete', args: [] });
        },
      };
    },
    deleteContext: (handle: number) => {
      calls.push({ method: 'deleteContext', args: [handle] });
    },
  } as unknown as CanvasKit;
  return { kit, canvas, made };
}

const methods = (calls: Call[]): string[] => calls.map((c) => c.method);

/** The calls that release something, in call order. */
const releases = (calls: Call[]): Call[] =>
  calls.filter((c) => ['delete', 'deleteGrContext', 'deleteContext'].includes(c.method));

describe('createWebSurface', () => {
  it('returns null, with nothing to release, when the canvas gives no WebGL context', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls, 'context');
    expect(createWebSurface(kit, {} as HTMLCanvasElement)).toBeNull();
    expect(calls).toEqual([]);
  });

  it('returns null and releases the context handle when no GPU context can be made', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls, 'grcontext');
    expect(createWebSurface(kit, {} as HTMLCanvasElement)).toBeNull();
    expect(releases(calls)).toEqual([{ method: 'deleteContext', args: [1] }]);
  });

  it('returns null and releases the GPU context, then its handle, when no surface can be made', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls, 'surface');
    expect(createWebSurface(kit, {} as HTMLCanvasElement)).toBeNull();
    expect(releases(calls)).toEqual([
      { method: 'deleteGrContext', args: [1] },
      { method: 'deleteContext', args: [1] },
    ]);
  });

  it('makes the surface on a context of its own, at the size of the backing store', () => {
    const calls: Call[] = [];
    const { kit, made } = makeSurfaceKit(calls);
    const element = { width: 320, height: 200 } as HTMLCanvasElement;
    expect(createWebSurface(kit, element)).not.toBeNull();
    expect(made).toEqual([
      { method: 'GetWebGLContext', args: [element] },
      { method: 'MakeOnScreenGLSurface', args: [1, 320, 200, SRGB] },
    ]);
  });

  it('forwards save/restore/translate/scale to the CK canvas', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement);
    expect(surface).not.toBeNull();
    surface!.canvas.save();
    surface!.canvas.restore();
    surface!.canvas.translate(10, 20);
    surface!.canvas.scale(2, 3);
    expect(calls).toEqual([
      { method: 'save', args: [] },
      { method: 'restore', args: [] },
      { method: 'translate', args: [10, 20] },
      { method: 'scale', args: [2, 3] },
    ]);
  });

  it('forwards rotate value verbatim (pass-through, no radians→degrees conversion)', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement);
    surface!.canvas.rotate(Math.PI / 2, 5, 10);
    expect(calls).toEqual([{ method: 'rotate', args: [Math.PI / 2, 5, 10] }]);
  });

  it('unpacks a packed ARGB integer into [r, g, b, a] floats for CK clear', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement);
    // Four different channel values, so a swap of any two shows: A=0xCC, R=0x33, G=0x66, B=0x99.
    surface!.canvas.clear(0xcc336699);
    expect(methods(calls)).toEqual(['clear']);
    const [r, g, b, a] = calls[0]!.args[0] as number[];
    // The colour is handed over as a Float32Array, hence toBeCloseTo.
    expect(r).toBeCloseTo(0x33 / 255, 6);
    expect(g).toBeCloseTo(0x66 / 255, 6);
    expect(b).toBeCloseTo(0x99 / 255, 6);
    expect(a).toBeCloseTo(0xcc / 255, 6);
  });

  it('exposes the CK canvas the CanvasLike wraps, so a frame picture can be presented', () => {
    const calls: Call[] = [];
    const { kit, canvas } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement);
    expect(surface!.ckCanvas as unknown).toBe(canvas);
  });

  it('flush() presents the surface — draws are invisible until it runs', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement)!;
    surface.canvas.clear(0xff000000);
    expect(methods(calls)).not.toContain('flush');
    surface.flush();
    expect(methods(calls).at(-1)).toBe('flush');
  });

  it('dispose() deletes the CK surface exactly once and makes flush() a no-op', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement)!;
    surface.dispose();
    surface.dispose();
    expect(methods(calls).filter((m) => m === 'delete')).toHaveLength(1);
    surface.flush();
    expect(methods(calls)).not.toContain('flush');
  });

  it('dispose() releases the surface, then its GPU context, then the context handle, each once', () => {
    const calls: Call[] = [];
    const { kit } = makeSurfaceKit(calls);
    const surface = createWebSurface(kit, {} as HTMLCanvasElement)!;
    expect(releases(calls)).toEqual([]);
    surface.dispose();
    surface.dispose();
    // The GPU context makes its handle current to delete itself, so the handle goes last.
    expect(releases(calls)).toEqual([
      { method: 'delete', args: [] },
      { method: 'deleteGrContext', args: [1] },
      { method: 'deleteContext', args: [1] },
    ]);
  });

  it('a canvas whose surface was disposed takes a new surface, on a new context handle', () => {
    const calls: Call[] = [];
    const { kit, made } = makeSurfaceKit(calls);
    const element = { width: 8, height: 8 } as HTMLCanvasElement;
    createWebSurface(kit, element)!.dispose();
    element.width = 16;
    const second = createWebSurface(kit, element);
    expect(second).not.toBeNull();
    expect(made.at(-1)).toEqual({ method: 'MakeOnScreenGLSurface', args: [2, 16, 8, SRGB] });
    second!.dispose();
    expect(releases(calls).slice(3)).toEqual([
      { method: 'delete', args: [] },
      { method: 'deleteGrContext', args: [2] },
      { method: 'deleteContext', args: [2] },
    ]);
  });
});
