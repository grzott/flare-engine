/**
 * The bench of the real-pixel shader tests: a real CanvasKit, a capture of a red element, one way
 * to draw a shader over that capture on a CPU surface as the web effects do, and readers for the
 * bytes that come back.
 */
import { createRequire } from 'node:module';
import type { CanvasKit, Image as CKImage, RuntimeEffect } from 'canvaskit-wasm';

// Wherever the package manager put `canvaskit-wasm`: hoisted to the repo root, or not.
const WASM_PATH = createRequire(import.meta.url).resolve('canvaskit-wasm/bin/full/canvaskit.wasm');

/** The element's size in layout pixels. */
export const W = 100;
export const H = 40;
/** How far the capture reaches beyond the element, in layout pixels. */
export const PADDING = 8;
export const PIXEL_RATIO = 2;

/** The alpha of the whole element, summed over its pixels. */
export const WHOLE = W * H * 255;

/** A real CanvasKit, read from the installed `canvaskit-wasm`. Takes a few seconds. */
export async function loadCanvasKit(): Promise<CanvasKit> {
  const { default: initCK } = await import('canvaskit-wasm/bin/full/canvaskit.js');
  const wasmBinary = new Uint8Array(await Bun.file(WASM_PATH).arrayBuffer());
  return await initCK({ locateFile: () => WASM_PATH, wasmBinary });
}

const compiled = new WeakMap<CanvasKit, Map<string, RuntimeEffect>>();

/**
 * `sksl` compiled by `kit`: made on first use and kept, so a test that draws does not compile it
 * again. Throws with the compiler's text when it does not compile.
 */
export function effectOf(kit: CanvasKit, sksl: string): RuntimeEffect {
  let ofKit = compiled.get(kit);
  if (ofKit === undefined) {
    ofKit = new Map();
    compiled.set(kit, ofKit);
  }
  let effect = ofKit.get(sksl);
  if (effect === undefined) {
    let error = '';
    const made = kit.RuntimeEffect.Make(sksl, (message) => {
      error = message;
    });
    if (made === null) throw new Error(`the SkSL did not compile: ${error}`);
    effect = made;
    ofKit.set(sksl, effect);
  }
  return effect;
}

/** An opaque red element, captured at 2x with 8 clear layout pixels around it. */
export function redCapture(kit: CanvasKit): CKImage {
  const surface = kit.MakeSurface((W + 2 * PADDING) * PIXEL_RATIO, (H + 2 * PADDING) * PIXEL_RATIO);
  if (surface === null) throw new Error('no CPU surface');
  surface.getCanvas().clear(kit.TRANSPARENT);
  const red = new kit.Paint();
  red.setColor(kit.Color4f(1, 0, 0, 1));
  surface
    .getCanvas()
    .drawRect(
      kit.LTRBRect(
        PADDING * PIXEL_RATIO,
        PADDING * PIXEL_RATIO,
        (PADDING + W) * PIXEL_RATIO,
        (PADDING + H) * PIXEL_RATIO,
      ),
      red,
    );
  const capture = surface.makeImageSnapshot();
  red.delete();
  surface.delete();
  return capture;
}

/** What `drawShader` drew: the element's box and `reach` layout pixels around it. */
export interface Drawn {
  width: number;
  /** RGBA bytes, unpremultiplied. */
  pixels: Uint8Array;
  reach: number;
}

/**
 * Fills the element's box grown by `reach` on every side with `effect`, given `uniforms` and
 * `capture` as its one child, as the web effects do. `measuredFrom` is where the shader's `xy`
 * starts: the corner of the `'rect'` it fills, as the dust shader has it, or the `'element'`'s.
 */
export function drawShader(
  kit: CanvasKit,
  effect: RuntimeEffect,
  capture: CKImage,
  uniforms: Float32Array,
  reach: number,
  measuredFrom: 'rect' | 'element',
): Drawn {
  const width = W + 2 * reach;
  const height = H + 2 * reach;
  const surface = kit.MakeSurface(width, height);
  if (surface === null) throw new Error('no CPU surface');
  // Image pixels to layout pixels from the element's corner. Past the capture there is nothing.
  const child = capture.makeShaderOptions(
    kit.TileMode.Decal,
    kit.TileMode.Decal,
    kit.FilterMode.Linear,
    kit.MipmapMode.None,
    [1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1],
  );
  const shader = effect.makeShaderWithChildren(uniforms, [child]);
  const paint = new kit.Paint();
  paint.setShader(shader);
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  if (measuredFrom === 'rect') {
    canvas.drawRect(kit.LTRBRect(0, 0, width, height), paint);
  } else {
    canvas.translate(reach, reach);
    canvas.drawRect(kit.LTRBRect(-reach, -reach, W + reach, H + reach), paint);
  }
  surface.flush();
  const pixels = canvas.readPixels(0, 0, {
    width,
    height,
    colorType: kit.ColorType.RGBA_8888,
    alphaType: kit.AlphaType.Unpremul,
    colorSpace: kit.ColorSpace.SRGB,
  });
  if (!(pixels instanceof Uint8Array)) throw new Error('the pixels could not be read');
  shader.delete();
  child.delete();
  paint.delete();
  surface.delete();
  return { width, pixels, reach };
}

/** The r, g, b, a at (`x`, `y`), layout pixels from the element's corner. */
export const rgbaAt = (d: Drawn, x: number, y: number): number[] => {
  const o = ((y + d.reach) * d.width + x + d.reach) * 4;
  return [...d.pixels.subarray(o, o + 4)];
};

/** The alpha at (`x`, `y`), layout pixels from the element's corner. */
export const alphaAt = (d: Drawn, x: number, y: number): number =>
  d.pixels[((y + d.reach) * d.width + x + d.reach) * 4 + 3]!;

/** The alpha summed over the columns `from` up to `to` of the element's own box. */
export const alphaOver = (d: Drawn, from: number, to: number): number => {
  let sum = 0;
  for (let y = 0; y < H; y++) for (let x = from; x < to; x++) sum += alphaAt(d, x, y);
  return sum;
};

/** The alpha summed over everything outside the element's own box. */
export const alphaOutside = (d: Drawn): number => {
  let sum = 0;
  for (let y = -d.reach; y < H + d.reach; y++) {
    for (let x = -d.reach; x < W + d.reach; x++) {
      if (x < 0 || x >= W || y < 0 || y >= H) sum += alphaAt(d, x, y);
    }
  }
  return sum;
};
