/**
 * Real-pixel test for a `custom()` shader sprite effect on the CanvasKit
 * backend: `SpriteBatch` → `createFrameRenderer` → `createWebSkiaModule` → a
 * real CanvasKit CPU surface, and the rasterized bytes are read back.
 *
 * It pins that the shader's output reaches the pixels, in sprite-local
 * coordinates. `packages/react/tests/sprite-shader-effect-pixels.test.ts`
 * covers the transform, alpha and blend cases, and the built-in effects.
 */
import { beforeAll, describe, expect, it } from 'bun:test';
import { createFrameRenderer, custom, Renderer, SpriteBatch } from '@flare-engine/render';
import type { CanvasKit } from 'canvaskit-wasm';
import { createWebSkiaModule } from '../src/web-skia-module.js';
import { loadCK, rasterize, solidImage } from './support/real-kit.js';

let kit: CanvasKit;

beforeAll(async () => {
  kit = await loadCK();
}, 30_000);

const W = 32;
const H = 16;
const SIZE = 8;

/** Red rises left to right and green top to bottom, in steps of 1/8 per sprite-local px. */
const GRADIENT_SKSL = `
uniform float2 size;
half4 main(float2 xy) {
  return half4(xy.x / size.x, xy.y / size.y, 0.0, 1.0);
}
`;

describe('custom() shader sprite effect pixels (CanvasKit CPU surface)', () => {
  it("draws the shader's output over the destination rect, in sprite-local coordinates", () => {
    // The atlas frame the sprite carries is an opaque (255, 0, 255), which the shader never produces.
    const atlasImage = solidImage(kit, SIZE, SIZE, [1, 0, 1, 1]);

    const skia = createWebSkiaModule(kit);
    const shader = skia.RuntimeEffect?.Make(GRADIENT_SKSL) ?? null;
    expect(shader).not.toBeNull();
    if (shader === null) return;

    const frameRenderer = createFrameRenderer(skia);
    const stats = new Renderer();
    const batch = new SpriteBatch();

    // Away from the canvas origin, so canvas-space coordinates would give other colours.
    const ox = 12;
    const oy = 4;
    frameRenderer.beginFrame(W, H, 0, 1);
    batch.drawRaw(
      atlasImage,
      0,
      0,
      SIZE,
      SIZE,
      ox,
      oy,
      SIZE,
      SIZE,
      custom(shader, { size: [SIZE, SIZE] }),
    );
    batch.flush(frameRenderer.drawAtlas, stats);
    const pic = frameRenderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return;

    const { pixels } = rasterize(kit, pic, W, H, [0, 0, 0, 0]);

    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4;
        const lx = x - ox;
        const ly = y - oy;
        if (lx < 0 || lx >= SIZE || ly < 0 || ly >= SIZE) {
          expect(pixels[i + 3]).toBe(0);
          continue;
        }
        expect(Math.abs(pixels[i]! - ((lx + 0.5) / SIZE) * 255)).toBeLessThanOrEqual(2);
        expect(Math.abs(pixels[i + 1]! - ((ly + 0.5) / SIZE) * 255)).toBeLessThanOrEqual(2);
        expect(pixels[i + 2]).toBe(0);
        expect(pixels[i + 3]).toBe(255);
      }
    }
  });
});
