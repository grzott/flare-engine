import { describe, expect, it } from 'bun:test';
import type { FrameRendererCompiledPass } from '@flare-engine/render';
import type { SceneSurfaceLike, SceneSurfaceModuleLike } from '../src/scene-texture.js';
import {
  createSceneCapture,
  createSceneSurfaceCache,
  releaseSkiaObject,
} from '../src/scene-texture.js';
import type { WebPostFxCompositor } from '../src/web-postfx.js';

/**
 * Regression cover for the WEB-1 defect: on web, RN-Skia's `MakeOffscreen`
 * allocates a fresh `OffscreenCanvas` + WebGL context per call and releases
 * nothing. `GameView` pushes a new picture every frame, so a per-frame
 * allocation blows Chrome's 16-live-context cap within ~16 frames and the
 * on-screen canvas is evicted — the game loop keeps running and paints
 * nothing. See docs/plans/web-target-2026-08.md §12.
 *
 * These exercise the real cache against a counting Skia stub; the count IS the
 * behavior under test, so a stub is the only way to observe it.
 */

interface StubSurface {
  disposed: boolean;
  w: number;
  h: number;
}

/** `Symbol.dispose` is outside this project's ES2022 lib, so it is reached
 *  through a typed lookup rather than a computed key literal. */
const DISPOSE = (Symbol as unknown as { dispose?: symbol }).dispose;

function makeStubSkia(): { module: SceneSurfaceModuleLike; created: StubSurface[] } {
  const created: StubSurface[] = [];
  const module: SceneSurfaceModuleLike = {
    Surface: {
      MakeOffscreen(width: number, height: number) {
        const record: StubSurface = { disposed: false, w: width, h: height };
        created.push(record);
        const surface: Record<string | symbol, unknown> = {
          getCanvas: () => ({ drawPicture: () => {}, clear: () => {} }),
          makeImageSnapshot: () => ({ width: () => width, height: () => height }),
          flush: () => {},
        };
        if (DISPOSE !== undefined) {
          surface[DISPOSE] = (): void => {
            record.disposed = true;
          };
        }
        return surface as unknown as SceneSurfaceLike;
      },
    },
  };
  return { module, created };
}

type Refusal = 'returns null' | 'throws';
const REFUSALS: readonly Refusal[] = ['returns null', 'throws'];

/**
 * Wraps a stub module so the next `gate.refuseNext` allocations are refused
 * the way Skia does when it cannot build the surface: `MakeOffscreen` returns
 * null (react-native-skia 2) or throws (react-native-skia 3).
 * `requests` records every size asked for, refused or not.
 */
function withRefusals<TImage>(
  inner: SceneSurfaceModuleLike<TImage>,
  refusal: Refusal = 'returns null',
): {
  module: SceneSurfaceModuleLike<TImage>;
  gate: { refuseNext: number };
  requests: [number, number][];
} {
  const gate = { refuseNext: 0 };
  const requests: [number, number][] = [];
  const module: SceneSurfaceModuleLike<TImage> = {
    Surface: {
      MakeOffscreen(width: number, height: number) {
        requests.push([width, height]);
        if (gate.refuseNext > 0) {
          gate.refuseNext--;
          if (refusal === 'throws') throw new Error('stub: no offscreen surface');
          return null;
        }
        return inner.Surface.MakeOffscreen(width, height);
      },
    },
  };
  return { module, gate, requests };
}

