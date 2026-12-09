/**
 * The colour-filter sprite effects on the atlas path — tint, flash, grayscale
 * and outline: the filter each one builds, the paint it is set on, and when
 * that paint is created. The filter's blend mode alone is pinned in
 * `effect-blend-mode.test.ts`.
 */
import { describe, expect, it } from 'bun:test';
import type { FrameRenderer } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { type FlashEffect, grayscale, outline, tint } from '../src/sprite-effects.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type SkiaRecording,
} from './support/recording-skia.js';

interface BlendFilter {
  /** The object `MakeBlend` returned. */
  filter: unknown;
  /** The colour's four floats, copied at call time — the renderer reuses the buffer. */
  color: number[];
  mode: number;
}

interface MatrixFilter {
  filter: unknown;
  matrix: number[];
}

function setup(): {
  renderer: FrameRenderer;
  rec: SkiaRecording;
  blends: BlendFilter[];
  matrices: MatrixFilter[];
} {
  const { module, rec } = makeRecordingSkia();
  const blends: BlendFilter[] = [];
  const matrices: MatrixFilter[] = [];
  const inner = module.ColorFilter;
  module.ColorFilter = {
    MakeBlend(color, mode) {
      const filter = inner.MakeBlend(color, mode);
      blends.push({ filter, color: Array.from(color), mode });
      return filter;
    },
    MakeMatrix(matrix) {
      const filter = inner.MakeMatrix(matrix);
      matrices.push({ filter, matrix: matrix.slice() });
      return filter;
    },
  };
  return { renderer: createFrameRenderer(module), rec, blends, matrices };
}

const WHITE = { r: 1, g: 1, b: 1, a: 1 };
const RED = { r: 1, g: 0, b: 0, a: 1 };

describe('tint', () => {
  it('builds one SrcATop blend filter per run, its alpha the tint amount, on a paint of its own', () => {
    const { renderer, rec, blends } = setup();
    renderer.beginFrame(800, 600);
    const effect = tint({ r: 1, g: 0.5, b: 0.25, a: 1 }, 0.4);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect }), makeCommand({ effect })]);

    expect(blends).toHaveLength(1);
    const blend = blends[0]!;
    expect(blend.color[0]).toBeCloseTo(1);
    expect(blend.color[1]).toBeCloseTo(0.5);
    expect(blend.color[2]).toBeCloseTo(0.25);
    expect(blend.color[3]).toBeCloseTo(0.4);
    expect(blend.mode).toBe(9);

    const draw = callsOf(rec, 'drawAtlas')[0];
    expect(draw?.paintState?.colorFilter).toBe(blend.filter);
    expect(draw?.paint).not.toBe(rec.paints[0]);
  });
});

describe('flash', () => {
  it('scales the filter alpha by the remaining fraction: 1 at elapsed 0, 0.5 halfway', () => {
    const { renderer, blends } = setup();
    renderer.beginFrame(800, 600);
    const start: FlashEffect = { type: 'flash', color: WHITE, duration: 1, elapsed: 0 };
    const halfway: FlashEffect = { type: 'flash', color: WHITE, duration: 1, elapsed: 0.5 };
    renderer.drawAtlas(mockImage(), [makeCommand({ effect: start })]);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect: halfway })]);

    expect(blends).toHaveLength(2);
    expect(blends[0]?.color[3]).toBeCloseTo(1);
    expect(blends[1]?.color[3]).toBeCloseTo(0.5);
    expect(blends.map((blend) => blend.mode)).toEqual([9, 9]);
  });
});

describe('grayscale', () => {
  it('amount 1: a 20-float matrix whose red row is the luma weights, alpha row untouched', () => {
    const { renderer, rec, matrices } = setup();
    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect: grayscale(1) })]);

    expect(matrices).toHaveLength(1);
    const matrix = matrices[0]!.matrix;
    expect(matrix).toHaveLength(20);
    expect(matrix[0]).toBeCloseTo(0.299);
    expect(matrix[1]).toBeCloseTo(0.587);
    expect(matrix[2]).toBeCloseTo(0.114);
    expect(matrix[18]).toBe(1);
    expect(callsOf(rec, 'drawAtlas')[0]?.paintState?.colorFilter).toBe(matrices[0]!.filter);
  });

  it('amount 0: the rgb rows are the identity', () => {
    const { renderer, matrices } = setup();
    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect: grayscale(0) })]);

    const matrix = matrices[0]!.matrix;
    expect(matrix[0]).toBeCloseTo(1);
    expect(matrix[6]).toBeCloseTo(1);
    expect(matrix[12]).toBeCloseTo(1);
  });
});

describe('outline', () => {
  it('draws 8 silhouette passes with one SrcIn filter, then the sprite with the default paint', () => {
    const { renderer, rec, blends } = setup();
    renderer.beginFrame(800, 600);
    const effect = outline({ r: 0, g: 1, b: 0, a: 1 }, 2);
    renderer.drawAtlas(mockImage(), [makeCommand({ dstX: 50, dstY: 50, effect })]);

    // The outline paint is reused for all eight passes, so one filter is built.
    expect(blends).toHaveLength(1);
    expect(blends[0]?.mode).toBe(5);

    const draws = callsOf(rec, 'drawAtlas');
    expect(draws).toHaveLength(9);
    for (const pass of draws.slice(0, 8)) {
      expect(pass.paintState?.colorFilter).toBe(blends[0]!.filter);
    }

    const main = draws[8]!;
    expect(main.paint).toBe(rec.paints[0]);
    expect(main.paintState?.colorFilter).toBeUndefined();
    expect(main.xforms).toEqual([{ scos: 1, ssin: 0, tx: 50, ty: 50 }]);

    // The four cardinal passes sit one outline width from the sprite.
    const offsets = draws.slice(0, 8).map((pass) => {
      const xf = pass.xforms![0]!;
      return `${Math.round((xf.tx - 50) * 10) / 10},${Math.round((xf.ty - 50) * 10) / 10}`;
    });
    expect(offsets).toContain('2,0');
    expect(offsets).toContain('-2,0');
    expect(offsets).toContain('0,2');
    expect(offsets).toContain('0,-2');
  });
});

describe('effect paints', () => {
  it('are created on first use, one per effect type', () => {
    const { renderer, rec } = setup();
    expect(rec.factoryCalls.paint).toBe(1);

    renderer.beginFrame(800, 600);
    const tintFx = tint(RED, 0.5);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect: tintFx })]);
    expect(rec.factoryCalls.paint).toBe(2);

    renderer.drawAtlas(mockImage(), [makeCommand({ effect: tintFx })]);
    expect(rec.factoryCalls.paint).toBe(2);

    renderer.drawAtlas(mockImage(), [makeCommand({ effect: grayscale(1) })]);
    expect(rec.factoryCalls.paint).toBe(3);
  });

  it('a second frame of the same shape creates no paint, rect or transform', () => {
    const { renderer, rec } = setup();
    const effect = tint(RED, 0.5);

    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect }), makeCommand({ effect })]);
    renderer.endFrame();
    const { paint, rect, xform } = rec.factoryCalls;

    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect }), makeCommand({ effect })]);
    renderer.endFrame();
    expect(rec.factoryCalls.paint).toBe(paint);
    expect(rec.factoryCalls.rect).toBe(rect);
    expect(rec.factoryCalls.xform).toBe(xform);
  });
});
