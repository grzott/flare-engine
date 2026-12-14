/**
 * Real-pixel test for the two blends the native fragment layers ask for (#873): the pool's
 * `<Atlas>` and the shard layer's `<Vertices>`, as raw `drawAtlas` and `drawVertices` calls on a
 * CPU surface of a real CanvasKit.
 *
 * `grains.test.tsx` and `shatter.test.tsx` pin the props the layers pass. This pins what those
 * blends draw, and what the ones they replaced drew. It does not run RN-Skia, so it says nothing
 * of which prop reaches which argument.
 */
import { beforeAll, describe, expect, test } from 'bun:test';
import type { BlendMode, Canvas, CanvasKit, Image as CKImage } from 'canvaskit-wasm';
import { loadCanvasKit } from '../../support/web-pixels';

/** The side of one square of the capture, and of a piece. */
const SIDE = 10;
const WIDTH = 40;
const HEIGHT = SIDE;

/** Where each square of the capture starts: opaque red, opaque blue, then nothing. */
const RED = 0;
const BLUE = SIDE;
const CLEAR = 2 * SIDE;

let kit: CanvasKit;
let capture: CKImage;

beforeAll(async () => {
  kit = await loadCanvasKit();
  const surface = kit.MakeSurface(3 * SIDE, SIDE);
  if (surface === null) throw new Error('no CPU surface');
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  const paint = new kit.Paint();
  paint.setColor(kit.Color4f(1, 0, 0, 1));
  canvas.drawRect(kit.XYWHRect(RED, 0, SIDE, SIDE), paint);
  paint.setColor(kit.Color4f(0, 0, 1, 1));
  canvas.drawRect(kit.XYWHRect(BLUE, 0, SIDE, SIDE), paint);
  capture = surface.makeImageSnapshot();
  paint.delete();
  surface.delete();
}, 30_000);

/** One square of the capture, drawn with its left edge at `x`, at `alpha`. */
interface Piece {
  /** `RED`, `BLUE` or `CLEAR`. */
  from: number;
  x: number;
  alpha: number;
}

/** RGBA bytes, unpremultiplied, of a clear `WIDTH` by `HEIGHT` canvas after `draw`. */
function pixelsOf(draw: (canvas: Canvas) => void): Uint8Array {
  const surface = kit.MakeSurface(WIDTH, HEIGHT);
  if (surface === null) throw new Error('no CPU surface');
  const canvas = surface.getCanvas();
  canvas.clear(kit.TRANSPARENT);
  draw(canvas);
  surface.flush();
  const pixels = canvas.readPixels(0, 0, {
    width: WIDTH,
    height: HEIGHT,
    colorType: kit.ColorType.RGBA_8888,
    alphaType: kit.AlphaType.Unpremul,
    colorSpace: kit.ColorSpace.SRGB,
  });
  if (!(pixels instanceof Uint8Array)) throw new Error('the pixels could not be read');
  surface.delete();
  return pixels;
}

/**
 * `pieces` as sprites of one `drawAtlas` call, each tinted white at its alpha. `colorBlend` is
 * how a sprite takes its tint, and `paintBlend` how the draw lands on the canvas.
 */
function drawAtlas(pieces: Piece[], colorBlend: BlendMode, paintBlend: BlendMode): Uint8Array {
  return pixelsOf((canvas) => {
    const paint = new kit.Paint();
    paint.setBlendMode(paintBlend);
    canvas.drawAtlas(
      capture,
      pieces.flatMap((p) => [p.from, 0, p.from + SIDE, SIDE]),
      pieces.flatMap((p) => [1, 0, p.x, 0]),
      paint,
      colorBlend,
      Uint32Array.from(pieces, (p) => kit.ColorAsInt(255, 255, 255, Math.round(p.alpha * 255))),
    );
    paint.delete();
  });
}

/**
 * `pieces` as quads of one `drawVertices` call, each vertex white at its piece's alpha, with the
 * capture as the paint's shader. `colorBlend` is how a vertex colour meets the shader, and
 * `paintBlend` how the draw lands on the canvas.
 */