describe('createSceneSurfaceCache', () => {
  it('allocates one offscreen surface for many frames at a constant size', () => {
    const { module, created } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    for (let frame = 0; frame < 120; frame++) {
      cache.acquire(800, 600);
    }

    expect(created.length).toBe(1);
  });

  it('returns the same surface instance on every frame at a constant size', () => {
    const { module } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    const first = cache.acquire(800, 600);
    const second = cache.acquire(800, 600);

    expect(second).toBe(first);
  });

  it('reallocates when the size changes and disposes the surface it replaced', () => {
    const { module, created } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    cache.acquire(800, 600);
    cache.acquire(800, 600);
    cache.acquire(640, 480);

    expect(created.length).toBe(2);
    expect(created[0]?.disposed).toBe(true);
    expect(created[1]?.disposed).toBe(false);
    expect(created[1]?.w).toBe(640);
    expect(created[1]?.h).toBe(480);
  });

  it('disposes the live surface on dispose()', () => {
    const { module, created } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    cache.acquire(800, 600);
    cache.dispose();

    expect(created[0]?.disposed).toBe(true);
  });

  it('allocates again after dispose() rather than handing back a dead surface', () => {
    const { module, created } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    cache.acquire(800, 600);
    cache.dispose();
    cache.acquire(800, 600);

    expect(created.length).toBe(2);
    expect(created[1]?.disposed).toBe(false);
  });

  it('returns null and allocates nothing for a zero-sized viewport', () => {
    const { module, created } = makeStubSkia();
    const cache = createSceneSurfaceCache(module);

    expect(cache.acquire(0, 0)).toBeNull();
    expect(created.length).toBe(0);
  });

  it('returns null and allocates nothing when either dimension is zero or negative', () => {
    const stub = makeStubSkia();
    const { module, requests } = withRefusals(stub.module);
    const cache = createSceneSurfaceCache(module);

    expect(cache.acquire(0, 600)).toBeNull();
    expect(cache.acquire(800, 0)).toBeNull();
    expect(cache.acquire(-800, 600)).toBeNull();
    expect(cache.acquire(800, -600)).toBeNull();
    expect(requests).toEqual([]);
  });

  it.each(REFUSALS)(
    'returns null when Skia refuses the allocation (MakeOffscreen %s), and asks again on the next call at the same size',
    (refusal) => {
      const stub = makeStubSkia();
      const { module, gate, requests } = withRefusals(stub.module, refusal);
      const cache = createSceneSurfaceCache(module);

      gate.refuseNext = 1;
      expect(cache.acquire(800, 600)).toBeNull();
      expect(requests).toEqual([[800, 600]]);

      const retried = cache.acquire(800, 600);
      expect(retried).not.toBeNull();
      expect(requests).toEqual([
        [800, 600],
        [800, 600],
      ]);
      // The retry's surface is then cached like any other.
      expect(cache.acquire(800, 600)).toBe(retried);
      expect(requests).toHaveLength(2);
    },
  );

  it.each(REFUSALS)(
    'has already disposed the replaced surface when the allocation for a new size is refused (MakeOffscreen %s)',
    (refusal) => {
      const stub = makeStubSkia();
      const { module, gate, requests } = withRefusals(stub.module, refusal);
      const cache = createSceneSurfaceCache(module);

      const old = cache.acquire(800, 600);
      gate.refuseNext = 1;
      expect(cache.acquire(640, 480)).toBeNull();
      expect(stub.created).toHaveLength(1);
      expect(stub.created[0]?.disposed).toBe(true);

      // The disposed surface is not handed back for its old size: it is reallocated.
      const again = cache.acquire(800, 600);
      expect(again).not.toBeNull();
      expect(again).not.toBe(old);
      expect(requests).toEqual([
        [800, 600],
        [640, 480],
        [800, 600],
      ]);
      expect(stub.created[1]?.disposed).toBe(false);
    },
  );
});

/**
 * Per-frame release cover. Measured in a browser (WEB-2): with the snapshot and
 * the previous CPU image never released, CanvasKit's wasm heap is exhausted and
 * `readPixels` throws `Aborted()` — reproduced at iteration 566 of 1200 at
 * 1280x720, matching the ~800-frame death seen in the app. Releasing both
 * survives 1500 frames at 2560x1215.
 */
interface StubImage {
  disposed: boolean;
  kind: 'snapshot' | 'cpu';
}

