import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { shaderEffect } from '../../src/core/custom';
import { dust, type SnapshotPreset } from '../../src/core/presets';
import type { FxImage, FxRuntime, ProgressSource } from '../../src/runtime/contracts';
import type { WebRunState } from '../../src/web/fx-runtime';
import { settle } from '../fx/native/support';
import { flushFrames, installDom } from '../support/dom';
import { createFakeTarget, type FakeTarget } from '../support/fakes';
import { forgetSource } from '../support/fresh';
import { type CallRecord, lastRectShader, type MockKit, makeMockKit } from '../support/mock-kit';

installDom();

let { createWebFxRuntime } = await import('../../src/web/fx-runtime');
let { customShaderEffect } = await import('../../src/fx/web/effects/custom-shader');

const warn = spyOn(console, 'warn').mockImplementation(() => {});

const RECT = { x: 10, y: 20, width: 100, height: 40 };
const PADDING = 8;
const PIXEL_RATIO = 2;

// The tint is declared between the two uniforms the engine writes, and the gain after them.
const TINT_SKSL = `uniform shader image; uniform float u_progress; uniform half4 u_tint;
uniform float2 u_size; uniform float u_gain;
half4 main(float2 xy) { return image.eval(xy) * u_tint * half(u_gain * (1.0 - u_progress)); }`;

const PLAIN_SKSL = `uniform shader image; uniform float u_progress; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy) * half(1.0 - u_progress); }`;

const NO_PROGRESS_SKSL = `uniform shader image; uniform float2 u_size;
half4 main(float2 xy) { return image.eval(xy); }`;

const runtimes: (FxRuntime & { dispose(): void })[] = [];

beforeEach(async () => {
  // The runtime and the shader effect remember what they have warned of for the life of the
  // process, so each test takes new ones: they have warned of nothing, whatever ran before. The
  // effect is loaded again as well, since it holds on to the module that keeps its warnings.
  forgetSource('web/fx-runtime', 'fx/custom-shader', 'fx/web/effects/custom-shader');
  ({ createWebFxRuntime } = await import('../../src/web/fx-runtime'));
  ({ customShaderEffect } = await import('../../src/fx/web/effects/custom-shader'));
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
    effects: () => customShaderEffect,
  });
  runtimes.push(fx);
  return { mk, fx };
}

interface Played {
  mk: MockKit;
  target: FakeTarget;
  image: FxImage;
  /** `'handoff'`, `'end:true'`, `'end:false'` and `'fallback'`, in call order. */
  events: string[];
}

