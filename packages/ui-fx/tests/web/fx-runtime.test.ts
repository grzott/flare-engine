import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import type { CanvasKit } from 'canvaskit-wasm';
import { shatter } from '../../src/core/presets';
import type { FxImage, FxRuntime } from '../../src/runtime/contracts';
import type { AtlasPool } from '../../src/web/atlas';
import type { WebEffect, WebEffects, WebRunState } from '../../src/web/fx-runtime';
import { expectSameNodes, flushFrames, installDom, pendingFrameCount } from '../support/dom';
import { createFakeTarget, type FakeTarget } from '../support/fakes';
import { forgetSource } from '../support/fresh';
import { type MockKit, makeMockKit } from '../support/mock-kit';
import { settle, start } from '../support/run';

installDom();

let { captureView, setWebRasterizer } = await import('../../src/web/capture');
let { createWebFxRuntime } = await import('../../src/web/fx-runtime');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

interface TestEffect extends WebEffect {
  /** The `time` of every `frame` call. */
  times: number[];
  /** The state of every `frame` call's run. */
  states: WebRunState[];
}

/**
 * Draws the whole capture as one sprite, at rest on the element, for `frames` frames. The frame
 * after those reports the effect over.
 */
const spriteEffect = (frames = Number.POSITIVE_INFINITY, sprites = 1): TestEffect => {
  const effect: TestEffect = {
    times: [],
    states: [],
    sprites: () => sprites,
    frame(run: WebRunState, pool: AtlasPool, time: number) {
      effect.times.push(time);
      effect.states.push(run);
      pool.srcs[2] = run.image.width;
      pool.srcs[3] = run.image.height;
      pool.xforms[0] = 1 / run.image.pixelRatio;
      return effect.times.length <= frames;
    },
  };
  return effect;
};

interface Mounted {
  fx: FxRuntime & { dispose(): void };
  canvas: HTMLCanvasElement;
  mk: MockKit;
  kit: ReturnType<typeof mock<() => Promise<CanvasKit>>>;
}

const runtimes: (FxRuntime & { dispose(): void })[] = [];

/** The box a canvas is laid out in, in layout pixels. The test DOM lays nothing out: 0 by 0. */
interface Box {
  width: number;
  height: number;
}

function layOut(canvas: HTMLCanvasElement, box: Box): void {
  Object.defineProperty(canvas, 'clientWidth', { configurable: true, get: () => box.width });
  Object.defineProperty(canvas, 'clientHeight', { configurable: true, get: () => box.height });
}

function mount(
  effects: WebEffects | WebEffect = spriteEffect(),
  o: { kit?: () => Promise<CanvasKit>; box?: Box } = {},
): Mounted {
  const mk = makeMockKit();
  const kit = mock(o.kit ?? (() => Promise.resolve(mk.kit)));
  const canvas = document.createElement('canvas');
  if (o.box !== undefined) layOut(canvas, o.box);
  document.body.appendChild(canvas);
  const table: WebEffects = typeof effects === 'function' ? effects : () => effects;
  const fx = createWebFxRuntime({ kit, canvas, effects: table });
  runtimes.push(fx);
  return { fx, canvas, mk, kit };
}

const methods = (mk: MockKit): string[] => mk.calls.map((call) => call.method);

beforeEach(async () => {
  // Both modules remember what they have warned of for the life of the process, so each test
  // takes new ones: they have warned of nothing, whatever ran before.
  forgetSource('web/capture', 'web/fx-runtime');
  ({ captureView, setWebRasterizer } = await import('../../src/web/capture'));
  ({ createWebFxRuntime } = await import('../../src/web/fx-runtime'));
  Reflect.set(globalThis, 'innerWidth', 400);
  Reflect.set(globalThis, 'innerHeight', 300);
  Reflect.set(globalThis, 'devicePixelRatio', 2);
  warn.mockClear();
});

afterEach(() => {
  for (const fx of runtimes.splice(0)) fx.dispose();
  for (const canvas of [...document.body.querySelectorAll('canvas')]) canvas.remove();
  setWebRasterizer(null);
});