function makeCaptureStub(): {
  module: SceneSurfaceModuleLike<StubImage>;
  images: StubImage[];
  /** Every call on the stub surface, in order (`drawPicture`, `flush`, `makeImageSnapshot`). */
  ops: string[];
  surfaces: SceneSurfaceLike<StubImage>[];
} {
  const images: StubImage[] = [];
  const ops: string[] = [];
  const surfaces: SceneSurfaceLike<StubImage>[] = [];
  const attachDispose = (record: StubImage, extra: Record<string, unknown> = {}) => {
    const obj: Record<string | symbol, unknown> = { ...extra };
    if (DISPOSE !== undefined) {
      obj[DISPOSE] = (): void => {
        record.disposed = true;
      };
    }
    return obj;
  };

  const module: SceneSurfaceModuleLike<StubImage> = {
    Surface: {
      MakeOffscreen(width: number, height: number) {
        const surface = {
          getCanvas: () => ({
            drawPicture: () => {
              ops.push('drawPicture');
            },
            drawRect: () => {},
          }),
          flush: () => {
            ops.push('flush');
          },
          makeImageSnapshot: () => {
            ops.push('makeImageSnapshot');
            const snapRecord: StubImage = { disposed: false, kind: 'snapshot' };
            images.push(snapRecord);
            const snapshot = attachDispose(snapRecord, {
              makeNonTextureImage: () => {
                const cpuRecord: StubImage = { disposed: false, kind: 'cpu' };
                images.push(cpuRecord);
                return attachDispose(cpuRecord) as unknown as StubImage;
              },
            });
            return snapshot as unknown as StubImage;
          },
          width,
          height,
        } as unknown as SceneSurfaceLike<StubImage>;
        surfaces.push(surface);
        return surface;
      },
    },
  };
  return { module, images, ops, surfaces };
}

interface CompositeCall {
  surface: unknown;
  passes: readonly FrameRendererCompiledPass[];
  width: number;
  height: number;
}

/** A compositor stub that records its calls into the surface op log. */
function makeCompositorStub(ops: string[]): {
  compositor: WebPostFxCompositor<StubImage>;
  calls: CompositeCall[];
  disposeCount: () => number;
} {
  const calls: CompositeCall[] = [];
  let disposed = 0;
  return {
    compositor: {
      composite(surface, passes, width, height) {
        ops.push('composite');
        calls.push({ surface, passes, width, height });
      },
      dispose() {
        disposed++;
      },
    },
    calls,
    disposeCount: () => disposed,
  };
}

function makeCompiledPass(id: string): FrameRendererCompiledPass {
  return {
    id,
    shader: { makeShaderWithChildren: () => null },
    uniforms: new Float32Array([1]),
    children: [],
  };
}

