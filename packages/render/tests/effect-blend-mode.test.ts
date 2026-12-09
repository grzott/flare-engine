import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import type { AnySpriteEffect } from '../src/sprite-effects.js';
import { makeCommand, makeRecordingSkia } from './support/recording-skia.js';

/** The numeric blend mode handed to each `ColorFilter.MakeBlend` while drawing `cmd`. */
function recordModes(cmd: SpriteDrawCommand): number[] {
  const { module, rec } = makeRecordingSkia();
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(128, 128);
  renderer.drawAtlas({} as SkImageLike, [cmd]);
  renderer.endFrame();
  return rec.blendFilterModes;
}

const WHITE = { r: 1, g: 1, b: 1, a: 1 };

// Literal Skia BlendMode values on purpose — importing the renderer's private
// constant would make the assertion tautological. SrcATop = 9 keeps the art's
// alpha (r = s·da + d·(1−sa)); SrcOver = 3 would paint transparent padding.
describe('tint / flash colour-filter blend mode (ADR-0009)', () => {
  it('tint builds its colour filter with SrcATop (9), not SrcOver', () => {
    const effect: AnySpriteEffect = { type: 'tint', color: WHITE, amount: 0.5 };
    expect(recordModes(makeCommand({ effect }))).toEqual([9]);
  });

  it('flash builds its colour filter with SrcATop (9), not SrcOver', () => {
    const effect: AnySpriteEffect = { type: 'flash', color: WHITE, duration: 1, elapsed: 0 };
    expect(recordModes(makeCommand({ effect }))).toEqual([9]);
  });

  it('tint on the stretch (drawImageRect) path also uses SrcATop (9)', () => {
    const effect: AnySpriteEffect = { type: 'tint', color: WHITE, amount: 0.5 };
    expect(recordModes(makeCommand({ effect, stretch: true }))).toEqual([9]);
  });

  it('outline keeps SrcIn (5) for its silhouette passes', () => {
    const effect: AnySpriteEffect = { type: 'outline', color: WHITE, width: 1 };
    const modes = recordModes(makeCommand({ effect }));
    expect(modes.length).toBeGreaterThan(0);
    for (const mode of modes) expect(mode).toBe(5);
  });
});
