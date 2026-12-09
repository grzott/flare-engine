import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { WATER_SKSL } from '../src/shaders.js';
import type { SpriteColor } from '../src/sprite-effects.js';
import { updateEffect, water } from '../src/sprite-effects.js';
import { makeCommand, makeRecordingSkia } from './support/recording-skia.js';

const blue: SpriteColor = { r: 0.1, g: 0.3, b: 0.8, a: 1 };
const white: SpriteColor = { r: 1, g: 1, b: 1, a: 1 };

describe('WaterEffect', () => {
  it('water() factory returns correct shape', () => {
    const e = water(blue, white, 1.5, 0.02);
    expect(e.type).toBe('water');
    expect(e.color).toBe(blue);
    expect(e.foamColor).toBe(white);
    expect(e.waveSpeed).toBe(1.5);
    expect(e.waveAmplitude).toBe(0.02);
  });

  it('updateEffect returns same reference for water (time-invariant)', () => {
    const e = water(blue, white, 1.5, 0.02);
    expect(updateEffect(e, 0.016)).toBe(e);
    expect(updateEffect(e, 100)).toBe(e);
  });
});

// ---------------------------------------------------------------------------
// What the frame renderer hands Skia for a water sprite: the SkSL it compiles
// and the eleven uniform floats, whose order must match the uniform
// declarations in WATER_SKSL (resolution, color, foamColor, waveSpeed,
// waveAmplitude, time). The resolution is the sprite's own dstW/dstH — old code
// hardcoded 0, causing div-by-zero in SkSL.
// ---------------------------------------------------------------------------

describe('applyWater — SkSL and uniform slots', () => {
  it('compiles WATER_SKSL and writes resolution, color, foamColor, waveSpeed, waveAmplitude, time in order', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);
    // Every field carries a value no other field shares; alpha is not a uniform.
    const effect = water(
      { r: 0.11, g: 0.12, b: 0.13, a: 0.99 },
      { r: 0.21, g: 0.22, b: 0.23, a: 0.99 },
      1.5,
      0.02,
    );
    renderer.beginFrame(128, 64, 2.5, 1);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ dstW: 80, dstH: 48, effect })]);

    expect(rec.makeCalls).toEqual([WATER_SKSL]);
    expect(rec.shaderCalls).toHaveLength(1);
    expect(rec.shaderCalls[0]?.sksl).toBe(WATER_SKSL);
    expect(rec.shaderCalls[0]?.values).toEqual([
      80, 48, 0.11, 0.12, 0.13, 0.21, 0.22, 0.23, 1.5, 0.02, 2.5,
    ]);
  });
});

describe('applyWater — time forwarding (slot 10)', () => {
  it('a beginFrame without a time writes 0, not the previous frame time', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);
    const effect = water(blue, white, 1.0, 0.01);

    renderer.beginFrame(128, 64, 1.5);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect })]);

    renderer.beginFrame(128, 64);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect })]);

    expect(rec.shaderCalls.map((call) => call.values[10])).toEqual([1.5, 0]);
  });
});