describe('createSceneCapture', () => {
  it('releases the GPU snapshot every frame once it has been copied', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600);

    const snapshots = images.filter((i) => i.kind === 'snapshot');
    expect(snapshots.length).toBe(1);
    expect(snapshots[0]?.disposed).toBe(true);
  });

  it('does not release the image it just returned', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600);

    const cpu = images.filter((i) => i.kind === 'cpu');
    expect(cpu.length).toBe(1);
    expect(cpu[0]?.disposed).toBe(false);
  });

  it('image at frame N is still alive after frames N+1 and N+2 (ring depth 3)', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600); // frame 0 → cpu[0]
    capture.capture({}, 800, 600); // frame 1 → cpu[1]
    capture.capture({}, 800, 600); // frame 2 → cpu[2]

    const cpu = images.filter((i) => i.kind === 'cpu');
    expect(cpu[0]?.disposed).toBe(false);
    expect(cpu[1]?.disposed).toBe(false);
    expect(cpu[2]?.disposed).toBe(false);
  });

  it('image at frame N is released when frame N+3 is captured', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600); // frame 0 → cpu[0]
    capture.capture({}, 800, 600); // frame 1 → cpu[1]
    capture.capture({}, 800, 600); // frame 2 → cpu[2]

    const cpuBeforeRelease = images.filter((i) => i.kind === 'cpu');
    expect(cpuBeforeRelease[0]?.disposed).toBe(false);

    capture.capture({}, 800, 600); // frame 3 → cpu[3]; ring overflows, cpu[0] released

    const cpu = images.filter((i) => i.kind === 'cpu');
    expect(cpu[0]?.disposed).toBe(true);
    expect(cpu[1]?.disposed).toBe(false);
    expect(cpu[2]?.disposed).toBe(false);
    expect(cpu[3]?.disposed).toBe(false);
  });

  it('holds at most three frame images across a long run (ring depth 3)', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    for (let frame = 0; frame < 500; frame++) {
      capture.capture({}, 800, 600);
    }

    const liveCpu = images.filter((i) => i.kind === 'cpu' && !i.disposed);
    const liveSnapshots = images.filter((i) => i.kind === 'snapshot' && !i.disposed);
    expect(liveCpu.length).toBe(3);
    expect(liveSnapshots.length).toBe(0);
  });

  it('releases the held frame image on dispose()', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600);
    capture.dispose();

    expect(images.filter((i) => !i.disposed).length).toBe(0);
  });

  it('dispose() releases all images still in the ring', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    capture.capture({}, 800, 600);
    capture.capture({}, 800, 600);
    capture.capture({}, 800, 600);
    capture.dispose();

    const liveCpu = images.filter((i) => i.kind === 'cpu' && !i.disposed);
    expect(liveCpu.length).toBe(0);
  });

  it('returns null and captures nothing for a zero-sized viewport', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    expect(capture.capture({}, 0, 0)).toBeNull();
    expect(images.length).toBe(0);
  });

  it.each(REFUSALS)(
    'returns null, draws nothing and creates no image when Skia refuses the allocation (MakeOffscreen %s), then captures on the next call',
    (refusal) => {
      const stub = makeCaptureStub();
      const { module, gate, requests } = withRefusals(stub.module, refusal);
      const { compositor, calls } = makeCompositorStub(stub.ops);
      const capture = createSceneCapture(module, { postfx: compositor });
      const passes = [makeCompiledPass('a')];

      gate.refuseNext = 1;
      expect(capture.capture({}, 800, 600, passes)).toBeNull();
      expect(stub.ops).toEqual([]);
      expect(stub.images).toEqual([]);
      expect(calls).toEqual([]);

      const image = capture.capture({}, 800, 600, passes);
      expect(image).not.toBeNull();
      expect(requests).toEqual([
        [800, 600],
        [800, 600],
      ]);
      expect(stub.ops).toEqual(['drawPicture', 'flush', 'composite', 'makeImageSnapshot']);
      expect(stub.images.filter((i) => i.kind === 'cpu')).toHaveLength(1);
    },
  );

  it.each(REFUSALS)(
    'leaves the held frame images alone when a refused allocation (MakeOffscreen %s) makes capture return null',
    (refusal) => {
      const stub = makeCaptureStub();
      const { module, gate } = withRefusals(stub.module, refusal);
      const capture = createSceneCapture(module);

      capture.capture({}, 800, 600);
      capture.capture({}, 800, 600);
      capture.capture({}, 800, 600);
      const opsBefore = stub.ops.length;

      // A resize forces a new allocation once the new size has been held for two frames;
      // refuse it for two frames running.
      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 640, 480)).toBeNull();
      gate.refuseNext = 2;
      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 640, 480)).toBeNull();

      expect(stub.ops).toHaveLength(opsBefore);
      const cpu = stub.images.filter((i) => i.kind === 'cpu');
      expect(cpu).toHaveLength(3);
      expect(cpu.map((i) => i.disposed)).toEqual([false, false, false]);

      // The ring was not advanced by the failed frames: the next good frame is the
      // fourth image, so exactly the oldest one is released.
      expect(capture.capture({}, 640, 480)).not.toBeNull();
      const cpuAfter = stub.images.filter((i) => i.kind === 'cpu');
      expect(cpuAfter.map((i) => i.disposed)).toEqual([true, false, false, false]);
    },
  );

  describe('a new size (#1104)', () => {
    function setup() {
      const stub = makeCaptureStub();
      const { module, requests } = withRefusals(stub.module);
      return { capture: createSceneCapture(module), requests, stub };
    }

    it('keeps the old surface for two frames, then builds one at the new size', () => {
      const { capture, requests, stub } = setup();
      expect(capture.capture({}, 800, 600)).not.toBeNull();
      const opsBefore = stub.ops.length;

      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 640, 480)).toBeNull();
      // Nothing was drawn, and the image on screen is still held.
      expect(stub.ops).toHaveLength(opsBefore);
      expect(stub.images.filter((i) => i.kind === 'cpu').map((i) => i.disposed)).toEqual([false]);
      expect(requests).toEqual([[800, 600]]);

      expect(capture.capture({}, 640, 480)).not.toBeNull();
      expect(requests).toEqual([
        [800, 600],
        [640, 480],
      ]);
      // The new size is the surface's size now: no further hold.
      expect(capture.capture({}, 640, 480)).not.toBeNull();
      expect(requests).toHaveLength(2);
    });

    it('builds the first surface at once', () => {
      const { capture, requests } = setup();
      expect(capture.capture({}, 800, 600)).not.toBeNull();
      expect(requests).toEqual([[800, 600]]);
    });

    it('builds one surface for a size that changes on every frame of a drag, when it settles', () => {
      const { capture, requests } = setup();
      capture.capture({}, 800, 600);

      for (let i = 1; i <= 6; i++) expect(capture.capture({}, 800 + i, 600)).toBeNull();
      expect(capture.capture({}, 806, 600)).toBeNull();
      expect(capture.capture({}, 806, 600)).not.toBeNull();

      expect(requests).toEqual([
        [800, 600],
        [806, 600],
      ]);
    });

    it('holds for 10 frames at most while the size keeps changing', () => {
      const { capture, requests } = setup();
      capture.capture({}, 800, 600);

      const built: number[] = [];
      for (let i = 1; i <= 33; i++) {
        if (capture.capture({}, 800 + i, 600) !== null) built.push(i);
      }

      expect(built).toEqual([11, 22, 33]);
      expect(requests).toHaveLength(4);
    });

    it('draws at once when the size returns to the surface that is kept', () => {
      const { capture, requests } = setup();
      capture.capture({}, 800, 600);

      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 800, 600)).not.toBeNull();
      // The earlier frame at the new size does not count towards the next hold.
      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 640, 480)).toBeNull();
      expect(capture.capture({}, 640, 480)).not.toBeNull();

      expect(requests).toEqual([
        [800, 600],
        [640, 480],
      ]);
    });

    it('does not count a zero-sized frame as a size, and builds at once after dispose()', () => {
      const { capture, requests } = setup();
      capture.capture({}, 800, 600);

      expect(capture.capture({}, 0, 0)).toBeNull();
      expect(capture.capture({}, 800, 600)).not.toBeNull();
      expect(requests).toHaveLength(1);

      capture.dispose();
      expect(capture.capture({}, 640, 480)).not.toBeNull();
      expect(requests).toHaveLength(2);
    });
  });

  it('nonTextureImage: false — snapshot returned directly, makeNonTextureImage never called', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module, { nonTextureImage: false });

    capture.capture({}, 800, 600);

    const cpuImages = images.filter((i) => i.kind === 'cpu');
    expect(cpuImages.length).toBe(0);

    const snapshots = images.filter((i) => i.kind === 'snapshot');
    expect(snapshots.length).toBe(1);
    expect(snapshots[0]?.disposed).toBe(false);
  });

  it('capture(pic, w, h, passes) hands the compositor the cached surface and the same pass array', () => {
    const { module, ops, surfaces } = makeCaptureStub();
    const { compositor, calls } = makeCompositorStub(ops);
    const capture = createSceneCapture(module, { postfx: compositor });
    const passes = [makeCompiledPass('a'), makeCompiledPass('b')];

    capture.capture({}, 800, 600, passes);
    capture.capture({}, 800, 600, passes);

    expect(calls).toHaveLength(2);
    expect(calls[0]?.surface).toBe(surfaces[0]);
    expect(calls[1]?.surface).toBe(surfaces[0]);
    expect(calls[0]?.passes).toBe(passes);
    expect(calls[0]?.width).toBe(800);
    expect(calls[0]?.height).toBe(600);
  });

  it('the composite runs after drawPicture + flush and before the snapshot', () => {
    const { module, ops } = makeCaptureStub();
    const { compositor } = makeCompositorStub(ops);
    const capture = createSceneCapture(module, { postfx: compositor });

    capture.capture({}, 800, 600, [makeCompiledPass('a')]);

    expect(ops).toEqual(['drawPicture', 'flush', 'composite', 'makeImageSnapshot']);
  });

  it('the compositor is not called for an empty or absent pass list', () => {
    const { module, ops } = makeCaptureStub();
    const { compositor, calls } = makeCompositorStub(ops);
    const capture = createSceneCapture(module, { postfx: compositor });

    capture.capture({}, 800, 600, []);
    capture.capture({}, 800, 600);

    expect(calls).toHaveLength(0);
    expect(ops.filter((o) => o === 'makeImageSnapshot')).toHaveLength(2);
  });

  it('passes without a compositor are ignored', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module);

    const img = capture.capture({}, 800, 600, [makeCompiledPass('a')]);

    expect(img).not.toBeNull();
    expect(images.filter((i) => i.kind === 'snapshot')).toHaveLength(1);
  });

  it('dispose() disposes the compositor', () => {
    const { module, ops } = makeCaptureStub();
    const { compositor, disposeCount } = makeCompositorStub(ops);
    const capture = createSceneCapture(module, { postfx: compositor });

    capture.capture({}, 800, 600, [makeCompiledPass('a')]);
    capture.dispose();

    expect(disposeCount()).toBe(1);
  });

  it('retentionDepth: 2 — image at frame N released when frame N+2 is captured', () => {
    const { module, images } = makeCaptureStub();
    const capture = createSceneCapture(module, { retentionDepth: 2 });

    capture.capture({}, 800, 600); // frame 0 → cpu[0]
    capture.capture({}, 800, 600); // frame 1 → cpu[1]

    const cpuBefore = images.filter((i) => i.kind === 'cpu');
    expect(cpuBefore[0]?.disposed).toBe(false);

    capture.capture({}, 800, 600); // frame 2 → cpu[2]; ring overflows, cpu[0] released

    const cpu = images.filter((i) => i.kind === 'cpu');
    expect(cpu[0]?.disposed).toBe(true);
    expect(cpu[1]?.disposed).toBe(false);
    expect(cpu[2]?.disposed).toBe(false);
  });
});

