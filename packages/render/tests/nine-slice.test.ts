/**
 * Behavioural tests for drawNineSlice.
 */
import { describe, expect, it } from 'bun:test';
import type { SkImageLike, SpriteFrame } from '@flare-engine/assets';
import { drawNineSlice } from '../src/nine-slice.js';
import type { SpriteDrawCommand } from '../src/sprite-batch.js';
import { SpriteBatch } from '../src/sprite-batch.js';
import { tint } from '../src/sprite-effects.js';

function mockImage(): SkImageLike {
  return { width: () => 64, height: () => 64, readPixels: () => null };
}

function frame(w = 64, h = 64): SpriteFrame {
  return { name: 'f', x: 0, y: 0, w, h };
}

function collectCmds(fn: (batch: SpriteBatch) => void): SpriteDrawCommand[] {
  const batch = new SpriteBatch();
  fn(batch);
  const cmds: SpriteDrawCommand[] = [];
  batch.flush((_, c) => cmds.push(...c));
  return cmds;
}

// ---------------------------------------------------------------------------
// Slice count
// ---------------------------------------------------------------------------

describe('drawNineSlice — slice count', () => {
  it('emits exactly 9 draw commands for a regular sprite', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 128, 64, 8));
    expect(cmds).toHaveLength(9);
  });

  it('all commands use stretch=true (drawImageRect path)', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 128, 64, 8));
    expect(cmds.every((c) => c.stretch)).toBe(true);
  });

  it('skips the centre slice when dst is exactly 2×inset (zero-area centre)', () => {
    const img = mockImage();
    // dst 16×16 with inset 8 → dstMidW = 0, dstMidH = 0 → 4 slices skipped (edges + centre)
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 16, 16, 8));
    // corners: 4, edges: 0 (dstMidW=0), centre: 0 → 4
    expect(cmds).toHaveLength(4);
  });
});

// ---------------------------------------------------------------------------
// Source rectangle correctness
// ---------------------------------------------------------------------------

describe('drawNineSlice — source rects', () => {
  it('top-left corner srcX/srcY matches frame origin', () => {
    const img = mockImage();
    const fr: SpriteFrame = { name: 'f', x: 10, y: 20, w: 64, h: 64 };
    const cmds = collectCmds((b) => drawNineSlice(b, img, fr, 0, 0, 128, 128, 8));
    // First command should be the top-left corner slice
    const tl = cmds[0]!;
    expect(tl.srcX).toBe(10);
    expect(tl.srcY).toBe(20);
    expect(tl.srcW).toBe(8);
    expect(tl.srcH).toBe(8);
  });

  it('top-right corner srcX is frame.x + frame.w - inset', () => {
    const img = mockImage();
    const fr: SpriteFrame = { name: 'f', x: 0, y: 0, w: 64, h: 64 };
    const cmds = collectCmds((b) => drawNineSlice(b, img, fr, 0, 0, 128, 128, 8));
    const tr = cmds[2]!;
    expect(tr.srcX).toBe(56); // 0 + 64 - 8
    expect(tr.srcY).toBe(0);
    expect(tr.srcW).toBe(8);
  });

  it('centre srcW and srcH equal frame dimensions minus 2×inset', () => {
    const img = mockImage();
    const fr: SpriteFrame = { name: 'f', x: 0, y: 0, w: 64, h: 48 };
    const cmds = collectCmds((b) => drawNineSlice(b, img, fr, 0, 0, 200, 100, 10));
    const centre = cmds[4]!;
    expect(centre.srcW).toBe(44); // 64 - 2*10
    expect(centre.srcH).toBe(28); // 48 - 2*10
  });
});

// ---------------------------------------------------------------------------
// Destination rectangle correctness
// ---------------------------------------------------------------------------

