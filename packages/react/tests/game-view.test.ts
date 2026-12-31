import { describe, expect, it } from 'bun:test';
import { findByType, flatChildren, installGameViewMocks } from './support/game-view-mocks.js';

// The frame loop, the engine context and the pixel density. The rest of GameView
// is in game-view.{postfx,web-capture,native-capture,input,context-loss}.test.ts.
const rig = await installGameViewMocks();

const CONTEXT_KEYS = [
  'world',
  'camera',
  'input',
  'audio',
  'assets',
  'scenes',
  'loop',
  'renderer',
  'batch',
];

describe('GameView', () => {
  it('the context given to onReady and to descendants holds the one instance of each engine object', () => {
    const received: unknown[] = [];
    const { tree } = rig.mount({
      onReady: (ctx) => {
        received.push(ctx);
      },
    });

    expect(received).toHaveLength(1);
    const ctx = received[0] as Record<string, unknown>;
    expect(Object.keys(ctx).sort()).toEqual([...CONTEXT_KEYS].sort());
    for (const key of CONTEXT_KEYS) {
      expect(rig.run.constructed[key]).toHaveLength(1);
      expect(ctx[key]).toBe(rig.run.constructed[key]?.[0]);
    }
    // The outer Provider carries the safe area; the one inside it is GameContext's.
    const safeAreaProvider = findByType(tree, 'Provider');
    const gameProvider = flatChildren(safeAreaProvider!)[0];
    expect(gameProvider?.type).toBe('Provider');
    expect(gameProvider?.props.value).toBe(ctx);
    rig.unmount();
  });

  it('onReady runs once, before the loop starts', () => {
    const startedAtReady: boolean[] = [];
    rig.mount({
      onReady: () => {
        startedAtReady.push(rig.run.loop!._started);
      },
    });

    expect(startedAtReady).toEqual([false]);
    expect(rig.run.loop!._started).toBe(true);
    rig.unmount();
  });

  it('a StrictMode effect re-run keeps one onReady call and one sprite query, and the loop runs', () => {
    const received: unknown[] = [];
    rig.mount({
      onReady: (ctx) => {
        received.push(ctx);
      },
    });
    expect(rig.run.registeredQueries).toHaveLength(1);

    rig.remountEffects();

    expect(rig.run.constructed.world).toHaveLength(1);
    expect(received).toHaveLength(1);
    expect(rig.run.registeredQueries).toHaveLength(1);
    expect(rig.run.loop!._started).toBe(true);
    rig.tick();
    expect(rig.run.renderer!.calls.some((c) => c.op === 'begin')).toBe(true);
    rig.unmount();
    expect(rig.run.registeredQueries).toHaveLength(0);
  });

  it('a new mount after an unmount gets its own onReady call', () => {
    const received: unknown[] = [];
    const onReady = (ctx: unknown): void => {
      received.push(ctx);
    };
    rig.mount({ onReady });
    rig.unmount();
    rig.mount({ onReady });

    expect(received).toHaveLength(2);
    expect(received[1]).not.toBe(received[0]);
    rig.unmount();
  });
});

