/**
 * The plain atlas path: one `drawAtlas` per run, fed from a pool of rects and
 * transforms that grows to the longest run seen, drawn with the default paint
 * at the run's alpha.
 */
import { describe, expect, it } from 'bun:test';
import type { FrameRenderer } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type SkiaRecording,
} from './support/recording-skia.js';

function beginFrame(): { renderer: FrameRenderer; rec: SkiaRecording } {
  const { module, rec } = makeRecordingSkia();
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(800, 600);
  return { renderer, rec };
}

describe('frame renderer atlas path — source rect and transform', () => {
  it('copies the source rect and writes an unrotated RSXform of scale dstW/srcW at (dstX, dstY)', () => {
    const { renderer, rec } = beginFrame();
    renderer.drawAtlas(mockImage(), [
      makeCommand({
        srcX: 10,
        srcY: 20,
        srcW: 32,
        srcH: 48,
        dstX: 100,
        dstY: 200,
        dstW: 64,
        dstH: 96,
      }),
    ]);
    const draws = callsOf(rec, 'drawAtlas');
    expect(draws).toHaveLength(1);
    expect(draws[0]?.srcs).toEqual([{ x: 10, y: 20, width: 32, height: 48 }]);
    expect(draws[0]?.xforms).toEqual([{ scos: 2, ssin: 0, tx: 100, ty: 200 }]);
  });
});

describe('frame renderer atlas path — rect and transform pool', () => {
  it('grows to the run length once, then a run of the same length creates nothing', () => {
    const { renderer, rec } = beginFrame();
    renderer.drawAtlas(mockImage(), [makeCommand(), makeCommand(), makeCommand()]);
    // The recording-bounds rect plus three pooled source rects.
    expect(rec.factoryCalls.rect).toBe(4);
    expect(rec.factoryCalls.xform).toBe(3);

    renderer.drawAtlas(mockImage(), [makeCommand(), makeCommand(), makeCommand()]);
    expect(rec.factoryCalls.rect).toBe(4);
    expect(rec.factoryCalls.xform).toBe(3);
  });

  it('a longer later run grows the pool by the difference only', () => {
    const { renderer, rec } = beginFrame();
    renderer.drawAtlas(mockImage(), [makeCommand()]);
    expect(rec.factoryCalls.rect).toBe(2);
    renderer.drawAtlas(mockImage(), [makeCommand(), makeCommand(), makeCommand()]);
    expect(rec.factoryCalls.rect).toBe(4);
    expect(rec.factoryCalls.xform).toBe(3);
  });
});

describe('frame renderer atlas path — paint', () => {
  it('a run with no effect draws with the default paint: no colour filter, no shader', () => {
    const { renderer, rec } = beginFrame();
    renderer.drawAtlas(mockImage(), [makeCommand(), makeCommand()]);
    const draw = callsOf(rec, 'drawAtlas')[0];
    expect(draw?.paint).toBe(rec.paints[0]);
    expect(draw?.paintState?.colorFilter).toBeUndefined();
    expect(draw?.paintState?.shader).toBeUndefined();
  });

  for (const alpha of [1, 0.5, 0]) {
    it(`alpha ${alpha}: the paint is at ${alpha} when drawAtlas is called`, () => {
      const { renderer, rec } = beginFrame();
      renderer.drawAtlas(mockImage(), [makeCommand({ alpha })]);
      const draws = callsOf(rec, 'drawAtlas');
      expect(draws).toHaveLength(1);
      expect(draws[0]?.paintState?.alpha).toBe(alpha);
    });
  }

  it('the paint is back at alpha 1 once the draw has returned', () => {
    const { renderer, rec } = beginFrame();
    renderer.drawAtlas(mockImage(), [makeCommand({ alpha: 0.3 })]);
    const draw = callsOf(rec, 'drawAtlas')[0];
    expect(draw?.paintState?.alpha).toBe(0.3);
    expect(draw?.paint?.state.alpha).toBe(1);
  });
});
