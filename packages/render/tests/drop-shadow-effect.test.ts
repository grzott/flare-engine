/**
 * The drop-shadow sprite effect on the frame renderer: the image filter it
 * builds from the module's optional `ImageFilter`, and the plain draw it falls
 * back to on a module without one.
 */
import { describe, expect, it } from 'bun:test';
import type { FrameRenderer } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { dropShadow } from '../src/sprite-effects.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type SkiaRecording,
} from './support/recording-skia.js';

interface DropShadowFilter {
  dx: number;
  dy: number;
  sigmaX: number;
  sigmaY: number;
  /** The colour's four floats, copied at call time — the renderer reuses the buffer. */
  color: number[];
  input: null;
}

function setup(imageFilter: boolean): {
  renderer: FrameRenderer;
  rec: SkiaRecording;
  filters: DropShadowFilter[];
} {
  const { module, rec } = makeRecordingSkia();
  const filters: DropShadowFilter[] = [];
  if (imageFilter) {
    module.ImageFilter = {
      MakeDropShadow(dx, dy, sigmaX, sigmaY, color, input) {
        const filter = { dx, dy, sigmaX, sigmaY, color: Array.from(color), input };
        filters.push(filter);
        return filter;
      },
    };
  }
  return { renderer: createFrameRenderer(module), rec, filters };
}

const SHADOW = { r: 0, g: 0, b: 0, a: 0.5 };

describe('drop-shadow effect', () => {
  it('sets a MakeDropShadow filter carrying the offset, the blur as both sigmas, and the colour', () => {
    const { renderer, rec, filters } = setup(true);
    renderer.beginFrame(800, 600);
    const effect = dropShadow({ color: SHADOW, offsetX: 3, offsetY: 8, blur: 5 });
    renderer.drawAtlas(mockImage(), [makeCommand({ effect })]);

    // The colour's alpha is the shadow's opacity.
    expect(filters).toEqual([
      { dx: 3, dy: 8, sigmaX: 5, sigmaY: 5, color: [0, 0, 0, 0.5], input: null },
    ]);
    const draw = callsOf(rec, 'drawAtlas')[0];
    expect(draw?.paintState?.imageFilter).toBe(filters[0]);
    expect(draw?.paint).not.toBe(rec.paints[0]);
  });

  it('draws sprite and shadow in a single drawAtlas per run', () => {
    const { renderer, rec } = setup(true);
    renderer.beginFrame(800, 600);
    const effect = dropShadow({ color: SHADOW, offsetX: 0, offsetY: 6, blur: 4 });
    renderer.drawAtlas(mockImage(), [makeCommand({ effect }), makeCommand({ effect })]);
    expect(callsOf(rec, 'drawAtlas')).toHaveLength(1);
  });

  it('reuses one paint across frames and rebuilds the filter per draw', () => {
    const { renderer, rec, filters } = setup(true);
    const effect = dropShadow({ color: SHADOW, offsetX: 0, offsetY: 6, blur: 4 });
    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect })]);
    const paintsAfterFirst = rec.factoryCalls.paint;
    renderer.endFrame();
    renderer.beginFrame(800, 600);
    renderer.drawAtlas(mockImage(), [makeCommand({ effect })]);
    renderer.endFrame();
    expect(rec.factoryCalls.paint).toBe(paintsAfterFirst);
    expect(filters).toHaveLength(2);
  });

  it('a module without ImageFilter draws the plain sprite with the default paint', () => {
    const { renderer, rec } = setup(false);
    renderer.beginFrame(800, 600);
    const effect = dropShadow({ color: SHADOW, offsetX: 0, offsetY: 6, blur: 4 });
    renderer.drawAtlas(mockImage(), [makeCommand({ effect })]);
    const draws = callsOf(rec, 'drawAtlas');
    expect(draws).toHaveLength(1);
    expect(draws[0]?.paint).toBe(rec.paints[0]);
    expect(draws[0]?.paintState?.imageFilter).toBeUndefined();
  });
});
