import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import { JsiSkSurfaceFactory } from '@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkSurfaceFactory';
import { createSceneSurfaceCache, type SceneSurfaceModuleLike } from '../src/scene-texture.js';
import {
  type FakeCanvas,
  type FakeGLCanvas,
  makeFakeCanvas,
  makeFakeGLCanvas,
} from './support/fake-canvas.js';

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

/**
 * RN-Skia's own factory over a CanvasKit that counts what `MakeOffscreen` builds and what is given
 * back: the canvas's WebGL context, CanvasKit's handle for it and the GPU context.
 */
function setupCounting(opts: { contextType?: string; deleteContext?: boolean } = {}) {
  const log: string[] = [];
  const made: FakeGLCanvas[] = [];
  scope.OffscreenCanvas = function OffscreenCanvas() {
    const canvas = makeFakeGLCanvas(opts.contextType ?? 'webgl2', (entry) => log.push(entry));
    made.push(canvas);
    return canvas;
  };
  const handles = new Set<number>();
  let lastHandle = 0;
  const gpuContexts = new Set<number>();
  const fail = { gpuContext: false, renderTarget: false };
  const canvasKit = {
    GetWebGLContext: (): number => {
      const handle = ++lastHandle;
      handles.add(handle);
      return handle;
    },
    MakeWebGLContext: (handle: number) => {
      if (fail.gpuContext) return null;
      gpuContexts.add(handle);
      return {
        delete: (): void => {
          log.push('gpu context');
          gpuContexts.delete(handle);
        },
      };
    },
    deleteContext: (handle: number): void => {
      log.push('handle');
      handles.delete(handle);
    },
    MakeRenderTarget: () =>
      fail.renderTarget ? null : { dispose: (): number => log.push('surface') },
    MakeSurface: () => ({ dispose: (): void => {} }),
  };
  const kit: Partial<typeof canvasKit> = canvasKit;
  if (opts.deleteContext === false) delete kit.deleteContext;
  const factory = new JsiSkSurfaceFactory(canvasKit as unknown as SkiaCanvasKit);
  const cache = createSceneSurfaceCache({
    Surface: factory,
  } as unknown as SceneSurfaceModuleLike);
  const live = () => made.filter((canvas) => !canvas.isLost()).length;
  return { cache, fail, gpuContexts, handles, live, log, made };
}

describe('createSceneSurfaceCache: the WebGL context of a replaced capture (#1104)', () => {
  it('keeps one context alive across 20 sizes, and none after dispose()', () => {
    const { cache, gpuContexts, handles, live, made } = setupCounting();

    for (let i = 0; i < 20; i++) expect(cache.acquire(800 + i, 600 + i)).not.toBeNull();

    expect(made).toHaveLength(20);
    expect(live()).toBe(1);
    expect(handles.size).toBe(1);
    expect(gpuContexts.size).toBe(1);
    // Each replaced canvas lost its context once, with no listener left to take it for a real loss.
    expect(made.slice(0, 19).map((canvas) => canvas.loseCalls)).toEqual(Array(19).fill([0]));
    expect(made[19]?.loseCalls).toEqual([]);

    cache.dispose();
    cache.dispose();
    expect(live()).toBe(0);
    expect(handles.size).toBe(0);
    expect(gpuContexts.size).toBe(0);
    expect(made[19]?.loseCalls).toEqual([0]);
  });

  it('releases the surface, then the GPU context, then its handle, then the context', () => {
    const { cache, log } = setupCounting();
    cache.acquire(800, 600);
    cache.acquire(640, 480);
    expect(log).toEqual(['surface', 'gpu context', 'handle', 'lose']);
  });

  it('does not take the loss it caused for a loss of the new capture', () => {
    const { cache, made } = setupCounting();
    cache.acquire(800, 600);
    const second = cache.acquire(640, 480);

    expect(made[0]?.fire('webglcontextlost').defaultPrevented).toBe(false);

    expect(cache.acquire(640, 480)).toBe(second);
    expect(made).toHaveLength(2);
  });

  it('releases what is left of a capture whose context the browser took', () => {
    const { cache, gpuContexts, handles, made } = setupCounting();
    cache.acquire(800, 600);

    made[0]?.loseFromOutside();
    made[0]?.fire('webglcontextlost');
    expect(cache.acquire(800, 600)).not.toBeNull();

    // Already lost, so there is nothing to lose again.
    expect(made[0]?.loseCalls).toEqual([]);
    expect(handles.size).toBe(1);
    expect(gpuContexts.size).toBe(1);
  });

  it.each(['gpuContext', 'renderTarget'] as const)(
    'releases the context of a capture that RN-Skia could not finish (no %s)',
    (step) => {
      const { cache, fail, gpuContexts, handles, live, made } = setupCounting();

      fail[step] = true;
      expect(cache.acquire(800, 600)).toBeNull();
      expect(made).toHaveLength(1);
      expect(made[0]?.loseCalls).toEqual([0]);
      expect(handles.size).toBe(0);
      expect(gpuContexts.size).toBe(0);

      fail[step] = false;
      expect(cache.acquire(800, 600)).not.toBeNull();
      expect(live()).toBe(1);
    },
  );

  it('releases a WebGL 1 context too', () => {
    const { cache, live } = setupCounting({ contextType: 'webgl' });
    cache.acquire(800, 600);
    cache.acquire(640, 480);
    expect(live()).toBe(1);
  });

  it('releases what it can where CanvasKit has no deleteContext', () => {
    const { cache, gpuContexts, live } = setupCounting({ deleteContext: false });
    cache.acquire(800, 600);
    cache.acquire(640, 480);
    expect(live()).toBe(1);
    expect(gpuContexts.size).toBe(1);
  });
});
