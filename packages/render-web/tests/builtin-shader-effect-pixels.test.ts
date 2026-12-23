/**
 * Real-pixel tests for the built-in `fog()` and `fire()` sprite effects on the
 * CanvasKit backend: `SpriteBatch` → `createFrameRenderer` →
 * `createWebSkiaModule` → a real CanvasKit CPU surface, read back as bytes.
 *
 * They pin what a transparent target cannot show: that the shaders blend with
 * what is already drawn (the colour they return is premultiplied), and which
 * way up the flame is.
 */
import { beforeAll, describe, expect, it } from 'bun:test';
import type { CanvasKit } from 'canvaskit-wasm';
// The renderer's source, not its built `dist`: these tests are about the shader
// text in `render/src/shaders.ts` and must not pass or fail on a stale build.
import { createFrameRenderer } from '../../render/src/frame-renderer.js';
import { SpriteBatch } from '../../render/src/sprite-batch.js';
import type { AnySpriteEffect } from '../../render/src/sprite-effects.js';
import { fire, fog } from '../../render/src/sprite-effects.js';
import { createWebSkiaModule } from '../src/web-skia-module.js';
import { loadCK, type Raster, rasterize, solidImage } from './support/real-kit.js';

let kit: CanvasKit;

beforeAll(async () => {
  kit = await loadCK();
}, 30_000);

type Clear = readonly [number, number, number, number];

const TRANSPARENT: Clear = [0, 0, 0, 0];
const BLACK: Clear = [0, 0, 0, 1];

/** One `w`×`h` sprite carrying `effect`, filling a `w`×`h` frame cleared to `clear`. */
function render(effect: AnySpriteEffect, w: number, h: number, clear: Clear, time = 0): Raster {
  // The frame the sprite carries is an opaque (255, 0, 255), which no effect here produces.
  const atlasImage = solidImage(kit, 8, 8, [1, 0, 1, 1]);
  const frameRenderer = createFrameRenderer(createWebSkiaModule(kit));
  const batch = new SpriteBatch();
  frameRenderer.beginFrame(w, h, time, 1);
  batch.drawRaw(atlasImage, 0, 0, 8, 8, 0, 0, w, h, effect);
  batch.flush(frameRenderer.drawAtlas);
  const pic = frameRenderer.endFrame();
  if (!pic) throw new Error('the frame renderer recorded no picture');
  return rasterize(kit, pic, w, h, clear);
}

/**
 * Over opaque black, source-over leaves `colour × coverage` and nothing of the
 * background, so each pixel must be the straight colour read from a transparent
 * target scaled by its alpha.
 */
function expectSourceOverBlack(overBlack: Raster, onTransparent: Raster): void {
  for (let i = 0; i < overBlack.pixels.length; i += 4) {
    const a = (onTransparent.pixels[i + 3] ?? 0) / 255;
    for (let c = 0; c < 3; c++) {
      const expected = (onTransparent.pixels[i + c] ?? 0) * a;
      expect(Math.abs((overBlack.pixels[i + c] ?? 0) - expected)).toBeLessThanOrEqual(3);
    }
    expect(overBlack.pixels[i + 3]).toBe(255);
  }
}

/** Mean alpha of rows `from` up to `to` (exclusive). */
function meanAlpha(r: Raster, from: number, to: number): number {
  let sum = 0;
  for (let y = from; y < to; y++) for (let x = 0; x < r.width; x++) sum += r.at(x, y)[3];
  return sum / ((to - from) * r.width);
}

describe('fog() pixels over a background (CanvasKit CPU surface)', () => {
  it('lays its colour over black at no more than its density', () => {
    const effect = fog({ r: 0, g: 1, b: 0, a: 1 }, 0.3, 0.3, 4);
    const overBlack = render(effect, 16, 16, BLACK);

    let maxG = 0;
    for (let i = 0; i < overBlack.pixels.length; i += 4) {
      expect(overBlack.pixels[i]).toBe(0);
      expect(overBlack.pixels[i + 2]).toBe(0);
      maxG = Math.max(maxG, overBlack.pixels[i + 1] ?? 0);
    }
    // Coverage is clamp(density × noise) with noise in 0..1, so at most 0.3.
    expect(maxG).toBeLessThanOrEqual(Math.ceil(0.3 * 255) + 1);
    expect(maxG).toBeGreaterThan(8);

    expectSourceOverBlack(overBlack, render(effect, 16, 16, TRANSPARENT));
  });

  it('lightens a grey background toward white by no more than its density', () => {
    const r = render(fog({ r: 1, g: 1, b: 1, a: 1 }, 0.3, 0.3, 4), 16, 16, [0.5, 0.5, 0.5, 1]);
    let lifted = 0;
    for (let i = 0; i < r.pixels.length; i += 4) {
      for (let c = 0; c < 3; c++) {
        const v = r.pixels[i + c] ?? 0;
        expect(v).toBeGreaterThanOrEqual(127);
        // 128 + 0.3 × (255 − 128), with two levels of rounding slack.
        expect(v).toBeLessThanOrEqual(168);
        if (v > 132) lifted++;
      }
    }
    expect(lifted).toBeGreaterThan(0);
  });
});

describe('fire() pixels (CanvasKit CPU surface)', () => {
  const RED = { r: 1, g: 0, b: 0, a: 1 };
  const BLUE = { r: 0, g: 0, b: 1, a: 1 };

  it('leaves the background showing where the flame is thin', () => {
    const effect = fire({ color: RED, tipColor: BLUE, intensity: 0.8 });
    const overBlack = render(effect, 16, 16, BLACK);
    expectSourceOverBlack(overBlack, render(effect, 16, 16, TRANSPARENT));
  });

  it('is densest along the bottom edge, in the base colour, and fades out toward the top', () => {
    const W = 16;
    const H = 48;
    const r = render(fire({ color: RED, tipColor: BLUE, intensity: 0.8 }), W, H, TRANSPARENT);

    const top = meanAlpha(r, 0, 8);
    const middle = meanAlpha(r, 20, 28);
    const bottom = meanAlpha(r, H - 8, H);
    expect(top).toBeLessThan(4);
    expect(middle).toBeGreaterThan(top + 16);
    expect(bottom).toBeGreaterThan(middle + 16);

    // The base colour is at the bottom edge: red there, with next to no blue.
    let seen = 0;
    for (let x = 0; x < W; x++) {
      const px = r.at(x, H - 1);
      if (px[3] < 64) continue;
      seen++;
      expect(px[0]).toBeGreaterThan(240);
      expect(px[2]).toBeLessThan(16);
    }
    expect(seen).toBeGreaterThan(0);
  });

  it('moves its pattern up the sprite as time passes', () => {
    const W = 16;
    const H = 96;
    const effect = fire({ color: RED, tipColor: RED, speed: 1, intensity: 0.8 });
    const before = render(effect, W, H, TRANSPARENT, 0);
    const after = render(effect, W, H, TRANSPARENT, 0.25);

    // The row offset at which the later frame best matches the earlier one:
    // negative when the pattern has moved toward row 0, the top.
    let bestShift = 0;
    let bestError = Number.POSITIVE_INFINITY;
    for (let shift = -16; shift <= 16; shift++) {
      let error = 0;
      for (let y = 24; y < H - 24; y++) {
        for (let x = 0; x < W; x++) {
          const d = after.at(x, y + shift)[3] - before.at(x, y)[3];
          error += d * d;
        }
      }
      if (error < bestError) {
        bestError = error;
        bestShift = shift;
      }
    }
    expect(bestShift).toBeLessThan(-2);
  });
});