function drawVertices(pieces: Piece[], colorBlend: BlendMode, paintBlend: BlendMode): Uint8Array {
  return pixelsOf((canvas) => {
    const positions: number[] = [];
    const textures: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    pieces.forEach((p, i) => {
      for (const [dx, dy] of [
        [0, 0],
        [SIDE, 0],
        [SIDE, SIDE],
        [0, SIDE],
      ] as const) {
        positions.push(p.x + dx, dy);
        textures.push(p.from + dx, dy);
        colors.push(1, 1, 1, p.alpha);
      }
      const first = i * 4;
      indices.push(first, first + 1, first + 2, first, first + 2, first + 3);
    });
    const vertices = kit.MakeVertices(
      kit.VertexMode.Triangles,
      positions,
      textures,
      Float32Array.from(colors),
      indices,
    );
    const shader = capture.makeShaderOptions(
      kit.TileMode.Decal,
      kit.TileMode.Decal,
      kit.FilterMode.Linear,
      kit.MipmapMode.None,
    );
    const paint = new kit.Paint();
    paint.setAntiAlias(true);
    paint.setShader(shader);
    paint.setBlendMode(paintBlend);
    canvas.drawVertices(vertices, colorBlend, paint);
    paint.delete();
    shader.delete();
    vertices.delete();
  });
}

/** The r, g, b, a in the middle of the square that starts at `x`, `dx` pixels right of it. */
const at = (pixels: Uint8Array, x: number, dx = SIDE / 2): number[] => {
  const o = ((HEIGHT / 2) * WIDTH + x + dx) * 4;
  return [...pixels.subarray(o, o + 4)];
};

const alphaSum = (pixels: Uint8Array): number => {
  let sum = 0;
  for (let o = 3; o < pixels.length; o += 4) sum += pixels[o]!;
  return sum;
};

function expectNear(actual: number[], expected: number[]): void {
  for (let c = 0; c < 4; c++) expect(Math.abs(actual[c]! - expected[c]!)).toBeLessThanOrEqual(2);
}

/** A red piece and a clear one side by side, both at half alpha. */
const HALF: Piece[] = [
  { from: RED, x: 0, alpha: 0.5 },
  { from: CLEAR, x: 20, alpha: 0.5 },
];
/** A red piece, and a blue one drawn after it over its right half. */
const STACKED: Piece[] = [
  { from: RED, x: 0, alpha: 1 },
  { from: BLUE, x: 5, alpha: 1 },
];

describe.each([
  ['drawAtlas', drawAtlas],
  ['drawVertices', drawVertices],
])('%s, the colours blended with modulate and the draw with the default srcOver', (_name, draw) => {
  const drawn = (pieces: Piece[]): Uint8Array =>
    draw(pieces, kit.BlendMode.Modulate, kit.BlendMode.SrcOver);

  test('an opaque texel at alpha 0.5 comes out in its own colour at alpha 0.5', () => {
    expectNear(at(drawn(HALF), 0), [255, 0, 0, 128]);
  });

  test('a transparent texel stays transparent, whatever the alpha', () => {
    const pixels = drawn(HALF);
    expect(at(pixels, 20)[3]).toBe(0);
    expect(at(drawn([{ from: CLEAR, x: 20, alpha: 1 }]), 20)[3]).toBe(0);
    // Nothing but the red piece drew.
    for (let x = SIDE; x < WIDTH; x++) expect(at(pixels, x, 0)[3]).toBe(0);
  });

  test('of two overlapping opaque pieces, the one drawn last keeps its colour', () => {
    const pixels = drawn(STACKED);
    expect(at(pixels, 0, 2)).toEqual([255, 0, 0, 255]);
    expect(at(pixels, 5, 2)).toEqual([0, 0, 255, 255]);
    expect(at(pixels, 5, 7)).toEqual([0, 0, 255, 255]);
  });
});

describe('the blends these replace', () => {
  test('drawAtlas with modulate as the blend of the draw leaves a clear canvas clear', () => {
    for (const colorBlend of [kit.BlendMode.DstOver, kit.BlendMode.Modulate]) {
      expect(alphaSum(drawAtlas(STACKED, colorBlend, kit.BlendMode.Modulate))).toBe(0);
    }
  });

  test('drawVertices with modulate as the blend of the draw too leaves a clear canvas clear', () => {
    const pixels = drawVertices(STACKED, kit.BlendMode.Modulate, kit.BlendMode.Modulate);
    expect(alphaSum(pixels)).toBe(0);
  });

  describe('drawVertices with multiply for the colours and for the draw', () => {
    const drawn = (pieces: Piece[]): Uint8Array =>
      drawVertices(pieces, kit.BlendMode.Multiply, kit.BlendMode.Multiply);

    test('fills a transparent texel with the vertex colour, white', () => {
      expect(at(drawn([{ from: CLEAR, x: 20, alpha: 1 }]), 20)).toEqual([255, 255, 255, 255]);
    });

    test('does not fade an opaque texel: at alpha 0.5 it is opaque still', () => {
      expect(at(drawn(HALF), 0)[3]).toBe(255);
    });

    test('multiplies a piece into the one under it: blue over red is black', () => {
      expect(at(drawn(STACKED), 5, 2)).toEqual([0, 0, 0, 255]);
    });
  });
});
