/**
 * Per-sprite rotation on the atlas path. `RSXform(scos, ssin, tx, ty)` maps a
 * source-space point (x, y) to
 *   (scos*x - ssin*y + tx, ssin*x + scos*y + ty),
 * so (tx, ty) is where the source origin lands. A command's dstX/dstY are
 * already anchor-baked (dstX = anchorWorldX - anchorX*dstW), and a rotated
 * sprite turns about that anchor point.
 */
import { describe, expect, it } from 'bun:test';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { outline } from '../src/sprite-effects.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type RecordedCall,
  type XformSnapshot,
} from './support/recording-skia.js';

function drawAtlasCalls(overrides: Partial<SpriteDrawCommand>): RecordedCall[] {
  const { module, rec } = makeRecordingSkia();
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(800, 600);
  renderer.drawAtlas(mockImage(), [makeCommand(overrides)]);
  return callsOf(rec, 'drawAtlas');
}

/** The transform of a single command drawn through the plain atlas path. */
function xformOf(overrides: Partial<SpriteDrawCommand>): XformSnapshot {
  const calls = drawAtlasCalls(overrides);
  expect(calls).toHaveLength(1);
  return calls[0]!.xforms![0]!;
}

function applyXform(xf: XformSnapshot, x: number, y: number): { x: number; y: number } {
  return { x: xf.scos * x - xf.ssin * y + xf.tx, y: xf.ssin * x + xf.scos * y + xf.ty };
}

/** A 32×32 sprite drawn 1:1 whose centre anchor is at world (100, 100). */
const CENTRED_AT_100: Partial<SpriteDrawCommand> = {
  dstX: 84,
  dstY: 84,
  anchorX: 0.5,
  anchorY: 0.5,
};

describe('frame renderer — unrotated sprite transform', () => {
  it('top-left anchor: scale 1, no rotation, origin at (dstX, dstY)', () => {
    const xf = xformOf({ dstX: 100, dstY: 100, rotation: 0 });
    expect(xf).toEqual({ scos: 1, ssin: 0, tx: 100, ty: 100 });
  });

  it('centre anchor: the origin is still (dstX, dstY) — the anchor is not applied a second time', () => {
    const xf = xformOf({ dstX: 50, dstY: 70, rotation: 0, anchorX: 0.5, anchorY: 0.5 });
    expect(xf).toEqual({ scos: 1, ssin: 0, tx: 50, ty: 70 });
  });
});

describe('frame renderer — rotated sprite transform', () => {
  it('π about the centre: the source origin lands at (116, 116), the anchor stays at (100, 100)', () => {
    const xf = xformOf({ ...CENTRED_AT_100, rotation: Math.PI });
    expect(xf.scos).toBeCloseTo(-1);
    expect(xf.ssin).toBeCloseTo(0);
    expect(xf.tx).toBeCloseTo(116);
    expect(xf.ty).toBeCloseTo(116);
    const anchor = applyXform(xf, 16, 16);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(100);
  });

  it('π/2 about the centre: scos 0, ssin 1, the source origin lands at (116, 84)', () => {
    const xf = xformOf({ ...CENTRED_AT_100, rotation: Math.PI / 2 });
    expect(xf.scos).toBeCloseTo(0);
    expect(xf.ssin).toBeCloseTo(1);
    expect(xf.tx).toBeCloseTo(116);
    expect(xf.ty).toBeCloseTo(84);
  });

  it('-π/2 about the centre: ssin is -1, and the top-right corner lands at (84, 84)', () => {
    const xf = xformOf({ ...CENTRED_AT_100, rotation: -Math.PI / 2 });
    // The sign tells this turn from the +π/2 one above.
    expect(xf.ssin).toBeCloseTo(-1);
    expect(xf.scos).toBeCloseTo(0);
    const anchor = applyXform(xf, 16, 16);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(100);
    const topRight = applyXform(xf, 32, 0);
    expect(topRight.x).toBeCloseTo(84);
    expect(topRight.y).toBeCloseTo(84);
  });

  it('π/2 about a top-centre anchor: the bottom-left corner lands at (68, 84)', () => {
    // Anchor (0.5, 0) at world (100, 100): dstX = 100 - 16, dstY = 100 - 0.
    const xf = xformOf({ dstX: 84, dstY: 100, rotation: Math.PI / 2, anchorX: 0.5, anchorY: 0 });
    const anchor = applyXform(xf, 16, 0);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(100);
    const bottomLeft = applyXform(xf, 0, 32);
    expect(bottomLeft.x).toBeCloseTo(68);
    expect(bottomLeft.y).toBeCloseTo(84);
  });

  it('π/2 at scale 3 on a non-square sprite: anchor and corners land at literal world positions', () => {
    // Source frame 16×8 drawn 48×24, so scale = 48/16 = 24/8 = 3.
    // Anchor (0.25, 0.75), world anchor (100, 200):
    //   dstX = 100 - 0.25*48 = 88, dstY = 200 - 0.75*24 = 182.
    // The anchor in source pixels is (0.25*16, 0.75*8) = (4, 6); in destination
    // pixels it is (12, 18), so a source/destination mix-up moves the pivot.
    // A rotation by π/2 maps an offset (x, y) to (-y, x).
    const xf = xformOf({
      srcW: 16,
      srcH: 8,
      dstX: 88,
      dstY: 182,
      dstW: 48,
      dstH: 24,
      rotation: Math.PI / 2,
      anchorX: 0.25,
      anchorY: 0.75,
    });

    expect(xf.scos).toBeCloseTo(0);
    expect(xf.ssin).toBeCloseTo(3);

    // Source origin (0,0): offset from the anchor (-4, -6), scaled (-12, -18),
    // rotated (18, -12), so it lands at (100+18, 200-12) = (118, 188).
    expect(xf.tx).toBeCloseTo(118);
    expect(xf.ty).toBeCloseTo(188);

    const anchor = applyXform(xf, 4, 6);
    expect(anchor.x).toBeCloseTo(100);
    expect(anchor.y).toBeCloseTo(200);

    // Bottom-right source corner (16, 8): offset (12, 2), scaled (36, 6),
    // rotated (-6, 36), so it lands at (100-6, 200+36) = (94, 236).
    const bottomRight = applyXform(xf, 16, 8);
    expect(bottomRight.x).toBeCloseTo(94);
    expect(bottomRight.y).toBeCloseTo(236);
  });
});

describe('frame renderer — outline on a rotated sprite', () => {
  it('the silhouette passes are offset in world space, not along the rotated axes', () => {
    const calls = drawAtlasCalls({
      ...CENTRED_AT_100,
      rotation: Math.PI / 2,
      effect: outline({ r: 1, g: 0, b: 0, a: 1 }, 2),
    });
    // 8 silhouette passes, then the sprite itself.
    expect(calls).toHaveLength(9);
    const main = calls[8]!.xforms![0]!;
    expect(main.scos).toBeCloseTo(0);
    expect(main.ssin).toBeCloseTo(1);
    expect(main.tx).toBeCloseTo(116);
    expect(main.ty).toBeCloseTo(84);

    const offsets = calls.slice(0, 8).map((call) => {
      const xf = call.xforms![0]!;
      return `${Math.round((xf.tx - main.tx) * 10) / 10},${Math.round((xf.ty - main.ty) * 10) / 10}`;
    });
    expect(offsets).toContain('2,0');
    expect(offsets).toContain('-2,0');
    expect(offsets).toContain('0,2');
    expect(offsets).toContain('0,-2');
  });
});
