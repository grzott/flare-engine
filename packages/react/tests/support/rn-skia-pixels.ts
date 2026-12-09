/**
 * Shared bootstrap and pixel helpers for the tests that drive RN Skia's own
 * JavaScript backend — `JsiSkApi` over a real CanvasKit CPU surface — and read
 * the rasterized bytes back.
 */
import { expect } from 'bun:test';
import { createRequire } from 'node:module';
import { ColorType } from '@shopify/react-native-skia/lib/commonjs/skia/types/Image/ColorType';
import { AlphaType } from '@shopify/react-native-skia/lib/commonjs/skia/types/Image/ImageFactory';
import type { Skia as SkiaApi } from '@shopify/react-native-skia/lib/commonjs/skia/types/Skia';
import { JsiSkApi } from '@shopify/react-native-skia/lib/commonjs/skia/web/JsiSkia';

/** The CanvasKit build RN Skia's web backend is written against: its own dependency. */
type SkiaCanvasKit = Parameters<typeof JsiSkApi>[0];

// Resolved from RN Skia's location, so this loads the CanvasKit that package
// depends on rather than the newer one `@flare-engine/render-web` is tested with.
const requireFromSkia = createRequire(
  import.meta.resolve('@shopify/react-native-skia/package.json'),
);

/** RN Skia's web API over a freshly initialised CanvasKit. Slow: call it from a `beforeAll`. */
export async function loadRnSkiaCanvasKit(): Promise<SkiaApi> {
  const initCK = requireFromSkia('canvaskit-wasm/bin/full/canvaskit.js') as (opts: {
    locateFile: (file: string) => string;
    wasmBinary: Uint8Array;
  }) => Promise<SkiaCanvasKit>;
  const wasmPath = requireFromSkia.resolve('canvaskit-wasm/bin/full/canvaskit.wasm');
  const wasmBinary = new Uint8Array(await Bun.file(wasmPath).arrayBuffer());
  return JsiSkApi(await initCK({ locateFile: () => wasmPath, wasmBinary }));
}

/**
 * Draws `picture` onto a `width` × `height` CPU surface cleared to `background`
 * and returns its unpremultiplied RGBA bytes. Fails the calling test and
 * returns `null` when the surface or the read-back is unavailable.
 */
export function rasterise(
  Skia: SkiaApi,
  picture: unknown,
  width: number,
  height: number,
  background = 'transparent',
): Uint8Array | null {
  const surface = Skia.Surface.Make(width, height);
  expect(surface).not.toBeNull();
  if (!surface) return null;
  const canvas = surface.getCanvas();
  canvas.clear(Skia.Color(background));
  canvas.drawPicture(picture as Parameters<typeof canvas.drawPicture>[0]);
  surface.flush();

  const pixels = surface.makeImageSnapshot().readPixels(0, 0, {
    width,
    height,
    colorType: ColorType.RGBA_8888,
    alphaType: AlphaType.Unpremul,
  });
  expect(pixels).toBeInstanceOf(Uint8Array);
  if (!(pixels instanceof Uint8Array)) return null;
  return pixels;
}

/** Asserts each of the four channels of `actual` is within `tolerance` of `expected`. */
export function expectNear(actual: number[], expected: number[], tolerance: number): void {
  for (let ch = 0; ch < 4; ch++) {
    expect(Math.abs(actual[ch]! - expected[ch]!)).toBeLessThanOrEqual(tolerance);
  }
}
