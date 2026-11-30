/**
 * Real-pixel test for the dust shader: `DUST_SKSL` is compiled by a real CanvasKit, drawn on a
 * CPU surface the way the web effect draws it, and the rasterized bytes are read back.
 *
 * The mock-kit tests in `dust.test.ts` pin what the effect calls. This pins that the SkSL
 * compiles, that `packDustUniformsInto` matches the layout the compiler gives the uniforms, and
 * what the shader then draws.
 *
 * `EMERGE_SKSL` is pinned the same way, below the dust cases.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { resolve } from 'node:path';
import type { CanvasKit, Image as CKImage, RuntimeEffect } from 'canvaskit-wasm';
import { type DustPreset, dust, type EmergePreset, emerge } from '../../src/core/presets';
import {
  DUST_SKSL,
  DUST_UNIFORM_FLOATS,
  DUST_UNIFORMS,
  EMERGE_SKSL,
  EMERGE_UNIFORM_FLOATS,
  EMERGE_UNIFORMS,
  packDustUniformsInto,
  packEmergeUniformsInto,
} from '../../src/core/sksl';
import { emergeReach } from '../../src/fx/emerge';

const WASM_PATH = resolve(
  import.meta.dir,
  '../../../../node_modules/canvaskit-wasm/bin/full/canvaskit.wasm',
);

const W = 100;
const H = 40;
const PADDING = 8;
const PIXEL_RATIO = 2;

let kit: CanvasKit;
let effect: RuntimeEffect;
let compileError = '';
let emergeEffect: RuntimeEffect;
let emergeError = '';
/** An opaque red element, captured at 2x with 8 clear layout pixels around it. */
let capture: CKImage;

beforeAll(async () => {
  const { default: initCK } = await import('canvaskit-wasm/bin/full/canvaskit.js');
  const wasmBinary = new Uint8Array(await Bun.file(WASM_PATH).arrayBuffer());
  kit = await initCK({ locateFile: () => WASM_PATH, wasmBinary });

  const made = kit.RuntimeEffect.Make(DUST_SKSL, (message) => {
    compileError = message;
  });
  if (made === null) throw new Error(`DUST_SKSL did not compile: ${compileError}`);
  effect = made;

  const madeEmerge = kit.RuntimeEffect.Make(EMERGE_SKSL, (message) => {
    emergeError = message;
  });
  if (madeEmerge === null) throw new Error(`EMERGE_SKSL did not compile: ${emergeError}`);
  emergeEffect = madeEmerge;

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
  capture = surface.makeImageSnapshot();
}, 30_000);

interface Drawn {
  width: number;
  /** RGBA bytes, unpremultiplied, of the rect grown by `spread`. */
  pixels: Uint8Array;
  spread: number;
}

/** Draws the enlarged rect of `preset` at `progress`, as the web effect does. */
function draw(preset: DustPreset, progress: number): Drawn {
  const { spread } = preset;
  const width = W + 2 * spread;
  const height = H + 2 * spread;
  const surface = kit.MakeSurface(width, height);
  if (surface === null) throw new Error('no CPU surface');
  const child = capture.makeShaderOptions(
    kit.TileMode.Decal,
    kit.TileMode.Decal,
    kit.FilterMode.Linear,
    kit.MipmapMode.None,
    [1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1],
  );
  const uniforms = packDustUniformsInto(
    preset,
    progress,
    W,
    H,
    new Float32Array(DUST_UNIFORM_FLOATS),
  );
  const shader = effect.makeShaderWithChildren(uniforms, [child]);
  const paint = new kit.Paint();
  paint.setShader(shader);
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  canvas.drawRect(kit.LTRBRect(0, 0, width, height), paint);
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
  return { width, pixels, spread };
}

/** The alpha at (`x`, `y`), layout pixels from the element's corner. */
const alphaAt = (d: Drawn, x: number, y: number): number =>
  d.pixels[((y + d.spread) * d.width + x + d.spread) * 4 + 3]!;

/** The alpha summed over the columns `from` up to `to` of the element's own box. */
const alphaOver = (d: Drawn, from: number, to: number): number => {
  let sum = 0;
  for (let y = 0; y < H; y++) for (let x = from; x < to; x++) sum += alphaAt(d, x, y);
  return sum;
};

