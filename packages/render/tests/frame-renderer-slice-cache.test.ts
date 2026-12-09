import { describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { RectLike } from '../src/frame-renderer.js';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import {
  callsOf,
  makeCommand,
  makeRecordingSkia,
  type SkiaRecording,
} from './support/recording-skia.js';

/** The live array instances one drawAtlas call was handed — identity is what the cache is about. */
type AtlasCall = { srcs: RectLike[]; dsts: unknown[] };

function atlasCalls(rec: SkiaRecording): AtlasCall[] {
  return callsOf(rec, 'drawAtlas').map((call) => ({
    srcs: call.args[1] as RectLike[],
    dsts: call.args[2] as unknown[],
  }));
}

function makeRun(n: number): SpriteDrawCommand[] {
  const run: SpriteDrawCommand[] = [];
  for (let i = 0; i < n; i++) run.push(makeCommand({ srcX: i }));
  return run;
}

describe('frame renderer atlas slice cache', () => {
  it('alternating run lengths 3, 5, 3, 5 reuse the slice arrays of the first pair', () => {
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    const image = {} as SkImageLike;
    renderer.beginFrame(128, 128);
    // 3 fills the pool exactly; 5 grows it; the later 3 must not see the grown pool.
    for (const n of [3, 5, 3, 5]) renderer.drawAtlas(image, makeRun(n));

    const calls = atlasCalls(rec);
    expect(calls.map((c) => c.srcs.length)).toEqual([3, 5, 3, 5]);
    expect(calls.map((c) => c.dsts.length)).toEqual([3, 5, 3, 5]);
    expect(calls[2]?.srcs).toBe(calls[0]!.srcs);
    expect(calls[2]?.dsts).toBe(calls[0]!.dsts);
    expect(calls[3]?.srcs).toBe(calls[1]!.srcs);
    expect(calls[3]?.dsts).toBe(calls[1]!.dsts);
  });

  it('a reused slice holds the live pooled elements, so it carries the new run', () => {
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    const image = {} as SkImageLike;
    renderer.beginFrame(128, 128);
    renderer.drawAtlas(image, makeRun(3));
    renderer.drawAtlas(image, makeRun(5));
    const shifted = makeRun(3);
    for (const cmd of shifted) cmd.srcX += 100;
    renderer.drawAtlas(image, shifted);

    const calls = atlasCalls(rec);
    expect(calls[2]?.srcs).toBe(calls[0]!.srcs);
    expect(calls[2]?.srcs.map((r) => r.x)).toEqual([100, 101, 102]);
  });

  it('runs longer than the per-length cache keep only the most recent length', () => {
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    const image = {} as SkImageLike;
    renderer.beginFrame(128, 128);
    for (const n of [300, 300, 400, 300, 3, 300]) renderer.drawAtlas(image, makeRun(n));

    const calls = atlasCalls(rec);
    expect(calls.map((c) => c.srcs.length)).toEqual([300, 300, 400, 300, 3, 300]);
    expect(calls.map((c) => c.dsts.length)).toEqual([300, 300, 400, 300, 3, 300]);
    expect(calls[1]?.srcs).toBe(calls[0]!.srcs);
    expect(calls[1]?.dsts).toBe(calls[0]!.dsts);
    expect(calls[3]?.srcs).not.toBe(calls[0]!.srcs);
    expect(calls[3]?.dsts).not.toBe(calls[0]!.dsts);
    // A short run in between does not evict the long slot.
    expect(calls[5]?.srcs).toBe(calls[3]!.srcs);
    expect(calls[5]?.dsts).toBe(calls[3]!.dsts);
  });
});
