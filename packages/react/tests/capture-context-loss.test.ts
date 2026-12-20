import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { JsiSkSurfaceFactory } from '@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkSurfaceFactory';
import { createSceneSurfaceCache, type SceneSurfaceModuleLike } from '../src/scene-texture.js';
import { type FakeCanvas, makeFakeCanvas } from './support/fake-canvas.js';

// The scene capture's canvas is a local inside RN-Skia's web `MakeOffscreen`. These tests run
// RN-Skia's own factory over a fake CanvasKit, so they also fail when a new RN-Skia stops handing
// that canvas to `this.CanvasKit.GetWebGLContext`, the one place the cache can see it.

type SkiaCanvasKit = ConstructorParameters<typeof JsiSkSurfaceFactory>[0];

const scope = globalThis as { OffscreenCanvas?: unknown };
const realOffscreenCanvas = scope.OffscreenCanvas;

/** Every canvas `MakeOffscreen` built, in order. */
let canvases: FakeCanvas[] = [];

beforeEach(() => {
  canvases = [];
  // A constructor that returns an object hands back that object.
  scope.OffscreenCanvas = function OffscreenCanvas() {
    const canvas = makeFakeCanvas();
    canvases.push(canvas);
    return canvas;
  };
});

afterEach(() => {
  if (realOffscreenCanvas === undefined) delete scope.OffscreenCanvas;
  else scope.OffscreenCanvas = realOffscreenCanvas;
});

function setup() {
  const surfaces: { disposed: boolean }[] = [];
  const makeSurface = () => {
    const surface = {
      disposed: false,
      dispose: () => {
        surface.disposed = true;
      },
    };
    surfaces.push(surface);
    return surface;
  };
  const canvasKit = {
    GetWebGLContext: (canvas: unknown) => (canvases.includes(canvas as FakeCanvas) ? 1 : 0),
    MakeWebGLContext: (handle: number) => (handle === 1 ? {} : null),
    MakeRenderTarget: makeSurface,
    MakeSurface: makeSurface,
  };
  const factory = new JsiSkSurfaceFactory(canvasKit as unknown as SkiaCanvasKit);
  const cache = createSceneSurfaceCache({
    Surface: factory,
  } as unknown as SceneSurfaceModuleLike);
  return { cache, canvasKit, factory, surfaces };
}

describe('createSceneSurfaceCache: a lost capture context', () => {
  it('watches the canvas RN-Skia built, and leaves its factory and CanvasKit as they were', () => {
    const { cache, canvasKit, factory } = setup();
    const getContext = canvasKit.GetWebGLContext;

    expect(cache.acquire(800, 600)).not.toBeNull();

    expect(canvases).toHaveLength(1);
    expect(canvases[0]?.listenerCount()).toBe(2);
    expect(factory.CanvasKit).toBe(canvasKit as unknown as SkiaCanvasKit);
    expect(canvasKit.GetWebGLContext).toBe(getContext);
  });

  it('builds a new surface on the first frame after a loss, and watches that one', () => {
    const { cache, surfaces } = setup();
    const first = cache.acquire(800, 600);

    expect(canvases[0]?.fire('webglcontextlost').defaultPrevented).toBe(true);
    const second = cache.acquire(800, 600);

    expect(second).not.toBeNull();
    expect(second).not.toBe(first);
    expect(surfaces.map((s) => s.disposed)).toEqual([true, false]);
    expect(canvases.map((c) => c.listenerCount())).toEqual([0, 2]);

    canvases[1]?.fire('webglcontextlost');
    expect(cache.acquire(800, 600)).not.toBe(second);
    expect(canvases).toHaveLength(3);
  });

  it('builds a new surface after a restore too, since Skia lost what it had on the old one', () => {
    const { cache } = setup();
    const first = cache.acquire(800, 600);

    canvases[0]?.fire('webglcontextlost');
    canvases[0]?.fire('webglcontextrestored');

    expect(cache.acquire(800, 600)).not.toBe(first);
    expect(canvases).toHaveLength(2);
  });

  it('keeps one surface while nothing is lost', () => {
    const { cache } = setup();
    const first = cache.acquire(800, 600);
    for (let frame = 0; frame < 120; frame++) expect(cache.acquire(800, 600)).toBe(first);
    expect(canvases).toHaveLength(1);
  });

  it('takes the listeners off a canvas it replaced for a new size, and off the last on dispose', () => {
    const { cache } = setup();
    cache.acquire(800, 600);
    cache.acquire(640, 480);
    expect(canvases.map((c) => c.listenerCount())).toEqual([0, 2]);

    cache.dispose();
    expect(canvases.map((c) => c.listenerCount())).toEqual([0, 0]);
  });

  it('still makes a surface where there is no OffscreenCanvas, with nothing to watch', () => {
    delete scope.OffscreenCanvas;
    const { cache, surfaces } = setup();
    const surface = cache.acquire(800, 600);
    expect(surface).not.toBeNull();
    expect(cache.acquire(800, 600)).toBe(surface);
    expect(surfaces).toHaveLength(1);
  });
});
