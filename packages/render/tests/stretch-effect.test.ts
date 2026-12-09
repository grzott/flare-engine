/**
 * Verifies that the stretch branch in frame-renderer routes effects correctly:
 *
 * - stretch + shader effect (water/custom): drawn as a shader-filled rect, not
 *   through drawImageRect — Skia ignores a paint's shader on a colour image.
 * - stretch + outline: outline requires two passes (SRC_IN silhouette + source)
 *   incompatible with the single drawImageRect stretch path; falls back to the
 *   plain stretchPaint (no shader) — regression guard for fix #1.
 * - stretch + undefined effect: plain stretchPaint, no shader.
 *
 * The last block covers the stretch draw itself: one drawImageRect per sprite,
 * to the command's dst rect, at the command's alpha.
 */
import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { FrameRenderer } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { outline, water } from '../src/sprite-effects.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  type SkiaRecording,
} from './support/recording-skia.js';

function makeStretchRenderer(): { renderer: FrameRenderer; rec: SkiaRecording } {
  const { module, rec } = makeRecordingSkia({ runtimeEffect: 'compiled' });
  return { renderer: createFrameRenderer(module), rec };
}

function stretchCmd(partial: Partial<SpriteDrawCommand> = {}): SpriteDrawCommand {
  return makeCommand({ dstW: 64, dstH: 64, stretch: true, ...partial });
}

describe('frame-renderer — stretch branch effect routing', () => {
  it('stretch + water: drawn as one shader-filled rect, never through drawImageRect', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(128, 64, 1.0, 1);
    renderer.drawAtlas({} as SkImageLike, [
      stretchCmd({
        effect: water({ r: 0.1, g: 0.3, b: 0.8, a: 1 }, { r: 1, g: 1, b: 1, a: 1 }, 1.0, 0.05),
      }),
    ]);

    expect(callsOf(rec, 'drawImageRect')).toHaveLength(0);
    const rects = callsOf(rec, 'drawRect');
    expect(rects).toHaveLength(1);
    expect(rects[0]!.paintState!.shader).toBeDefined();
  });

  it('stretch + outline: falls back to plain stretchPaint — no shader on drawImageRect paint', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(128, 64, 0, 1);
    renderer.drawAtlas({} as SkImageLike, [
      stretchCmd({
        effect: outline({ r: 0, g: 0, b: 0, a: 1 }, 2),
      }),
    ]);
    renderer.drawAtlas({} as SkImageLike, [stretchCmd({ effect: undefined })]);

    const draws = callsOf(rec, 'drawImageRect');
    expect(draws).toHaveLength(2);
    const paint = draws[0]!.paint!;
    // Neither at the draw nor at any point in the test.
    expect(draws[0]!.paintState!.shader).toBeUndefined();
    expect(paint.state.shader).toBeUndefined();
    // The outline paint carries the SRC_IN silhouette colour filter; drawing the
    // stretched image with it would paint a flat outline-coloured sprite.
    expect(draws[0]!.paintState!.colorFilter).toBeUndefined();
    expect(paint.state.colorFilter).toBeUndefined();
    // The same paint the renderer uses for a stretched sprite with no effect.
    expect(paint).toBe(draws[1]!.paint!);
  });

  it('stretch + undefined effect: plain stretchPaint — no shader on drawImageRect paint', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(128, 64, 0, 1);
    renderer.drawAtlas({} as SkImageLike, [stretchCmd({ effect: undefined })]);

    const draws = callsOf(rec, 'drawImageRect');
    expect(draws).toHaveLength(1);
    expect(draws[0]!.paintState!.shader).toBeUndefined();
    expect(draws[0]!.paint!.state.shader).toBeUndefined();
  });
});

describe('frame-renderer — stretch (drawImageRect) path', () => {
  it('a stretch command is one drawImageRect whose dst width and height are independent', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(800, 600);
    // A 2×2 source drawn 4×8: an atlas transform has one scale and could not do this.
    renderer.drawAtlas({} as SkImageLike, [
      makeCommand({ srcW: 2, srcH: 2, dstW: 4, dstH: 8, stretch: true }),
    ]);

    expect(callsOf(rec, 'drawAtlas')).toHaveLength(0);
    const draws = callsOf(rec, 'drawImageRect');
    expect(draws).toHaveLength(1);
    expect(draws[0]?.dst?.width).toBe(4);
    expect(draws[0]?.dst?.height).toBe(8);
  });

  it('stretch draws the dst rect as given', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(800, 600);
    // dstX/dstY arrive anchor-baked; a non-zero anchor must not shift them again.
    renderer.drawAtlas({} as SkImageLike, [
      makeCommand({
        srcW: 10,
        srcH: 10,
        dstX: 150,
        dstY: 200,
        dstW: 100,
        dstH: 200,
        anchorX: 0.5,
        anchorY: 0.5,
        stretch: true,
      }),
    ]);

    expect(callsOf(rec, 'drawImageRect').map((call) => call.dst)).toEqual([
      { x: 150, y: 200, width: 100, height: 200 },
    ]);
  });

  it('stretch draws at the command alpha', () => {
    const { renderer, rec } = makeStretchRenderer();
    renderer.beginFrame(800, 600);
    renderer.drawAtlas({} as SkImageLike, [stretchCmd({ alpha: 0.75 })]);

    const draws = callsOf(rec, 'drawImageRect');
    expect(draws).toHaveLength(1);
    expect(draws[0]?.paintState?.alpha).toBe(0.75);
  });
});
