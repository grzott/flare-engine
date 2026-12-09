import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { FOG_SKSL } from '../src/shaders.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import type { SpriteColor } from '../src/sprite-effects.js';
import { fog, updateEffect } from '../src/sprite-effects.js';
import { makeCommand, makeRecordingSkia } from './support/recording-skia.js';

const gray: SpriteColor = { r: 0.5, g: 0.5, b: 0.5, a: 1 };

describe('FogEffect', () => {
  it('fog() factory — defaults', () => {
    const e = fog(gray);
    expect(e.type).toBe('fog');
    expect(e.color).toBe(gray);
    expect(e.density).toBe(0.5);
    expect(e.speed).toBe(0.3);
    expect(e.scale).toBe(2.0);
  });

  it('fog() factory — explicit overrides', () => {
    const color: SpriteColor = { r: 0.1, g: 0.2, b: 0.3, a: 1 };
    const e = fog(color, 0.8, 1.2, 3.5);
    expect(e.type).toBe('fog');
    expect(e.color).toBe(color);
    expect(e.density).toBe(0.8);
    expect(e.speed).toBe(1.2);
    expect(e.scale).toBe(3.5);
  });

  it('updateEffect — fog is time-invariant', () => {
    const e = fog(gray, 0.6, 0.4, 1.5);
    expect(updateEffect(e, 0.016)).toBe(e);
    expect(updateEffect(e, 100)).toBe(e);
  });
});

// ---------------------------------------------------------------------------
// What the frame renderer hands Skia for a fog sprite: the SkSL it compiles
// and the nine uniform floats, whose order must match the uniform declarations
// in FOG_SKSL (resolution, color, density, speed, scale, time). The resolution
// is the sprite's own dstW/dstH — old code hardcoded 0.
// ---------------------------------------------------------------------------

function makeFogCmd(dstW: number, dstH: number): SpriteDrawCommand {
  return makeCommand({ dstW, dstH, effect: fog(gray, 0.6, 0.3, 2.0) });
}

describe('applyFog — SkSL and uniform slots', () => {
  it('compiles FOG_SKSL and writes resolution, color, density, speed, scale, time in order', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);
    // Every field carries a value no other field shares; alpha is not a uniform.
    const effect = fog({ r: 0.11, g: 0.12, b: 0.13, a: 0.99 }, 0.7, 1.25, 3.5);
    renderer.beginFrame(128, 64, 4.5, 1);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ dstW: 96, dstH: 56, effect })]);

    expect(rec.makeCalls).toEqual([FOG_SKSL]);
    expect(rec.shaderCalls).toHaveLength(1);
    expect(rec.shaderCalls[0]?.sksl).toBe(FOG_SKSL);
    expect(rec.shaderCalls[0]?.values).toEqual([96, 56, 0.11, 0.12, 0.13, 0.7, 1.25, 3.5, 4.5]);
  });
});

describe('applyFog — time forwarding (slot 8)', () => {
  it('fog time uniform advances across consecutive beginFrame calls', () => {
    const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
    const renderer = createFrameRenderer(module);

    renderer.beginFrame(128, 64, 1.5, 1);
    renderer.drawAtlas({} as SkImageLike, [makeFogCmd(32, 32)]);

    renderer.beginFrame(128, 64, 4.2, 1);
    renderer.drawAtlas({} as SkImageLike, [makeFogCmd(32, 32)]);

    expect(rec.shaderCalls).toHaveLength(2);
    expect(rec.shaderCalls[0]?.values[8]).toBe(1.5);
    expect(rec.shaderCalls[1]?.values[8]).toBe(4.2);
  });
});
