import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { dust, iris, type SnapshotPreset } from '../../src/core/presets';
import { IRIS_SKSL, IRIS_UNIFORM_FLOATS, IRIS_UNIFORMS } from '../../src/core/sksl';
import { irisEffect } from '../../src/fx/web/effects/iris';
import type { FxImage, FxRun, FxRuntime, ProgressSource } from '../../src/runtime/contracts';
import { createWebFxRuntime, type WebRunState } from '../../src/web/fx-runtime';
import { settle } from '../fx/native/support';
import { flushFrames, installDom } from '../support/dom';
import { createFakeTarget, type FakeTarget } from '../support/fakes';
import { type CallRecord, type MockKit, makeMockKit } from '../support/mock-kit';

installDom();

const warn = spyOn(console, 'warn').mockImplementation(() => {});

const RECT = { x: 10, y: 20, width: 100, height: 40 };
const PADDING = 8;
const PIXEL_RATIO = 2;
const FRAME = 1 / 60;

const runtimes: (FxRuntime & { dispose(): void })[] = [];

beforeEach(() => {
  Reflect.set(globalThis, 'innerWidth', 400);
  Reflect.set(globalThis, 'innerHeight', 300);
  Reflect.set(globalThis, 'devicePixelRatio', 2);
  warn.mockClear();
});

afterEach(() => {
  for (const fx of runtimes.splice(0)) fx.dispose();
  for (const canvas of [...document.body.querySelectorAll('canvas')]) canvas.remove();
});

/** A capture of the element at 2x, reaching 8 layout pixels beyond it. */
const capture = (): FxImage => ({
  width: (RECT.width + 2 * PADDING) * PIXEL_RATIO,
  height: (RECT.height + 2 * PADDING) * PIXEL_RATIO,
  pixelRatio: PIXEL_RATIO,
  padding: PADDING,
  handle: document.createElement('canvas'),
});

interface Stage {
  mk: MockKit;
  fx: FxRuntime;
}

function stage(mk: MockKit = makeMockKit()): Stage {
  const canvas = document.createElement('canvas');
  document.body.appendChild(canvas);
  const fx = createWebFxRuntime({
    kit: () => Promise.resolve(mk.kit),
    canvas,
    effects: () => irisEffect,
  });
  runtimes.push(fx);
  return { mk, fx };
}

