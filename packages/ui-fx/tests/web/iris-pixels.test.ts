/**
 * Real-pixel test for the iris shader: `IRIS_SKSL` is compiled by a real CanvasKit, drawn on a
 * CPU surface the way the web effect draws it, and the rasterized bytes are read back.
 *
 * The mock-kit tests in `iris.test.ts` pin what the effect calls. This pins that the SkSL
 * compiles, that `packIrisUniformsInto` matches the layout the compiler gives the uniforms, and
 * what the shader then draws.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import { fileURLToPath } from 'node:url';
import type { CanvasKit, Image as CKImage, RuntimeEffect } from 'canvaskit-wasm';
import { type IrisPreset, iris } from '../../src/core/presets';
import {
  IRIS_SKSL,
  IRIS_UNIFORM_FLOATS,
  IRIS_UNIFORMS,
  packIrisUniformsInto,
} from '../../src/core/sksl';

// Wherever the package manager put `canvaskit-wasm`: hoisted to the repo root, or not.
const WASM_PATH = fileURLToPath(import.meta.resolve('canvaskit-wasm/bin/full/canvaskit.wasm'));

const W = 100;
const H = 40;
const PADDING = 8;
const PIXEL_RATIO = 2;
const WIDTH = W + 2 * PADDING;
const HEIGHT = H + 2 * PADDING;

let kit: CanvasKit;
let effect: RuntimeEffect;
let compileError = '';
/** An opaque red image the size of the capture: the element and the padding around it. */
let capture: CKImage;
/** An opaque mid-grey image of the same size: a colour a ring that is wrong can push either way. */
let grey: CKImage;

beforeAll(async () => {
  const { default: initCK } = await import('canvaskit-wasm/bin/full/canvaskit.js');
  const wasmBinary = new Uint8Array(await Bun.file(WASM_PATH).arrayBuffer());
  kit = await initCK({ locateFile: () => WASM_PATH, wasmBinary });

  const made = kit.RuntimeEffect.Make(IRIS_SKSL, (message) => {
    compileError = message;
  });
  if (made === null) throw new Error(`IRIS_SKSL did not compile: ${compileError}`);
  effect = made;

  const surface = kit.MakeSurface(WIDTH * PIXEL_RATIO, HEIGHT * PIXEL_RATIO);
  if (surface === null) throw new Error('no CPU surface');
  surface.getCanvas().clear(kit.Color4f(1, 0, 0, 1));
  capture = surface.makeImageSnapshot();
  surface.getCanvas().clear(kit.Color4f(0.5, 0.5, 0.5, 1));
  grey = surface.makeImageSnapshot();
}, 30_000);

/** RGBA bytes, unpremultiplied, of the capture's rect. */
type Drawn = Uint8Array;

/** Draws the capture's rect for `preset` open by `progress`, as the web effect does. */
function draw(
  preset: IrisPreset,
  progress: number,
  o: { hole?: boolean; press?: { x: number; y: number }; image?: CKImage } = {},
): Drawn {
  const surface = kit.MakeSurface(WIDTH, HEIGHT);
  if (surface === null) throw new Error('no CPU surface');
  const child = (o.image ?? capture).makeShaderOptions(
    kit.TileMode.Decal,
    kit.TileMode.Decal,
    kit.FilterMode.Linear,
    kit.MipmapMode.None,
    [1 / PIXEL_RATIO, 0, 0, 0, 1 / PIXEL_RATIO, 0, 0, 0, 1],
  );
  const uniforms = packIrisUniformsInto(
    preset,
    progress,
    W,
    H,
    PADDING,
    o.press ?? null,
    o.hole ?? false,
    new Float32Array(IRIS_UNIFORM_FLOATS),
  );
  const shader = effect.makeShaderWithChildren(uniforms, [child]);
  const paint = new kit.Paint();
  paint.setShader(shader);
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  canvas.drawRect(kit.LTRBRect(0, 0, WIDTH, HEIGHT), paint);
  surface.flush();
  const pixels = canvas.readPixels(0, 0, {
    width: WIDTH,
    height: HEIGHT,
    colorType: kit.ColorType.RGBA_8888,
    alphaType: kit.AlphaType.Unpremul,
    colorSpace: kit.ColorSpace.SRGB,
  });
  if (!(pixels instanceof Uint8Array)) throw new Error('the pixels could not be read');
  shader.delete();
  child.delete();
  paint.delete();
  surface.delete();
  return pixels;
}

