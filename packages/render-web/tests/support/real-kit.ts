/**
 * A real CanvasKit instance and the CPU-raster plumbing the pixel tests share.
 * `MakeSurface` is a software surface, so none of this needs WebGL or a browser.
 */
import { createRequire } from 'node:module';
import type { PictureLike, SpriteDrawCommand } from '@flare-engine/render';
import type { CanvasKit, Canvas as CKCanvas, Image as CKImage } from 'canvaskit-wasm';

// Wherever the package manager put `canvaskit-wasm`: hoisted to the repo root, or not.
const WASM_PATH = createRequire(import.meta.url).resolve('canvaskit-wasm/bin/full/canvaskit.wasm');

/**
 * Loads the full CanvasKit build from the installed `canvaskit-wasm` package.
 * `loadCanvasKit` from `src/loader.ts` is not involved; loader.test.ts covers it.
 */
export async function loadCK(): Promise<CanvasKit> {
  const { default: initCK } = await import('canvaskit-wasm/bin/full/canvaskit.js');
  const wasmBinary = new Uint8Array(await Bun.file(WASM_PATH).arrayBuffer());
  return initCK({ locateFile: () => WASM_PATH, wasmBinary });
}

/** The image type a sprite command carries; a CanvasKit `Image` at runtime. */
export type SpriteImage = SpriteDrawCommand['image'];

export type Rgba = [number, number, number, number];

/** Unpremultiplied RGBA_8888 bytes of a rasterized frame. */
export interface Raster {
  readonly pixels: Uint8Array;
  readonly width: number;
  readonly height: number;
  /** RGBA of the pixel at (`col`, `row`). */
  at(col: number, row: number): Rgba;
}

/** Paints a `width`×`height` CPU surface with `paint` and returns its snapshot. */
export function makeImage(
  kit: CanvasKit,
  width: number,
  height: number,
  paint: (canvas: CKCanvas) => void,
): SpriteImage {
  const surface = kit.MakeSurface(width, height);
  if (!surface) throw new Error(`CanvasKit could not make a ${width}x${height} CPU surface`);
  paint(surface.getCanvas());
  surface.flush();
  const image = surface.makeImageSnapshot();
  surface.delete();
  return image as unknown as SpriteImage;
}

/** A `width`×`height` image of one colour, given as 0..1 RGBA floats. */
export function solidImage(
  kit: CanvasKit,
  width: number,
  height: number,
  rgba: readonly [number, number, number, number],
): SpriteImage {
  return makeImage(kit, width, height, (canvas) => canvas.clear(kit.Color4f(...rgba)));
}

type SpriteRect = Pick<SpriteDrawCommand, 'srcW' | 'srcH' | 'dstW' | 'dstH'>;

/**
 * A sprite command for `image`: the source rect starts at the image origin and
 * the sprite is drawn at (0,0), unrotated, opaque, anchored top-left, with no
 * effect, on the atlas path with normal blending, unless `fields` says otherwise.
 */
export function spriteCmd(
  image: SpriteImage,
  fields: SpriteRect & Partial<Omit<SpriteDrawCommand, 'image'>>,
): SpriteDrawCommand {
  return {
    image,
    srcX: 0,
    srcY: 0,
    dstX: 0,
    dstY: 0,
    rotation: 0,
    alpha: 1,
    anchorX: 0,
    anchorY: 0,
    effect: undefined,
    stretch: false,
    blend: 'normal',
    flipX: false,
    flipY: false,
    ...fields,
  };
}

/** Reads every pixel of `image` as unpremultiplied RGBA_8888. */
export function readRaster(kit: CanvasKit, image: CKImage): Raster {
  const width = image.width();
  const height = image.height();
  const pixels = image.readPixels(0, 0, {
    width,
    height,
    colorType: kit.ColorType.RGBA_8888,
    alphaType: kit.AlphaType.Unpremul,
    colorSpace: kit.ColorSpace.SRGB,
  });
  if (!(pixels instanceof Uint8Array)) throw new Error('CanvasKit readPixels returned no bytes');
  return {
    pixels,
    width,
    height,
    at(col, row) {
      const i = (row * width + col) * 4;
      return [pixels[i] ?? 0, pixels[i + 1] ?? 0, pixels[i + 2] ?? 0, pixels[i + 3] ?? 0];
    },
  };
}

/**
 * Plays a recorded frame picture onto a `width`×`height` CPU surface cleared to
 * `clear` (0..1 RGBA floats) and reads it back. The picture is freed.
 */
export function rasterize(
  kit: CanvasKit,
  pic: PictureLike,
  width: number,
  height: number,
  clear: readonly [number, number, number, number],
): Raster {
  const surface = kit.MakeSurface(width, height);
  if (!surface) throw new Error(`CanvasKit could not make a ${width}x${height} CPU surface`);
  const canvas = surface.getCanvas();
  canvas.clear(kit.Color4f(...clear));
  canvas.drawPicture(pic as Parameters<typeof canvas.drawPicture>[0]);
  surface.flush();
  const snapshot = surface.makeImageSnapshot();
  const raster = readRaster(kit, snapshot);
  snapshot.delete();
  surface.delete();
  (pic as { delete?: () => void }).delete?.();
  return raster;
}