describe('releaseSkiaObject', () => {
  it('releases through dispose() an object that has no Symbol.dispose method', () => {
    // RN-Skia's web host objects in a runtime without Symbol.dispose: the
    // symbol-keyed method is unreachable, the plain dispose() still works.
    let released = 0;
    const target = {
      dispose(): void {
        released++;
      },
    };

    releaseSkiaObject(target);

    expect(released).toBe(1);
  });

  it('releases once, through Symbol.dispose, an object that has both', () => {
    if (DISPOSE === undefined) throw new Error('this runtime has no Symbol.dispose');
    const calls: string[] = [];
    const target: Record<string | symbol, unknown> = {
      dispose(): void {
        calls.push('dispose');
      },
    };
    target[DISPOSE] = (): void => {
      calls.push('symbol');
    };

    releaseSkiaObject(target);

    expect(calls).toEqual(['symbol']);
  });

  it('calls the releasing method on the object itself', () => {
    const target = {
      ref: 'live',
      dispose(): void {
        this.ref = 'deleted';
      },
    };

    releaseSkiaObject(target);

    expect(target.ref).toBe('deleted');
  });

  it('ignores null, undefined and values with nothing to release', () => {
    expect(() => {
      releaseSkiaObject(null);
      releaseSkiaObject(undefined);
      releaseSkiaObject({});
      releaseSkiaObject({ dispose: 'not a function' });
      releaseSkiaObject(7);
    }).not.toThrow();
  });
});
