/**
 * Headless conformance test: verifies that `createWebSkiaModule` + `createFrameRenderer`
 * produce correct output when driven via a real CanvasKit CPU surface.
 *
 * Uses `CanvasKit.MakeSurface(w, h)` (no WebGL required) so the test runs
 * in Node/Bun without a browser. The kit and the raster/readback plumbing come
 * from `./support/real-kit.ts`.
 */
import { beforeAll, describe, expect, it } from 'bun:test';
import type { AnySpriteEffect, FrameRenderer, ImageSampling } from '@flare-engine/render';
import { createFrameRenderer, Renderer, WATER_SKSL, water } from '@flare-engine/render';
import type { CanvasKit } from 'canvaskit-wasm';
import { createWebFrameRenderer } from '../src/web-frame-renderer.js';
import { createWebSkiaModule } from '../src/web-skia-module.js';
import { createWebSurface } from '../src/web-surface.js';
import {
  loadCK,
  makeImage,
  type Raster,
  rasterize,
  readRaster,
  type SpriteImage,
  solidImage,
  spriteCmd,
} from './support/real-kit.js';

let kit: CanvasKit;

beforeAll(async () => {
  kit = await loadCK();
}, 30_000);

const RED = [255, 0, 0, 255];
const BLACK = [0, 0, 0, 255];