describe('GameView — GameConfig', () => {
  it('fixedDt and maxDt reach the GameLoop constructor', () => {
    rig.mount({ config: { fixedDt: 0.008, maxDt: 0.1 } });
    expect(rig.run.constructorArgs.loop).toEqual([{ fixedDt: 0.008, maxDt: 0.1 }]);
    rig.unmount();
  });

  it('assetLoader is the loader the AssetManager is constructed with', () => {
    const assetLoader = () => Promise.resolve(null);
    rig.mount({ config: { assetLoader } });
    expect(rig.run.constructorArgs.assets).toHaveLength(1);
    expect(rig.run.constructorArgs.assets?.[0]).toBe(assetLoader);
    rig.unmount();
  });

  it('without an assetLoader the AssetManager gets a loader that resolves null', async () => {
    rig.mount();
    const loader = rig.run.constructorArgs.assets?.[0] as (key: string) => Promise<unknown>;
    expect(await loader('hero.png')).toBeNull();
    rig.unmount();
  });

  it('renderer.begin clears to opaque black by default', () => {
    rig.mount();
    rig.tick();
    const begin = rig.run.renderer!.calls.find((c) => c.op === 'begin');
    expect(begin?.args).toEqual([0xff000000]);
    rig.unmount();
  });

  it('renderer.begin clears to config.clearColor when it is set', () => {
    rig.mount({ config: { clearColor: 0xff123456 } });
    rig.tick();
    const begin = rig.run.renderer!.calls.find((c) => c.op === 'begin');
    expect(begin?.args).toEqual([0xff123456]);
    rig.unmount();
  });

  it('onRenderBackground runs after applyCamera and before the batch flush, with the context and the renderer canvas', () => {
    const ready: unknown[] = [];
    const seen: Array<{ ctx: unknown; canvas: unknown; ops: string[] }> = [];
    rig.mount({
      onReady: (ctx) => {
        ready.push(ctx);
      },
      config: {
        onRenderBackground: (ctx, canvas) => {
          seen.push({ ctx, canvas, ops: rig.run.renderer!.calls.map((c) => c.op) });
        },
      },
    });

    rig.tick();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.ops).toEqual(['setCanvas', 'begin', 'applyCamera']);
    expect(seen[0]?.ctx).toBe(ready[0]);
    expect(rig.run.bridge).not.toBeNull();
    expect(seen[0]?.canvas).toBe(rig.run.bridge?.canvas);
    expect(rig.run.renderer!.calls.map((c) => c.op)).toEqual([
      'setCanvas',
      'begin',
      'applyCamera',
      'flush',
      'end',
    ]);
    rig.unmount();
  });

  it('Canvas is not opaque by default', () => {
    const canvas = findByType(rig.mount().tree, 'Canvas');
    expect(canvas?.props.opaque).toBe(false);
    rig.unmount();
  });

  it('config.opaque makes the Canvas opaque', () => {
    const canvas = findByType(rig.mount({ config: { opaque: true } }).tree, 'Canvas');
    expect(canvas?.props.opaque).toBe(true);
    rig.unmount();
  });
});

describe('GameView — container View', () => {
  it('onLayout sets the camera viewport to the laid-out size', () => {
    rig.mount();
    const onLayout = rig.run.containerProps?.onLayout as (e: unknown) => void;

    onLayout({ nativeEvent: { layout: { x: 0, y: 0, width: 412, height: 915 } } });

    expect(rig.run.camera!.setViewportCalls).toEqual([{ w: 412, h: 915 }]);
    rig.unmount();
  });
});

describe('GameView — camera wiring', () => {
  it('subscribes to onLateUpdate and forwards dt to camera.update', () => {
    rig.mount();
    const loop = rig.run.loop!;
    const camera = rig.run.camera!;

    expect(loop.onLateUpdate._handler).not.toBeNull();
    loop.onLateUpdate._handler?.(0.016);
    loop.onLateUpdate._handler?.(0.032);

    expect(camera.updateCalls).toEqual([0.016, 0.032]);
    rig.unmount();
  });

  it('onPreRender calls renderer in order: begin → applyCamera → flush → end', () => {
    rig.mount();
    const renderer = rig.run.renderer!;
    const batch = rig.run.batch!;

    rig.tick();

    const ops = renderer.calls.map((c) => c.op);
    const beginIdx = ops.indexOf('begin');
    const applyIdx = ops.indexOf('applyCamera');
    const flushIdx = ops.indexOf('flush');
    const endIdx = ops.indexOf('end');
    expect(beginIdx).toBeGreaterThanOrEqual(0);
    expect(applyIdx).toBeGreaterThan(beginIdx);
    expect(flushIdx).toBeGreaterThan(applyIdx);
    expect(endIdx).toBeGreaterThan(flushIdx);
    expect(batch.flushCalls).toBe(1);
    rig.unmount();
  });

  it('applyCamera receives camera.effectiveX/Y (shake-inclusive), not raw x/y', () => {
    rig.mount();
    const camera = rig.run.camera!;
    const renderer = rig.run.renderer!;

    camera.x = 10;
    camera.y = 20;
    camera.effectiveX = 15;
    camera.effectiveY = 25;
    camera.zoom = 2;
    camera.rotation = 0.5;
    camera.viewportWidth = 800;
    camera.viewportHeight = 600;

    rig.tick();

    const applyCall = renderer.calls.find((c) => c.op === 'applyCamera');
    expect(applyCall?.args).toEqual([15, 25, 2, 0.5, 800, 600]);
    rig.unmount();
  });

  it('cleanup unsubscribes onLateUpdate and onPreRender', () => {
    rig.mount();
    const loop = rig.run.loop!;
    expect(loop.onLateUpdate._unsubscribed).toBe(false);
    expect(loop.onPreRender._unsubscribed).toBe(false);

    rig.unmount();

    expect(loop.onLateUpdate._unsubscribed).toBe(true);
    expect(loop.onPreRender._unsubscribed).toBe(true);
    expect(loop._started).toBe(false);
  });
});