describe('drawNineSlice — destination rects', () => {
  it('top-left corner dst matches (x, y, inset, inset)', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 50, 30, 200, 100, 10));
    const tl = cmds[0]!;
    expect(tl.dstX).toBe(50);
    expect(tl.dstY).toBe(30);
    expect(tl.dstW).toBe(10);
    expect(tl.dstH).toBe(10);
  });

  it('centre dst covers the middle area', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 200, 100, 10));
    const centre = cmds[4]!;
    expect(centre.dstX).toBe(10);
    expect(centre.dstY).toBe(10);
    expect(centre.dstW).toBe(180); // 200 - 2*10
    expect(centre.dstH).toBe(80); // 100 - 2*10
  });

  it('bottom-right corner dst aligns to the far corner', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 200, 100, 10));
    const br = cmds[8]!;
    expect(br.dstX).toBe(190); // 200 - 10
    expect(br.dstY).toBe(90); // 100 - 10
    expect(br.dstW).toBe(10);
    expect(br.dstH).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// All nine rects
// ---------------------------------------------------------------------------

/** `[srcX, srcY, srcW, srcH, dstX, dstY, dstW, dstH]` of each command, in draw order. */
function rectsOf(cmds: SpriteDrawCommand[]): number[][] {
  return cmds.map((c) => [c.srcX, c.srcY, c.srcW, c.srcH, c.dstX, c.dstY, c.dstW, c.dstH]);
}

describe('drawNineSlice — every slice', () => {
  const fr: SpriteFrame = { name: 'f', x: 10, y: 20, w: 64, h: 48 };

  it('corners keep the inset, edges stretch along one axis, the centre along both', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, fr, 5, 7, 200, 100, 10));
    // Source columns start at 10, 20, 64 (widths 10, 44, 10) and rows at
    // 20, 30, 58 (heights 10, 28, 10). Destination columns start at 5, 15, 195
    // (widths 10, 180, 10) and rows at 7, 17, 97 (heights 10, 80, 10).
    expect(rectsOf(cmds)).toEqual([
      [10, 20, 10, 10, 5, 7, 10, 10],
      [20, 20, 44, 10, 15, 7, 180, 10],
      [64, 20, 10, 10, 195, 7, 10, 10],
      [10, 30, 10, 28, 5, 17, 10, 80],
      [20, 30, 44, 28, 15, 17, 180, 80],
      [64, 30, 10, 28, 195, 17, 10, 80],
      [10, 58, 10, 10, 5, 97, 10, 10],
      [20, 58, 44, 10, 15, 97, 180, 10],
      [64, 58, 10, 10, 195, 97, 10, 10],
    ]);
  });

  it('a dst narrower than 2×inset shrinks the dst corners, not the source ones', () => {
    const img = mockImage();
    // dst 12×30: corners shrink to 6, which leaves no middle column, so only
    // the four corners and the left and right edges (18 tall) are drawn.
    const cmds = collectCmds((b) => drawNineSlice(b, img, fr, 5, 7, 12, 30, 10));
    expect(rectsOf(cmds)).toEqual([
      [10, 20, 10, 10, 5, 7, 6, 6],
      [64, 20, 10, 10, 11, 7, 6, 6],
      [10, 30, 10, 28, 5, 13, 6, 18],
      [64, 30, 10, 28, 11, 13, 6, 18],
      [10, 58, 10, 10, 5, 31, 6, 6],
      [64, 58, 10, 10, 11, 31, 6, 6],
    ]);
  });
});

// ---------------------------------------------------------------------------
// Effect and alpha passthrough
// ---------------------------------------------------------------------------

