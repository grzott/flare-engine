import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { dust, emerge, presetDuration, type SnapshotPreset, shatter } from '../../src/core/presets';
import {
  DUST_SKSL,
  DUST_UNIFORM_FLOATS,
  DUST_UNIFORMS,
  EMERGE_SKSL,
  EMERGE_UNIFORM_FLOATS,
  EMERGE_UNIFORM_SIZES,
  EMERGE_UNIFORMS,
} from '../../src/core/sksl';
import { dustEffect } from '../../src/fx/web/effects/dust';
import { emergeEffect } from '../../src/fx/web/effects/emerge';
import { flushFrames, installDom } from '../support/dom';
import { lastRectShader, type MockKit, makeMockKit } from '../support/mock-kit';
import {
  atlasOf,
  callOf,
  closeStages,
  drawn,
  freshWebRuntime,
  PADDING,
  PIXEL_RATIO,
  type Played,
  type PlayOptions,
  playWith,
  progressOf,
  RECT,
  stage as stageWith,
  runStateOf as stateOf,
  uniformBufferOf,
  uniformSlot,
  uniformsOf,
  type WebStage,
} from '../support/web-run';

installDom();

const warn = spyOn(console, 'warn').mockImplementation(() => {});

beforeEach(async () => {
  await freshWebRuntime();
  warn.mockClear();
});

afterEach(closeStages);

const stage = (mk?: MockKit): WebStage => stageWith(dustEffect, mk);

/** Starts a run of `preset` that draws with the dust effect, up to its first frame request. */
const play = (preset: SnapshotPreset, o: PlayOptions = {}): Promise<Played> =>
  playWith(dustEffect, preset, o);

/** A 360 by 64 element, which at 3x is 12,960 cells of 4 px: more than the 3,000 a run draws. */
const CARD = { x: 0, y: 100, width: 360, height: 64 };