/** The alpha summed over everything outside the element's own box. */
const alphaOutside = (d: Drawn): number => {
  let sum = 0;
  for (let y = -d.spread; y < H + d.spread; y++) {
    for (let x = -d.spread; x < W + d.spread; x++) {
      if (x < 0 || x >= W || y < 0 || y >= H) sum += alphaAt(d, x, y);
    }
  }
  return sum;
};

const WHOLE = W * H * 255;

describe('DUST_SKSL under a real CanvasKit', () => {
  test('compiles without an error', () => {
    expect(effect).not.toBeNull();
    expect(compileError).toBe('');
  });

  test('declares its uniforms in the DUST_UNIFORMS order, DUST_UNIFORM_FLOATS floats in all', () => {
    const names: string[] = [];
    for (let i = 0; i < effect.getUniformCount(); i++) names.push(effect.getUniformName(i));
    expect(names).toEqual([...DUST_UNIFORMS]);
    expect(effect.getUniformFloatCount()).toBe(DUST_UNIFORM_FLOATS);
  });

  test('at progress 0 the element is whole, and nothing is drawn around it', () => {
    const drawn = draw(dust(), 0);
    expect(alphaOver(drawn, 0, W)).toBe(WHOLE);
    expect(alphaOutside(drawn)).toBe(0);
    // The capture's own colour, with no rim on it.
    const o = ((20 + drawn.spread) * drawn.width + 50 + drawn.spread) * 4;
    expect([...drawn.pixels.subarray(o, o + 4)]).toEqual([255, 0, 0, 255]);
  });

  test('at progress 1 nothing is left', () => {
    const drawn = draw(dust(), 1);
    expect(alphaOver(drawn, 0, W)).toBe(0);
    expect(alphaOutside(drawn)).toBe(0);
  });

  test('a diagonal sweep starts whole and leaves nothing either', () => {
    for (const sweepAngle of [45, 135, 225, 315]) {
      const preset = dust({ sweepAngle });
      const whole = draw(preset, 0);
      expect(alphaOver(whole, 0, W)).toBe(WHOLE);
      expect(alphaOutside(whole)).toBe(0);
      const gone = draw(preset, 1);
      expect(alphaOver(gone, 0, W)).toBe(0);
      expect(alphaOutside(gone)).toBe(0);
    }
  });

  test('less of the element is left as progress grows', () => {
    const preset = dust();
    let last = WHOLE + 1;
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const left = alphaOver(draw(preset, progress), 0, W);
      expect(left).toBeLessThan(last);
      last = left;
    }
  });

  test('the front travels along sweepAngle: at 90 the left goes first, at 270 the right', () => {
    const toRight = draw(dust({ sweepAngle: 90, noiseAmount: 0 }), 0.5);
    expect(alphaOver(toRight, 0, 30)).toBe(0);
    expect(alphaOver(toRight, 70, W)).toBe(30 * H * 255);

    const toLeft = draw(dust({ sweepAngle: 270, noiseAmount: 0 }), 0.5);
    expect(alphaOver(toLeft, 0, 30)).toBe(30 * H * 255);
    expect(alphaOver(toLeft, 70, W)).toBe(0);
  });

  test('the rim is edgeColor, at the front', () => {
    const drawn = draw(
      dust({ noiseAmount: 0, softness: 0.2, edgeWidth: 0.2, edgeColor: '#00ff00' }),
      0.5,
    );
    let rim = 0;
    for (let x = 0; x < W; x++) {
      const o = ((20 + drawn.spread) * drawn.width + x + drawn.spread) * 4;
      if (drawn.pixels[o + 3]! > 0 && drawn.pixels[o + 1]! > 128) rim++;
    }
    expect(rim).toBeGreaterThan(0);
    expect(rim).toBeLessThan(W / 2);
  });

  test('a softness and an edgeWidth of 0 still draw a clean cut', () => {
    const preset = dust({ softness: 0, edgeWidth: 0, noiseAmount: 0 });
    expect(alphaOver(draw(preset, 0), 0, W)).toBe(WHOLE);
    expect(alphaOver(draw(preset, 1), 0, W)).toBe(0);
    const half = draw(preset, 0.5);
    expect(alphaOver(half, 0, 45)).toBe(0);
    expect(alphaOver(half, 55, W)).toBe(45 * H * 255);
  });

  test('the largest seed still gives noise, not a flat field', () => {
    const drawn = draw(dust({ seed: 0xffffffff, noiseAmount: 1, softness: 0 }), 0.5);
    const left = alphaOver(drawn, 0, W);
    // With a noise that kept its precision about half the element is past the front.
    expect(left).toBeGreaterThan(WHOLE * 0.25);
    expect(left).toBeLessThan(WHOLE * 0.75);
  });
});

