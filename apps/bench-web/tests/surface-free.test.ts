import { describe, expect, it } from 'bun:test';
import { dirname, resolve } from 'node:path';
import CanvasKitInit from 'canvaskit-wasm';
import { createCpuRasterTarget, makeSolidImage } from '../src/runner.js';

/**
 * `CanvasKit.MakeSurface` mallocs the pixel buffer of the surface it returns, and in
 * canvaskit-wasm 0.42 only `Surface.dispose()` frees it: `delete()` drops the surface and leaves
 * the buffer. The WASM heap only grows, so a buffer that is not freed shows as growth once enough
 * surfaces have been made, and a freed one is reused by the next.
 */
const glue = Bun.resolveSync('canvaskit-wasm/bin/canvaskit.js', import.meta.dir);
const kit = await CanvasKitInit({ locateFile: (file) => resolve(dirname(glue), file) });

/** The size of the WASM heap. `HEAPU8` is on the module at run time and not in its typings. */
const heapBytes = (): number => (kit as unknown as { HEAPU8: Uint8Array }).HEAPU8.length;

function heapGrowthOver(rounds: number, body: (round: number) => void): number {
  // One round first, so the heap has already grown to hold what a single round needs.
  body(0);
  const before = heapBytes();
  for (let i = 1; i <= rounds; i++) body(i);
  return heapBytes() - before;
}

describe('CPU-raster surfaces give their pixel buffer back', () => {
  it('a disposed render target leaves nothing on the WASM heap', () => {
    // Kept, 200 buffers of 800 x 600 x 4 bytes are 384 MB.
    expect(heapGrowthOver(200, () => createCpuRasterTarget(kit).dispose())).toBe(0);
  });

  it('a generated atlas image owns its pixels, and its surface leaves nothing behind', () => {
    const size = 1024;
    const growth = heapGrowthOver(100, (round) => {
      const image = makeSolidImage(kit, size, size, round);
      const pixels = image.readPixels(0, 0, {
        width: 1,
        height: 1,
        colorType: kit.ColorType.RGBA_8888,
        alphaType: kit.AlphaType.Unpremul,
        colorSpace: kit.ColorSpace.SRGB,
      });
      // Read after the surface is gone: the first hue is (0.8, 0.2, 0.2), so red is 204.
      if (round % 8 === 0) expect(Array.from(pixels ?? [])).toEqual([204, 51, 51, 255]);
      image.delete();
    });
    expect(growth).toBe(0);
  });
});