interface Played {
  mk: MockKit;
  target: FakeTarget;
  image: FxImage;
  run: FxRun;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/** Starts a run of `preset` that draws with the iris effect, up to its first frame request. */
async function play(
  preset: SnapshotPreset,
  o: {
    direction?: 1 | -1;
    progress?: ProgressSource;
    press?: { x: number; y: number };
    swap?: boolean;
    on?: Stage;
    onHandoff?(mk: MockKit): void;
  } = {},
): Promise<Played> {
  const { mk, fx } = o.on ?? stage();
  const image = capture();
  const target: FakeTarget = { ...createFakeTarget({ rect: RECT }) };
  target.capture = () => Promise.resolve(image);
  target.hideSync = () => {
    target.hideSyncs++;
  };
  const events: string[] = [];
  const run = fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: o.press ?? null,
    progress: o.progress,
    swap: o.swap,
    onHandoff() {
      events.push('handoff');
      o.onHandoff?.(mk);
    },
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { mk, target, image, run, events };
}

/** The `n`th call of `method`. */
const callOf = (mk: MockKit, method: string, n: number): CallRecord => {
  const call = mk.callsOf(method)[n];
  if (call === undefined) throw new Error(`there was no ${method} call ${n}`);
  return call;
};

/** The uniforms the `n`th frame's shader was made with. */
const uniformsOf = (mk: MockKit, n: number): Float32Array =>
  callOf(mk, 'makeShaderWithChildren', n).args[0] as Float32Array;

/** `u_progress` on the `n`th frame. The buffer is reused, so read it before the next frame. */
const progressOf = (mk: MockKit, n: number): number => uniformsOf(mk, n)[0]!;

/** `u_hole` on the `n`th frame. */
const holeOf = (mk: MockKit, n: number): number =>
  uniformsOf(mk, n)[IRIS_UNIFORMS.indexOf('u_hole') + 1]!;

const linear = (o: Parameters<typeof iris>[0] = {}) =>
  iris({ easing: 'linear', duration: 1, ...o });

describe('the iris effect', () => {
  test('compiles IRIS_SKSL once per kit', async () => {
    const on = stage();
    const { events } = await play(iris(), { on });
    await play(iris({ shape: 'diamond' }), { on });
    await flushFrames(2);

    expect(on.mk.effects).toEqual([IRIS_SKSL]);
    expect(events).toEqual(['handoff']);
    expect(on.mk.callsOf('makeShaderWithChildren')).toHaveLength(4);
    expect(warn).not.toHaveBeenCalled();
  });

  test('draws no sprite', () => {
    const state: WebRunState = {
      preset: iris(),
      rect: RECT,
      image: capture(),
      direction: -1,
      press: null,
      progress: undefined,
      swap: false,
    };
    expect(irisEffect.sprites(state)).toBe(0);
  });

  test('cannot draw another preset', () => {
    const state: WebRunState = {
      preset: dust(),
      rect: RECT,
      image: capture(),
      direction: -1,
      press: null,
      progress: undefined,
      swap: false,
    };
    expect(() => irisEffect.sprites(state)).toThrow('the iris effect cannot draw a dust preset');
  });

  test('draws the whole capture rect, from the corner the runtime moved to', async () => {
    const { mk } = await play(iris());
    await flushFrames(1);

    expect(mk.callsOf('drawRect')).toHaveLength(1);
    const [box] = callOf(mk, 'drawRect', 0).args;
    expect([...(box as Float32Array)]).toEqual([
      0,
      0,
      RECT.width + 2 * PADDING,
      RECT.height + 2 * PADDING,
    ]);
    const moves = mk.callsOf('translate');
    expect(moves).toHaveLength(1);
    expect(moves[0]!.args).toEqual([RECT.x - PADDING, RECT.y - PADDING]);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
    expect(mk.callsOf('save')).toHaveLength(mk.callsOf('restore').length);
  });

  test('gives the shader the capture as its one child, in layout pixels from its corner', async () => {
    const { mk } = await play(iris());
    await flushFrames(1);

    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    const [tx, ty, filter, mipmap, matrix] = callOf(mk, 'makeShaderOptions', 0).args;
    expect(tx).toBe(mk.kit.TileMode.Decal);
    expect(ty).toBe(mk.kit.TileMode.Decal);
    expect(filter).toBe(mk.kit.FilterMode.Linear);
    expect(mipmap).toBe(mk.kit.MipmapMode.None);
    expect(matrix).toEqual([1 / PIXEL_RATIO, 0, 0, 0, 1 / PIXEL_RATIO, 0, 0, 0, 1]);

    const [, children] = callOf(mk, 'makeShaderWithChildren', 0).args;
    expect(children).toHaveLength(1);
    expect((children as { image: unknown }[])[0]!.image).toBe(mk.images[0]);
    expect(mk.callsOf('setShader')[0]!.args[0]).toMatchObject({ sksl: IRIS_SKSL });
  });

  test('fills the rect with the packed uniforms, the press point as the origin', async () => {
    const preset = linear({ feather: 4, ring: { width: 3, color: '#ff0000' } });
    const press = { x: 30, y: 10 };
    const { mk } = await play(preset, { press, direction: 1 });
    await flushFrames(2);

    const given = uniformsOf(mk, 1);
    expect(given).toHaveLength(IRIS_UNIFORM_FLOATS);
    // The rect the shader fills is the 100 by 40 element with 8 px around it, so the press point
    // is at (38, 18) in it, and the corner farthest from there is 78 across and 38 down.
    const expected = [
      // u_progress: the second frame of a linear one-second enter.
      FRAME,
      // u_origin
      38,
      18,
      // u_maxR
      Math.hypot(78, 38),
      // u_feather
      4,
      // u_shape: a circle
      0,
      // u_hole
      0,
      // u_ringWidth
      3,
      // u_ringColor: #ff0000, opaque
      1,
      0,
      0,
      1,
    ];
    expect(expected).toHaveLength(IRIS_UNIFORM_FLOATS);
    for (let i = 0; i < IRIS_UNIFORM_FLOATS; i++) expect(given[i]).toBeCloseTo(expected[i]!, 4);
  });

  test('without a press point the origin is the centre of the element', async () => {
    const { mk } = await play(iris());
    await flushFrames(1);
    const given = uniformsOf(mk, 0);
    expect(given[1]).toBe(PADDING + RECT.width / 2);
    expect(given[2]).toBe(PADDING + RECT.height / 2);
  });

  test('frames pack into the same buffer, and free the shader of each frame', async () => {
    const { mk } = await play(iris());
    await flushFrames(3);

    expect(uniformsOf(mk, 2)).toBe(uniformsOf(mk, 1));
    expect(callOf(mk, 'drawRect', 2).args[0]).toBe(callOf(mk, 'drawRect', 1).args[0]);
    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    // Only the capture's shader outlives a frame.
    expect(mk.liveShaders).toBe(1);
  });

  test('an exit closes the shape: u_progress runs from 1 to 0, with no hole', async () => {
    const { mk, events, target } = await play(linear());
    await flushFrames(1);
    expect(progressOf(mk, 0)).toBe(1);
    expect(holeOf(mk, 0)).toBe(0);
    expect(target.hidden.value).toBe(1);
    await flushFrames(30);
    expect(progressOf(mk, 30)).toBeCloseTo(0.5, 4);
    await flushFrames(31);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.liveShaders).toBe(0);
  });

  test('an enter opens the shape: u_progress runs from 0 to 1, and the element is shown', async () => {
    const { mk, events, target } = await play(linear(), { direction: 1 });
    await flushFrames(1);
    expect(progressOf(mk, 0)).toBe(0);
    expect(holeOf(mk, 0)).toBe(0);
    await flushFrames(30);
    expect(progressOf(mk, 30)).toBeCloseTo(0.5, 4);
    await flushFrames(31);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(target.hidden.value).toBe(0);
  });

  test('follows the easing and the delay of the preset', async () => {
    const { mk } = await play(iris({ easing: 'easeInQuad', duration: 1, delay: 0.5 }), {
      direction: 1,
    });
    await flushFrames(31);
    expect(progressOf(mk, 30)).toBe(0);
    await flushFrames(30);
    expect(progressOf(mk, 60)).toBeCloseTo(0.25, 2);
  });

  test('follows an external progress', async () => {
    const progress = { value: 0.25 };
    const { mk, events } = await play(linear(), { direction: 1, progress });
    await flushFrames(1);
    expect(progressOf(mk, 0)).toBeCloseTo(0.25, 5);
    progress.value = 0.75;
    await flushFrames(1);
    expect(progressOf(mk, 1)).toBeCloseTo(0.75, 5);
    progress.value = 1;
    await flushFrames(200);
    expect(events).toEqual(['handoff']);
  });

  test('a shader that does not compile plays the fallback', async () => {
    const mk = makeMockKit();
    mk.failEffect = true;
    const { events, target } = await play(iris(), { on: stage(mk) });
    await flushFrames(1);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(mk.callsOf('drawRect')).toHaveLength(0);
  });
});