describe('an idle runtime', () => {
  test('sizes the canvas to the window in device pixels, and schedules no frame', () => {
    const { canvas, kit, mk } = mount();

    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
    expect(pendingFrameCount()).toBe(0);
    // CanvasKit loads on the first snapshot effect, not before.
    expect(kit).not.toHaveBeenCalled();
    expect(mk.surfaces).toHaveLength(0);
  });

  test('sizes the canvas to its own box, which a scrollbar makes narrower than the window', () => {
    // A window 400 wide whose page scrolls: the fixed canvas ends where the scrollbar begins.
    const { canvas } = mount(spriteEffect(), { box: { width: 385, height: 300 } });

    expect(canvas.width).toBe(770);
    expect(canvas.height).toBe(600);
  });

  test('a canvas that is not laid out is sized to the window', () => {
    const { canvas } = mount(spriteEffect(), { box: { width: 0, height: 0 } });

    expect(canvas.width).toBe(800);
    expect(canvas.height).toBe(600);
  });

  test('schedules no frame once its only run has ended, and leaves the canvas clear', async () => {
    const { fx, mk } = mount(spriteEffect(2));
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(3);

    expect(events).toEqual(['handoff', 'end:true']);
    expect(pendingFrameCount()).toBe(0);
    // The last frame drew nothing over the clear.
    expect(methods(mk).slice(-2)).toEqual(['clear', 'flush']);
    await flushFrames(2);
    expect(mk.callsOf('flush')).toHaveLength(3);
  });
});