describe('createWebSkiaModule conformance (CPU surface)', () => {
  it('XYWHRect produces a RectLike with correct fields', () => {
    const mod = createWebSkiaModule(kit);
    const r = mod.XYWHRect(10, 20, 100, 50);
    expect(r.x).toBe(10);
    expect(r.y).toBe(20);
    expect(r.width).toBe(100);
    expect(r.height).toBe(50);
  });

  it('XYWHRect.setXYWH mutates in place', () => {
    const mod = createWebSkiaModule(kit);
    const r = mod.XYWHRect(0, 0, 1, 1);
    r.setXYWH(5, 6, 7, 8);
    expect(r.x).toBe(5);
    expect(r.y).toBe(6);
    expect(r.width).toBe(7);
    expect(r.height).toBe(8);
  });

  it('RSXform carries readable scos/ssin/tx/ty fields', () => {
    const mod = createWebSkiaModule(kit);
    const xf = mod.RSXform(1, 0, 10, 20);
    expect(xf.scos).toBe(1);
    expect(xf.ssin).toBe(0);
    expect(xf.tx).toBe(10);
    expect(xf.ty).toBe(20);
  });

  it('RSXform.set mutates in place', () => {
    const mod = createWebSkiaModule(kit);
    const xf = mod.RSXform(0, 0, 0, 0);
    xf.set(2, 3, 4, 5);
    expect(xf.scos).toBe(2);
    expect(xf.ssin).toBe(3);
    expect(xf.tx).toBe(4);
    expect(xf.ty).toBe(5);
  });

  /**
   * Real-pixel conformance, once per way of building the renderer: a 4×4
   * solid-red atlas sprite is scaled to 8×8 at (10,4) on a 32×32 black frame,
   * and every pixel of the frame is read back.
   *
   * The offset is non-zero and differs per axis, and the sprite is scaled, so a
   * dropped or swapped translation, or a sprite drawn at its 4×4 source size,
   * each leave some pixel of the wrong colour.
   */
  const FRAME_RENDERER_FACTORIES: [string, (k: CanvasKit) => FrameRenderer][] = [
    [
      'createFrameRenderer(createWebSkiaModule(kit))',
      (k) => createFrameRenderer(createWebSkiaModule(k)),
    ],
    ['createWebFrameRenderer(kit)', (k) => createWebFrameRenderer(k)],
  ];

  for (const [name, makeRenderer] of FRAME_RENDERER_FACTORIES) {
    it(`${name}: drawAtlas fills exactly the destination rect with the sprite's colour`, () => {
      const FRAME = 32;
      const DST_X = 10;
      const DST_Y = 4;
      const DST_SIZE = 8;

      const atlasImage = solidImage(kit, 4, 4, [1, 0, 0, 1]);
      const renderer = makeRenderer(kit);
      renderer.beginFrame(FRAME, FRAME, 0, 1);
      renderer.drawAtlas(atlasImage, [
        spriteCmd(atlasImage, {
          srcW: 4,
          srcH: 4,
          dstX: DST_X,
          dstY: DST_Y,
          dstW: DST_SIZE,
          dstH: DST_SIZE,
        }),
      ]);
      const pic = renderer.endFrame();
      expect(pic).not.toBeNull();
      if (!pic) return;
      const raster = rasterize(kit, pic, FRAME, FRAME, [0, 0, 0, 1]);

      const wrong: string[] = [];
      for (let row = 0; row < FRAME; row++) {
        for (let col = 0; col < FRAME; col++) {
          const inside =
            col >= DST_X && col < DST_X + DST_SIZE && row >= DST_Y && row < DST_Y + DST_SIZE;
          const expected = inside ? RED : BLACK;
          const actual = raster.at(col, row);
          if (actual.join() !== expected.join()) wrong.push(`(${col},${row}) is ${actual.join()}`);
        }
      }
      expect(wrong).toEqual([]);
    });
  }

  /**
   * Camera-rotation contract (degrees), through this package's own adapter:
   * `createWebSurface` wraps a CPU surface (handed over in place of the WebGL
   * one), `Renderer.applyCamera` drives its `CanvasLike`, the camera is rotated
   * 90° (π/2), a red bar is drawn along camera +x, and the pixels are read back.
   * A correct radians→degrees conversion lands the bar a full 90° away from +x;
   * radians taken as degrees (~-1.57°) would leave it near +x.
   */
  it('camera rotation through createWebSurface renders into the rotated quadrant (degrees contract)', () => {
    const W = 32;
    const H = 32;
    const cpuSurface = kit.MakeSurface(W, H);
    expect(cpuSurface).not.toBeNull();
    if (!cpuSurface) return;
    const surfaceKit = {
      ColorSpace: kit.ColorSpace,
      GetWebGLContext: () => 1,
      MakeWebGLContext: () => ({ delete: () => {} }),
      MakeOnScreenGLSurface: () => cpuSurface,
      deleteContext: () => {},
    } as unknown as CanvasKit;
    const surface = createWebSurface(surfaceKit, {} as HTMLCanvasElement);
    expect(surface).not.toBeNull();
    if (!surface) return;

    surface.canvas.clear(0xff000000);

    // Rotate the camera 90° about the viewport center, zoom 1, camera at origin.
    const renderer = new Renderer();
    renderer.setCanvas(surface.canvas);
    renderer.applyCamera(0, 0, 1, Math.PI / 2, W, H);

    // Red bar along camera-space +x (local x∈[6,14], y∈[-2,2]).
    const paint = new kit.Paint();
    paint.setColor(kit.Color4f(1, 0, 0, 1));
    surface.ckCanvas.drawRect(kit.XYWHRect(6, -2, 8, 4), paint);
    surface.flush();

    const snapshot = cpuSurface.makeImageSnapshot();
    const raster = readRaster(kit, snapshot);

    // The un-rotated +x location must be black — it is red only if the rotation
    // were ~0° (radians taken as degrees). Sign-independent.
    expect(raster.at(26, 16)[0]).toBeLessThan(60);

    // Rotated a full 90°: the bar lands off the +x axis, at (col≈16, row≈6).
    const [r, g, b] = raster.at(16, 6);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeLessThan(60);
    expect(b).toBeLessThan(60);

    snapshot.delete();
    paint.delete();
    surface.dispose();
  });

  /**
   * A water sprite is drawn as a rect carrying the WATER_SKSL shader, not as
   * atlas texels, and the CPU rasterizer runs that shader. The atlas frame is an
   * opaque magenta, which the shader never produces: it mixes the water colour
   * toward the foam colour, so at these wave settings the frame holds both pure
   * ends of that mix.
   */
  it("water effect rasterizes the shader's water and foam colours, never the atlas texels", () => {
    const W = 32;
    const H = 32;
    const atlasImage = solidImage(kit, W, H, [1, 0, 1, 1]);
    const renderer = createFrameRenderer(createWebSkiaModule(kit));

    renderer.beginFrame(W, H, 1, 1);
    renderer.drawAtlas(atlasImage, [
      spriteCmd(atlasImage, {
        srcW: W,
        srcH: H,
        dstW: W,
        dstH: H,
        effect: water({ r: 0.1, g: 0.4, b: 0.9, a: 1 }, { r: 1, g: 1, b: 1, a: 1 }, 2.0, 0.15),
      }),
    ]);
    const pic = renderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return;
    const raster = rasterize(kit, pic, W, H, [0, 0, 0, 1]);

    const seen = new Set<string>();
    for (let row = 0; row < H; row++) {
      for (let col = 0; col < W; col++) {
        const [r, g, b, a] = raster.at(col, row);
        seen.add([r, g, b, a].join());
        // Every pixel lies on the water→foam mix: no channel below the water
        // colour's, where magenta has green 0, and fully opaque.
        expect(r).toBeGreaterThanOrEqual(25);
        expect(g).toBeGreaterThanOrEqual(101);
        expect(b).toBeGreaterThanOrEqual(229);
        expect(a).toBe(255);
      }
    }
    // (0.1, 0.4, 0.9) and (1, 1, 1) as bytes.
    expect(seen.has('26,102,230,255')).toBe(true);
    expect(seen.has('255,255,255,255')).toBe(true);
  });

  /**
   * Water shader animation: each `beginFrame(time)` reaches the `time` uniform
   * of that frame's CanvasKit `makeShader` call.
   *
   * The spy wraps the real `RuntimeEffect.Make`, so the SkSL is compiled by
   * CanvasKit and the slot of `time` is read from the compiled effect's own
   * reflection rather than copied from the shader source.
   */
  it("water shader time uniform carries each frame's beginFrame time", () => {
    const W = 32;
    const H = 32;
    const atlasImage = solidImage(kit, W, H, [0.1, 0.4, 0.9, 1]);

    const waterUniforms: number[][] = [];
    let timeSlot = -1;
    const spyKit: CanvasKit = {
      ...kit,
      RuntimeEffect: {
        ...kit.RuntimeEffect,
        Make: (sksl: string) => {
          const real = kit.RuntimeEffect.Make(sksl);
          if (!real || sksl !== WATER_SKSL) return real;
          for (let i = 0; i < real.getUniformCount(); i++) {
            if (real.getUniformName(i) === 'time') timeSlot = real.getUniform(i).slot;
          }
          const orig = real.makeShader.bind(real) as typeof real.makeShader;
          real.makeShader = (uniforms: Parameters<typeof orig>[0]) => {
            waterUniforms.push(Array.from(uniforms as ArrayLike<number>));
            return orig(uniforms);
          };
          return real;
        },
      },
    };

    const renderer = createFrameRenderer(createWebSkiaModule(spyKit));
    const waterCmd = () =>
      spriteCmd(atlasImage, {
        srcW: W,
        srcH: H,
        dstW: W,
        dstH: H,
        effect: water({ r: 0.1, g: 0.4, b: 0.9, a: 1 }, { r: 1, g: 1, b: 1, a: 1 }, 2.0, 0.15),
      });

    renderer.beginFrame(W, H, 1.0, 1);
    renderer.drawAtlas(atlasImage, [waterCmd()]);
    renderer.endFrame();

    renderer.beginFrame(W, H, 3.5, 1);
    renderer.drawAtlas(atlasImage, [waterCmd()]);
    renderer.endFrame();

    expect(timeSlot).toBeGreaterThanOrEqual(0);
    // One water sprite per frame: one shader per frame.
    expect(waterUniforms).toHaveLength(2);
    expect(waterUniforms[0]?.[timeSlot]).toBeCloseTo(1.0);
    expect(waterUniforms[1]?.[timeSlot]).toBeCloseTo(3.5);
  });

  /**
   * Additive blend parity: draws a solid-blue full-frame sprite with normal blend,
   * then a solid-red full-frame sprite with additive blend on the same frame.
   *
   * With additive (Plus): dst=(0,0,255) + src=(255,0,0) → pixel ≈ (255,0,255) — both
   * R and B channels are high (magenta).
   * With SrcOver (the bug): dst is replaced → pixel ≈ (255,0,0) — B channel is low.
   *
   * The blue channel surviving distinguishes additive from the SrcOver fallback.
   */
  it('additive blend pixel is brighter than SrcOver (blue channel survives red additive)', () => {
    const W = 32;
    const H = 32;
    const blueImage = solidImage(kit, W, H, [0, 0, 1, 1]);
    const redImage = solidImage(kit, W, H, [1, 0, 0, 1]);
    const renderer = createFrameRenderer(createWebSkiaModule(kit));

    renderer.beginFrame(W, H, 0, 1);
    renderer.drawAtlas(blueImage, [spriteCmd(blueImage, { srcW: W, srcH: H, dstW: W, dstH: H })]);
    renderer.drawAtlas(redImage, [
      spriteCmd(redImage, { srcW: W, srcH: H, dstW: W, dstH: H, blend: 'additive' }),
    ]);
    const pic = renderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return;
    const raster = rasterize(kit, pic, W, H, [0, 0, 0, 1]);

    // Centre pixel must be ~magenta: R high (red additive applied), B high (blue survived).
    const [r, , b] = raster.at(16, 16);
    expect(r).toBeGreaterThan(200); // red from the additive sprite
    expect(b).toBeGreaterThan(200); // blue from the base sprite survived (additive, not SrcOver)
  });

  /**
   * Renders one padded sprite — an 8×8 atlas, transparent except an opaque red
   * 4×4 at (2,2) — through `createFrameRenderer` with `effect`, onto a target
   * cleared to transparent.
   *
   * Shared by the tint/flash tests below (ADR-0009): a colour filter runs on
   * every pixel of the quad, so the padding is where SrcOver (paints the
   * constant) and SrcATop (keeps the art's alpha) differ.
   */
  function renderPaddedSpriteWithEffect(effect: AnySpriteEffect): Raster | null {
    const W = 8;
    const H = 8;
    const atlasImage = makeImage(kit, W, H, (canvas) => {
      canvas.clear(kit.Color4f(0, 0, 0, 0));
      const redPaint = new kit.Paint();
      redPaint.setColor(kit.Color4f(1, 0, 0, 1));
      canvas.drawRect(kit.XYWHRect(2, 2, 4, 4), redPaint);
      redPaint.delete();
    });
    const renderer = createFrameRenderer(createWebSkiaModule(kit));

    renderer.beginFrame(W, H, 0, 1);
    renderer.drawAtlas(atlasImage, [
      spriteCmd(atlasImage, { srcW: W, srcH: H, dstW: W, dstH: H, effect }),
    ]);
    const pic = renderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return null;
    return rasterize(kit, pic, W, H, [0, 0, 0, 0]);
  }

  it('flash keeps transparent padding transparent and lerps opaque pixels toward the flash colour', () => {
    const raster = renderPaddedSpriteWithEffect({
      type: 'flash',
      color: { r: 1, g: 1, b: 1, a: 1 },
      duration: 1,
      elapsed: 0.5,
    });
    expect(raster).not.toBeNull();
    if (!raster) return;

    // Padding: outside the quad's art (0,0) and inside the quad but outside
    // the art (1,1). SrcOver would paint both white at alpha 128.
    expect(raster.at(0, 0)[3]).toBe(0);
    expect(raster.at(1, 1)[3]).toBe(0);

    // Opaque centre: red lerped halfway to white, alpha untouched.
    const [r, g, b, a] = raster.at(3, 3);
    expect(Math.abs(r - 255)).toBeLessThanOrEqual(2);
    expect(Math.abs(g - 128)).toBeLessThanOrEqual(2);
    expect(Math.abs(b - 128)).toBeLessThanOrEqual(2);
    expect(a).toBe(255);
  });

  it('tint keeps transparent padding transparent and lerps opaque pixels toward the tint colour', () => {
    const raster = renderPaddedSpriteWithEffect({
      type: 'tint',
      color: { r: 0, g: 0, b: 1, a: 1 },
      amount: 0.5,
    });
    expect(raster).not.toBeNull();
    if (!raster) return;

    expect(raster.at(0, 0)[3]).toBe(0);
    expect(raster.at(1, 1)[3]).toBe(0);

    // Opaque centre: red lerped halfway to blue, alpha untouched.
    const [r, g, b, a] = raster.at(3, 3);
    expect(Math.abs(r - 128)).toBeLessThanOrEqual(2);
    expect(g).toBeLessThanOrEqual(2);
    expect(Math.abs(b - 128)).toBeLessThanOrEqual(2);
    expect(a).toBe(255);
  });

  /**
   * Outline: the silhouette is drawn through a SrcIn colour filter (r = s·da) at
   * eight 1 px offsets, then the sprite on top. A half-transparent outline colour
   * separates the blend modes on the ring: SrcIn leaves pure green, SrcATop
   * (r = s·da + d·(1−sa)) would carry half of the art's red into it, and SrcOver
   * would paint the padding too.
   */
  it('outline rings the art in the outline colour only, and leaves the art itself untouched', () => {
    const raster = renderPaddedSpriteWithEffect({
      type: 'outline',
      color: { r: 0, g: 1, b: 0, a: 0.5 },
      width: 1,
    });
    expect(raster).not.toBeNull();
    if (!raster) return;

    // (1,3) is one pixel left of the art: fully under the copy shifted left by 1,
    // partly under the two diagonal copies, so its alpha is at least the colour's 0.5.
    const [r, g, b, a] = raster.at(1, 3);
    expect(r).toBeLessThanOrEqual(2);
    expect(g).toBeGreaterThanOrEqual(253);
    expect(b).toBeLessThanOrEqual(2);
    expect(a).toBeGreaterThanOrEqual(126);

    // The sprite is drawn last, over its own silhouette.
    expect(raster.at(3, 3)).toEqual([255, 0, 0, 255]);
    // No copy is shifted by more than 1 px, so the corner stays empty.
    expect(raster.at(0, 0)[3]).toBe(0);
  });

  it('grayscale at amount 1 turns opaque red into its Rec. 601 luma and keeps the padding transparent', () => {
    const raster = renderPaddedSpriteWithEffect({ type: 'grayscale', amount: 1 });
    expect(raster).not.toBeNull();
    if (!raster) return;

    // Luma of (1, 0, 0) is 0.299 → 76 on every channel.
    const [r, g, b, a] = raster.at(3, 3);
    expect(Math.abs(r - 76)).toBeLessThanOrEqual(2);
    expect(Math.abs(g - 76)).toBeLessThanOrEqual(2);
    expect(Math.abs(b - 76)).toBeLessThanOrEqual(2);
    expect(a).toBe(255);
    expect(raster.at(1, 1)[3]).toBe(0);
  });

  it('drop-shadow draws a copy in the shadow colour at the offset, beneath the sprite', () => {
    // The art covers columns 2-5 and rows 2-5; shifted right by 2 the shadow covers columns 4-7.
    const raster = renderPaddedSpriteWithEffect({
      type: 'drop-shadow',
      offsetX: 2,
      offsetY: 0,
      blur: 0,
      color: { r: 0, g: 0, b: 1, a: 1 },
    });
    expect(raster).not.toBeNull();
    if (!raster) return;

    expect(raster.at(6, 3)).toEqual([0, 0, 255, 255]);
    expect(raster.at(7, 5)).toEqual([0, 0, 255, 255]);
    // Where both land, the sprite is on top.
    expect(raster.at(5, 3)).toEqual([255, 0, 0, 255]);
    expect(raster.at(2, 3)).toEqual([255, 0, 0, 255]);
    // Nothing below the art (an x-only offset), nothing left of it.
    expect(raster.at(6, 6)[3]).toBe(0);
    expect(raster.at(3, 6)[3]).toBe(0);
    expect(raster.at(1, 3)[3]).toBe(0);
  });

  /**
   * flipX parity: a 4×4 atlas where the left half is red and right half is green.
   * Drawing with flipX=true must swap which half appears red in the destination.
   *
   * Destination pixel (col=0, row=2) — leftmost column:
   *   flipX correct → green (was right half in source)
   *   flipX ignored → red   (was left half in source — the bug)
   *
   * Destination pixel (col=3, row=2) — rightmost column:
   *   flipX correct → red   (was left half in source)
   *   flipX ignored → green (was right half — the bug)
   */
  it('flipX swaps which half of the atlas reads as red vs green', () => {
    const W = 4;
    const H = 4;

    // Build a 4×4 atlas: left 2 columns red, right 2 columns green.
    const atlasImage = makeImage(kit, W, H, (canvas) => {
      canvas.clear(kit.Color4f(0, 0, 0, 1));
      const redPaint = new kit.Paint();
      redPaint.setColor(kit.Color4f(1, 0, 0, 1));
      canvas.drawRect(kit.XYWHRect(0, 0, 2, H), redPaint);
      const greenPaint = new kit.Paint();
      greenPaint.setColor(kit.Color4f(0, 1, 0, 1));
      canvas.drawRect(kit.XYWHRect(2, 0, 2, H), greenPaint);
      redPaint.delete();
      greenPaint.delete();
    });
    const renderer = createFrameRenderer(createWebSkiaModule(kit));

    renderer.beginFrame(W, H, 0, 1);
    renderer.drawAtlas(atlasImage, [
      spriteCmd(atlasImage, { srcW: W, srcH: H, dstW: W, dstH: H, stretch: true, flipX: true }),
    ]);
    const pic = renderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return;
    const raster = rasterize(kit, pic, W, H, [0, 0, 0, 1]);

    // Left column (col=0): after flipX, this was the right (green) half of the source.
    const left = raster.at(0, 2);
    expect(left[1]).toBeGreaterThan(200); // green — flipX moved the green half to the left
    expect(left[0]).toBeLessThan(50); // not red

    // Right column (col=3): after flipX, this was the left (red) half of the source.
    const right = raster.at(3, 2);
    expect(right[0]).toBeGreaterThan(200); // red — flipX moved the red half to the right
    expect(right[1]).toBeLessThan(50); // not green
  });

  /**
   * Draws a 2×1 image — one black texel, then one white — scaled ×4 onto an
   * 8×4 frame through `createFrameRenderer(createWebSkiaModule(kit))`, on the
   * atlas path (`stretch: false`) or the stretch path (`stretch: true`), with
   * or without a `setImageSampling` call, and returns row 0's red channel per
   * column. Nearest sampling gives a hard edge at column 4; linear sampling
   * blends across the middle columns.
   */
  function renderTwoTexelRow(sampling: ImageSampling | undefined, stretch: boolean): number[] {
    const W = 8;
    const H = 4;

    const ckImage = kit.MakeImage(
      {
        width: 2,
        height: 1,
        alphaType: kit.AlphaType.Unpremul,
        colorType: kit.ColorType.RGBA_8888,
        colorSpace: kit.ColorSpace.SRGB,
      },
      new Uint8Array([0, 0, 0, 255, 255, 255, 255, 255]),
      8,
    );
    expect(ckImage).not.toBeNull();
    if (!ckImage) return [];
    const image = ckImage as unknown as SpriteImage;

    const renderer = createFrameRenderer(createWebSkiaModule(kit));
    if (sampling !== undefined) renderer.setImageSampling(image, sampling);

    renderer.beginFrame(W, H, 0, 1);
    renderer.drawAtlas(image, [spriteCmd(image, { srcW: 2, srcH: 1, dstW: W, dstH: H, stretch })]);
    const pic = renderer.endFrame();
    expect(pic).not.toBeNull();
    if (!pic) return [];
    const raster = rasterize(kit, pic, W, H, [0, 0, 0, 1]);
    ckImage.delete();

    const reds: number[] = [];
    for (let col = 0; col < W; col++) reds.push(raster.at(col, 0)[0]);
    return reds;
  }

  const HARD_EDGE = [0, 0, 0, 0, 255, 255, 255, 255];

  /** True when at least one column holds an interpolated value, neither black nor white. */
  function blends(reds: number[]): boolean {
    return reds.some((v) => v > 10 && v < 245);
  }

  it('setImageSampling nearest on the atlas path gives a hard edge', () => {
    expect(renderTwoTexelRow('nearest', false)).toEqual(HARD_EDGE);
  });

  it('setImageSampling linear on the stretch path blends', () => {
    const reds = renderTwoTexelRow('linear', true);
    expect(reds).toHaveLength(8);
    expect(blends(reds)).toBe(true);
  });

  it("an unset image blends on the atlas path (CanvasKit drawAtlas's default)", () => {
    const reds = renderTwoTexelRow(undefined, false);
    expect(reds).toHaveLength(8);
    expect(blends(reds)).toBe(true);
  });

  it("an unset image gives a hard edge on the stretch path (CanvasKit drawImageRect's default)", () => {
    expect(renderTwoTexelRow(undefined, true)).toEqual(HARD_EDGE);
  });
});