/** The r, g, b, a at (`x`, `y`), layout pixels from the capture's corner. */
const at = (d: Drawn, x: number, y: number): number[] => {
  const o = (y * WIDTH + x) * 4;
  return [d[o]!, d[o + 1]!, d[o + 2]!, d[o + 3]!];
};

const alphaAt = (d: Drawn, x: number, y: number): number => at(d, x, y)[3]!;

const alphaSum = (d: Drawn): number => {
  let sum = 0;
  for (let o = 3; o < d.length; o += 4) sum += d[o]!;
  return sum;
};

const WHOLE = WIDTH * HEIGHT * 255;
// The centre of the element, from the capture's corner.
const CX = PADDING + W / 2;
const CY = PADDING + H / 2;

describe('IRIS_SKSL under a real CanvasKit', () => {
  // A shader that does not compile at all fails `beforeAll`. This is the compiler saying
  // something about one that does.
  test('compiles without a compiler message', () => {
    expect(compileError).toBe('');
  });

  test('declares its uniforms in the IRIS_UNIFORMS order, IRIS_UNIFORM_FLOATS floats in all', () => {
    const names: string[] = [];
    for (let i = 0; i < effect.getUniformCount(); i++) names.push(effect.getUniformName(i));
    expect(names).toEqual([...IRIS_UNIFORMS]);
    expect(effect.getUniformFloatCount()).toBe(IRIS_UNIFORM_FLOATS);
  });

  test('closed, the shape shows nothing and the hole shows everything', () => {
    expect(alphaSum(draw(iris(), 0))).toBe(0);
    expect(alphaSum(draw(iris(), 0, { hole: true }))).toBe(WHOLE);
  });

  test('fully open, the shape shows everything and the hole nothing, corners included', () => {
    for (const shape of ['circle', 'rounded-rect', 'diamond'] as const) {
      const press = { x: 10, y: 30 };
      expect(alphaSum(draw(iris({ shape, feather: 12 }), 1, { press }))).toBe(WHOLE);
      expect(alphaSum(draw(iris({ shape, feather: 12 }), 1, { press, hole: true }))).toBe(0);
    }
  });

  test('half open, the capture shows inside the shape and not outside it', () => {
    const d = draw(iris({ origin: 'center' }), 0.5);
    expect(at(d, CX, CY)).toEqual([255, 0, 0, 255]);
    expect(alphaAt(d, 1, 1)).toBe(0);
    expect(alphaAt(d, WIDTH - 2, HEIGHT - 2)).toBe(0);
    const sum = alphaSum(d);
    expect(sum).toBeGreaterThan(0);
    expect(sum).toBeLessThan(WHOLE);
  });

  test('half open, the hole is the complement of the shape', () => {
    const shape = draw(iris({ origin: 'center' }), 0.5);
    const hole = draw(iris({ origin: 'center' }), 0.5, { hole: true });
    expect(alphaAt(hole, CX, CY)).toBe(0);
    expect(at(hole, 1, 1)).toEqual([255, 0, 0, 255]);
    for (let o = 3; o < shape.length; o += 4) {
      expect(Math.abs(shape[o]! + hole[o]! - 255)).toBeLessThanOrEqual(1);
    }
  });

  test('the shape grows with the progress', () => {
    let last = -1;
    for (const progress of [0, 0.25, 0.5, 0.75, 1]) {
      const sum = alphaSum(draw(iris(), progress));
      expect(sum).toBeGreaterThan(last);
      last = sum;
    }
  });

  test('the shape opens around the press point', () => {
    const d = draw(iris(), 0.1, { press: { x: 10, y: 30 } });
    expect(alphaAt(d, PADDING + 10, PADDING + 30)).toBe(255);
    expect(alphaAt(d, CX, CY)).toBe(0);
  });

  test('the edge is at u_progress times the reach, along a row through the origin', () => {
    const preset = iris({ origin: 'center', feather: 0 });
    const d = draw(preset, 0.5);
    const reach = Math.hypot(CX, CY);
    const edge = Math.round(0.5 * reach);
    expect(alphaAt(d, CX + edge - 3, CY)).toBe(255);
    expect(alphaAt(d, CX + edge + 3, CY)).toBe(0);
  });

  test('a circle, a rounded rect and a diamond cover differently at the same radius', () => {
    // 20 pixels out along the diagonal of the origin: beyond the diamond, inside the others.
    const radius = (shape: IrisPreset['shape']): Drawn => {
      const preset = iris({ origin: 'center', shape, feather: 0 });
      const packed = packIrisUniformsInto(
        preset,
        0,
        W,
        H,
        PADDING,
        null,
        false,
        new Float32Array(IRIS_UNIFORM_FLOATS),
      );
      return draw(preset, 24 / packed[3]!);
    };
    const probe = (d: Drawn, dx: number, dy: number): number => alphaAt(d, CX + dx, CY + dy);
    // (14, 14): 19.8 from the origin, 28 for the diamond, about 15 for the rounded rect.
    expect(probe(radius('circle'), 14, 14)).toBe(255);
    expect(probe(radius('diamond'), 14, 14)).toBe(0);
    expect(probe(radius('rounded-rect'), 14, 14)).toBe(255);
    // (20, 15): 25 from the origin, outside the circle. The rounded rect's side is at 24.
    expect(probe(radius('circle'), 20, 15)).toBe(0);
    expect(probe(radius('rounded-rect'), 20, 15)).toBe(255);
    // The rounded rect's corner is cut: (23, 23) is inside a square of half side 24.
    expect(probe(radius('rounded-rect'), 23, 23)).toBe(0);
    expect(probe(radius('rounded-rect'), 23, 0)).toBe(255);
  });

  test('a feather softens the edge', () => {
    const hard = draw(iris({ origin: 'center', feather: 0 }), 0.5);
    const soft = draw(iris({ origin: 'center', feather: 16 }), 0.5);
    const partial = (d: Drawn): number => {
      let count = 0;
      for (let x = 0; x < WIDTH; x++) {
        const alpha = alphaAt(d, x, CY);
        if (alpha > 8 && alpha < 247) count++;
      }
      return count;
    };
    expect(partial(soft)).toBeGreaterThan(partial(hard) + 8);
  });

  test('the ring is drawn in its colour along the edge, and not at rest', () => {
    const preset = iris({ origin: 'center', feather: 0, ring: { width: 4, color: '#00ff00' } });
    const d = draw(preset, 0.5, { hole: true });
    const edge = Math.round(0.5 * Math.hypot(CX, CY));
    expect(at(d, CX + edge, CY)).toEqual([0, 255, 0, 255]);
    // Away from the edge: the hole inside, the old image outside.
    expect(alphaAt(d, CX, CY)).toBe(0);
    expect(at(d, CX + edge + 12, CY)).toEqual([255, 0, 0, 255]);

    const green = (drawn: Drawn): number => {
      let sum = 0;
      for (let o = 1; o < drawn.length; o += 4) sum += drawn[o]!;
      return sum;
    };
    expect(green(draw(preset, 0, { hole: true }))).toBe(0);
    expect(green(draw(preset, 1, { hole: true }))).toBe(0);
    expect(green(draw(preset, 1))).toBe(0);
  });

  // 16 wide, the band reaches back into the rect from an edge a tenth of the reach beyond it:
  // the corners at progress 1.1, around the origin at -0.1.
  for (const [progress, x, y] of [
    [1.1, 1, 1],
    [-0.1, CX, CY],
  ] as const) {
    for (const hole of [false, true]) {
      test(`at progress ${progress} the ring is not drawn${hole ? ', in a hole' : ''}`, () => {
        const ring = { width: 16, color: '#ffffff' };
        const o = { hole, image: grey };
        const drawn = draw(iris({ origin: 'center', feather: 0, ring }), progress, o);
        const bare = draw(iris({ origin: 'center', feather: 0 }), progress, o);
        expect(at(drawn, x, y)).toEqual(at(bare, x, y));
        expect(Buffer.compare(drawn, bare)).toBe(0);
      });
    }
  }
});