describe('a run', () => {
  test('measures, captures at 2048 px, loads the kit, draws, hands off and ends, in that order', async () => {
    const effect = spriteEffect(2);
    const { fx, mk, kit, canvas } = mount(effect);
    const preset = shatter();
    const { target, events } = start(fx, preset);

    expect(target.measures).toBe(1);
    expect(target.captures).toEqual([]);
    expect(kit).not.toHaveBeenCalled();

    await settle();
    expect(target.captures).toEqual([2048]);
    expect(kit).toHaveBeenCalledTimes(1);
    expectSameNodes(mk.surfaces, [canvas]);
    expect(mk.images.map((image) => image.source)).toEqual([target.images[0]!.handle]);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
    expect(events).toEqual([]);
    expect(target.hidden.value).toBe(0);
    expect(pendingFrameCount()).toBe(1);

    await flushFrames(1);
    expect(mk.callsOf('drawAtlas')).toHaveLength(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(target.hideSyncs).toBe(1);
    const state = effect.states[0]!;
    expect(state.preset).toBe(preset);
    expect(state.rect).toEqual({ x: 10, y: 20, width: 100, height: 40 });
    expect(state.image).toBe(target.images[0]!);
    expect(state.direction).toBe(-1);

    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.images[0]?.deleted).toBe(true);
    // An exit leaves its element hidden: the element is released, not shown again.
    expect(target.hidden.value).toBe(1);
  });

  test('the first frame is flushed, then the target hidden, then onHandoff called, in one callback', async () => {
    const { fx, mk } = mount();
    const target = createFakeTarget();
    target.hideSync = () => {
      mk.calls.push({ method: 'hideSync', args: [target.hidden.value] });
    };
    fx.run(target, shatter(), {
      direction: -1,
      press: null,
      onHandoff: () => mk.calls.push({ method: 'onHandoff', args: [] }),
      onEnd: () => {},
      onFallback: () => {},
    });
    await settle();
    expect(pendingFrameCount()).toBe(1);

    await flushFrames(1);

    expect(methods(mk).slice(-4)).toEqual(['restore', 'flush', 'hideSync', 'onHandoff']);
    // `hidden` is already 1 when `hideSync` applies it.
    expect(mk.callsOf('hideSync')[0]?.args).toEqual([1]);
    expect(methods(mk).indexOf('drawAtlas')).toBeLessThan(methods(mk).indexOf('flush'));
  });

  test('the effect is given the seconds since its first frame', async () => {
    const effect = spriteEffect();
    const { fx } = mount(effect);
    start(fx, shatter());
    await settle();
    await flushFrames(3);

    expect(effect.times[0]).toBe(0);
    expect(effect.times[1]).toBeCloseTo(1 / 60, 10);
    expect(effect.times[2]).toBeCloseTo(2 / 60, 10);
  });

  test('frames 1, 2 and 3 reach drawAtlas with the same typed arrays, and 2 and 3 with the same image and paint', async () => {
    const { fx, mk } = mount();
    start(fx, shatter());
    await settle();
    await flushFrames(3);

    const [first, second, third] = mk.callsOf('drawAtlas');
    expect(second?.args[1]).toBeInstanceOf(Float32Array);
    expect(second?.args[2]).toBeInstanceOf(Float32Array);
    expect(second?.args[5]).toBeInstanceOf(Uint32Array);
    for (const index of [1, 2, 5]) {
      expect(third?.args[index]).toBe(second?.args[index]);
      expect(second?.args[index]).toBe(first?.args[index]);
    }
    // The same image and paint too.
    expect(third?.args[0]).toBe(second?.args[0]);
    expect(third?.args[3]).toBe(second?.args[3]);
    expect(mk.paints).toBe(1);
  });

  test('the blend mode is passed explicitly, as Modulate', async () => {
    const { fx, mk } = mount();
    start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(mk.callsOf('drawAtlas')[0]?.args[4]).toBe(mk.kit.BlendMode.Modulate);
  });

  test('sprites the effect does not use are at zero scale', async () => {
    const effect = spriteEffect();
    const write = effect.frame;
    effect.frame = (run, pool, time) => {
      // A sprite beyond the one the run asked for.
      pool.xforms[4] = 1;
      return write(run, pool, time);
    };
    const { fx, mk } = mount(effect);
    start(fx, shatter());
    await settle();
    await flushFrames(1);

    const xforms = mk.callsOf('drawAtlas')[0]?.args[2] as Float32Array;
    expect(xforms[0]).toBe(1);
    expect(xforms.subarray(4).every((value) => value === 0)).toBe(true);
  });

  test('the padded capture is drawn offset by its padding, so the element lands on its rect', async () => {
    const { fx, mk } = mount();
    const target = createFakeTarget();
    const image: FxImage = { width: 296, height: 176, pixelRatio: 2, padding: 24, handle: {} };
    target.capture = () => Promise.resolve(image);
    start(fx, shatter(), { target });
    await settle();
    await flushFrames(1);

    // Layout pixels to device pixels first, then to the capture's top left corner.
    const frame = methods(mk).slice(methods(mk).indexOf('save'));
    expect(frame.slice(0, 5)).toEqual(['save', 'scale', 'translate', 'drawAtlas', 'restore']);
    expect(mk.callsOf('scale')[0]?.args).toEqual([2, 2]);
    expect(mk.callsOf('translate')[0]?.args).toEqual([10 - 24, 20 - 24]);
    // One sprite, the whole capture at one layout pixel per `pixelRatio` image pixels: its
    // padding of 24 puts the element's own corner at (10, 20).
    const [, srcs, xforms] = mk.callsOf('drawAtlas')[0]!.args as [
      unknown,
      Float32Array,
      Float32Array,
    ];
    expect([...srcs.subarray(0, 4)]).toEqual([0, 0, 296, 176]);
    expect([...xforms.subarray(0, 4)]).toEqual([0.5, 0, 0, 0]);
  });

  test('two runs draw in one frame, with one clear and one flush', async () => {
    const { fx, mk } = mount();
    const a = start(fx, shatter());
    const b = start(fx, shatter());
    await settle();
    expect(pendingFrameCount()).toBe(1);
    await flushFrames(1);

    expect(methods(mk).filter((m) => m === 'clear' || m === 'drawAtlas' || m === 'flush')).toEqual([
      'clear',
      'drawAtlas',
      'drawAtlas',
      'flush',
    ]);
    expect(a.events).toEqual(['handoff']);
    expect(b.events).toEqual(['handoff']);
    expect(mk.surfaces).toHaveLength(1);
  });

  test('an enter shows its element again when it ends', async () => {
    const { fx } = mount(spriteEffect(1));
    const target = createFakeTarget();
    const events: string[] = [];
    fx.run(target, shatter(), {
      direction: 1,
      press: null,
      onHandoff: () => events.push(`handoff:${target.hidden.value}`),
      onEnd: (finished) => events.push(`end:${finished}:${target.hidden.value}`),
      onFallback: () => events.push('fallback'),
    });
    await settle();
    await flushFrames(2);

    expect(events).toEqual(['handoff:1', 'end:true:0']);
    expect(target.hideSyncs).toBe(2);
  });

  test('the canvas follows the window: a resize makes a new surface at the new size', async () => {
    const { fx, mk, canvas } = mount();
    start(fx, shatter());
    await settle();
    await flushFrames(1);

    Reflect.set(globalThis, 'innerWidth', 500);
    await flushFrames(1);

    expect(canvas.width).toBe(1000);
    expect(mk.surfaces).toHaveLength(2);
    expect(mk.deletedSurfaces).toBe(1);
    // The old surface took its context with it: the canvas holds the new one only.
    expect(mk.liveContexts).toBe(1);
    expect(mk.liveGrContexts).toBe(1);
    expect(mk.callsOf('drawAtlas')).toHaveLength(2);
  });

  test('the canvas follows its box: a scrollbar that appears makes a new surface at the new size', async () => {
    const box = { width: 400, height: 300 };
    const { fx, mk, canvas } = mount(spriteEffect(), { box });
    start(fx, shatter());
    await settle();
    await flushFrames(1);
    expect([canvas.width, canvas.height]).toEqual([800, 600]);

    // The page grew taller than the window, which stays as wide as it was.
    box.width = 385;
    await flushFrames(1);

    expect([canvas.width, canvas.height]).toEqual([770, 600]);
    expect(mk.surfaces).toHaveLength(2);
    expect(mk.deletedSurfaces).toBe(1);
    expect(mk.callsOf('drawAtlas')).toHaveLength(2);
  });
});

