import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { FIRE_SKSL } from '../src/shaders.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { type FireEffect, fire, updateEffect } from '../src/sprite-effects.js';
import { makeCommand, makeRecordingSkia } from './support/recording-skia.js';

describe('fire effect', () => {
  it('fire() with required args applies defaults for speed and intensity', () => {
    const color = { r: 1, g: 0.4, b: 0, a: 1 };
    const tipColor = { r: 1, g: 1, b: 0, a: 1 };
    const effect = fire({ color, tipColor });
    expect(effect.type).toBe('fire');
    expect(effect.color).toBe(color);
    expect(effect.tipColor).toBe(tipColor);
    expect(effect.speed).toBe(1.0);
    expect(effect.intensity).toBe(0.8);
  });

  it('fire() with explicit overrides passes speed and intensity through', () => {
    const effect = fire({
      color: { r: 1, g: 0, b: 0, a: 1 },
      tipColor: { r: 1, g: 1, b: 0, a: 1 },
      speed: 2.5,
      intensity: 0.5,
    });
    expect(effect.speed).toBe(2.5);
    expect(effect.intensity).toBe(0.5);
  });

  it('updateEffect for fire is time-invariant — returns the same reference', () => {
    const effect: FireEffect = fire({
      color: { r: 1, g: 0, b: 0, a: 1 },
      tipColor: { r: 1, g: 1, b: 0, a: 1 },
    });
    const result1 = updateEffect(effect, 0.016);
    const result2 = updateEffect(effect, 99);
    expect(result1).toBe(effect);
    expect(result2).toBe(effect);
  });
});

// ---------------------------------------------------------------------------
// What the frame renderer hands Skia for a fire sprite: the SkSL it compiles
// and the eleven uniform floats, whose order must match the uniform
// declarations in FIRE_SKSL (resolution, color, tipColor, speed, intensity,
// time). The resolution is the sprite's own dstW/dstH — old code hardcoded 0.
// ---------------------------------------------------------------------------

function makeFireCmd(dstW: number, dstH: number): SpriteDrawCommand {
  return makeCommand({
    dstW,
    dstH,
    effect: fire({ color: { r: 1, g: 0.3, b: 0, a: 1 }, tipColor: { r: 1, g: 1, b: 0, a: 1 } }),
  });
}

describe('applyFire — SkSL and uniform slots', () => {
  it('compiles FIRE_SKSL and writes resolution, color, tipColor, speed, intensity, time in order', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);
    // Every field carries a value no other field shares; alpha is not a uniform.
    const effect = fire({
      color: { r: 0.11, g: 0.12, b: 0.13, a: 0.99 },
      tipColor: { r: 0.21, g: 0.22, b: 0.23, a: 0.99 },
      speed: 2.5,
      intensity: 0.6,
    });
    renderer.beginFrame(128, 64, 3.5, 1);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ dstW: 72, dstH: 40, effect })]);

    expect(rec.makeCalls).toEqual([FIRE_SKSL]);
    expect(rec.shaderCalls).toHaveLength(1);
    expect(rec.shaderCalls[0]?.sksl).toBe(FIRE_SKSL);
    expect(rec.shaderCalls[0]?.values).toEqual([
      72, 40, 0.11, 0.12, 0.13, 0.21, 0.22, 0.23, 2.5, 0.6, 3.5,
    ]);
  });
});

describe('applyFire — time forwarding (slot 10)', () => {
  it('fire time uniform advances across consecutive beginFrame calls', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);

    renderer.beginFrame(128, 64, 2.0, 1);
    renderer.drawAtlas({} as SkImageLike, [makeFireCmd(32, 32)]);

    renderer.beginFrame(128, 64, 5.5, 1);
    renderer.drawAtlas({} as SkImageLike, [makeFireCmd(32, 32)]);

    expect(rec.shaderCalls).toHaveLength(2);
    expect(rec.shaderCalls[0]?.values[10]).toBe(2.0);
    expect(rec.shaderCalls[1]?.values[10]).toBe(5.5);
  });
});