describe('drawNineSlice — effect and alpha', () => {
  it('passes the effect to every slice', () => {
    const img = mockImage();
    const fx = tint({ r: 1, g: 0, b: 0, a: 1 }, 0.5);
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 128, 128, 8, fx));
    expect(cmds.every((c) => c.effect === fx)).toBe(true);
  });

  it('passes alpha to every slice (default 1)', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 128, 128, 8));
    expect(cmds.every((c) => c.alpha === 1)).toBe(true);
  });

  it('passes explicit alpha to every slice', () => {
    const img = mockImage();
    const cmds = collectCmds((b) =>
      drawNineSlice(b, img, frame(), 0, 0, 128, 128, 8, undefined, 0.5),
    );
    expect(cmds.every((c) => c.alpha === 0.5)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// cullBounds coarse AABB precheck
// ---------------------------------------------------------------------------

describe('drawNineSlice — cullBounds coarse precheck', () => {
  it('draws all 9 slices once cullBounds that excluded the rect are cleared', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(0, 0, 400, 400);
      b.clearCullBounds();
      drawNineSlice(b, img, frame(), 500, 500, 128, 128, 8);
    });
    expect(cmds).toHaveLength(9);
  });

  it('skips all slices when dst rect is fully outside cullBounds', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(0, 0, 400, 400);
      drawNineSlice(b, img, frame(), 500, 500, 128, 128, 8);
    });
    expect(cmds).toHaveLength(0);
  });

  it('draws all slices when dst rect is inside cullBounds', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(0, 0, 400, 400);
      drawNineSlice(b, img, frame(), 10, 10, 128, 128, 8);
    });
    expect(cmds).toHaveLength(9);
  });

  it('draws all slices when dst rect partially overlaps cullBounds', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(0, 0, 50, 50);
      drawNineSlice(b, img, frame(), 20, 20, 128, 128, 8);
    });
    expect(cmds).toHaveLength(9);
  });

  it('skips when dst is exactly at the right edge (x >= maxX)', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(0, 0, 100, 100);
      drawNineSlice(b, img, frame(), 100, 0, 64, 64, 8);
    });
    expect(cmds).toHaveLength(0);
  });

  it('does not skip when dst overlaps the cull left edge', () => {
    const img = mockImage();
    const cmds = collectCmds((b) => {
      b.setCullBounds(50, 0, 400, 400);
      // sprite from x=10 to x=74 — right edge 74 > minX 50
      drawNineSlice(b, img, frame(), 10, 0, 64, 64, 8);
    });
    expect(cmds).toHaveLength(9);
  });

  // Cull bounds x 100..400, y 150..300, dst 64×64. Each case is inside the
  // bounds on the other axis, so one edge alone decides it, and the x and y
  // limits differ, so a term reading the other axis' limit changes the result.
  // A dst that only touches the bounds does not intersect them.
  const edgeCases: ReadonlyArray<readonly [string, number, number, number]> = [
    ['above the bounds', 200, 50, 0],
    ['below the bounds', 200, 350, 0],
    ['touching the left edge', 36, 200, 0],
    ['touching the right edge', 400, 200, 0],
    ['touching the top edge', 200, 86, 0],
    ['touching the bottom edge', 200, 300, 0],
    ['1px over the left edge', 37, 200, 9],
    ['1px over the right edge', 399, 200, 9],
    ['1px over the top edge', 200, 87, 9],
    ['1px over the bottom edge', 200, 299, 9],
  ];
  for (const [name, x, y, drawn] of edgeCases) {
    it(`${drawn === 0 ? 'skips' : 'draws'} a dst ${name}`, () => {
      const img = mockImage();
      const cmds = collectCmds((b) => {
        b.setCullBounds(100, 150, 400, 300);
        drawNineSlice(b, img, frame(), x, y, 64, 64, 8);
      });
      expect(cmds).toHaveLength(drawn);
    });
  }
});

// ---------------------------------------------------------------------------
// Inset clamping
// ---------------------------------------------------------------------------

describe('drawNineSlice — inset clamping', () => {
  it('inset larger than half the frame is clamped — still emits 4 corners', () => {
    const img = mockImage();
    // frame 64×64, inset 50 → clamped to 32, dst must also accommodate
    const cmds = collectCmds((b) => drawNineSlice(b, img, frame(), 0, 0, 200, 200, 50));
    // srcInset = min(50, 32, 32) = 32; dstInset = min(32, 100, 100) = 32
    // srcMidW = 64-64 = 0; edges/centre skipped → 4 corners
    expect(cmds).toHaveLength(4);
  });
});