describe('GameView — PostFxRenderHook', () => {
  it('onRenderPostFx runs once per frame after the batch flush and before renderer.end, with the context, the renderer canvas and the frame bridge', () => {
    const ready: unknown[] = [];
    const seen: Array<{ ctx: unknown; canvas: unknown; bridge: unknown; ops: string[] }> = [];
    rig.mount({
      onReady: (ctx) => {
        ready.push(ctx);
      },
      config: {
        onRenderPostFx: (ctx, canvas, bridge) => {
          seen.push({ ctx, canvas, bridge, ops: rig.run.renderer!.calls.map((c) => c.op) });
        },
      },
    });

    rig.tick();

    expect(seen).toHaveLength(1);
    expect(seen[0]?.ops).toEqual(['setCanvas', 'begin', 'applyCamera', 'flush']);
    expect(seen[0]?.ctx).toBe(ready[0]);
    expect(rig.run.bridge).not.toBeNull();
    expect(seen[0]?.bridge).toBe(rig.run.bridge);
    expect(seen[0]?.canvas).toBe(rig.run.bridge?.canvas);
    // The bridge the hook binds its chain on is the one the frame was drawn through.
    expect(rig.run.batch!.drawAtlas).toBe(rig.run.bridge?.drawAtlas);
    expect(rig.run.renderer!.calls.at(-1)?.op).toBe('end');

    rig.tick();
    expect(seen).toHaveLength(2);
    expect(seen[1]?.bridge).toBe(rig.run.bridge);
    rig.unmount();
  });

  it('a frame without onRenderPostFx does not throw', () => {
    rig.mount({ config: {} });
    expect(() => rig.tick()).not.toThrow();
    rig.unmount();
  });
});

