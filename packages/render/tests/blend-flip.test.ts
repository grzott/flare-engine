/**
 * Behavioural tests for additive blending and flipX/flipY rendering paths.
 */
import { describe, expect, it } from 'bun:test';
import type { SkImageLike, SpriteFrame } from '@flare-engine/assets';
import { createFrameRenderer } from '../src/frame-renderer.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { SpriteBatch } from '../src/sprite-batch.js';
import {
  callsOf,
  canvasOps,
  makeCommand,
  makeRecordingSkia,
  mockImage,
  type SkiaRecording,
} from './support/recording-skia.js';

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

function frame(x = 0, y = 0, w = 32, h = 32): SpriteFrame {
  return { name: 'f', x, y, w, h };
}

/** Draws one run on a fresh renderer and returns everything the surface and the paints received. */
function drawRun(commands: SpriteDrawCommand[]): SkiaRecording {
  const { module, rec } = makeRecordingSkia();
  const renderer = createFrameRenderer(module);
  renderer.beginFrame(128, 128);
  renderer.drawAtlas({} as SkImageLike, commands);
  return rec;
}

/** Blend-mode changes and draws in the order they happened, e.g. `['blend:12', 'drawAtlas', 'blend:3']`. */
function blendAndDrawOrder(rec: SkiaRecording): string[] {
  return callsOf(rec, 'setBlendMode', 'drawAtlas', 'drawImageRect').map((call) =>
    call.method === 'setBlendMode' ? `blend:${String(call.args[0])}` : call.method,
  );
}

// ---------------------------------------------------------------------------
// SpriteBatch — blend as batch key
// ---------------------------------------------------------------------------

describe('SpriteBatch — blend field', () => {
  it('draw() defaults blend to "normal"', () => {
    const batch = new SpriteBatch();
    batch.draw(mockImage(), frame(), 0, 0);
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.blend).toBe('normal');
  });

  it('draw() stores explicit blend value', () => {
    const batch = new SpriteBatch();
    batch.draw(
      mockImage(),
      frame(),
      0,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'additive',
    );
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.blend).toBe('additive');
  });

  it('drawRaw() defaults blend to "normal"', () => {
    const batch = new SpriteBatch();
    batch.drawRaw(mockImage(), 0, 0, 16, 16, 0, 0, 16, 16);
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.blend).toBe('normal');
  });

  it('normal and additive sprites form separate runs (blend is a batch key)', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    // normal, additive, normal — three runs (not two)
    batch.draw(img, frame(), 0, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'normal');
    batch.draw(img, frame(), 32, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'additive');
    batch.draw(img, frame(), 64, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'normal');
    const runs: string[] = [];
    batch.flush((_, c) => runs.push(c[0]?.blend ?? ''));
    expect(runs).toHaveLength(3);
    expect(runs[0]).toBe('normal');
    expect(runs[1]).toBe('additive');
    expect(runs[2]).toBe('normal');
  });

  it('consecutive additive sprites batch together', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    batch.draw(img, frame(), 0, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'additive');
    batch.draw(img, frame(), 32, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'additive');
    const runs: number[] = [];
    batch.flush((_, c) => runs.push(c.length));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toBe(2);
  });

  it('blend field survives pool reuse', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    // First draw: additive; flush returns to pool
    batch.draw(img, frame(), 0, 0, undefined, undefined, undefined, 0, 0, 1, 0, false, 'additive');
    batch.flush(() => {});
    // Second draw: normal; must not carry the stale 'additive'
    batch.draw(img, frame(), 0, 0);
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.blend).toBe('normal');
  });
});

// ---------------------------------------------------------------------------
// SpriteBatch — flipX / flipY as batch key
// ---------------------------------------------------------------------------

