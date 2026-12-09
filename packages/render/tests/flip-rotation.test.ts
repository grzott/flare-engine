/**
 * A flipped sprite draws with its `rotation`: the frame renderer rotates
 * about the anchor pivot (as the atlas path does), then mirrors about the
 * sprite centre. The canvas calls are replayed below through a real 2D affine
 * matrix so the assertions are on where the dst rect's corners land, not on op
 * names.
 */
import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import {
  callsOf,
  canvasOps,
  makeCommand,
  makeRecordingSkia,
  type RectSnapshot,
  type SkiaRecording,
  type XformSnapshot,
} from './support/recording-skia.js';

// ---------------------------------------------------------------------------
// 2D affine helpers — x' = a*x + c*y + e, y' = b*x + d*y + f
// ---------------------------------------------------------------------------

interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

type Point = readonly [number, number];
type Corners = readonly [Point, Point, Point, Point];

function identity(): Affine {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

/** M ∘ N — the result applies N to geometry first, then M (canvas concat). */
function concat(m: Affine, n: Affine): Affine {
  return {
    a: m.a * n.a + m.c * n.b,
    b: m.b * n.a + m.d * n.b,
    c: m.a * n.c + m.c * n.d,
    d: m.b * n.c + m.d * n.d,
    e: m.a * n.e + m.c * n.f + m.e,
    f: m.b * n.e + m.d * n.f + m.f,
  };
}

function apply(m: Affine, p: Point): Point {
  return [m.a * p[0] + m.c * p[1] + m.e, m.b * p[0] + m.d * p[1] + m.f];
}

function rectCorners(x: number, y: number, w: number, h: number): Corners {
  return [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
  ];
}

function expectCornersClose(actual: Corners, expected: Corners): void {
  for (let i = 0; i < 4; i++) {
    expect(Math.abs(actual[i]![0] - expected[i]![0])).toBeLessThan(1e-9);
    expect(Math.abs(actual[i]![1] - expected[i]![1])).toBeLessThan(1e-9);
  }
}

// ---------------------------------------------------------------------------
// Replay of the recorded canvas calls through a matrix stack
// ---------------------------------------------------------------------------

/** The dst rect's four corners, mapped through the canvas matrix, per drawImageRect. */
function imageRectCorners(rec: SkiaRecording): Corners[] {
  const out: Corners[] = [];
  let matrix = identity();
  const stack: Affine[] = [];
  for (const call of callsOf(rec)) {
    const [p, q, r] = call.args as number[];
    switch (call.method) {
      case 'save':
        stack.push(matrix);
        break;
      case 'restore':
        matrix = stack.pop() ?? identity();
        break;
      case 'translate':
        matrix = concat(matrix, { a: 1, b: 0, c: 0, d: 1, e: p!, f: q! });
        break;
      case 'scale':
        matrix = concat(matrix, { a: p!, b: 0, c: 0, d: q!, e: 0, f: 0 });
        break;
      case 'rotate': {
        // rotate(degrees, cx, cy)
        const rad = (p! * Math.PI) / 180;
        const c = Math.cos(rad);
        const s = Math.sin(rad);
        matrix = concat(matrix, { a: 1, b: 0, c: 0, d: 1, e: q!, f: r! });
        matrix = concat(matrix, { a: c, b: s, c: -s, d: c, e: 0, f: 0 });
        matrix = concat(matrix, { a: 1, b: 0, c: 0, d: 1, e: -q!, f: -r! });
        break;
      }
      case 'drawImageRect': {
        const dst = call.dst!;
        const corners = rectCorners(dst.x, dst.y, dst.width, dst.height);
        out.push([
          apply(matrix, corners[0]),
          apply(matrix, corners[1]),
          apply(matrix, corners[2]),
          apply(matrix, corners[3]),
        ]);
        break;
      }
    }
  }
  return out;
}

interface Recorded {
  /** Canvas method names, in call order. */
  ops: string[];
  imageRects: Corners[];
  /** The transforms and source rects handed to each drawAtlas, flattened in order. */
  xforms: XformSnapshot[];
  atlasSrcs: RectSnapshot[];
}

function cmdOf(o: Partial<SpriteDrawCommand>): SpriteDrawCommand {
  return makeCommand({ srcW: 16, srcH: 16, dstW: 16, dstH: 16, ...o });
}

function drawOne(cmd: SpriteDrawCommand): Recorded {
  const { module, rec } = makeRecordingSkia();
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(128, 128);
  renderer.drawAtlas({} as SkImageLike, [cmd]);
  const atlas = callsOf(rec, 'drawAtlas');
  return {
    ops: canvasOps(rec),
    imageRects: imageRectCorners(rec),
    xforms: atlas.flatMap((call) => call.xforms ?? []),
    atlasSrcs: atlas.flatMap((call) => call.srcs ?? []),
  };
}

const FLIP_OPS = ['save', 'translate', 'scale', 'translate', 'drawImageRect', 'restore'];

// ---------------------------------------------------------------------------

describe('frame-renderer — flipped sprite without rotation', () => {
  it('flipX mirrors the dst rect left-to-right about its centre', () => {
    const rec = drawOne(cmdOf({ flipX: true, dstX: 10, dstY: 20 }));
    expect(rec.ops).toEqual(FLIP_OPS);
    expect(rec.imageRects).toHaveLength(1);
    // dst (10,20) 16×16: TL<->TR and BL<->BR, y unchanged.
    expectCornersClose(rec.imageRects[0]!, [
      [26, 20],
      [10, 20],
      [10, 36],
      [26, 36],
    ]);
  });

  it('flipY mirrors the dst rect top-to-bottom about its centre', () => {
    const rec = drawOne(cmdOf({ flipY: true, dstX: 10, dstY: 20 }));
    expect(rec.ops).toEqual(FLIP_OPS);
    expect(rec.imageRects).toHaveLength(1);
    // dst (10,20) 16×16: TL<->BL and TR<->BR, x unchanged.
    expectCornersClose(rec.imageRects[0]!, [
      [10, 36],
      [26, 36],
      [26, 20],
      [10, 20],
    ]);
  });

  it('flipX on a stretch sprite mirrors the non-uniform dst rect the same way', () => {
    const rec = drawOne(
      cmdOf({ flipX: true, stretch: true, srcW: 32, srcH: 32, dstW: 64, dstH: 32 }),
    );
    expect(rec.ops).toEqual(FLIP_OPS);
    expect(rec.imageRects).toHaveLength(1);
    expectCornersClose(rec.imageRects[0]!, [
      [64, 0],
      [0, 0],
      [0, 32],
      [64, 32],
    ]);
  });
});

describe('frame-renderer — flipped sprite honours rotation', () => {
  it('flipY + 90° CW about the centre is a transpose (Tiled D-alone)', () => {
    const rec = drawOne(cmdOf({ flipY: true, rotation: Math.PI / 2, anchorX: 0.5, anchorY: 0.5 }));
    expect(rec.imageRects).toHaveLength(1);
    expectCornersClose(rec.imageRects[0]!, [
      [0, 0],
      [0, 16],
      [16, 16],
      [16, 0],
    ]);
  });

  it('non-centre anchor with offset dst: mirror about centre, then rotate about the pivot', () => {
    const rec = drawOne(
      cmdOf({
        srcW: 32,
        srcH: 32,
        dstX: 10,
        dstY: 20,
        dstW: 32,
        dstH: 32,
        flipX: true,
        rotation: Math.PI / 2,
      }),
    );
    expect(rec.imageRects).toHaveLength(1);
    // Centre (26,36), pivot (10,20).
    expectCornersClose(rec.imageRects[0]!, [
      [10, 52],
      [10, 20],
      [-22, 20],
      [-22, 52],
    ]);
  });

  it('matches the atlas path for the same command with the flip off (mirrored corner order)', () => {
    const base = cmdOf({
      srcW: 32,
      srcH: 32,
      dstX: 10,
      dstY: 20,
      dstW: 32,
      dstH: 32,
      rotation: Math.PI / 2,
    });
    const atlas = drawOne(base);
    expect(atlas.ops).toEqual(['drawAtlas']);
    expect(atlas.atlasSrcs).toHaveLength(1);
    const xf = atlas.xforms[0]!;
    const src = atlas.atlasSrcs[0]!;
    const viaXform = (p: Point): Point => [
      xf.scos * p[0] - xf.ssin * p[1] + xf.tx,
      xf.ssin * p[0] + xf.scos * p[1] + xf.ty,
    ];
    const local = rectCorners(0, 0, src.width, src.height);
    const atlasCorners: Corners = [
      viaXform(local[0]),
      viaXform(local[1]),
      viaXform(local[2]),
      viaXform(local[3]),
    ];

    const flipped = drawOne({ ...base, flipX: true }).imageRects[0]!;
    // flipX swaps TL<->TR and BL<->BR.
    expectCornersClose(flipped, [
      atlasCorners[1],
      atlasCorners[0],
      atlasCorners[3],
      atlasCorners[2],
    ]);
  });

  it('a flipped command with rotation still uses exactly one save and one restore', () => {
    const rec = drawOne(
      cmdOf({ flipX: true, flipY: true, rotation: 0.3, anchorX: 0.5, anchorY: 1 }),
    );
    expect(rec.ops).toEqual([
      'save',
      'rotate',
      'translate',
      'scale',
      'translate',
      'drawImageRect',
      'restore',
    ]);
  });
});