describe('an iris swap', () => {
  test('the first frame is the old image at full size, flushed before the handoff', async () => {
    let seen: string[] = [];
    const { mk, events } = await play(linear(), {
      swap: true,
      onHandoff(kit) {
        seen = kit.calls.map((call) => call.method);
      },
    });
    expect(events).toEqual([]);
    await flushFrames(1);

    expect(events).toEqual(['handoff']);
    // Drawn, then flushed, and only then told.
    expect(seen.indexOf('drawRect')).toBeGreaterThanOrEqual(0);
    expect(seen.indexOf('drawRect')).toBeLessThan(seen.lastIndexOf('flush'));
    // A closed hole: the whole capture shows.
    expect(progressOf(mk, 0)).toBe(0);
    expect(holeOf(mk, 0)).toBe(1);
  });

  test('never hides its target', async () => {
    const { run, target, events } = await play(linear(), { swap: true });
    await flushFrames(2);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(0);
    run.resume();
    await flushFrames(70);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(0);
  });

  test('holds the hole closed until it is resumed, then opens it over the duration', async () => {
    const { mk, run, events } = await play(linear(), { swap: true });
    await flushFrames(20);
    expect(progressOf(mk, 19)).toBe(0);
    expect(events).toEqual(['handoff']);

    run.resume();
    // The clock starts on the frame before the resume, the last one that was held.
    await flushFrames(30);
    expect(progressOf(mk, 49)).toBeCloseTo(0.5, 4);
    expect(holeOf(mk, 49)).toBe(1);
    await flushFrames(31);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.liveShaders).toBe(0);
  });

  test('a resume before the first frame leaves nothing held', async () => {
    const { mk, run } = await play(linear(), { swap: true });
    run.resume();
    await flushFrames(31);
    expect(progressOf(mk, 30)).toBeCloseTo(0.5, 4);
  });

  test('a resume is harmless on a run that is no swap, and after the end', async () => {
    const { mk, run, events } = await play(linear());
    run.resume();
    await flushFrames(31);
    expect(progressOf(mk, 30)).toBeCloseTo(0.5, 4);
    await flushFrames(31);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(() => run.resume()).not.toThrow();
  });
});
