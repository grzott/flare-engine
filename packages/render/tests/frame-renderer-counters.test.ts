import { afterEach, beforeEach, describe, expect, it } from 'bun:test';
import type { SkImageLike } from '@flare-engine/assets';
import type { FrameRenderer } from '../src/frame-renderer.js';
import {
  createFrameRenderer,
  getXformCounters,
  resetXformCounters,
} from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { makeCommand, makeRecordingSkia } from './support/recording-skia.js';

function makeRenderer(): FrameRenderer {
  return createFrameRenderer(makeRecordingSkia().module);
}

function makeCmd(rotation: number): SpriteDrawCommand {
  return makeCommand({ rotation });
}

// ---------------------------------------------------------------------------
// __DEV__ save / restore — pattern from packages/core/tests/pool.test.ts
// ---------------------------------------------------------------------------

const g = globalThis as Record<string, unknown>;
let hadDev = false;
let originalDev: unknown;

describe('getXformCounters / resetXformCounters', () => {
  beforeEach(() => {
    hadDev = '__DEV__' in g;
    originalDev = g.__DEV__;
    g.__DEV__ = true;
    resetXformCounters();
  });

  afterEach(() => {
    if (hadDev) g.__DEV__ = originalDev;
    else delete g.__DEV__;
  });

  it('after resetXformCounters, both counters are zero', () => {
    expect(getXformCounters()).toEqual({ rotated: 0, unrotated: 0 });
  });

  it('3 unrotated commands → unrotated===3, rotated===0', () => {
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCmd(0), makeCmd(0), makeCmd(0)]);
    expect(getXformCounters()).toEqual({ rotated: 0, unrotated: 3 });
  });

  it('2 rotated commands → rotated===2, unrotated===0', () => {
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCmd(Math.PI / 4), makeCmd(Math.PI / 2)]);
    expect(getXformCounters()).toEqual({ rotated: 2, unrotated: 0 });
  });

  it('mixed batch counts each branch exactly once per command', () => {
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    // 2 unrotated + 1 rotated in one drawAtlas call
    renderer.drawAtlas({} as SkImageLike, [makeCmd(0), makeCmd(Math.PI / 4), makeCmd(0)]);
    expect(getXformCounters()).toEqual({ rotated: 1, unrotated: 2 });
  });

  it('resetXformCounters zeroes both after accumulation', () => {
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCmd(0), makeCmd(Math.PI / 4)]);
    resetXformCounters();
    expect(getXformCounters()).toEqual({ rotated: 0, unrotated: 0 });
  });

  it('with __DEV__ deleted from globalThis, drawing does NOT increment either counter', () => {
    delete g.__DEV__;
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCmd(0), makeCmd(Math.PI / 4)]);
    // Counters were zeroed in beforeEach and must still be 0
    expect(getXformCounters()).toEqual({ rotated: 0, unrotated: 0 });
  });

  it('counts transform writes, not sprites: 1 outlined command → 9 hits', () => {
    const cmd = makeCmd(0);
    // drawOutlined fans fillXforms into 8 offset passes + 1 main pass, so the
    // counters report the transform work actually performed, not the sprite count.
    cmd.effect = { type: 'outline', color: { r: 1, g: 0, b: 0, a: 1 }, width: 1 };
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [cmd]);
    expect(getXformCounters()).toEqual({ rotated: 0, unrotated: 9 });
  });

  it('rotated outlined commands attribute all 9 passes to the rotated branch', () => {
    const cmd = makeCmd(Math.PI / 4);
    cmd.effect = { type: 'outline', color: { r: 1, g: 0, b: 0, a: 1 }, width: 1 };
    const renderer = makeRenderer();
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [cmd]);
    expect(getXformCounters()).toEqual({ rotated: 9, unrotated: 0 });
  });
});
