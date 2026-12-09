import { describe, expect, it } from 'bun:test';
import { createFrameRenderer } from '../src/frame-renderer.js';
import { callsOf, makeRecordingSkia } from './support/recording-skia.js';

describe('frame renderer canvas.clear', () => {
  it('unpacks the 0xAARRGGBB colour into [r, g, b, a] for the recording canvas', () => {
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    renderer.beginFrame(64, 64);
    const f = (byte: number) => Math.fround(byte / 255);

    renderer.canvas.clear(0x80ff0000);
    renderer.canvas.clear(0xc0336699);

    expect(callsOf(rec, 'clear').map((call) => call.color)).toEqual([
      [1, 0, 0, f(0x80)],
      [f(0x33), f(0x66), f(0x99), f(0xc0)],
    ]);
  });
});
