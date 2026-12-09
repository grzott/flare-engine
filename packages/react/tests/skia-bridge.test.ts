/**
 * `createSkiaFrameRenderer` hands its Skia module to `createFrameRenderer`
 * from `@flare-engine/render`; what that renderer does with a module is
 * covered in `packages/render/tests`. Here: the bridge returns a renderer
 * that records a frame through the `SkiaModuleLike` it was given, optional
 * slots included.
 */
import { describe, expect, it, mock } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type {
  DrawSurfaceLike,
  DropShadowEffect,
  PaintLike,
  RectLike,
  RSXformLike,
  SpriteDrawCommand,
} from '@flare-engine/render';
import type { SkiaModuleLike } from '../src/skia-bridge.js';

// Resolves '@flare-engine/render' to its source, so this file does not depend
// on a built or stale dist.
const realRender = await import('../../render/src/frame-renderer.js');
mock.module('@flare-engine/render', () => ({ ...realRender }));

const { createSkiaFrameRenderer } = await import('../src/skia-bridge.js');

interface AtlasDraw {
  image: unknown;
  src: { x: number; y: number; width: number; height: number };
  xform: { scos: number; ssin: number; tx: number; ty: number };
  paint: PaintLike;
  /** The image filter on `paint` when the draw was made. */
  imageFilter: unknown;
}

interface Recording {
  /** Every paint the module created — [0] is the renderer's default paint. */
  paints: PaintLike[];
  /** The bounds handed to each `beginRecording`. */
  bounds: Array<{ x: number; y: number; width: number; height: number }>;
  /** One entry per `drawAtlas`; each run below holds a single sprite. */
  atlasDraws: AtlasDraw[];
  /** The filter each `ImageFilter.MakeDropShadow` returned. */
  dropShadows: Array<{ dx: number; dy: number; sigmaX: number; sigmaY: number }>;
  /** What `finishRecordingAsPicture` returns. */
  picture: object;
}

function makeSkia(): { skia: SkiaModuleLike; rec: Recording } {
  const rec: Recording = { paints: [], bounds: [], atlasDraws: [], dropShadows: [], picture: {} };
  const imageFilters = new Map<PaintLike, unknown>();

  const canvas: DrawSurfaceLike = {
    save: () => 0,
    restore() {},
    translate() {},
    scale() {},
    rotate() {},
    clear() {},
    drawAtlas(image, srcs, xforms, paint) {
      const src = srcs[0] as RectLike;
      const xform = xforms[0] as RSXformLike;
      rec.atlasDraws.push({
        image,
        src: { x: src.x, y: src.y, width: src.width, height: src.height },
        xform: { scos: xform.scos, ssin: xform.ssin, tx: xform.tx, ty: xform.ty },
        paint,
        imageFilter: imageFilters.get(paint),
      });
    },
    drawImageRect() {},
    drawRect() {},
  };

  const skia: SkiaModuleLike = {
    XYWHRect(x, y, width, height) {
      const rect: RectLike = {
        x,
        y,
        width,
        height,
        setXYWH(nx, ny, nw, nh) {
          rect.x = nx;
          rect.y = ny;
          rect.width = nw;
          rect.height = nh;
        },
      };
      return rect;
    },
    RSXform(scos, ssin, tx, ty) {
      const xform: RSXformLike = {
        scos,
        ssin,
        tx,
        ty,
        set(nscos, nssin, ntx, nty) {
          xform.scos = nscos;
          xform.ssin = nssin;
          xform.tx = ntx;
          xform.ty = nty;
        },
      };
      return xform;
    },
    Paint() {
      const paint: PaintLike = {
        setAlphaf() {},
        setColorFilter() {},
        setShader() {},
        setImageFilter(filter) {
          imageFilters.set(paint, filter);
        },
      };
      rec.paints.push(paint);
      return paint;
    },
    PictureRecorder: () => ({
      beginRecording(bounds) {
        rec.bounds.push({ x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height });
        return canvas;
      },
      finishRecordingAsPicture: () => rec.picture,
    }),
    ColorFilter: { MakeBlend: () => ({}), MakeMatrix: () => ({}) },
    ImageFilter: {
      MakeDropShadow(dx: number, dy: number, sigmaX: number, sigmaY: number) {
        const filter = { dx, dy, sigmaX, sigmaY };
        rec.dropShadows.push(filter);
        return filter;
      },
    } as unknown as NonNullable<SkiaModuleLike['ImageFilter']>,
  };
  return { skia, rec };
}

const image: SkImageLike = { width: () => 64, height: () => 64, readPixels: () => null };

function command(overrides: Partial<SpriteDrawCommand> = {}): SpriteDrawCommand {
  return {
    image,
    srcX: 10,
    srcY: 20,
    srcW: 32,
    srcH: 48,
    dstX: 100,
    dstY: 200,
    dstW: 64,
    dstH: 96,
    effect: undefined,
    alpha: 1,
    rotation: 0,
    anchorX: 0,
    anchorY: 0,
    stretch: false,
    blend: 'normal',
    flipX: false,
    flipY: false,
    ...overrides,
  };
}

describe('createSkiaFrameRenderer', () => {
  it('returns a frame renderer that records a frame through the Skia module it is given', () => {
    const { skia, rec } = makeSkia();
    const renderer = createSkiaFrameRenderer(skia);

    renderer.beginFrame(800, 600);
    renderer.drawAtlas(image, [command()]);
    const picture = renderer.endFrame();

    expect(rec.bounds).toEqual([{ x: 0, y: 0, width: 800, height: 600 }]);
    expect(rec.atlasDraws).toHaveLength(1);
    const draw = rec.atlasDraws[0];
    expect(draw?.image).toBe(image);
    expect(draw?.src).toEqual({ x: 10, y: 20, width: 32, height: 48 });
    expect(draw?.xform).toEqual({ scos: 2, ssin: 0, tx: 100, ty: 200 });
    expect(draw?.paint).toBe(rec.paints[0]);
    expect(picture).toBe(rec.picture);
  });

  it("builds a drop-shadow sprite's filter with the module's optional ImageFilter", () => {
    const { skia, rec } = makeSkia();
    const renderer = createSkiaFrameRenderer(skia);
    const effect: DropShadowEffect = {
      type: 'drop-shadow',
      offsetX: 3,
      offsetY: 8,
      blur: 5,
      color: { r: 0, g: 0, b: 0, a: 0.5 },
    };

    renderer.beginFrame(800, 600);
    renderer.drawAtlas(image, [command({ effect })]);

    expect(rec.dropShadows).toEqual([{ dx: 3, dy: 8, sigmaX: 5, sigmaY: 5 }]);
    expect(rec.atlasDraws).toHaveLength(1);
    expect(rec.atlasDraws[0]?.imageFilter).toBe(rec.dropShadows[0]);
  });
});
