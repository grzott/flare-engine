import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { SkOffscreenSurfaceLike } from '../src/index.js';
import {
  type RenderShapesOpts,
  renderShapesToImage,
  type ShapeRect,
  type SkiaModuleLike,
  type SkOffscreenCanvasLike,
} from '../src/skia-bridge.js';

// ---------------------------------------------------------------------------
// Mock helpers
// ---------------------------------------------------------------------------

interface MockPaint {
  setColorCalls: Float32Array[];
  setColor(c: Float32Array): void;
}

interface MockCanvas extends SkOffscreenCanvasLike {
  clearCalls: Float32Array[];
  drawRectCalls: Array<{ rect: unknown; paint: unknown }>;
}

interface MockSurface extends SkOffscreenSurfaceLike {
  canvas: MockCanvas;
  snapshotCount: number;
  flush(): void;
}

function makeMockSurface(): MockSurface {
  const canvas: MockCanvas = {
    clearCalls: [],
    drawRectCalls: [],
    drawPicture: () => {},
    drawImageRect: () => {},
    drawRect(rect: unknown, paint: unknown) {
      canvas.drawRectCalls.push({ rect, paint });
    },
    clear(color: unknown) {
      canvas.clearCalls.push(new Float32Array(color as Float32Array));
    },
  };
  const surface: MockSurface = {
    canvas,
    snapshotCount: 0,
    flush() {},
    getCanvas() {
      return canvas;
    },
    makeImageSnapshot(): SkImageLike {
      surface.snapshotCount++;
      return { width: () => 0, height: () => 0, readPixels: () => null };
    },
  };
  return surface;
}

function makeMockPaint(): MockPaint {
  return {
    setColorCalls: [],
    setColor(c: Float32Array) {
      this.setColorCalls.push(new Float32Array(c));
    },
  };
}

interface MockSkia {
  skia: SkiaModuleLike;
  allocCount: number;
  lastW: number;
  lastH: number;
  lastSurface: MockSurface | null;
  paint: MockPaint;
}

function makeMockSkia(surfaceReturnNull = false): MockSkia {
  const stub: MockSkia = {
    allocCount: 0,
    lastW: 0,
    lastH: 0,
    lastSurface: null,
    paint: makeMockPaint(),
    skia: null as unknown as SkiaModuleLike,
  };

  const xywhrect = (x: number, y: number, w: number, h: number) =>
    ({ x, y, w, h }) as unknown as ReturnType<SkiaModuleLike['XYWHRect']>;

  stub.skia = {
    XYWHRect: xywhrect,
    RSXform: () => ({}) as unknown as ReturnType<SkiaModuleLike['RSXform']>,
    Paint: () => stub.paint as unknown as ReturnType<SkiaModuleLike['Paint']>,
    PictureRecorder: () => ({}) as unknown as ReturnType<SkiaModuleLike['PictureRecorder']>,
    ColorFilter: {} as SkiaModuleLike['ColorFilter'],
    Surface: {
      Make(w: number, h: number): SkOffscreenSurfaceLike | null {
        stub.allocCount++;
        stub.lastW = w;
        stub.lastH = h;
        if (surfaceReturnNull) return null;
        stub.lastSurface = makeMockSurface();
        return stub.lastSurface;
      },
    },
  };

  return stub;
}

function makeOpts(overrides: Partial<RenderShapesOpts> = {}): RenderShapesOpts {
  return {
    width: 64,
    height: 32,
    clearColor: 0xff000000,
    shapes: [],
    ...overrides,
  };
}