describe('the dust effect', () => {
  test('compiles DUST_SKSL through RuntimeEffect.Make, which returns an effect', async () => {
    const { mk, events } = await play(dust());
    expect(mk.effects).toEqual([DUST_SKSL]);

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    // The shader of the frame came from the effect `Make` returned.
    expect(mk.callsOf('makeShaderWithChildren')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  test('compiles once per kit, however many runs there are', async () => {
    const on = stage();
    await play(dust(), { on });
    await play(dust({ sweepAngle: 0 }), { on });
    await flushFrames(2);

    expect(on.mk.effects).toEqual([DUST_SKSL]);
    expect(on.mk.callsOf('makeShaderWithChildren')).toHaveLength(4);
  });

  test("draws a rect: the element's box grown by spread on every side", async () => {
    const { mk } = await play(dust({ spread: 30 }));
    await flushFrames(1);

    expect(mk.callsOf('drawRect')).toHaveLength(1);
    const [box] = callOf(mk, 'drawRect', 0).args;
    // The shader measures from the rect's corner, so the rect starts at the origin.
    expect([...(box as Float32Array)]).toEqual([0, 0, RECT.width + 60, RECT.height + 60]);
    // The runtime moves to the capture's corner, and the effect on to the rect's.
    const moves = mk.callsOf('translate');
    expect(moves).toHaveLength(2);
    const left = (moves[0]!.args[0] as number) + (moves[1]!.args[0] as number);
    const top = (moves[0]!.args[1] as number) + (moves[1]!.args[1] as number);
    expect(left).toBe(RECT.x - 30);
    expect(top).toBe(RECT.y - 30);
    const order = mk.calls.map((call) => call.method);
    expect(order.indexOf('translate')).toBeLessThan(order.indexOf('drawRect'));
    expect(order.lastIndexOf('translate')).toBeLessThan(order.indexOf('drawRect'));
    expect(mk.callsOf('save')).toHaveLength(mk.callsOf('restore').length);
  });

  test('fills the rect with the shader, made from the packed uniforms', async () => {
    const preset = dust({
      sweepAngle: 90,
      softness: 0.2,
      noiseScale: 3,
      noiseAmount: 0.5,
      edgeWidth: 0.1,
      edgeColor: '#ff0000',
      spread: 32,
      seed: 7,
      duration: 2,
      easing: 'linear',
    });
    const { mk } = await play(preset);
    await flushFrames(30);
    const first = lastRectShader(mk);
    await flushFrames(1);

    // The 31st frame is half a second into the two.
    const given = uniformsOf(mk, 30);
    expect(given).toBeInstanceOf(Float32Array);
    expect(given).toHaveLength(DUST_UNIFORM_FLOATS);
    expect(DUST_UNIFORMS[0]).toBe('u_progress');
    // u_progress; u_dir, which at 90° is +x; the softness, the noise's scale and amount and the
    // edge's width; the edge's colour; the element's size; the spread and the seed.
    const expected = [0.25, 1, 0, 0.2, 3, 0.5, 0.1, 1, 0, 0, 1, 100, 40, 32, 7];
    for (let i = 0; i < DUST_UNIFORM_FLOATS; i++) expect(given[i]).toBeCloseTo(expected[i]!, 5);

    // The paint of the rect holds the shader of that frame, not the one of the frame before.
    const shader = lastRectShader(mk);
    expect(shader).toMatchObject({ sksl: DUST_SKSL });
    expect(shader === first).toBe(false);
    expect(mk.callsOf('drawRect')).toHaveLength(31);
  });

  test('gives the shader the capture as its one child, cut off at its edges', async () => {
    const { mk } = await play(dust());
    await flushFrames(1);

    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    const [tx, ty, filter, mipmap, matrix] = callOf(mk, 'makeShaderOptions', 0).args;
    expect(tx).toBe(mk.kit.TileMode.Decal);
    expect(ty).toBe(mk.kit.TileMode.Decal);
    expect(filter).toBe(mk.kit.FilterMode.Linear);
    expect(mipmap).toBe(mk.kit.MipmapMode.None);
    // Image pixels to layout pixels from the element's corner.
    expect(matrix).toEqual([1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1]);

    const [, children] = callOf(mk, 'makeShaderWithChildren', 0).args;
    expect(children).toHaveLength(1);
    expect((children as { image: unknown }[])[0]!.image).toBe(mk.images[0]);
  });

  test('frames 2 and 3 pack into the same buffer, and free the shader of each frame', async () => {
    const { mk } = await play(dust());
    await flushFrames(3);

    expect(uniformBufferOf(mk, 2)).toBe(uniformBufferOf(mk, 1));
    expect(callOf(mk, 'drawRect', 2).args[0]).toBe(callOf(mk, 'drawRect', 1).args[0]);
    expect(callOf(mk, 'drawRect', 2).args[1]).toBe(callOf(mk, 'drawRect', 1).args[1]);
    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    // Only the capture's shader outlives a frame.
    expect(mk.liveShaders).toBe(1);
  });

  test('u_progress runs from 0 to 1 over the duration', async () => {
    const { mk } = await play(dust({ duration: 2 }));
    await flushFrames(1);
    expect(progressOf(mk, 0)).toBe(0);
    await flushFrames(30);
    expect(progressOf(mk, 30)).toBeCloseTo(0.25, 5);
    await flushFrames(60);
    expect(progressOf(mk, 90)).toBeCloseTo(0.75, 5);
  });

  test('follows the easing of the preset, after its delay', async () => {
    const { mk } = await play(dust({ delay: 0.5, duration: 1, easing: 'easeInQuad' }));
    await flushFrames(31);
    // The 60 Hz clock lands a rounding error past the delay.
    expect(progressOf(mk, 30)).toBeCloseTo(0, 9);
    await flushFrames(30);
    expect(progressOf(mk, 60)).toBeCloseTo(0.25, 3);
  });

  test('without grains it draws no sprite', async () => {
    const preset = dust();
    expect(preset.grainsAtFront).toBe(0);
    const { mk, image } = await play(preset);
    await flushFrames(3);

    expect(dustEffect.sprites(stateOf(preset, image))).toBe(0);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
    expect(mk.callsOf('drawRect')).toHaveLength(3);
  });

  test('hands off on its first frame, ends when the preset has run and frees what it made', async () => {
    const preset = dust();
    const frames = Math.ceil(presetDuration(preset) * 60);
    const { mk, events, target } = await play(preset);
    expect(events).toEqual([]);

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    await flushFrames(frames - 1);
    expect(events).toEqual(['handoff']);

    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(mk.liveShaders).toBe(0);
    // The runtime's paint is still up; the run's own is gone.
    expect(mk.paints).toBe(2);
    expect(mk.deletedPaints).toBe(1);
    // An exit leaves its element hidden: the element is on its way out.
    expect(target.hidden.value).toBe(1);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { mk, events } = await play(dust(), { progress });
    await flushFrames(200);
    expect(progressOf(mk, 199)).toBe(0);

    progress.value = 0.5;
    await flushFrames(1);
    expect(progressOf(mk, 200)).toBeCloseTo(0.5, 5);

    progress.value = 1;
    await flushFrames(1);
    expect(progressOf(mk, 201)).toBe(1);
    expect(events).toEqual(['handoff']);
  });

  test('SkSL that does not compile plays the live fallback, with one warning', async () => {
    const mk = makeMockKit();
    mk.failEffect = true;
    const { events, target } = await play(dust(), { on: stage(mk) });
    await flushFrames(1);

    expect(mk.effects).toEqual([DUST_SKSL]);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(mk.callsOf('drawRect')).toHaveLength(0);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(mk.liveShaders).toBe(0);
    expect(mk.deletedPaints).toBe(mk.paints - 1);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  test('a preset that is not dust falls back', async () => {
    const { events } = await play(shatter());
    expect(events).toEqual(['fallback']);
  });
});

describe('grains at the front', () => {
  test('are drawn over the rect, one sprite per cell and at most grainsAtFront', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { mk, image } = await play(preset);
    await flushFrames(1);

    // The element is 200 by 80 image pixels. 4 px cells would be 1,000 of them, and 9 px cells
    // 23 by 9, which is 207: the cell grows to 10 px, 20 columns by 8 rows.
    expect(dustEffect.sprites(stateOf(preset, image))).toBe(160);
    expect(mk.callsOf('drawAtlas')).toHaveLength(1);
    const { xforms, blend } = atlasOf(mk, 0);
    expect(drawn(xforms)).toBe(160);
    expect(blend).toBe(mk.kit.BlendMode.Modulate);
    const order = mk.calls.map((call) => call.method);
    expect(order.indexOf('drawRect')).toBeLessThan(order.indexOf('drawAtlas'));
    // Cut from the capture itself: nothing is baked.
    expect(mk.offscreen).toHaveLength(0);
  });

  test('each grain is a cell of the capture, at home and unseen until the front reaches it', async () => {
    const preset = dust({ grainsAtFront: 200 });
    const { mk, image } = await play(preset);
    await flushFrames(1);

    const count = dustEffect.sprites(stateOf(preset, image));
    const { srcs, xforms, colors } = atlasOf(mk, 0);
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      expect(xforms[o]).toBeCloseTo(1 / PIXEL_RATIO, 5);
      expect(xforms[o + 1]).toBeCloseTo(0, 5);
      // The cell's place in the capture is its place in the capture's box.
      expect(xforms[o + 2]).toBeCloseTo(srcs[o]! / PIXEL_RATIO, 3);
      expect(xforms[o + 3]).toBeCloseTo(srcs[o + 1]! / PIXEL_RATIO, 3);
      expect(srcs[o + 2]!).toBeGreaterThan(srcs[o]!);
      expect(colors[i]).toBe(0x00ffffff);
    }
  });

  test('a sweep releases them: at angle 90 the leftmost first', async () => {
    const preset = dust({ sweepAngle: 90, grainsAtFront: 200 });
    const { mk, image } = await play(preset);
    await flushFrames(1);
    const count = dustEffect.sprites(stateOf(preset, image));
    const home = atlasOf(mk, 0).xforms.slice();

    // The 37th frame is 0.6 s in: half way through the run.
    await flushFrames(36);
    const { xforms, colors } = atlasOf(mk, 36);
    let released = 0;
    let drift = 0;
    for (let i = 0; i < count; i++) {
      const o = i * 4;
      const moved =
        Math.abs(xforms[o + 2]! - home[o + 2]!) > 1e-3 ||
        Math.abs(xforms[o + 3]! - home[o + 3]!) > 1e-3;
      // Where the cell starts, as a share of the element's width.
      const x = (home[o + 2]! - PADDING) / RECT.width;
      if (moved) {
        released++;
        drift += xforms[o + 2]! - home[o + 2]!;
      } else expect(colors[i]).toBe(0x00ffffff);
      if (x < 0.4) expect(moved).toBe(true);
      if (x > 0.8) expect(moved).toBe(false);
    }
    expect(released).toBeGreaterThan(0);
    expect(released).toBeLessThan(count);
    // 90° is +x: the released grains drift along the sweep.
    expect(drift / released).toBeGreaterThan(1);
  });

  test('frames 2 and 3 draw from the same buffers', async () => {
    const { mk } = await play(dust({ grainsAtFront: 200 }));
    await flushFrames(3);

    const second = atlasOf(mk, 1);
    const third = atlasOf(mk, 2);
    expect(third.srcs).toBe(second.srcs);
    expect(third.xforms).toBe(second.xforms);
    expect(third.colors).toBe(second.colors);
  });

  test('grainsAtFront is a budget: an element of fewer cells draws one grain per 4 px cell', async () => {
    const preset = dust({ grainsAtFront: 100000 });
    const { mk, image } = await play(preset);
    await flushFrames(1);

    // 200 by 80 image pixels: 50 columns by 20 rows.
    expect(dustEffect.sprites(stateOf(preset, image))).toBe(1000);
    expect(drawn(atlasOf(mk, 0).xforms)).toBe(1000);
  });

  test('at most 3,000 cells are drawn, however many are asked for', async () => {
    const preset = dust({ grainsAtFront: 100000 });
    const { mk, image } = await play(preset, { rect: CARD, pixelRatio: 3 });
    await flushFrames(1);

    // 1080 by 192 image pixels. 8 px cells would be 135 by 24, which is 3,240: the cell grows to
    // 9 px, 120 columns by 22 rows.
    expect(dustEffect.sprites(stateOf(preset, image, CARD))).toBe(2640);
    expect(drawn(atlasOf(mk, 0).xforms)).toBe(2640);
  });
});

describe('an enter', () => {
  test('starts dissolved, ends whole and reveals the element', async () => {
    const preset = dust({ duration: 1, grainsAtFront: 100 });
    const { mk, events, target } = await play(preset, { direction: 1 });

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(progressOf(mk, 0)).toBe(1);

    await flushFrames(45);
    expect(progressOf(mk, 45)).toBeCloseTo(0.25, 5);

    await flushFrames(16);
    expect(target.hidden.value).toBe(0);
    expect(target.hideSyncs).toBe(2);
    expect(events).toEqual(['handoff', 'end:true']);
  });
});

describe('the shader emerge effect', () => {
  /** A stage whose every run draws with the emerge effect. */
  const emergeStage = (mk?: MockKit): WebStage => stageWith(emergeEffect, mk);
  const shader = (o: Parameters<typeof emerge>[0] = {}) => emerge({ ...o, variant: 'shader' });

  test('compiles EMERGE_SKSL through RuntimeEffect.Make, which returns an effect', async () => {
    const { mk, events } = await play(shader(), { on: emergeStage() });
    expect(mk.effects).toEqual([EMERGE_SKSL]);

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    // The shader of the frame came from the effect `Make` returned.
    expect(mk.callsOf('makeShaderWithChildren')).toHaveLength(1);
    expect(mk.callsOf('setShader')[0]!.args[0]).toMatchObject({ sksl: EMERGE_SKSL });
    // The paint of the rect holds that shader.
    expect(lastRectShader(mk)).toMatchObject({ sksl: EMERGE_SKSL });
    expect(mk.callsOf('drawRect')).toHaveLength(1);
    expect(warn).not.toHaveBeenCalled();
  });

  test('compiles once per kit, however many runs there are', async () => {
    const on = emergeStage();
    await play(shader(), { on });
    await play(shader({ angle: 0 }), { on });
    await flushFrames(2);

    expect(on.mk.effects).toEqual([EMERGE_SKSL]);
    expect(on.mk.callsOf('makeShaderWithChildren')).toHaveLength(4);
  });

  test("draws a rect around the element's corner, out to the padding, the way and the shadow", async () => {
    const preset = shader({ distance: 10, shadow: { blur: 5, length: 20 } });
    const { mk } = await play(preset, { on: emergeStage() });
    await flushFrames(1);

    // The padding, and past it the 10 pixels of the way, the 20 of the shadow and half its blur.
    const reach = PADDING + 33;
    expect(mk.callsOf('drawRect')).toHaveLength(1);
    const [box] = callOf(mk, 'drawRect', 0).args;
    expect([...(box as Float32Array)]).toEqual([
      -reach,
      -reach,
      RECT.width + reach,
      RECT.height + reach,
    ]);
    // The runtime moves to the capture's corner, and the effect on to the element's, where the
    // shader measures from.
    const moves = mk.callsOf('translate');
    expect(moves).toHaveLength(2);
    expect((moves[0]!.args[0] as number) + (moves[1]!.args[0] as number)).toBe(RECT.x);
    expect((moves[0]!.args[1] as number) + (moves[1]!.args[1] as number)).toBe(RECT.y);
    const order = mk.calls.map((call) => call.method);
    expect(order.lastIndexOf('translate')).toBeLessThan(order.indexOf('drawRect'));
    expect(mk.callsOf('save')).toHaveLength(mk.callsOf('restore').length);
  });

  test('fills the rect with the shader, made from the packed uniforms', async () => {
    const preset = shader({
      angle: 90,
      softness: 0.2,
      falloff: 'exp',
      distance: 10,
      shadow: { color: '#ff0000', opacity: 0.5, lag: 0.25, blur: 4, length: 100 },
      sheen: { width: 0.2, intensity: 0.5, color: '#fff', delay: 0.1 },
      duration: 2,
      easing: 'linear',
    });
    const { mk } = await play(preset, { on: emergeStage() });
    await flushFrames(31);

    const given = uniformsOf(mk, 30);
    expect(given).toBeInstanceOf(Float32Array);
    expect(given).toHaveLength(EMERGE_UNIFORM_FLOATS);
    expect(EMERGE_UNIFORMS[0]).toBe('u_progress');
    const expected = [
      // An exit: half a second into the two, the element has three quarters left to sink.
      0.75,
      // u_dir, which at 90° is +x; the softness; the falloff, where 2 is 'exp'; the distance.
      ...[1, 0, 0.2, 2, 10],
      // The shadow's colour, opacity, lag and blur, then its length and its taps.
      ...[1, 0, 0, 1, 0.5, 0.25, 4, 100, 24],
      // The sheen's width, intensity, colour and delay.
      ...[0.2, 0.5, 1, 1, 1, 1, 0.1],
      // The element's size.
      ...[100, 40],
    ];
    expect(expected).toHaveLength(EMERGE_UNIFORM_FLOATS);
    for (let i = 0; i < EMERGE_UNIFORM_FLOATS; i++) expect(given[i]).toBeCloseTo(expected[i]!, 5);
    // The long shadow's tap count is capped: at one per 2 pixels its 100 pixels would take 50.
    const taps = uniformSlot(EMERGE_UNIFORMS, EMERGE_UNIFORM_SIZES, 'u_longShadow') + 1;
    expect(given[taps]).toBe(24);
  });

  test('gives the shader the capture as its one child, cut off at its edges', async () => {
    const { mk } = await play(shader(), { on: emergeStage() });
    await flushFrames(1);

    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    const [tx, ty, filter, mipmap, matrix] = callOf(mk, 'makeShaderOptions', 0).args;
    expect(tx).toBe(mk.kit.TileMode.Decal);
    expect(ty).toBe(mk.kit.TileMode.Decal);
    expect(filter).toBe(mk.kit.FilterMode.Linear);
    expect(mipmap).toBe(mk.kit.MipmapMode.None);
    // Image pixels to layout pixels from the element's corner.
    expect(matrix).toEqual([1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1]);

    const [, children] = callOf(mk, 'makeShaderWithChildren', 0).args;
    expect(children).toHaveLength(1);
    expect((children as { image: unknown }[])[0]!.image).toBe(mk.images[0]);
  });

  test('frames 2 and 3 draw from the same buffers, and free the shader of each frame', async () => {
    const { mk } = await play(shader(), { on: emergeStage() });
    await flushFrames(3);

    expect(uniformBufferOf(mk, 2)).toBe(uniformBufferOf(mk, 1));
    expect(callOf(mk, 'drawRect', 2).args[0]).toBe(callOf(mk, 'drawRect', 1).args[0]);
    expect(callOf(mk, 'drawRect', 2).args[1]).toBe(callOf(mk, 'drawRect', 1).args[1]);
    expect(mk.callsOf('makeShaderOptions')).toHaveLength(1);
    // Only the capture's shader outlives a frame.
    expect(mk.liveShaders).toBe(1);
  });

  test('it draws no sprite', async () => {
    const preset = shader();
    const { mk, image } = await play(preset, { on: emergeStage() });
    await flushFrames(3);

    expect(emergeEffect.sprites(stateOf(preset, image))).toBe(0);
    expect(mk.callsOf('drawAtlas')).toHaveLength(0);
    expect(mk.callsOf('drawRect')).toHaveLength(3);
  });

  test('an exit sinks back: u_progress runs from 1 to 0 over the duration', async () => {
    const { mk } = await play(shader({ duration: 2, easing: 'linear' }), { on: emergeStage() });
    await flushFrames(1);
    expect(progressOf(mk, 0)).toBe(1);
    await flushFrames(30);
    expect(progressOf(mk, 30)).toBeCloseTo(0.75, 5);
    await flushFrames(60);
    expect(progressOf(mk, 90)).toBeCloseTo(0.25, 5);
  });

  test('follows the easing of the preset, after its delay', async () => {
    const preset = shader({ delay: 0.5, duration: 1, easing: 'easeInQuad' });
    const { mk } = await play(preset, { direction: 1, on: emergeStage() });
    await flushFrames(31);
    // The 60 Hz clock lands a rounding error past the delay.
    expect(progressOf(mk, 30)).toBeCloseTo(0, 9);
    await flushFrames(30);
    expect(progressOf(mk, 60)).toBeCloseTo(0.25, 3);
  });

  test('an enter starts unseen, ends whole and reveals the element', async () => {
    const preset = shader({ duration: 1, easing: 'linear' });
    const { mk, events, target } = await play(preset, { direction: 1, on: emergeStage() });

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);
    expect(progressOf(mk, 0)).toBe(0);

    await flushFrames(45);
    expect(progressOf(mk, 45)).toBeCloseTo(0.75, 5);

    await flushFrames(16);
    expect(target.hidden.value).toBe(0);
    expect(events).toEqual(['handoff', 'end:true']);
  });

  test('hands off on its first frame, ends when the preset has run and frees what it made', async () => {
    const preset = shader();
    expect(presetDuration(preset)).toBe(0.45);
    const { mk, events, target } = await play(preset, { on: emergeStage() });
    expect(events).toEqual([]);

    await flushFrames(1);
    expect(events).toEqual(['handoff']);
    expect(target.hidden.value).toBe(1);

    await flushFrames(26);
    expect(events).toEqual(['handoff']);

    await flushFrames(2);
    expect(events).toEqual(['handoff', 'end:true']);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(mk.liveShaders).toBe(0);
    // The runtime's paint is still up; the run's own is gone.
    expect(mk.paints).toBe(2);
    expect(mk.deletedPaints).toBe(1);
    // An exit leaves its element hidden: the element is on its way out.
    expect(target.hidden.value).toBe(1);
  });

  test('follows an external progress, and has no end of its own', async () => {
    const progress = { value: 0 };
    const { mk, events } = await play(shader(), { direction: 1, progress, on: emergeStage() });
    await flushFrames(200);
    expect(progressOf(mk, 199)).toBe(0);

    progress.value = 0.5;
    await flushFrames(1);
    expect(progressOf(mk, 200)).toBeGreaterThan(0);
    expect(progressOf(mk, 200)).toBeLessThan(1);

    progress.value = 1;
    await flushFrames(1);
    expect(progressOf(mk, 201)).toBe(1);
    expect(events).toEqual(['handoff']);
  });

  test('SkSL that does not compile plays the live fallback, with one warning, and leaves nothing behind', async () => {
    const mk = makeMockKit();
    mk.failEffect = true;
    const { events, target } = await play(shader(), { on: emergeStage(mk) });
    await flushFrames(1);

    expect(mk.effects).toEqual([EMERGE_SKSL]);
    expect(events).toEqual(['fallback']);
    expect(target.hidden.value).toBe(0);
    expect(mk.callsOf('drawRect')).toHaveLength(0);
    expect(mk.images[0]!.deleted).toBe(true);
    expect(mk.liveShaders).toBe(0);
    expect(mk.deletedPaints).toBe(mk.paints - 1);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0]?.[0])).toContain('the emerge shader did not compile');
  });

  test('a preset that is not emerge falls back', async () => {
    const { events } = await play(dust(), { on: emergeStage() });
    expect(events).toEqual(['fallback']);
  });
});
