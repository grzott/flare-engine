/**
 * The frame lifecycle: what the renderer creates up front, what
 * `beginFrame` hands the picture recorder, and what `endFrame` returns.
 */
import { describe, expect, it } from 'bun:test';
import type { FrameRenderer } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type RectSnapshot,
  type SkiaRecording,
} from './support/recording-skia.js';

interface RecorderLog {
  /** `PictureRecorder()` calls. */
  created: number;
  /** The bounds handed to each `beginRecording`, copied at call time. */
  bounds: RectSnapshot[];
  /** `finishRecordingAsPicture()` calls. */
  finished: number;
  /** What every `finishRecordingAsPicture()` returns. */
  picture: object;
}

function setup(): { renderer: FrameRenderer; rec: SkiaRecording; recorder: RecorderLog } {
  const { module, rec } = makeRecordingSkia();
  const recorder: RecorderLog = { created: 0, bounds: [], finished: 0, picture: {} };
  const makeRecorder = module.PictureRecorder;
  module.PictureRecorder = () => {
    recorder.created++;
    const inner = makeRecorder();
    return {
      beginRecording(bounds) {
        recorder.bounds.push({
          x: bounds.x,
          y: bounds.y,
          width: bounds.width,
          height: bounds.height,
        });
        return inner.beginRecording(bounds);
      },
      finishRecordingAsPicture() {
        recorder.finished++;
        return recorder.picture;
      },
    };
  };
  return { renderer: createFrameRenderer(module), rec, recorder };
}

describe('frame renderer — construction', () => {
  it('creates one paint, one picture recorder and one rect (the recording bounds) up front', () => {
    const { rec, recorder } = setup();
    expect(rec.factoryCalls.paint).toBe(1);
    expect(recorder.created).toBe(1);
    expect(rec.factoryCalls.rect).toBe(1);
    expect(rec.factoryCalls.xform).toBe(0);
  });
});

describe('frame renderer — before beginFrame', () => {
  it('drawAtlas starts no recording and draws nothing', () => {
    const { renderer, rec, recorder } = setup();
    renderer.drawAtlas(mockImage(), [makeCommand()]);
    expect(recorder.bounds).toEqual([]);
    expect(rec.calls).toEqual([]);
  });

  it('endFrame returns null and finishes no picture', () => {
    const { renderer, recorder } = setup();
    expect(renderer.endFrame()).toBeNull();
    expect(recorder.finished).toBe(0);
  });

  it('the canvas adapter accepts every call and forwards none', () => {
    const { renderer, rec } = setup();
    expect(() => renderer.canvas.save()).not.toThrow();
    expect(() => renderer.canvas.restore()).not.toThrow();
    expect(() => renderer.canvas.translate(10, 20)).not.toThrow();
    expect(() => renderer.canvas.scale(2, 2)).not.toThrow();
    expect(() => renderer.canvas.rotate(0.5, 0, 0)).not.toThrow();
    expect(() => renderer.canvas.clear(0xff000000)).not.toThrow();
    expect(rec.calls).toEqual([]);
  });
});

describe('frame renderer — beginFrame', () => {
  it('records into bounds of the viewport size', () => {
    const { renderer, recorder } = setup();
    renderer.beginFrame(800, 600);
    expect(recorder.bounds).toEqual([{ x: 0, y: 0, width: 800, height: 600 }]);
  });

  it('starts no recording when the viewport width or height is 0', () => {
    const { renderer, recorder } = setup();
    renderer.beginFrame(0, 600);
    expect(recorder.bounds).toEqual([]);
    expect(renderer.endFrame()).toBeNull();

    renderer.beginFrame(800, 0);
    expect(recorder.bounds).toEqual([]);
    expect(renderer.endFrame()).toBeNull();
  });

  it('pixelDensity 2 records into physical bounds (800×1200) and scales the canvas by (2, 2)', () => {
    const { renderer, rec, recorder } = setup();
    renderer.beginFrame(400, 600, 0, 2);
    expect(recorder.bounds).toEqual([{ x: 0, y: 0, width: 800, height: 1200 }]);
    expect(callsOf(rec, 'scale').map((call) => call.args)).toEqual([[2, 2]]);
  });

  it('without a pixelDensity the bounds are the logical size and the canvas is not scaled', () => {
    const { renderer, rec, recorder } = setup();
    renderer.beginFrame(400, 600);
    expect(recorder.bounds).toEqual([{ x: 0, y: 0, width: 400, height: 600 }]);
    expect(callsOf(rec, 'scale')).toEqual([]);
  });

  it('pixelDensity 1 keeps the logical bounds and does not scale the canvas', () => {
    const { renderer, rec, recorder } = setup();
    renderer.beginFrame(400, 600, 0, 1);
    expect(recorder.bounds).toEqual([{ x: 0, y: 0, width: 400, height: 600 }]);
    expect(callsOf(rec, 'scale')).toEqual([]);
  });
});

describe('frame renderer — endFrame', () => {
  it("returns the recorder's picture once, then null until the next beginFrame", () => {
    const { renderer, recorder } = setup();
    renderer.beginFrame(800, 600);
    expect(renderer.endFrame()).toBe(recorder.picture);
    expect(recorder.finished).toBe(1);
    expect(renderer.endFrame()).toBeNull();
    expect(recorder.finished).toBe(1);
  });
});