/** What `drawEmerge` drew: the element's box and `reach` pixels around it. */
interface Emerged {
  width: number;
  /** RGBA bytes, unpremultiplied. */
  pixels: Uint8Array;
  reach: number;
}

const EMERGE_IMAGE = {
  width: (W + 2 * PADDING) * PIXEL_RATIO,
  height: (H + 2 * PADDING) * PIXEL_RATIO,
  pixelRatio: PIXEL_RATIO,
  padding: PADDING,
  handle: null,
};

/**
 * Draws the rect of `preset` at `progress`, as the web effect does: `emergeReach` beyond the
 * element on every side, or `reach` when given.
 */
function drawEmerge(preset: EmergePreset, progress: number, reach?: number): Emerged {
  const around = reach ?? emergeReach(preset, EMERGE_IMAGE);
  const width = W + 2 * around;
  const height = H + 2 * around;
  const surface = kit.MakeSurface(width, height);
  if (surface === null) throw new Error('no CPU surface');
  const child = capture.makeShaderOptions(
    kit.TileMode.Decal,
    kit.TileMode.Decal,
    kit.FilterMode.Linear,
    kit.MipmapMode.None,
    [1 / PIXEL_RATIO, 0, -PADDING, 0, 1 / PIXEL_RATIO, -PADDING, 0, 0, 1],
  );
  const uniforms = packEmergeUniformsInto(
    preset,
    progress,
    W,
    H,
    new Float32Array(EMERGE_UNIFORM_FLOATS),
  );
  const shader = emergeEffect.makeShaderWithChildren(uniforms, [child]);
  const paint = new kit.Paint();
  paint.setShader(shader);
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  // The shader measures from the element's corner.
  canvas.translate(around, around);
  canvas.drawRect(kit.LTRBRect(-around, -around, W + around, H + around), paint);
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
  return { width, pixels, reach: around };
}

/** The r, g, b, a at (`x`, `y`), layout pixels from the element's corner. */
const rgbaAt = (d: Emerged, x: number, y: number): number[] => {
  const o = ((y + d.reach) * d.width + x + d.reach) * 4;
  return [...d.pixels.subarray(o, o + 4)];
};

/** The alpha summed over the columns `from` up to `to` of the element's own box. */
const emergedOver = (d: Emerged, from: number, to: number): number => {
  let sum = 0;
  for (let y = 0; y < H; y++) {
    for (let x = from; x < to; x++)
      sum += d.pixels[((y + d.reach) * d.width + x + d.reach) * 4 + 3]!;
  }
  return sum;
};

/** The alpha summed over everything outside the element's own box. */
const emergedOutside = (d: Emerged): number => {
  let sum = 0;
  for (let y = -d.reach; y < H + d.reach; y++) {
    for (let x = -d.reach; x < W + d.reach; x++) {
      if (x < 0 || x >= W || y < 0 || y >= H) {
        sum += d.pixels[((y + d.reach) * d.width + x + d.reach) * 4 + 3]!;
      }
    }
  }
  return sum;
};

/** A sweep to the right behind a thin front, and nothing else: no way to come, shadow or sheen. */
const PLAIN = {
  variant: 'shader',
  angle: 90,
  softness: 0.02,
  distance: 0,
  shadow: { color: '#000', opacity: 0, lag: 0, blur: 0, length: 0 },
} as const;