describe('cancel', () => {
  test('a capture that lands after the target unmounted draws nothing and ends unfinished', async () => {
    const { fx, mk, kit } = mount();
    const { target, run, events } = start(fx, shatter(), { deferCapture: true });
    await settle();
    expect(target.captures).toEqual([2048]);

    // An unmounting element cancels its run.
    expect(run.cancel()).toBe(true);
    expect(events).toEqual([]);

    target.landCaptures();
    await settle();
    await flushFrames(2);

    expect(events).toEqual(['end:false']);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(0);
    expect(mk.calls).toEqual([]);
    expect(kit).not.toHaveBeenCalled();
    expect(pendingFrameCount()).toBe(0);
  });

  test('before the first frame it returns true, ends the run and takes its frame back', async () => {
    const { fx, mk } = mount();
    const { target, run, events } = start(fx, shatter());
    await settle();
    expect(pendingFrameCount()).toBe(1);

    expect(run.cancel()).toBe(true);

    expect(events).toEqual(['end:false']);
    expect(pendingFrameCount()).toBe(0);
    expect(mk.images[0]?.deleted).toBe(true);
    expect(target.hidden.value).toBe(0);
    expect(run.cancel()).toBe(false);
    expect(events).toEqual(['end:false']);
  });

  test('after onHandoff it returns false and leaves the run playing', async () => {
    const { fx, mk } = mount();
    const { target, run, events } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(run.cancel()).toBe(false);
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(mk.callsOf('drawAtlas')).toHaveLength(2);
  });

  test('of an enter after onHandoff it returns true, draws the overlay no more, shows the element and ends once', async () => {
    const { fx, mk } = mount();
    const { target, run, events } = start(fx, shatter(), { direction: 1 });
    await settle();
    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(target.hideSyncs).toBe(1);

    expect(run.cancel()).toBe(true);

    expect(events).toEqual(['handoff', 'end:false']);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(2);
    expect(mk.images[0]?.deleted).toBe(true);
    expect(pendingFrameCount()).toBe(0);

    expect(run.cancel()).toBe(false);
    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:false']);
    expect(mk.callsOf('drawAtlas')).toHaveLength(1);
    // Nothing of the cancelled enter writes the target again: an exit may have hidden it since.
    expect(target.hideSyncs).toBe(2);
  });

  test('of an enter, the other runs draw on and the cancelled one leaves the canvas', async () => {
    const { fx, mk } = mount();
    const enter = start(fx, shatter(), { direction: 1 });
    const exit = start(fx, shatter());
    await settle();
    await flushFrames(1);
    expect(mk.callsOf('drawAtlas')).toHaveLength(2);

    expect(enter.run.cancel()).toBe(true);
    // As the first frame of the exit that replaces the enter leaves the element.
    enter.target.hidden.value = 1;
    await flushFrames(1);

    expect(mk.callsOf('drawAtlas')).toHaveLength(3);
    expect(enter.target.hidden.value).toBe(1);
    expect(enter.events).toEqual(['handoff', 'end:false']);
    expect(exit.events).toEqual(['handoff']);
  });

  test('of an enter that was the last run, the frame it left is cleared off the canvas, once', async () => {
    const { fx, mk } = mount();
    const { run } = start(fx, shatter(), { direction: 1 });
    await settle();
    await flushFrames(2);
    expect(methods(mk).at(-2)).toBe('restore');
    const drawn = mk.calls.length;

    expect(run.cancel()).toBe(true);

    // No frame is left to clear it, so the cancel does.
    expect(methods(mk).slice(drawn)).toEqual(['clear', 'flush']);
    expect(mk.calls[drawn]?.args).toEqual([mk.kit.TRANSPARENT]);
    expect(pendingFrameCount()).toBe(0);
    await flushFrames(2);
    expect(mk.calls).toHaveLength(drawn + 2);
  });

  test('of an enter while another run draws, the frame on the canvas stays until the next one', async () => {
    const { fx, mk } = mount();
    const enter = start(fx, shatter(), { direction: 1 });
    start(fx, shatter());
    await settle();
    await flushFrames(1);
    const drawn = mk.calls.length;

    expect(enter.run.cancel()).toBe(true);

    // The other run's frame is on the canvas too.
    expect(mk.calls).toHaveLength(drawn);
    await flushFrames(1);
    expect(methods(mk).slice(drawn)).toEqual([
      'clear',
      'save',
      'scale',
      'translate',
      'drawAtlas',
      'restore',
      'flush',
    ]);
  });

  test('before the first frame of the only run, nothing is on the canvas to clear', async () => {
    const { fx, mk } = mount();
    const { run } = start(fx, shatter(), { direction: 1 });
    await settle();

    expect(run.cancel()).toBe(true);

    expect(mk.callsOf('clear')).toHaveLength(0);
    expect(mk.callsOf('flush')).toHaveLength(0);
  });

  test('of the last enter from the onEnd of a run ending in the same frame, the frame just drawn is cleared', async () => {
    const ending = shatter();
    const short = spriteEffect(1);
    const long = spriteEffect();
    const { fx, mk } = mount((preset) => (preset === ending ? short : long));
    const enter = start(fx, shatter(), { direction: 1 });
    fx.run(createFakeTarget(), ending, {
      direction: -1,
      press: null,
      onHandoff: () => {},
      onEnd: () => {
        enter.run.cancel();
      },
      onFallback: () => {},
    });
    await settle();
    await flushFrames(2);

    expect(enter.events).toEqual(['handoff', 'end:false']);
    // The second frame drew the enter, and no later frame comes to clear it.
    expect(methods(mk).slice(-4)).toEqual(['restore', 'flush', 'clear', 'flush']);
    expect(pendingFrameCount()).toBe(0);
  });

  test('from inside onHandoff it returns false: the overlay has already taken over', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    const results: boolean[] = [];
    const run = fx.run(target, shatter(), {
      direction: -1,
      press: null,
      onHandoff: () => results.push(run.cancel()),
      onEnd: () => {},
      onFallback: () => {},
    });
    await settle();
    await flushFrames(1);

    expect(results).toEqual([false]);
  });
});