/** Starts a run of `preset` that draws with the shader effect, up to its first frame request. */
async function play(
  preset: SnapshotPreset,
  o: { direction?: 1 | -1; progress?: ProgressSource; on?: Stage } = {},
): Promise<Played> {
  const { mk, fx } = o.on ?? stage();
  const image = capture();
  const target: FakeTarget = { ...createFakeTarget({ rect: RECT }) };
  target.capture = () => Promise.resolve(image);
  target.hideSync = () => {
    target.hideSyncs++;
  };
  const events: string[] = [];
  fx.run(target, preset, {
    direction: o.direction ?? -1,
    press: null,
    progress: o.progress,
    onHandoff: () => events.push('handoff'),
    onEnd: (finished) => events.push(`end:${finished}`),
    onFallback: () => events.push('fallback'),
  });
  await settle();
  return { mk, target, image, events };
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

const stateOf = (preset: SnapshotPreset, image: FxImage): WebRunState => ({
  preset,
  rect: RECT,
  image,
  direction: -1,
  press: null,
  progress: undefined,
  swap: false,
});

/** Runs `sprites` and `prepare` on `preset`, as the runtime does before a run's first frame. */
const prepare = (preset: SnapshotPreset, mk: MockKit): void => {
  const image = capture();
  const state = stateOf(preset, image);
  customShaderEffect.sprites(state);
  customShaderEffect.prepare?.(
    state,
    mk.kit,
    mk.kit.MakeImageFromCanvasImageSource(image.handle as HTMLCanvasElement),
  );
};

describe('the uniforms of a shader effect', () => {
  test('are packed in declaration order: u_progress, u_tint, u_size, u_gain', async () => {
    const preset = shaderEffect({
      sksl: TINT_SKSL,
      // Listed in another order than the SkSL declares them.
      uniforms: { u_gain: 2, u_tint: [1, 0, 0, 1] },
    });
    const { mk } = await play(preset);
    await flushFrames(1);

    const given = uniformsOf(mk, 0);
    expect(given).toBeInstanceOf(Float32Array);
    expect([...given]).toEqual([0, 1, 0, 0, 1, RECT.width, RECT.height, 2]);
  });

  test('with only a tint: u_progress, u_size and u_tint, as the SkSL declares them', async () => {
    const sksl = `uniform shader image; uniform float u_progress; uniform float2 u_size;
uniform half4 u_tint; half4 main(float2 xy) { return image.eval(xy) * u_tint; }`;
    const { mk } = await play(
      shaderEffect({ sksl, uniforms: { u_tint: [1, 0, 0, 1] }, duration: 1 }),
    );
    await flushFrames(31);

    const given = uniformsOf(mk, 30);
    expect(given).toHaveLength(7);
    expect(given[0]).toBeCloseTo(0.5, 5);
    expect([...given.subarray(1)]).toEqual([RECT.width, RECT.height, 1, 0, 0, 1]);
  });
});

describe('the shader effect', () => {
  test('compiles the SkSL once per kit and preset, and draws a shader per frame', async () => {
    const on = stage();
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    await play(preset, { on });
    await play(preset, { on });
    await flushFrames(2);

    expect(on.mk.effects).toEqual([PLAIN_SKSL]);
    expect(on.mk.callsOf('makeShaderWithChildren')).toHaveLength(4);
    expect(on.mk.callsOf('setShader')[0]!.args[0]).toMatchObject({ sksl: PLAIN_SKSL });
    expect(warn).not.toHaveBeenCalled();
  });

  test('fills its rect with the shader of that frame: the paint of the rect holds it', async () => {
    const { mk } = await play(shaderEffect({ sksl: PLAIN_SKSL }));
    await flushFrames(1);
    const first = lastRectShader(mk);
    expect(first).toMatchObject({ sksl: PLAIN_SKSL });
    expect(mk.callsOf('drawRect')).toHaveLength(1);

    await flushFrames(1);
    const second = lastRectShader(mk);
    expect(second).toMatchObject({ sksl: PLAIN_SKSL });
    expect(second === first).toBe(false);
    expect(mk.callsOf('drawRect')).toHaveLength(2);
  });

  test('a preset made anew for each run compiles its SkSL once per kit', async () => {
    const on = stage();
    await play(shaderEffect({ sksl: PLAIN_SKSL }), { on });
    await play(shaderEffect({ sksl: PLAIN_SKSL }), { on });
    await flushFrames(1);

    expect(on.mk.effects).toEqual([PLAIN_SKSL]);
    expect(on.mk.callsOf('makeShaderWithChildren')).toHaveLength(2);
  });

  test('two presets of one SkSL keep their own uniform values', async () => {
    const on = stage();
    await play(shaderEffect({ sksl: TINT_SKSL, uniforms: { u_gain: 2, u_tint: [1, 0, 0, 1] } }), {
      on,
    });
    await play(shaderEffect({ sksl: TINT_SKSL, uniforms: { u_gain: 3, u_tint: [0, 1, 0, 1] } }), {
      on,
    });
    await flushFrames(1);

    expect(on.mk.effects).toEqual([TINT_SKSL]);
    expect([...uniformsOf(on.mk, 0)]).toEqual([0, 1, 0, 0, 1, RECT.width, RECT.height, 2]);
    expect([...uniformsOf(on.mk, 1)]).toEqual([0, 0, 1, 0, 1, RECT.width, RECT.height, 3]);
  });

  test("the shader measures from the element's corner, over a rect grown by spread", async () => {
    const { mk } = await play(shaderEffect({ sksl: PLAIN_SKSL, spread: 30 }));
    await flushFrames(1);

    expect(mk.callsOf('drawRect')).toHaveLength(1);
    const [box] = callOf(mk, 'drawRect', 0).args;
    expect([...(box as Float32Array)]).toEqual([-30, -30, RECT.width + 30, RECT.height + 30]);
    // The runtime moves to the capture's corner, and the effect on to the element's.
    const moves = mk.callsOf('translate');
    expect(moves).toHaveLength(2);
    expect((moves[0]!.args[0] as number) + (moves[1]!.args[0] as number)).toBe(RECT.x);
    expect((moves[0]!.args[1] as number) + (moves[1]!.args[1] as number)).toBe(RECT.y);
    const order = mk.calls.map((call) => call.method);
    expect(order.lastIndexOf('translate')).toBeLessThan(order.indexOf('drawRect'));
    expect(mk.callsOf('save')).toHaveLength(mk.callsOf('restore').length);
  });

  test('gives the shader the capture as its one child, cut off at its edges', async () => {
    const { mk } = await play(shaderEffect({ sksl: PLAIN_SKSL }));
    await flushFrames(1);

    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    const [tx, ty, filter, mipmap, matrix] = callOf(mk, 'makeShaderOptions', 0).args;
    expect(tx).toBe(mk.kit.TileMode.Decal);
    expect(ty).toBe(mk.kit.TileMode.Decal);
    expect(filter).toBe(mk.kit.FilterMode.Linear);
    expect(mipmap).toBe(mk.kit.MipmapMode.None);
    expect(matrix).toEqual([1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1]);

    const [, children] = callOf(mk, 'makeShaderWithChildren', 0).args;
    expect(children).toHaveLength(1);
    expect((children as { image: unknown }[])[0]!.image).toBe(mk.images[0]);
  });

  test('frames 2 and 3 write the same buffer, and free the shader of each frame', async () => {
    const { mk } = await play(shaderEffect({ sksl: PLAIN_SKSL }));
    await flushFrames(3);

    expect(uniformsOf(mk, 2)).toBe(uniformsOf(mk, 1));
    expect(callOf(mk, 'drawRect', 2).args[0]).toBe(callOf(mk, 'drawRect', 1).args[0]);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
    // Only the capture's shader outlives a frame.
    expect(mk.liveShaders).toBe(1);
  });

  test('two runs of one preset keep their uniforms apart', async () => {
    const on = stage();
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    await play(preset, { on });
    await play(preset, { on, direction: 1 });
    await flushFrames(1);

    expect(uniformsOf(on.mk, 0)).not.toBe(uniformsOf(on.mk, 1));
    expect(uniformsOf(on.mk, 0)[0]).toBe(0);
    expect(uniformsOf(on.mk, 1)[0]).toBe(1);
  });

  test('u_progress follows the easing of the preset', async () => {
    const { mk } = await play(
      shaderEffect({ sksl: PLAIN_SKSL, duration: 1, easing: 'easeInQuad' }),
    );
    // The buffer is reused, so each frame is read before the next is drawn.
    await flushFrames(1);
    expect(uniformsOf(mk, 0)[0]).toBe(0);
    await flushFrames(30);
    expect(uniformsOf(mk, 30)[0]).toBeCloseTo(0.25, 3);
  });

  test('hands off on its first frame, ends when the preset has run and frees what it made', async () => {
    const { mk, events, target } = await play(shaderEffect({ sksl: PLAIN_SKSL, duration: 0.5 }));
    expect(events).toEqual([]);

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    await flushFrames(29);
    expect(events).toEqual(['handoff']);

    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(mk.liveShaders).toBe(0);
    // The runtime's paint is still up; the run's own is gone.
    expect(mk.paints).toBe(2);
    expect(mk.deletedPaints).toBe(1);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { mk, events } = await play(shaderEffect({ sksl: PLAIN_SKSL }), { progress });
    await flushFrames(100);
    expect(uniformsOf(mk, 99)[0]).toBe(0);
    progress.value = 0.5;
    await flushFrames(1);
    expect(uniformsOf(mk, 100)[0]).toBeCloseTo(0.5, 5);
    expect(events).toEqual(['handoff']);
  });

  test('an enter starts at u_progress 1, ends at 0 and reveals the element', async () => {
    const { mk, events, target } = await play(shaderEffect({ sksl: PLAIN_SKSL, duration: 1 }), {
      direction: 1,
    });
    await flushFrames(1);
    expect(uniformsOf(mk, 0)[0]).toBe(1);
    expect(target.hidden.value).toBe(1);

    await flushFrames(45);
    expect(uniformsOf(mk, 45)[0]).toBeCloseTo(0.25, 5);

    await flushFrames(16);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });
});

describe('SkSL that breaks the contract', () => {
  test('missing u_progress: the contract error is thrown on the first run, and the fallback plays', async () => {
    const mk = makeMockKit();
    const preset = shaderEffect({ sksl: NO_PROGRESS_SKSL });
    // Making the preset compiles nothing.
    expect(mk.effects).toEqual([]);

    const { events, target } = await play(preset, { on: stage(mk) });
    await flushFrames(1);
    expect(mk.effects).toEqual([NO_PROGRESS_SKSL]);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(mk.callsOf('drawRect')).toHaveLength(0);
    // The capture is not uploaded for a shader that cannot draw it.
    expect(mk.images).toHaveLength(0);
    expect(mk.liveShaders).toBe(0);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain(
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress"',
    );

    expect(() => prepare(preset, mk)).toThrow(RangeError);
    expect(() => prepare(preset, mk)).toThrow(
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress"',
    );
    // The failure is remembered: the kit is not asked to compile it again.
    expect(mk.effects).toEqual([NO_PROGRESS_SKSL]);
  });

  test.each<[string, string, Record<string, number[]>, string]>([
    [
      'no image child',
      'uniform float u_progress; uniform float2 u_size; half4 main(float2 xy) { return half4(0); }',
      {},
      'it has to declare "uniform shader image"',
    ],
    [
      'no u_size',
      'uniform shader image; uniform float u_progress; half4 main(float2 xy) { return image.eval(xy); }',
      {},
      'it has to declare "uniform float2 u_size"',
    ],
    [
      'a uniform without a value',
      `${PLAIN_SKSL} uniform half4 u_tint;`,
      {},
      'uniform u_tint has no value in uniforms',
    ],
    [
      'a value of the wrong length',
      `${PLAIN_SKSL} uniform half4 u_tint;`,
      { u_tint: [1, 0, 0] },
      'uniform u_tint takes 4 numbers, got 3',
    ],
    [
      'an integer uniform',
      `${PLAIN_SKSL} uniform int u_steps;`,
      { u_steps: [3] },
      'uniform u_steps is an integer, and only float uniforms can be set',
    ],
    [
      'an integer vector uniform',
      `${PLAIN_SKSL} uniform int2 u_cells;`,
      { u_cells: [3, 4] },
      'uniform u_cells is an integer, and only float uniforms can be set',
    ],
  ])('%s throws the contract error', (_name, sksl, values, text) => {
    const preset = shaderEffect({ sksl, uniforms: values });
    const mk = makeMockKit();
    expect(() => prepare(preset, mk)).toThrow(RangeError);
    expect(() => prepare(preset, mk)).toThrow(`ui-fx: shaderEffect SkSL failed: ${text}`);
  });

  test('SkSL that does not compile throws with the compiler error, and falls back', async () => {
    const mk = makeMockKit();
    mk.failEffect = true;
    const preset = shaderEffect({ sksl: PLAIN_SKSL });
    const { events } = await play(preset, { on: stage(mk) });

    expect(events).toEqual(['fallback']);
    expect(() => prepare(preset, mk)).toThrow(
      new RangeError('ui-fx: shaderEffect SkSL failed: mock-kit: the SkSL did not compile'),
    );
  });
});

describe('a shader effect that cannot draw', () => {
  const failing = (tag: string): SnapshotPreset =>
    shaderEffect({ sksl: `${NO_PROGRESS_SKSL} // ${tag}` });

  test('is warned of as an SkSL failure, not as a failed upload, and uploads no capture', async () => {
    const { mk, events } = await play(failing('own warning'));

    expect(events).toEqual(['fallback']);
    expect(mk.callsOf('upload')).toHaveLength(0);
    expect(warn).toHaveBeenCalledTimes(1);
    const text = String(warn.mock.calls[0]![0]);
    expect(text).toBe(
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress". Playing the live fallback.',
    );
    expect(text).not.toContain('uploaded');
  });

  test('is warned of after an upload has failed and been warned of', async () => {
    const tainted = makeMockKit();
    tainted.uploadError = new DOMException('The canvas has been tainted', 'SecurityError');
    await play(shaderEffect({ sksl: PLAIN_SKSL }), { on: stage(tainted) });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('could not be uploaded');
    warn.mockClear();

    const { events } = await play(failing('after an upload warning'));
    expect(events).toEqual(['fallback']);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]![0])).toContain('ui-fx: shaderEffect SkSL failed: ');
  });

  test('a preset made anew for each run is compiled and warned of once', async () => {
    const on = stage();
    const first = await play(failing('inline'), { on });
    const second = await play(failing('inline'), { on });

    expect(first.events).toEqual(['fallback']);
    expect(second.events).toEqual(['fallback']);
    expect(on.mk.effects).toHaveLength(1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('two SkSL texts that cannot draw are warned of once each, in the order they ran', async () => {
    const noSize =
      'uniform shader image; uniform float u_progress; half4 main(float2 xy) { return image.eval(xy); }';
    const on = stage();
    await play(shaderEffect({ sksl: NO_PROGRESS_SKSL }), { on });
    await play(shaderEffect({ sksl: noSize }), { on });
    await play(shaderEffect({ sksl: NO_PROGRESS_SKSL }), { on });

    expect(warn.mock.calls.map((call) => String(call[0]))).toEqual([
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float u_progress". Playing the live fallback.',
      'ui-fx: shaderEffect SkSL failed: it has to declare "uniform float2 u_size". Playing the live fallback.',
    ]);
  });
});

describe('another preset', () => {
  test('falls back: the effect draws shader effects alone', async () => {
    const { events } = await play(dust());
    expect(events).toEqual(['fallback']);
  });
});