describe('SpriteBatch — flipX / flipY fields', () => {
  it('draw() defaults flipX and flipY to false', () => {
    const batch = new SpriteBatch();
    batch.draw(mockImage(), frame(), 0, 0);
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.flipX).toBe(false);
    expect(cmds[0]?.flipY).toBe(false);
  });

  it('flipX=true sprites form a separate run from non-flipped', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    batch.draw(
      img,
      frame(),
      0,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      false,
      false,
    );
    batch.draw(
      img,
      frame(),
      32,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      true,
      false,
    );
    const runs: boolean[] = [];
    batch.flush((_, c) => runs.push(c[0]?.flipX ?? false));
    expect(runs).toHaveLength(2);
    expect(runs[0]).toBe(false);
    expect(runs[1]).toBe(true);
  });

  it('flipY=true sprites form a separate run from non-flipped', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    batch.draw(
      img,
      frame(),
      0,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      false,
      false,
    );
    batch.draw(
      img,
      frame(),
      32,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      false,
      true,
    );
    const runs: boolean[] = [];
    batch.flush((_, c) => runs.push(c[0]?.flipY ?? false));
    expect(runs).toHaveLength(2);
    expect(runs[0]).toBe(false);
    expect(runs[1]).toBe(true);
  });

  it('consecutive flipX=true sprites batch together', () => {
    const batch = new SpriteBatch();
    const img = mockImage();
    batch.draw(
      img,
      frame(),
      0,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      true,
      false,
    );
    batch.draw(
      img,
      frame(),
      32,
      0,
      undefined,
      undefined,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'normal',
      true,
      false,
    );
    const runs: number[] = [];
    batch.flush((_, c) => runs.push(c.length));
    expect(runs).toHaveLength(1);
    expect(runs[0]).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// SpriteBatch — cullBounds accessor
// ---------------------------------------------------------------------------

describe('SpriteBatch — cullBounds', () => {
  it('cullBounds is null by default', () => {
    const batch = new SpriteBatch();
    expect(batch.cullBounds).toBeNull();
  });

  it('setCullBounds sets the bounds', () => {
    const batch = new SpriteBatch();
    batch.setCullBounds(10, 20, 300, 400);
    const cb = batch.cullBounds;
    expect(cb?.minX).toBe(10);
    expect(cb?.minY).toBe(20);
    expect(cb?.maxX).toBe(300);
    expect(cb?.maxY).toBe(400);
  });

  it('setCullBounds mutates the same object (zero-alloc in steady state)', () => {
    const batch = new SpriteBatch();
    batch.setCullBounds(0, 0, 100, 100);
    const ref1 = batch.cullBounds;
    batch.setCullBounds(5, 5, 200, 200);
    const ref2 = batch.cullBounds;
    expect(ref1).toBe(ref2);
    expect(ref2?.minX).toBe(5);
  });

  it('clearCullBounds resets to null', () => {
    const batch = new SpriteBatch();
    batch.setCullBounds(0, 0, 100, 100);
    batch.clearCullBounds();
    expect(batch.cullBounds).toBeNull();
  });
});

// ---------------------------------------------------------------------------
// frame-renderer — additive blend triggers setBlendMode
// ---------------------------------------------------------------------------

describe('frame-renderer — additive blend', () => {
  it('normal blend does not call setBlendMode (stays SrcOver by default)', () => {
    const rec = drawRun([makeCommand()]);
    expect(blendAndDrawOrder(rec)).toEqual(['drawAtlas']);
  });

  // Literal Skia BlendMode values: Plus = 12, SrcOver = 3.
  it('additive blend sets Plus (12) on the draw paint before the draw and SrcOver (3) after it', () => {
    const rec = drawRun([makeCommand({ blend: 'additive' })]);
    expect(blendAndDrawOrder(rec)).toEqual(['blend:12', 'drawAtlas', 'blend:3']);
    const [plus, draw, srcOver] = callsOf(rec, 'setBlendMode', 'drawAtlas');
    expect(plus?.paint).toBe(draw?.paint);
    expect(srcOver?.paint).toBe(draw?.paint);
    expect(draw?.paintState?.blend).toBe(12);
  });

  it('additive blend on the stretch path sets Plus (12) before drawImageRect and SrcOver (3) after it', () => {
    const rec = drawRun([makeCommand({ dstW: 64, stretch: true, blend: 'additive' })]);
    expect(blendAndDrawOrder(rec)).toEqual(['blend:12', 'drawImageRect', 'blend:3']);
    const [plus, draw, srcOver] = callsOf(rec, 'setBlendMode', 'drawImageRect');
    expect(plus?.paint).toBe(draw?.paint);
    expect(srcOver?.paint).toBe(draw?.paint);
    expect(draw?.paintState?.blend).toBe(12);
  });

  it('an additive outlined run draws its halo with Plus (12) when it is the first outline a renderer draws', () => {
    const outline = { type: 'outline', color: { r: 1, g: 0, b: 0, a: 1 }, width: 2 } as const;
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    for (let frameIndex = 0; frameIndex < 2; frameIndex++) {
      rec.calls.length = 0;
      renderer.beginFrame(128, 128);
      renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline, blend: 'additive' })]);
      renderer.endFrame();
      // Eight silhouette passes and the sprite itself.
      const blends = callsOf(rec, 'drawAtlas').map((call) => call.paintState?.blend);
      expect(blends).toEqual([12, 12, 12, 12, 12, 12, 12, 12, 12]);
    }

    // Both paints are back on SrcOver for the run that follows.
    rec.calls.length = 0;
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline })]);
    renderer.endFrame();
    expect(callsOf(rec, 'drawAtlas').map((call) => call.paintState?.blend)).toEqual([
      3, 3, 3, 3, 3, 3, 3, 3, 3,
    ]);
  });

  it('a flipped outlined run, which draws no outline, does not stand in for that first outline', () => {
    const outline = { type: 'outline', color: { r: 1, g: 0, b: 0, a: 1 }, width: 2 } as const;
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline, flipX: true })]);
    // One plain drawImageRect: the flip path drops the outline.
    expect(callsOf(rec, 'drawAtlas', 'drawImageRect').map((call) => call.method)).toEqual([
      'drawImageRect',
    ]);
    rec.calls.length = 0;
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline, blend: 'additive' })]);
    renderer.endFrame();
    expect(callsOf(rec, 'drawAtlas').map((call) => call.paintState?.blend)).toEqual([
      12, 12, 12, 12, 12, 12, 12, 12, 12,
    ]);
  });

  it('an additive outlined run after a normal outlined one draws its halo with Plus (12)', () => {
    const outline = { type: 'outline', color: { r: 1, g: 0, b: 0, a: 1 }, width: 2 } as const;
    const { module, rec } = makeRecordingSkia();
    const renderer = createFrameRenderer(module);
    renderer.beginFrame(128, 128);
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline })]);
    rec.calls.length = 0;
    renderer.drawAtlas({} as SkImageLike, [makeCommand({ effect: outline, blend: 'additive' })]);
    renderer.endFrame();
    expect(callsOf(rec, 'drawAtlas').map((call) => call.paintState?.blend)).toEqual([
      12, 12, 12, 12, 12, 12, 12, 12, 12,
    ]);
  });
});

