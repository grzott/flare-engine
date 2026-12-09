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

/** A kit whose one WebGL surface records `flush`/`delete` in the same call log as its canvas. */
function makeSurfaceKit(calls: Call[]): { kit: CanvasKit; canvas: MockCanvas } {
  const canvas = makeCanvas(calls);
  const kit = {
    MakeWebGLCanvasSurface: (_canvas: unknown) => ({
      getCanvas: () => canvas,
      flush: () => {
        calls.push({ method: 'flush', args: [] });
      },
      delete: () => {
        calls.push({ method: 'delete', args: [] });
      },
    }),
  } as unknown as CanvasKit;
  return { kit, canvas };
}

const methods = (calls: Call[]): string[] => calls.map((c) => c.method);

describe('createWebSurface', () => {
  it('returns null when MakeWebGLCanvasSurface returns null', () => {
    const kit = { MakeWebGLCanvasSurface: () => null } as unknown as CanvasKit;
    const result = createWebSurface(kit, {} as HTMLCanvasElement);
    expect(result).toBeNull();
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
});