describe('EMERGE_SKSL under a real CanvasKit', () => {
  const everything = emerge({
    variant: 'shader',
    shadow: { length: 20 },
    sheen: { width: 0.3, intensity: 1, color: '#00ff00', delay: 0 },
  });

  test('compiles without an error', () => {
    expect(emergeEffect).not.toBeNull();
    expect(emergeError).toBe('');
  });

  test('declares its uniforms in the EMERGE_UNIFORMS order, EMERGE_UNIFORM_FLOATS floats in all', () => {
    const names: string[] = [];
    for (let i = 0; i < emergeEffect.getUniformCount(); i++) {
      names.push(emergeEffect.getUniformName(i));
    }
    expect(names).toEqual([...EMERGE_UNIFORMS]);
    expect(emergeEffect.getUniformFloatCount()).toBe(EMERGE_UNIFORM_FLOATS);
  });

  test('at progress 0 nothing is drawn', () => {
    for (const preset of [emerge({ variant: 'shader' }), everything]) {
      const drawn = drawEmerge(preset, 0);
      expect(emergedOver(drawn, 0, W)).toBe(0);
      expect(emergedOutside(drawn)).toBe(0);
    }
  });

  test('at progress 1 the capture is drawn as it is: no shadow, no sheen, nothing around it', () => {
    for (const preset of [emerge({ variant: 'shader' }), everything]) {
      const drawn = drawEmerge(preset, 1);
      expect(emergedOver(drawn, 0, W)).toBe(WHOLE);
      expect(emergedOutside(drawn)).toBe(0);
      for (const x of [0, 25, 50, 75, 99]) expect(rgbaAt(drawn, x, 20)).toEqual([255, 0, 0, 255]);
    }
  });

  test('a diagonal emerge starts unseen and ends whole too', () => {
    for (const angle of [45, 135, 225, 315]) {
      const preset = emerge({ variant: 'shader', angle });
      const unseen = drawEmerge(preset, 0);
      expect(emergedOver(unseen, 0, W)).toBe(0);
      expect(emergedOutside(unseen)).toBe(0);
      const whole = drawEmerge(preset, 1);
      expect(emergedOver(whole, 0, W)).toBe(WHOLE);
      expect(emergedOutside(whole)).toBe(0);
    }
  });

  test('more of the element is drawn as progress grows', () => {
    const preset = emerge({ variant: 'shader' });
    let last = -1;
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const seen = emergedOver(drawEmerge(preset, progress), 0, W);
      expect(seen).toBeGreaterThan(last);
      last = seen;
    }
  });

  test('the front travels along angle: at 90 the left is drawn first, at 270 the right', () => {
    const toRight = drawEmerge(emerge(PLAIN), 0.5);
    expect(emergedOver(toRight, 0, 40)).toBe(40 * H * 255);
    expect(emergedOver(toRight, 60, W)).toBe(0);

    const toLeft = drawEmerge(emerge({ ...PLAIN, angle: 270 }), 0.5);
    expect(emergedOver(toLeft, 0, 40)).toBe(0);
    expect(emergedOver(toLeft, 60, W)).toBe(40 * H * 255);
  });

  test("the place along the sweep is measured over the element's extent that way", () => {
    // Up: the front enters at the bottom edge, and is half way up the 40 pixels at progress 0.5.
    const up = drawEmerge(emerge({ ...PLAIN, angle: 0 }), 0.5);
    expect(rgbaAt(up, 50, 30)[3]).toBe(255);
    expect(rgbaAt(up, 50, 22)[3]).toBe(255);
    expect(rgbaAt(up, 50, 17)[3]).toBe(0);
    expect(rgbaAt(up, 50, 10)[3]).toBe(0);
  });

  test('a softness of 0 still draws a clean cut', () => {
    const preset = emerge({ ...PLAIN, softness: 0 });
    expect(emergedOver(drawEmerge(preset, 0), 0, W)).toBe(0);
    expect(emergedOver(drawEmerge(preset, 1), 0, W)).toBe(WHOLE);
    const half = drawEmerge(preset, 0.5);
    expect(emergedOver(half, 0, 45)).toBe(45 * H * 255);
    expect(emergedOver(half, 55, W)).toBe(0);
  });

  test('softness widens the front', () => {
    const partial = (softness: number): number => {
      const drawn = drawEmerge(emerge({ ...PLAIN, softness }), 0.5);
      let count = 0;
      for (let x = 0; x < W; x++) {
        const alpha = rgbaAt(drawn, x, 20)[3]!;
        if (alpha > 0 && alpha < 255) count++;
      }
      return count;
    };
    expect(partial(0.4)).toBeGreaterThan(partial(0.1));
    expect(partial(0.1)).toBeGreaterThan(partial(0));
  });

  test('falloff shapes the front: linear, smoothstep and exp differ a quarter of the way in', () => {
    // At progress 0.5 a front 0.4 wide runs from s 0.7 back to 0.3: x 60 is a quarter in.
    const alphaOf = (falloff: EmergePreset['falloff']): number =>
      rgbaAt(drawEmerge(emerge({ ...PLAIN, softness: 0.4, falloff }), 0.5), 60, 20)[3]!;
    const linear = alphaOf('linear');
    expect(linear / 255).toBeCloseTo(0.25, 1);
    expect(alphaOf('smoothstep')).toBeLessThan(linear);
    expect(alphaOf('exp')).toBeGreaterThan(linear);
  });

  test('what the front has passed is in shadow until the lagging front lights it', () => {
    const shadow = { ...PLAIN.shadow, opacity: 0.6 };
    // The second front has not set off: all that is drawn is 0.6 of the way to black.
    const dark = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, lag: 0.9 } }), 0.5);
    const [r, g, b, a] = rgbaAt(dark, 10, 20);
    expect(a).toBe(255);
    expect(r! / 255).toBeCloseTo(0.4, 1);
    expect([g, b]).toEqual([0, 0]);

    // Without a lag the two fronts are one.
    const lit = drawEmerge(emerge({ ...PLAIN, shadow }), 0.5);
    expect(rgbaAt(lit, 10, 20)).toEqual([255, 0, 0, 255]);

    // Half a lag: the second front is at s 0.2 when the first is at 0.6.
    const between = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, lag: 0.5 } }), 0.6);
    expect(rgbaAt(between, 10, 20)).toEqual([255, 0, 0, 255]);
    expect(rgbaAt(between, 40, 20)[0]! / 255).toBeCloseTo(0.4, 1);
    expect(rgbaAt(between, 40, 20)[3]).toBe(255);
    expect(rgbaAt(between, 80, 20)[3]).toBe(0);
  });

  test('the shadow is shadow.color, as deep as shadow.opacity', () => {
    const at = (color: string, opacity: number): number[] =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { ...PLAIN.shadow, color, opacity, lag: 0.9 } }),
          0.5,
        ),
        10,
        20,
      );
    expect(at('#0000ff', 1)).toEqual([0, 0, 255, 255]);
    const half = at('#0000ff', 0.5);
    expect(half[0]! / 255).toBeCloseTo(0.5, 1);
    expect(half[2]! / 255).toBeCloseTo(0.5, 1);
    expect(at('#0000ff', 0)).toEqual([255, 0, 0, 255]);
    // The colour's own alpha counts too.
    expect(at('#0000ff80', 1)[2]! / 255).toBeCloseTo(0.5, 1);
  });

  test('the element comes distance pixels along angle to its place', () => {
    // Half way there, 10 of the 20 pixels are left: the element's left edge is at x -10.
    const away = drawEmerge(emerge({ ...PLAIN, distance: 20 }), 0.5);
    expect(rgbaAt(away, -5, 20)[3]).toBe(255);
    expect(rgbaAt(away, -15, 20)[3]).toBe(0);
    expect(rgbaAt(drawEmerge(emerge(PLAIN), 0.5, 30), -5, 20)[3]).toBe(0);
    // The front moves with it: 10 pixels short of where it is at rest.
    expect(rgbaAt(away, 35, 20)[3]).toBe(255);
    expect(rgbaAt(away, 45, 20)[3]).toBe(0);
  });

  test('the long shadow trails the element against angle, and is gone at rest', () => {
    const shadow = { color: '#000', opacity: 0.5, lag: 0.9, blur: 0, length: 20 };
    const preset = emerge({ ...PLAIN, shadow });
    const drawn = drawEmerge(preset, 0.5);
    // Just behind the element the nearest tap counts in full.
    const [r, g, b, a] = rgbaAt(drawn, -2, 20);
    expect([r, g, b]).toEqual([0, 0, 0]);
    expect(a! / 255).toBeCloseTo(0.5, 1);
    // It thins out along its length, and ends there.
    const far = rgbaAt(drawn, -15, 20)[3]!;
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(a!);
    expect(rgbaAt(drawn, -22, 20)[3]).toBe(0);
    // Nothing is cast beside the element.
    expect(rgbaAt(drawn, 20, -3)[3]).toBe(0);
    expect(rgbaAt(drawn, 20, H + 2)[3]).toBe(0);

    const none = drawEmerge(emerge({ ...PLAIN, shadow: { ...shadow, length: 0 } }), 0.5, 30);
    expect(rgbaAt(none, -2, 20)[3]).toBe(0);
    expect(emergedOutside(drawEmerge(preset, 1))).toBe(0);
  });

  test('the long shadow leaves as the lagging front crosses', () => {
    const cast = (lag: number, progress: number): number =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { color: '#000', opacity: 1, lag, blur: 0, length: 20 } }),
          progress,
        ),
        -2,
        20,
      )[3]!;
    expect(cast(0, 0.25) / 255).toBeCloseTo(0.75, 1);
    expect(cast(0, 0.75) / 255).toBeCloseTo(0.25, 1);
    expect(cast(0.5, 0.5) / 255).toBeCloseTo(1, 1);
    expect(cast(0.5, 0.75) / 255).toBeCloseTo(0.5, 1);
  });

  test('shadow.blur spreads the long shadow sideways', () => {
    const above = (blur: number): number =>
      rgbaAt(
        drawEmerge(
          emerge({ ...PLAIN, shadow: { color: '#000', opacity: 1, lag: 0.9, blur, length: 20 } }),
          0.5,
        ),
        -12,
        -3,
      )[3]!;
    expect(above(0)).toBe(0);
    expect(above(16)).toBeGreaterThan(0);
  });

  test('a length past the tap cap still draws: 24 taps spread over all of it', () => {
    const preset = emerge({
      ...PLAIN,
      shadow: { color: '#000', opacity: 1, lag: 0.9, blur: 0, length: 240 },
    });
    // The taps are 10 pixels apart.
    const drawn = drawEmerge(preset, 0.9, 60);
    const near = rgbaAt(drawn, -5, 20)[3]!;
    const far = rgbaAt(drawn, -55, 20)[3]!;
    expect(near).toBe(255);
    expect(far).toBeGreaterThan(0);
    expect(far).toBeLessThan(near);
  });

  test('the sheen is a band of its colour at progress - delay, added to the element', () => {
    const sheen = { width: 0.2, intensity: 1, color: '#00ff00', delay: 0.2 };
    const drawn = drawEmerge(emerge({ ...PLAIN, sheen }), 0.5);
    // The band is centred on s 0.3, and reaches 0.1 either way.
    const [r, g, b, a] = rgbaAt(drawn, 30, 20);
    expect([r, b, a]).toEqual([255, 0, 255]);
    expect(g! / 255).toBeCloseTo(1, 1);
    expect(rgbaAt(drawn, 10, 20)).toEqual([255, 0, 0, 255]);
    expect(rgbaAt(drawn, 45, 20)).toEqual([255, 0, 0, 255]);
    const edge = rgbaAt(drawn, 25, 20)[1]!;
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThan(g!);
    // Nothing is added where the element is not.
    expect(emergedOutside(drawn)).toBe(0);

    const faint = drawEmerge(emerge({ ...PLAIN, sheen: { ...sheen, intensity: 0.5 } }), 0.5);
    expect(rgbaAt(faint, 30, 20)[1]! / 255).toBeCloseTo(0.5, 1);
    expect(rgbaAt(drawEmerge(emerge(PLAIN), 0.5), 30, 20)).toEqual([255, 0, 0, 255]);
  });

  // The band is centred on s 0.5 at progress 1.1, and reaches s 0.1 at progress -0.1.
  for (const [progress, delay, x] of [
    [1.1, 0.6, 50],
    [-0.1, 0, 2],
  ] as const) {
    test(`at progress ${progress} the sheen is not drawn`, () => {
      const sheen = { width: 0.4, intensity: 1, color: '#ffffff', delay };
      const drawn = drawEmerge(emerge({ ...PLAIN, sheen }), progress);
      const bare = drawEmerge(emerge(PLAIN), progress);
      expect(rgbaAt(drawn, x, 20)).toEqual(rgbaAt(bare, x, 20));
      expect(Buffer.compare(drawn.pixels, bare.pixels)).toBe(0);
    });
  }
});