// ---------------------------------------------------------------------------
// frame-renderer — flipX / flipY draw path
// ---------------------------------------------------------------------------

describe('frame-renderer — flipX / flipY', () => {
  // Where a flipped sprite lands — the mirror itself — is asserted against a
  // real canvas matrix in flip-rotation.test.ts.
  it('non-flipped sprite is one drawAtlas call (no save/restore)', () => {
    const rec = drawRun([makeCommand()]);
    expect(canvasOps(rec)).toEqual(['drawAtlas']);
  });

  it('two flipX=true sprites each get their own save/restore pair', () => {
    const rec = drawRun([makeCommand({ flipX: true }), makeCommand({ dstX: 40, flipX: true })]);
    const perSprite = ['save', 'translate', 'scale', 'translate', 'drawImageRect', 'restore'];
    expect(canvasOps(rec)).toEqual([...perSprite, ...perSprite]);
  });
});

// ---------------------------------------------------------------------------
// SpriteBatch integration — new fields round-trip through flush
// ---------------------------------------------------------------------------

describe('SpriteBatch — blend/flip round-trip', () => {
  it('drawRaw passes blend and flip to the command', () => {
    const batch = new SpriteBatch();
    batch.drawRaw(
      mockImage(),
      0,
      0,
      16,
      16,
      0,
      0,
      16,
      16,
      undefined,
      0,
      0,
      1,
      0,
      false,
      'additive',
      true,
      true,
    );
    const cmds: SpriteDrawCommand[] = [];
    batch.flush((_, c) => cmds.push(...c));
    expect(cmds[0]?.blend).toBe('additive');
    expect(cmds[0]?.flipX).toBe(true);
    expect(cmds[0]?.flipY).toBe(true);
  });
});