function makeRect(overrides: Partial<ShapeRect> = {}): ShapeRect {
  return { x: 0, y: 0, w: 10, h: 10, color: 0xff102030, ...overrides };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('renderShapesToImage', () => {
  it('returns null when Surface factory is absent', () => {
    const { skia } = makeMockSkia();
    const { Surface: _unused, ...skiaWithout } = skia;
    const result = renderShapesToImage(skiaWithout as SkiaModuleLike, makeOpts());
    expect(result).toBeNull();
  });

  it('returns null when Surface.Make returns null', () => {
    const { skia } = makeMockSkia(true);
    const result = renderShapesToImage(skia, makeOpts());
    expect(result).toBeNull();
  });

  it('returns null when Surface.Make throws', () => {
    const { skia } = makeMockSkia();
    const throwing: SkiaModuleLike = {
      ...skia,
      Surface: {
        Make() {
          throw new Error('no surface');
        },
      },
    };
    expect(renderShapesToImage(throwing, makeOpts())).toBeNull();
  });

  describe('a react-native-skia 3 module: Surface.MakeRaster, which throws where v2 returns null', () => {
    // `SkiaModuleLike` declares the v2 name, so a v3-shaped module is cast to it.
    function v3Skia(stub: MockSkia, fails: boolean): SkiaModuleLike {
      const { Surface, ...rest } = stub.skia;
      return {
        ...rest,
        Surface: {
          MakeRaster(w: number, h: number): SkOffscreenSurfaceLike | null {
            if (fails) throw new Error('no surface');
            return Surface?.Make(w, h) ?? null;
          },
        },
      } as unknown as SkiaModuleLike;
    }

    it('draws into the surface MakeRaster returns when Make is absent', () => {
      const stub = makeMockSkia();
      const result = renderShapesToImage(
        v3Skia(stub, false),
        makeOpts({ width: 128, height: 256, shapes: [makeRect()] }),
      );
      expect(result).not.toBeNull();
      expect([stub.lastW, stub.lastH]).toEqual([128, 256]);
      const s = stub.lastSurface as MockSurface;
      expect(s.canvas.clearCalls).toHaveLength(1);
      expect(s.canvas.drawRectCalls).toHaveLength(1);
      expect(s.snapshotCount).toBe(1);
    });

    it('returns null when MakeRaster throws', () => {
      const stub = makeMockSkia();
      expect(renderShapesToImage(v3Skia(stub, true), makeOpts())).toBeNull();
    });
  });

  it('empty shape list: clear once, snapshot once, zero drawRect calls', () => {
    const stub = makeMockSkia();
    const result = renderShapesToImage(stub.skia, makeOpts({ shapes: [] }));
    expect(result).not.toBeNull();
    const s = stub.lastSurface as MockSurface;
    expect(s.canvas.clearCalls).toHaveLength(1);
    expect(s.canvas.drawRectCalls).toHaveLength(0);
    expect(s.snapshotCount).toBe(1);
  });

  it('single rect: clear once, drawRect once, snapshot once', () => {
    const stub = makeMockSkia();
    renderShapesToImage(stub.skia, makeOpts({ shapes: [makeRect()] }));
    const s = stub.lastSurface as MockSurface;
    expect(s.canvas.clearCalls).toHaveLength(1);
    expect(s.canvas.drawRectCalls).toHaveLength(1);
    expect(s.snapshotCount).toBe(1);
  });

  it('multiple rects: three shapes produce three drawRect calls', () => {
    const stub = makeMockSkia();
    renderShapesToImage(
      stub.skia,
      makeOpts({
        shapes: [makeRect({ x: 0 }), makeRect({ x: 10 }), makeRect({ x: 20 })],
      }),
    );
    const s = stub.lastSurface as MockSurface;
    expect(s.canvas.drawRectCalls).toHaveLength(3);
  });

  it('ARGB unpack: 0xFF102030 → [r≈0x10/255, g≈0x20/255, b≈0x30/255, a≈1.0]', () => {
    const stub = makeMockSkia();
    renderShapesToImage(stub.skia, makeOpts({ shapes: [makeRect({ color: 0xff102030 })] }));
    const calls = stub.paint.setColorCalls;
    expect(calls).toHaveLength(1);
    const c = calls[0] as Float32Array;
    expect(Math.abs(c[0]! - 0x10 / 255)).toBeLessThan(1e-6);
    expect(Math.abs(c[1]! - 0x20 / 255)).toBeLessThan(1e-6);
    expect(Math.abs(c[2]! - 0x30 / 255)).toBeLessThan(1e-6);
    expect(Math.abs(c[3]! - 1.0)).toBeLessThan(1e-6);
  });

  it('fresh surface each call: two calls invoke Surface.Make twice', () => {
    const stub = makeMockSkia();
    renderShapesToImage(stub.skia, makeOpts());
    renderShapesToImage(stub.skia, makeOpts());
    expect(stub.allocCount).toBe(2);
  });

  it('width/height passthrough: Surface.Make receives opts.width and opts.height', () => {
    const stub = makeMockSkia();
    renderShapesToImage(stub.skia, makeOpts({ width: 128, height: 256 }));
    expect(stub.lastW).toBe(128);
    expect(stub.lastH).toBe(256);
  });

  it('a Skia module typed with the exported SkOffscreenSurfaceLike clears, draws each rect in its colour and returns the detached image', () => {
    const paintColor = new Float32Array(4);
    const paint = {
      setColor(c: Float32Array) {
        paintColor.set(c);
      },
    } as unknown as ReturnType<SkiaModuleLike['Paint']>;
    const cleared: Float32Array[] = [];
    const drawn: Array<{ rect: unknown; color: Float32Array }> = [];
    const canvas: SkOffscreenCanvasLike = {
      drawPicture: () => {},
      drawImageRect: () => {},
      drawRect(rect: unknown) {
        drawn.push({ rect, color: new Float32Array(paintColor) });
      },
      clear(color: unknown) {
        cleared.push(new Float32Array(color as Float32Array));
      },
    };
    const detached: SkImageLike = { width: () => 8, height: () => 4, readPixels: () => null };
    const snapshot: SkImageLike = {
      width: () => 8,
      height: () => 4,
      readPixels: () => null,
      makeNonTextureImage: () => detached,
    };
    const surface: SkOffscreenSurfaceLike = {
      getCanvas: () => canvas,
      makeImageSnapshot: () => snapshot,
      flush() {},
    };
    const skia: SkiaModuleLike = {
      ...makeMockSkia().skia,
      Paint: () => paint,
      Surface: {
        Make(): SkOffscreenSurfaceLike | null {
          return surface;
        },
      },
    };

    const image = renderShapesToImage(
      skia,
      makeOpts({
        width: 8,
        height: 4,
        clearColor: 0x80ff0000,
        shapes: [
          makeRect({ x: 1, y: 2, w: 3, h: 4, color: 0xff00ff00 }),
          makeRect({ x: 5, y: 6, w: 7, h: 8, color: 0x400000ff }),
        ],
      }),
    );

    expect(image).toBe(detached);
    expect(cleared).toEqual([new Float32Array([1, 0, 0, 0x80 / 255])]);
    expect(drawn).toEqual([
      { rect: { x: 1, y: 2, w: 3, h: 4 }, color: new Float32Array([0, 1, 0, 1]) },
      { rect: { x: 5, y: 6, w: 7, h: 8 }, color: new Float32Array([0, 0, 1, 0x40 / 255]) },
    ]);
  });
});