describe('when capture or CanvasKit fails', () => {
  const liveTarget = (): FakeTarget => {
    const el = document.createElement('div');
    el.getBoundingClientRect = () => new DOMRect(10, 20, 100, 40);
    const target = createFakeTarget();
    target.capture = (maxPx) => captureView(el, maxPx);
    return target;
  };

  test('with no rasterizer set, every run falls back, and the warning appears once', async () => {
    const { fx, kit, mk } = mount();
    const a = start(fx, shatter(), { target: liveTarget() });
    const b = start(fx, shatter(), { target: liveTarget() });
    await settle();

    expect(a.events).toEqual(['fallback']);
    expect(b.events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    // Nothing to draw, so the 2.9 MB kit is never asked for.
    expect(kit).not.toHaveBeenCalled();
    expect(mk.calls).toEqual([]);
    expect(pendingFrameCount()).toBe(0);
  });

  test('a rasterizer throwing SecurityError falls back, warns once and does not throw', async () => {
    setWebRasterizer(() => {
      throw new DOMException('The canvas has been tainted', 'SecurityError');
    });
    const { fx } = mount();
    const a = start(fx, shatter(), { target: liveTarget() });
    const b = start(fx, shatter(), { target: liveTarget() });
    await settle();

    expect(a.events).toEqual(['fallback']);
    expect(b.events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(a.target.hidden.value).toBe(0);
  });

  test('a capture whose promise rejects falls back', async () => {
    const { fx } = mount();
    const target = createFakeTarget();
    target.capture = () => Promise.reject(new DOMException('tainted', 'SecurityError'));
    const { events } = start(fx, shatter(), { target });
    await settle();

    expect(events).toEqual(['fallback']);
  });

  test('a target that measures null is never captured and falls back', async () => {
    const { fx } = mount();
    const target = createFakeTarget({ rect: null });
    const { events } = start(fx, shatter(), { target });
    await settle();

    expect(target.captures).toEqual([]);
    expect(events).toEqual(['fallback']);
  });

  test('a preset with no web effect falls back without loading the kit', async () => {
    const { fx, kit } = mount(() => null);
    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(kit).not.toHaveBeenCalled();
  });

  test('a rejected kit load falls back, warns once, and is tried again by the next run', async () => {
    const mk = makeMockKit();
    let loads = 0;
    const { fx } = mount(spriteEffect(), {
      kit: () => (++loads <= 2 ? Promise.reject(new Error('offline')) : Promise.resolve(mk.kit)),
    });
    const a = start(fx, shatter());
    await settle();
    const b = start(fx, shatter());
    await settle();

    expect(a.events).toEqual(['fallback']);
    expect(b.events).toEqual(['fallback']);
    expect(a.target.hidden.value).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('offline');
    expect(pendingFrameCount()).toBe(0);

    const c = start(fx, shatter());
    await settle();
    await flushFrames(1);
    expect(c.events).toEqual(['handoff']);
  });

  test('in production a rejected kit load falls back and warns of nothing', async () => {
    const { fx } = mount(spriteEffect(), {
      kit: () => Promise.reject(new Error('offline')),
    });
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const { events } = start(fx, shatter());
      await settle();
      expect(events).toEqual(['fallback']);
    } finally {
      process.env.NODE_ENV = before;
    }

    expect(warn).not.toHaveBeenCalled();
  });

  test('a kit that does not load and a surface that cannot be made are warned of separately', async () => {
    const a = mount(spriteEffect(), { kit: () => Promise.reject(new Error('offline')) });
    start(a.fx, shatter());
    await settle();
    const b = mount();
    b.mk.failSurface = true;
    start(b.fx, shatter());
    await settle();

    expect(warn).toHaveBeenCalledTimes(2);
    expect(String(warn.mock.calls[0]?.[0])).toContain('CanvasKit did not load: offline.');
    expect(String(warn.mock.calls[1]?.[0])).toContain('No WebGL surface could be made.');
  });

  test('a kit load rejecting with the number Infinity falls back, and the warning names the full binary', async () => {
    const { fx } = mount(spriteEffect(), {
      kit: () => Promise.reject(Number.POSITIVE_INFINITY),
    });
    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('bin/full/canvaskit.wasm');
  });

  test('without WebGL no surface can be made, and the run falls back', async () => {
    const { fx, mk } = mount();
    mk.failSurface = true;
    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(pendingFrameCount()).toBe(0);
  });

  test('a capture CanvasKit cannot upload, as a tainted canvas, falls back and does not throw', async () => {
    const { fx, mk } = mount();
    mk.uploadError = new DOMException('The canvas has been tainted', 'SecurityError');
    const { events, target } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(pendingFrameCount()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('A capture could not be uploaded or baked.');
  });

  test('an effect that throws on its first frame falls back, with one warning', async () => {
    const early = spriteEffect();
    early.frame = () => {
      throw new Error('bad frame');
    };
    const { fx } = mount(early);
    const { events, target } = start(fx, shatter());
    await settle();
    await flushFrames(1);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('An effect threw while drawing.');
  });

  test('an effect that throws on its second frame ends the run unfinished', async () => {
    const late = spriteEffect();
    const write = late.frame;
    late.frame = (run, pool, time) => {
      if (late.times.length === 1) throw new Error('bad frame');
      return write(run, pool, time);
    };
    const { fx } = mount(late);
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:false']);
    expect(pendingFrameCount()).toBe(0);
  });
});

describe('an effect that paints', () => {
  /** A sprite effect that also records its `prepare`, `paint` and `release` calls. */
  const paintEffect = (frames: number, sprites: number): TestEffect & { log: string[] } => {
    const effect = { ...spriteEffect(frames, sprites), log: [] as string[] };
    const write = effect.frame;
    effect.frame = (run, pool, time) => {
      effect.log.push('frame');
      return write(run, pool, time);
    };
    effect.prepare = () => {
      effect.log.push('prepare');
    };
    effect.paint = (_run, canvas) => {
      effect.log.push('paint');
      canvas.drawRect(Float32Array.of(0, 0, 1, 1), null as never);
    };
    effect.release = () => {
      effect.log.push('release');
    };
    return effect;
  };

  test('is prepared once, painted after each frame is written and under its sprites, and released once', async () => {
    const effect = paintEffect(2, 1);
    const { fx, mk } = mount(effect);
    const { events } = start(fx, shatter());
    await settle();
    expect(effect.log).toEqual(['prepare']);

    await flushFrames(3);
    expect(events).toEqual(['handoff', 'end:true']);
    // The third frame reports the end: nothing is painted for it.
    expect(effect.log).toEqual(['prepare', 'frame', 'paint', 'frame', 'paint', 'frame', 'release']);
    const order = methods(mk).filter((method) => method !== 'upload');
    const first = order.slice(order.indexOf('save'), order.indexOf('restore') + 1);
    expect(first).toEqual(['save', 'scale', 'translate', 'drawRect', 'drawAtlas', 'restore']);
    // Released before the image it may hold a shader of is deleted.
    expect(mk.images[0]!.deleted).toBe(true);
  });

  test('may draw no sprite at all: only its paint is drawn', async () => {
    const effect = paintEffect(Number.POSITIVE_INFINITY, 0);
    const { fx, mk } = mount(effect);
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(2);

    expect(events).toEqual(['handoff']);
    expect(mk.callsOf('drawRect')).toHaveLength(2);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
  });

  test('an effect with neither a paint nor a sprite falls back', async () => {
    const { fx } = mount(spriteEffect(Number.POSITIVE_INFINITY, 0));
    const { events } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(pendingFrameCount()).toBe(0);
  });

  test('a prepare that throws falls back, and what it made is released with the image', async () => {
    const effect = paintEffect(Number.POSITIVE_INFINITY, 1);
    effect.prepare = () => {
      effect.log.push('prepare');
      throw new Error('bad shader');
    };
    const { fx, mk } = mount(effect);
    const { events, target } = start(fx, shatter());
    await settle();

    expect(events).toEqual(['fallback']);
    expect(effect.log).toEqual(['prepare', 'release']);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(target.hidden.value).toBe(0);
    expect(pendingFrameCount()).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('Error: bad shader');
  });

  test('an effect that cannot compile for the preset falls back before the capture is uploaded', async () => {
    const effect = paintEffect(Number.POSITIVE_INFINITY, 1);
    const asked: unknown[] = [];
    effect.compile = (preset, kit) => {
      asked.push(preset, kit);
      return false;
    };
    const { fx, mk } = mount(effect);
    const preset = shatter();
    const { events, target } = start(fx, preset);
    await settle();

    expect(asked).toEqual([preset, mk.kit]);
    expect(events).toEqual(['fallback']);
    expect(effect.log).toEqual([]);
    expect(mk.callsOf('upload')).toHaveLength(0);
    // The effect reports its own failure: the runtime adds no warning of an upload.
    expect(warn).not.toHaveBeenCalled();
    expect(target.hidden.value).toBe(0);
    expect(pendingFrameCount()).toBe(0);
  });

  test('a paint that throws on its first frame falls back', async () => {
    const effect = paintEffect(Number.POSITIVE_INFINITY, 1);
    effect.paint = () => {
      throw new Error('bad paint');
    };
    const { fx, mk } = mount(effect);
    const { events, target } = start(fx, shatter());
    await settle();
    await flushFrames(1);

    expect(events).toEqual(['fallback']);
    // Whatever the paint drew before it threw is cleared: no frame follows.
    expect(methods(mk).slice(-3)).toEqual(['flush', 'clear', 'flush']);
    expect(effect.log.at(-1)).toBe('release');
    expect(target.hidden.value).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('A capture could not be drawn.');
  });
});

describe('a lost WebGL context', () => {
  const lose = (canvas: HTMLCanvasElement): Event => {
    const event = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(event);
    return event;
  };

  test('mid-run it ends the run unfinished, and nothing more is drawn', async () => {
    const { fx, mk, canvas } = mount();
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(2);
    const drawn = mk.calls.length;

    const event = lose(canvas);

    expect(events).toEqual(['handoff', 'end:false']);
    // Kept restorable, as render-web's postfx surface does.
    expect(event.defaultPrevented).toBe(true);
    expect(pendingFrameCount()).toBe(0);
    await flushFrames(2);
    // A dead context is never drawn to.
    expect(mk.calls).toHaveLength(drawn);
    expect(mk.images[0]?.deleted).toBe(true);
  });

  test('once restored, the canvas is cleared on a new surface before anything else is drawn', async () => {
    const { fx, mk, canvas } = mount();
    start(fx, shatter());
    await settle();
    await flushFrames(2);
    lose(canvas);
    const drawn = mk.calls.length;

    canvas.dispatchEvent(new Event('webglcontextrestored'));

    expect(mk.surfaces).toHaveLength(2);
    expect(mk.deletedSurfaces).toBe(1);
    expect(mk.liveContexts).toBe(1);
    expect(mk.liveGrContexts).toBe(1);
    expect(methods(mk).slice(drawn)).toEqual(['clear', 'flush']);
    expect(pendingFrameCount()).toBe(0);

    const next = start(fx, shatter());
    await settle();
    await flushFrames(1);
    expect(next.events).toEqual(['handoff']);
  });

  test('before the first frame it makes the run fall back, with its element still showing', async () => {
    const { fx, canvas } = mount();
    const { events, target } = start(fx, shatter());
    await settle();

    lose(canvas);

    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(pendingFrameCount()).toBe(0);
  });

  test('while it is lost, a new run falls back', async () => {
    const { fx, canvas } = mount();
    const first = start(fx, shatter());
    await settle();
    await flushFrames(1);
    lose(canvas);

    const { events } = start(fx, shatter());
    await settle();

    expect(first.events).toEqual(['handoff', 'end:false']);
    expect(events).toEqual(['fallback']);
    expect(pendingFrameCount()).toBe(0);
  });

  test('an enter it interrupts shows its element again', async () => {
    const { fx, canvas } = mount();
    const target = createFakeTarget();
    const events: string[] = [];
    fx.run(target, shatter(), {
      direction: 1,
      press: null,
      onHandoff: () => events.push('handoff'),
      onEnd: (finished) => events.push(`end:${finished}`),
      onFallback: () => events.push('fallback'),
    });
    await settle();
    await flushFrames(1);
    expect(target.hidden.value).toBe(1);

    lose(canvas);

    expect(events).toEqual(['handoff', 'end:false']);
    expect(target.hidden.value).toBe(0);
  });
});

describe('dispose', () => {
  test('ends a playing run unfinished and frees the surface, the paint and the image', async () => {
    const { fx, mk } = mount();
    const { events } = start(fx, shatter());
    await settle();
    await flushFrames(1);
    const drawn = mk.calls.length;

    fx.dispose();

    expect(events).toEqual(['handoff', 'end:false']);
    // The surface is on its way out: the last frame is not cleared off it.
    expect(mk.calls).toHaveLength(drawn);
    expect(pendingFrameCount()).toBe(0);
    expect(mk.deletedSurfaces).toBe(1);
    expect(mk.liveContexts).toBe(0);
    expect(mk.liveGrContexts).toBe(0);
    expect(mk.deletedPaints).toBe(1);
    expect(mk.images[0]?.deleted).toBe(true);
  });

  test('a capture that lands afterwards draws nothing and ends unfinished', async () => {
    const { fx, mk } = mount();
    const { target, events } = start(fx, shatter(), { deferCapture: true });
    await settle();

    fx.dispose();
    target.landCaptures();
    await settle();

    expect(events).toEqual(['end:false']);
    expect(mk.calls).toEqual([]);
    expect(pendingFrameCount()).toBe(0);
  });

  test('stops listening for the context, and a later run ends unfinished', async () => {
    const { fx, mk, canvas } = mount();
    start(fx, shatter());
    await settle();
    fx.dispose();
    fx.dispose();

    // A handler still attached would keep the context restorable by preventing the default.
    const lost = new Event('webglcontextlost', { cancelable: true });
    canvas.dispatchEvent(lost);
    expect(lost.defaultPrevented).toBe(false);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    expect(mk.surfaces).toHaveLength(1);

    const { events } = start(fx, shatter());
    await settle();
    expect(events).toEqual(['end:false']);
  });
});