describe('GameView — high-DPI scene texture', () => {
  it('native: capture is dispatched at physical pixels — PixelRatio=2, 400×600 → 800×1200', () => {
    // The native surface is built inside the UI-thread worklet, so the
    // physical-pixel size is asserted on the dispatch arguments rather than on
    // MakeOffscreen (which does not run on this thread).
    rig.env.platformOS = 'ios';
    rig.env.pixelRatio = 2;
    rig.env.viewport = { w: 400, h: 600 };
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    expect(rig.run.scheduledOnUI.at(-1)?.args[4]).toBe(800);
    expect(rig.run.scheduledOnUI.at(-1)?.args[5]).toBe(1200);
    rig.unmount();
  });

  it('web: capture uses physical pixels — PixelRatio=2, layout=400×600 → MakeOffscreen at 800×1200', () => {
    rig.env.platformOS = 'web';
    rig.env.pixelRatio = 2;
    rig.env.viewport = { w: 400, h: 600 };
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    expect(rig.run.makeOffscreenCalls[0]).toEqual({ width: 800, height: 1200 });
    rig.unmount();
  });

  it('beginFrame is called with pixelDensity=2 as 4th arg (recording bounds at physical res)', () => {
    rig.env.pixelRatio = 2;
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    const bounds = rig.run.beginRecordingBounds[0];
    expect(bounds).toBeDefined();
    expect(bounds?.width).toBe(800);
    expect(bounds?.height).toBe(1200);
    // scale(2, 2) baked into the recording
    expect(rig.run.recordingScales[0]).toBe(2);
    rig.unmount();
  });

  it('beginFrame picks up a pixel ratio that changes after mount', () => {
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    // The bridge bakes no scale into the recording at a ratio of 1.
    expect(rig.run.recordingScales).toHaveLength(0);
    expect(rig.run.beginRecordingBounds[0]).toEqual({ width: 400, height: 600 });

    rig.env.pixelRatio = 2;
    rig.fireDimensionsChange();
    rig.run.beginRecordingBounds.length = 0;
    rig.run.recordingScales.length = 0;
    rig.tick();

    expect(rig.run.recordingScales[0]).toBe(2);
    expect(rig.run.beginRecordingBounds[0]).toEqual({ width: 800, height: 1200 });
    rig.unmount();
  });

  it('native: capture dims follow a pixel ratio that changes after mount', () => {
    rig.env.platformOS = 'ios';
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    expect(rig.run.scheduledOnUI.at(-1)?.args[4]).toBe(400);
    expect(rig.run.scheduledOnUI.at(-1)?.args[5]).toBe(600);

    rig.env.pixelRatio = 3;
    rig.fireDimensionsChange();
    rig.tick();

    expect(rig.run.scheduledOnUI.at(-1)?.args[4]).toBe(1200);
    expect(rig.run.scheduledOnUI.at(-1)?.args[5]).toBe(1800);
    rig.unmount();
  });

  it('web: capture surface and compiled postfx size follow a pixel ratio that changes after mount', () => {
    rig.env.platformOS = 'web';
    rig.env.hasPostFxBinding = true;
    rig.mount();
    const camera = rig.run.camera!;
    camera.viewportWidth = 400;
    camera.viewportHeight = 600;
    rig.tick();
    expect(rig.run.makeOffscreenCalls).toEqual([{ width: 400, height: 600 }]);
    expect(rig.run.compilePassesCalls).toEqual([[null, null, 400, 600]]);

    rig.env.pixelRatio = 2;
    rig.fireDimensionsChange();
    // A new size keeps the old surface for two frames (#1104).
    rig.tick();
    rig.tick();
    expect(rig.run.makeOffscreenCalls).toHaveLength(1);
    rig.tick();
    // An unchanged ratio keeps the reallocated surface.
    rig.tick();

    expect(rig.run.makeOffscreenCalls).toEqual([
      { width: 400, height: 600 },
      { width: 800, height: 1200 },
    ]);
    expect(rig.run.surfaceDisposeCount).toBe(1);
    expect(rig.run.compilePassesCalls[1]).toEqual([null, null, 800, 1200]);
    expect(rig.run.compilePassesCalls[2]).toEqual([null, null, 800, 1200]);
    rig.unmount();
  });

  it('subscribes to the Dimensions change event and removes the subscription on unmount', () => {
    rig.mount();
    expect(rig.run.dimensionsEvents).toEqual(['change']);
    expect(rig.run.dimensionsListeners).toHaveLength(1);

    rig.unmount();

    expect(rig.run.dimensionsListeners).toHaveLength(0);
  });
});

describe('GameView — frame time forwarded to beginFrame', () => {
  it('beginFrame receives clock.elapsed, read again on every tick', () => {
    rig.mount();
    const loop = rig.run.loop!;
    const camera = rig.run.camera!;
    camera.viewportWidth = 320;
    camera.viewportHeight = 240;

    loop.clock.elapsed = 1.0;
    rig.tick();
    loop.clock.elapsed = 2.0;
    rig.tick();

    expect(rig.run.beginFrameTimes).toEqual([1.0, 2.0]);
    rig.unmount();
  });
});
