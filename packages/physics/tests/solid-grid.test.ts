import { describe, expect, test } from 'bun:test';
import {
  buildSolidGrid,
  isBlockedAABB,
  isSolidAt,
  moveAndSlideInto,
  moveAndSlideSweptInto,
  type SolidGrid,
  type SolidTile,
  setSolidAt,
} from '../src/solid-grid.js';

// 10×10 grid, 16px tiles
const W = 10;
const H = 10;
const TS = 16;

function makeGrid(solidTiles: SolidTile[]): SolidGrid {
  return buildSolidGrid(W, H, TS, solidTiles);
}

function transpose(solid: Uint8Array, size: number): Uint8Array {
  const result = new Uint8Array(solid.length);
  for (let row = 0; row < size; row++) {
    for (let col = 0; col < size; col++) result[col * size + row] = solid[row * size + col]!;
  }
  return result;
}

function countSolid(grid: SolidGrid): number {
  let n = 0;
  for (let i = 0; i < grid.solid.length; i++) n += grid.solid[i]!;
  return n;
}

describe('buildSolidGrid', () => {
  test('solid is a Uint8Array of width * height cells', () => {
    const grid = makeGrid([]);
    expect(grid.solid).toBeInstanceOf(Uint8Array);
    expect(grid.solid.length).toBe(W * H);
    expect(countSolid(grid)).toBe(0);
    expect(grid.width).toBe(W);
    expect(grid.height).toBe(H);
    expect(grid.tileSize).toBe(TS);
  });

  test('a tile at (row, col) sets solid[row*width+col]', () => {
    const grid = makeGrid([{ row: 3, col: 5 }]);
    expect(grid.solid[3 * W + 5]).toBe(1);
    expect(countSolid(grid)).toBe(1);
  });

  test('multiple tiles produce correct entries', () => {
    const grid = makeGrid([
      { row: 0, col: 0 },
      { row: 9, col: 9 },
    ]);
    expect(grid.solid[0]).toBe(1);
    expect(grid.solid[9 * W + 9]).toBe(1);
    expect(countSolid(grid)).toBe(2);
  });

  test('a tile listed twice is still one solid cell', () => {
    const grid = makeGrid([
      { row: 1, col: 1 },
      { row: 1, col: 1 },
    ]);
    expect(grid.solid[1 * W + 1]).toBe(1);
    expect(countSolid(grid)).toBe(1);
  });

  test('accepts objects with extra fields (structural: TileCollider-shaped)', () => {
    // TileCollider has x, y, shape, gid in addition to row/col.
    // Passing them as readonly SolidTile[] must typecheck and work correctly.
    const extendedTiles: Array<SolidTile & { x: number; y: number; shape: string; gid: number }> = [
      { row: 2, col: 4, x: 72, y: 40, shape: 'AABB', gid: 7 },
    ];

    const grid = buildSolidGrid(W, H, TS, extendedTiles);
    expect(grid.solid[2 * W + 4]).toBe(1);
    expect(countSolid(grid)).toBe(1);
  });

  test('a tile that names no cell is ignored, not written to another cell', () => {
    const grid = buildSolidGrid(
      W,
      H,
      TS,
      [
        { row: 4, col: W }, // would alias to (row 5, col 0)
        { row: 3, col: -1 }, // would alias to (row 2, col W - 1)
        { row: 1.5, col: 2 }, // would alias to (row 1, col 7)
        { row: -1, col: 3 },
        { row: H, col: 0 },
        { row: 2, col: 2.5 },
        { row: Number.NaN, col: 0 },
      ],
      { outside: 'open' },
    );
    expect(countSolid(grid)).toBe(0);
    expect(isBlockedAABB(grid, 8, 5 * TS + 8, 4, 4)).toBe(false);
  });

  test('tiles that name a cell are still written beside ones that do not', () => {
    const grid = makeGrid([
      { row: 4, col: W },
      { row: 4, col: W - 1 },
      { row: 0, col: 0 },
    ]);
    expect(countSolid(grid)).toBe(2);
    expect(isSolidAt(grid, W - 1, 4)).toBe(true);
    expect(isSolidAt(grid, 0, 0)).toBe(true);
  });

  test('outside defaults to solid and stores open when requested', () => {
    expect(makeGrid([]).outside).toBe('solid');
    expect(buildSolidGrid(W, H, TS, [], { outside: 'open' }).outside).toBe('open');
  });
});

describe('isBlockedAABB on an open grid', () => {
  const openGrid = (tiles: SolidTile[]) => buildSolidGrid(W, H, TS, tiles, { outside: 'open' });

  test('out-of-map left/top/right/bottom return false', () => {
    const grid = openGrid([]);
    expect(isBlockedAABB(grid, 4, 8, 8, 4)).toBe(false);
    expect(isBlockedAABB(grid, 8, 4, 4, 8)).toBe(false);
    expect(isBlockedAABB(grid, 158, 8, 8, 4)).toBe(false);
    expect(isBlockedAABB(grid, 8, 158, 4, 8)).toBe(false);
  });

  test('box fully outside the grid returns false', () => {
    const grid = openGrid([{ row: 0, col: 0 }]);
    expect(isBlockedAABB(grid, -40, 8, 4, 4)).toBe(false);
  });

  test('box straddling the edge over a solid edge tile returns true', () => {
    const grid = openGrid([{ row: 0, col: 0 }]);
    expect(isBlockedAABB(grid, 4, 8, 8, 4)).toBe(true);
  });

  test('box straddling the edge over an empty edge tile returns false', () => {
    const grid = openGrid([{ row: 0, col: 1 }]);
    expect(isBlockedAABB(grid, 4, 8, 8, 4)).toBe(false);
  });
});

describe('isBlockedAABB', () => {
  const solidAt = (row: number, col: number) => makeGrid([{ row, col }]);

  test('free cell returns false', () => {
    const grid = makeGrid([]);
    // center of tile (0,0): x=8, y=8, halfW/halfH=4 (box fully inside tile 0,0 which is empty)
    expect(isBlockedAABB(grid, 8, 8, 4, 4)).toBe(false);
  });

  test('box overlapping a solid tile returns true', () => {
    const grid = solidAt(0, 0);
    // box centered at (8, 8), half-extents 4 — sits inside tile (0,0)
    expect(isBlockedAABB(grid, 8, 8, 4, 4)).toBe(true);
  });

  test('out-of-map left (minCol < 0) returns true', () => {
    const grid = makeGrid([]);
    // x - halfW < 0  → minCol < 0
    expect(isBlockedAABB(grid, 4, 8, 8, 4)).toBe(true);
  });

  test('out-of-map top (minRow < 0) returns true', () => {
    const grid = makeGrid([]);
    expect(isBlockedAABB(grid, 8, 4, 4, 8)).toBe(true);
  });

  test('out-of-map right (maxCol >= width) returns true', () => {
    const grid = makeGrid([]);
    // x + halfW - EDGE pushes maxCol past W-1
    // W*TS = 160; x=158, halfW=8 → x+halfW-EDGE = 165.9999 → floor/TS = 10 >= 10
    expect(isBlockedAABB(grid, 158, 8, 8, 4)).toBe(true);
  });

  test('out-of-map bottom (maxRow >= height) returns true', () => {
    const grid = makeGrid([]);
    expect(isBlockedAABB(grid, 8, 158, 4, 8)).toBe(true);
  });

  test('HALF-OPEN boundary: max edge exactly on solid tile boundary does NOT block', () => {
    // Solid tile at col=1, which starts at x=16.
    // Box right edge = x + halfW.  With EDGE semantics: maxCol = floor((x+halfW-1e-4)/TS).
    // If x + halfW == 16 exactly → (16 - 1e-4)/16 = 0.999... → floor = 0 → col 0 (empty) → NOT blocked.
    const grid = solidAt(0, 1);
    const halfW = 4;
    // x such that x + halfW == 16 exactly → x = 12
    expect(isBlockedAABB(grid, 12, 8, halfW, 4)).toBe(false);
  });

  test('box whose right edge is 1px INTO solid tile is blocked', () => {
    // x + halfW = 17 > 16 → maxCol = floor((17-EDGE)/16) = floor(1.0...) = 1 → blocked
    const grid = solidAt(0, 1);
    const halfW = 5;
    // x = 12, halfW = 5 → x+halfW = 17
    expect(isBlockedAABB(grid, 12, 8, halfW, 4)).toBe(true);
  });

  // A box centred (40, 40) with half extents 24 spans x 16..64 and y 16..64:
  // cols 1-3 and rows 1-3, a 3x3 block whose corner cells are (1,1), (1,3),
  // (3,1) and (3,3).
  // [where, row, col]
  const underTheBox: [string, number, number][] = [
    ['the centre cell', 2, 2],
    ['the middle of the top edge', 1, 2],
    ['the middle of the bottom edge', 3, 2],
    ['the middle of the left edge', 2, 1],
    ['the middle of the right edge', 2, 3],
  ];

  for (const [where, row, col] of underTheBox) {
    test(`a box three tiles wide is blocked by one solid tile in ${where} of its span`, () => {
      expect(isBlockedAABB(solidAt(row, col), 40, 40, 24, 24)).toBe(true);
    });
  }

  test('a box three tiles wide is not blocked by solid tiles just outside its span', () => {
    const grid = makeGrid([
      { row: 2, col: 0 },
      { row: 2, col: 4 },
      { row: 0, col: 2 },
      { row: 4, col: 2 },
    ]);
    expect(isBlockedAABB(grid, 40, 40, 24, 24)).toBe(false);
  });

  test('HALF-OPEN boundary: min x exactly on a solid tile far boundary does NOT block', () => {
    // Solid col 1 is x 16..32. The box spans x 32..40.
    const grid = solidAt(0, 1);
    expect(isBlockedAABB(grid, 36, 8, 4, 4)).toBe(false);
    // 1 px into the tile (x 31..41) it is blocked.
    expect(isBlockedAABB(grid, 36, 8, 5, 4)).toBe(true);
  });

  describe('a box with no extent is a point probe', () => {
    function allSolid(options?: { outside: 'solid' | 'open' }): SolidGrid {
      const tiles: SolidTile[] = [];
      for (let row = 0; row < H; row++) for (let col = 0; col < W; col++) tiles.push({ row, col });
      return buildSolidGrid(W, H, TS, tiles, options);
    }

    test('it is blocked anywhere inside solid tiles, on a tile boundary and just past one too', () => {
      const grid = allSolid();
      expect(isBlockedAABB(grid, 40, 40, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 32, 40, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 40, 32, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 32, 32, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 32.00005, 40, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 40, 32.00005, 0, 0)).toBe(true);
      expect(isBlockedAABB(grid, 0, 0, 0, 0)).toBe(true);
    });

    test('on a tile boundary it tests the tile that starts there', () => {
      // Col 2 is x 32..48.
      expect(isBlockedAABB(solidAt(0, 2), 32, 8, 0, 0)).toBe(true);
      expect(isBlockedAABB(solidAt(0, 1), 32, 8, 0, 0)).toBe(false);
      expect(isBlockedAABB(solidAt(0, 1), 31.999, 8, 0, 0)).toBe(true);
      // Row 2 is y 32..48.
      expect(isBlockedAABB(solidAt(2, 0), 8, 32, 0, 0)).toBe(true);
      expect(isBlockedAABB(solidAt(1, 0), 8, 32, 0, 0)).toBe(false);
    });

    test('a line with extent on one axis only is a point on the other', () => {
      // A vertical line at x 32 through rows 0..1.
      expect(isBlockedAABB(solidAt(1, 2), 32, 16, 0, 12)).toBe(true);
      expect(isBlockedAABB(solidAt(1, 1), 32, 16, 0, 12)).toBe(false);
    });

    test('on the far map edge it is outside the map', () => {
      expect(isBlockedAABB(makeGrid([]), W * TS, 8, 0, 0)).toBe(true);
      expect(isBlockedAABB(makeGrid([]), 8, H * TS, 0, 0)).toBe(true);
      expect(isBlockedAABB(allSolid({ outside: 'open' }), W * TS, 8, 0, 0)).toBe(false);
      expect(isBlockedAABB(allSolid({ outside: 'open' }), 8, H * TS, 0, 0)).toBe(false);
      expect(isBlockedAABB(makeGrid([]), W * TS - 0.001, 8, 0, 0)).toBe(false);
    });
  });

  test('HALF-OPEN boundary: min y exactly on a solid tile far boundary does NOT block', () => {
    // Solid row 1 is y 16..32. The box spans y 32..40.
    const grid = solidAt(1, 0);
    expect(isBlockedAABB(grid, 8, 36, 4, 4)).toBe(false);
    expect(isBlockedAABB(grid, 8, 36, 4, 5)).toBe(true);
  });
});

describe('moveAndSlideInto', () => {
  const halfW = 4;
  const halfH = 4;

  test('unobstructed move applies both axes', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    // start at center of tile (0,0), move +8,+8 — still in free space
    moveAndSlideInto(grid, 8, 8, 8, 8, halfW, halfH, out);
    expect(out.x).toBe(16);
    expect(out.y).toBe(16);
  });

  test('blocked x with free y: x unchanged, y applied (slides along wall)', () => {
    // Wall down col=1 (x=16..31) over rows 0 and 1. Start at (8,8): dx=+16 would put the box at
    // x 20..28, inside the wall. dy=+8 is free — the box then spans x 4..12, y 12..20, all in col 0.
    const grid = makeGrid([
      { row: 0, col: 1 },
      { row: 1, col: 1 },
    ]);
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, 16, 8, halfW, halfH, out);
    expect(out.x).toBe(8); // x blocked
    expect(out.y).toBe(16); // y still applied
  });

  test('free x with blocked y: y unchanged, x applied', () => {
    const grid = makeGrid([{ row: 1, col: 0 }]);
    const out = { x: 0, y: 0 };
    // solid tile row=1 (y=16..31). Start at (8,8), dx=8 (free), dy=+16 (into row 1).
    moveAndSlideInto(grid, 8, 8, 8, 16, halfW, halfH, out);
    expect(out.x).toBe(16); // x applied
    expect(out.y).toBe(8); // y blocked
  });

  test('y-check uses the POST-x position (nx)', () => {
    // One solid tile at row 1, col 1 (x 16..32, y 16..32). Start (8, 8), move (+8, +8).
    // The x move to 16 is free: the box (x 12..20, y 4..12) stays in row 0.
    // The y move to 16 is blocked only when checked at the new x: x 12..20 reaches col 1,
    // while the original x 4..12 stays in col 0 and would let it through.
    const grid = makeGrid([{ row: 1, col: 1 }]);
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, 8, 8, halfW, halfH, out);
    expect(out.x).toBe(16); // x applied (tile at row=1 not involved)
    expect(out.y).toBe(8); // y blocked because y-check uses nx=16 which now spans col=1 where row=1 is solid
  });

  test('out is the same object passed in (aliasing)', () => {
    const grid = makeGrid([]);
    const pos = { x: 8, y: 8 };
    const result = moveAndSlideInto(grid, pos.x, pos.y, 4, 4, halfW, halfH, pos);
    expect(result).toBe(pos);
    expect(pos.x).toBe(12);
    expect(pos.y).toBe(12);
  });

  test('returns out', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    const result = moveAndSlideInto(grid, 8, 8, 4, 4, halfW, halfH, out);
    expect(result).toBe(out);
  });

  test('dx === 0 leaves x untouched', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, 0, 4, halfW, halfH, out);
    expect(out.x).toBe(8);
    expect(out.y).toBe(12);
  });

  test('dy === 0 leaves y untouched', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, 4, 0, halfW, halfH, out);
    expect(out.x).toBe(12);
    expect(out.y).toBe(8);
  });

  test('a body can leave an open grid', () => {
    const grid = buildSolidGrid(W, H, TS, [], { outside: 'open' });
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, -16, 0, halfW, halfH, out);
    expect(out.x).toBe(-8);
    expect(out.y).toBe(8);
  });

  test('the default grid still blocks leaving the map', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    moveAndSlideInto(grid, 8, 8, -16, 0, halfW, halfH, out);
    expect(out.x).toBe(8);
    expect(out.y).toBe(8);
  });
});

describe('moveAndSlideInto tests only the destination', () => {
  // One-tile wall down col 4 (x 64..80). Box of half extent 6 at x = 40.
  const wall = [...Array(H).keys()].map((row) => ({ row, col: 4 }));

  test('a step longer than a tile plus the box passes through the wall', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideInto(makeGrid(wall), 40, 40, 48, 0, 6, 6, out);
    expect(out.x).toBe(88);
  });

  test('a blocked step does not move to contact', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideInto(makeGrid(wall), 40, 40, 20, 0, 6, 6, out);
    expect(out.x).toBe(40);
  });
});

describe('moveAndSlideSweptInto', () => {
  // One-tile wall down col 4 (x 64..80), every row.
  const wall = [...Array(H).keys()].map((row) => ({ row, col: 4 }));
  // The same wall across row 4 (y 64..80), every column.
  const floor = [...Array(W).keys()].map((col) => ({ row: 4, col }));

  test('a step that would cross the wall stops touching it', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(makeGrid(wall), 40, 40, 48, 0, 6, 6, out);
    expect(out.x).toBe(58);
    expect(out.y).toBe(40);
  });

  test('a step that ends inside the wall moves to contact', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(makeGrid(wall), 40, 40, 20, 0, 6, 6, out);
    expect(out.x).toBe(58);
  });

  test('from the other side the box stops against the far edge', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(makeGrid(wall), 120, 40, -100, 0, 6, 6, out);
    expect(out.x).toBe(86);
  });

  test('the y axis sweeps the same way, in both directions', () => {
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(makeGrid(floor), 40, 40, 0, 48, 6, 6, out);
    expect(out.y).toBe(58);
    moveAndSlideSweptInto(makeGrid(floor), 40, 120, 0, -100, 6, 6, out);
    expect(out.y).toBe(86);
    expect(out.x).toBe(40);
  });

  test('a free move returns the same values as moveAndSlideInto', () => {
    const grid = makeGrid(wall);
    const swept = { x: 0, y: 0 };
    const plain = { x: 0, y: 0 };
    for (const [dx, dy] of [
      [3.7, -2.1],
      [0.1, 0.2],
      [-20.3, 70.9],
      [0, 5],
      [5, 0],
      [0, 0],
    ] as const) {
      moveAndSlideSweptInto(grid, 30.3, 40.7, dx, dy, 6, 6, swept);
      moveAndSlideInto(grid, 30.3, 40.7, dx, dy, 6, 6, plain);
      expect(swept).toEqual(plain);
    }
  });

  test('a body touching the wall stays put and still slides along it', () => {
    const grid = makeGrid(wall);
    const pos = { x: 40, y: 40 };
    moveAndSlideSweptInto(grid, pos.x, pos.y, 48, 0, 6, 6, pos);
    for (let i = 0; i < 5; i++) {
      const y = pos.y;
      moveAndSlideSweptInto(grid, pos.x, pos.y, 5, 3, 6, 6, pos);
      expect(pos.x).toBe(58);
      expect(pos.y).toBe(y + 3);
    }
  });

  test('the y sweep uses the x position the x sweep ended at', () => {
    // Solid tile at row 1, col 1 (x 16..32, y 16..32). The x move to 16 is free; the y move is
    // blocked only at the new x, and stops with the box bottom on the tile top.
    const grid = makeGrid([{ row: 1, col: 1 }]);
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, 8, 8, 8, 8, 4, 4, out);
    expect(out.x).toBe(16);
    expect(out.y).toBe(12);
  });

  test('never moves against the input direction', () => {
    const grid = makeGrid(wall);
    const out = { x: 0, y: 0 };
    // 58.00005 is free (the max edge is inside the half-open EDGE) and past the snap position.
    moveAndSlideSweptInto(grid, 58.00005, 40, 10, 0, 6, 6, out);
    expect(out.x).toBe(58.00005);
    moveAndSlideSweptInto(grid, 86.00005, 40, -10, 0, 6, 6, out);
    expect(out.x).toBeGreaterThanOrEqual(86);
    expect(out.x).toBeLessThanOrEqual(86.00005);
    expect(isBlockedAABB(grid, out.x, 40, 6, 6)).toBe(false);
  });

  test('a box with no extent stops just short of the wall', () => {
    const grid = makeGrid(wall);
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, 40, 40, 48, 0, 0, 0, out);
    expect(out.x).toBeLessThan(64);
    expect(out.x).toBeGreaterThan(63.99);
    expect(isBlockedAABB(grid, out.x, 40, 0, 0)).toBe(false);
    moveAndSlideSweptInto(grid, 120, 40, -100, 0, 0, 0, out);
    expect(out.x).toBe(80);
  });

  test('a snap that rounds into the tile is nudged out and the body can still slide', () => {
    // 80 + 0.522 - 0.522 is just under 80 in floating point, so the snapped box reads as blocked.
    const grid = makeGrid(wall);
    const half = 0.522;
    const pos = { x: 120, y: 40 };
    moveAndSlideSweptInto(grid, pos.x, pos.y, -100, 0, half, half, pos);
    expect(pos.x).toBeGreaterThanOrEqual(80 + half);
    expect(pos.x).toBeLessThan(80 + half + 0.001);
    expect(isBlockedAABB(grid, pos.x, pos.y, half, half)).toBe(false);
    const x = pos.x;
    moveAndSlideSweptInto(grid, pos.x, pos.y, -100, 7, half, half, pos);
    expect(pos.x).toBe(x);
    expect(pos.y).toBe(47);
  });

  test('the edge of a solid-outside map stops the box at contact', () => {
    const grid = makeGrid([]);
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, 80, 80, 500, 500, 6, 6, out);
    expect(out.x).toBe(W * TS - 6);
    expect(out.y).toBe(H * TS - 6);
    moveAndSlideSweptInto(grid, 80, 80, -500, -500, 6, 6, out);
    expect(out.x).toBe(6);
    expect(out.y).toBe(6);
  });

  test('a body that starts inside a wall moves as moveAndSlideInto moves it', () => {
    const grid = makeGrid(wall);
    const out = { x: 0, y: 0 };
    // Start inside the wall; the destination is free, so the body leaves.
    moveAndSlideSweptInto(grid, 72, 40, 20, 0, 6, 6, out);
    expect(out.x).toBe(92);
    // Start inside the wall; the destination is also inside, so the axis does not move.
    moveAndSlideSweptInto(grid, 72, 40, 2, 5, 6, 6, out);
    expect(out.x).toBe(72);
    expect(out.y).toBe(40);
  });

  test('a delta that is not finite leaves that axis unchanged', () => {
    const grid = buildSolidGrid(W, H, TS, wall, { outside: 'open' });
    const out = { x: 0, y: 0 };
    for (const bad of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, Number.NaN]) {
      moveAndSlideSweptInto(grid, 40, 40, bad, 4, 6, 6, out);
      expect(out.x).toBe(40);
      expect(out.y).toBe(44);
      moveAndSlideSweptInto(grid, 40, 40, 4, bad, 6, 6, out);
      expect(out.x).toBe(44);
      expect(out.y).toBe(40);
    }
  });

  test('a very large delta on an open grid returns at once', () => {
    const open = buildSolidGrid(W, H, TS, [], { outside: 'open' });
    const out = { x: 0, y: 0 };
    const t0 = performance.now();
    moveAndSlideSweptInto(open, 40, 40, 1e9, -1e9, 6, 6, out);
    expect(out.x).toBe(40 + 1e9);
    expect(out.y).toBe(40 - 1e9);
    moveAndSlideSweptInto(open, 40, 40, 1e300, 0, 6, 6, out);
    expect(out.x).toBe(1e300);
    // From far outside, across the whole grid and out the other side.
    moveAndSlideSweptInto(open, -1e9, 40, 2e9, 0, 6, 6, out);
    expect(out.x).toBe(1e9);
    expect(performance.now() - t0).toBeLessThan(250);
  });

  test('a body coming from far outside an open grid stops at the first wall', () => {
    const grid = buildSolidGrid(W, H, TS, wall, { outside: 'open' });
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, -1e6, 40, 2e6, 0, 6, 6, out);
    expect(out.x).toBe(58);
    moveAndSlideSweptInto(grid, 1e6, 40, -2e6, 0, 6, 6, out);
    expect(out.x).toBe(86);
  });

  test('a grid with a tile size that is not positive falls back to the destination test', () => {
    const grid = buildSolidGrid(W, H, 0, [], { outside: 'open' });
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, 40, 40, 5, 5, 6, 6, out);
    expect(Number.isFinite(out.x)).toBe(true);
    expect(Number.isFinite(out.y)).toBe(true);
  });

  test('never ends blocked and never passes through, for random moves', () => {
    const grid = makeGrid([...wall, ...floor, { row: 7, col: 7 }, { row: 1, col: 8 }]);
    let seed = 12345;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const out = { x: 0, y: 0 };
    let moves = 0;
    while (moves < 20000) {
      const half = rnd() < 0.1 ? 0 : rnd() * 12;
      const x = rnd() * W * TS;
      const y = rnd() * H * TS;
      if (isBlockedAABB(grid, x, y, half, half)) continue;
      moves++;
      const dx = (rnd() - 0.5) * 400;
      const dy = (rnd() - 0.5) * 400;
      moveAndSlideSweptInto(grid, x, y, dx, dy, half, half, out);
      expect(isBlockedAABB(grid, out.x, out.y, half, half)).toBe(false);
      // The wall column and the floor row span the map, so no move may change side.
      expect(out.x < 72).toBe(x < 72);
      expect(out.y < 72).toBe(y < 72);
      expect(Math.sign(out.x - x) * Math.sign(dx)).toBeGreaterThanOrEqual(0);
      expect(Math.sign(out.y - y) * Math.sign(dy)).toBeGreaterThanOrEqual(0);
      expect(Math.abs(out.x - x)).toBeLessThanOrEqual(Math.abs(dx));
      expect(Math.abs(out.y - y)).toBeLessThanOrEqual(Math.abs(dy));
    }
  });

  test('a point resting on a wall stays there when the tile size is not a binary fraction', () => {
    // 5x1 grid of 0.1 tiles, wall in col 1 (x 0.1..0.2).
    const grid = buildSolidGrid(5, 1, 0.1, [{ row: 0, col: 1 }]);
    const out = { x: 0, y: 0 };
    moveAndSlideSweptInto(grid, 0.25, 0.05, -0.15, 0, 0, 0, out);
    expect(out.x).toBe(0.2);
    moveAndSlideSweptInto(grid, out.x, 0.05, -0.15, 0, 0, 0, out);
    expect(out.x).toBe(0.2);
    // The same on the y axis, wall in row 1.
    const tall = buildSolidGrid(1, 5, 0.1, [{ row: 1, col: 0 }]);
    moveAndSlideSweptInto(tall, 0.05, 0.25, 0, -0.15, 0, 0, out);
    expect(out.y).toBe(0.2);
    moveAndSlideSweptInto(tall, 0.05, out.y, 0, -0.15, 0, 0, out);
    expect(out.y).toBe(0.2);
  });

  test('no box passes a wall on any tile size, from rest against it or from anywhere', () => {
    const N = 12;
    const WALL = 6;
    let seed = 2024;
    const rnd = (): number => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    const out = { x: 0, y: 0 };
    let passed = 0;
    let blocked = 0;
    let moves = 0;
    for (const ts of [0.1, 0.3, 0.7, 1.6, 6.4, 12.8, 16, 1 / 3, 1e-2, 33.3]) {
      const tiles = [...Array(N).keys()].map((row) => ({ row, col: WALL }));
      const grid = buildSolidGrid(N, N, ts, tiles, { outside: 'open' });
      const mid = (WALL + 0.5) * ts;
      const y = 2.5 * ts;
      for (const half of [0, 1e-5, 4e-5, 2e-4 * ts, 0.01 * ts, 0.3 * ts, 0.5 * ts, 1.2 * ts]) {
        for (let i = 0; i < 300; i++) {
          // Left of the wall, right of it, or resting on one of its faces.
          const kind = i % 4;
          let x = kind < 2 ? rnd() * WALL * ts - half : (WALL + 1 + rnd() * 4) * ts + half;
          if (kind === 1) {
            moveAndSlideSweptInto(grid, x, y, N * ts, 0, half, half, out);
            x = out.x;
          } else if (kind === 3) {
            moveAndSlideSweptInto(grid, x, y, -N * ts, 0, half, half, out);
            x = out.x;
          }
          if (isBlockedAABB(grid, x, y, half, half)) {
            blocked++;
            continue;
          }
          const dx = (kind < 2 ? 1 : -1) * (0.05 + rnd() * 9) * ts;
          moveAndSlideSweptInto(grid, x, y, dx, 0, half, half, out);
          moves++;
          if (isBlockedAABB(grid, out.x, y, half, half)) blocked++;
          if (out.x < mid !== x < mid) passed++;
          // The same move on the y axis of the transposed grid gives the same result.
          const ox = out.x;
          const tGrid: SolidGrid = { ...grid, solid: transpose(grid.solid, N) };
          moveAndSlideSweptInto(tGrid, y, x, 0, dx, half, half, out);
          if (out.y !== ox) passed++;
        }
      }
    }
    expect(moves).toBeGreaterThan(20000);
    expect(blocked).toBe(0);
    expect(passed).toBe(0);
  });

  test('out is the object passed in, and is returned', () => {
    const grid = makeGrid([]);
    const pos = { x: 8, y: 8 };
    const result = moveAndSlideSweptInto(grid, pos.x, pos.y, 4, 4, 4, 4, pos);
    expect(result).toBe(pos);
    expect(pos.x).toBe(12);
    expect(pos.y).toBe(12);
  });
});

describe('setSolidAt', () => {
  test('writes 1 for true and 0 for false at row * width + col, returning true', () => {
    const grid = makeGrid([]);
    expect(setSolidAt(grid, 5, 3, true)).toBe(true);
    expect(grid.solid[3 * W + 5]).toBe(1);
    expect(countSolid(grid)).toBe(1);

    expect(setSolidAt(grid, 5, 3, false)).toBe(true);
    expect(grid.solid[3 * W + 5]).toBe(0);
    expect(countSolid(grid)).toBe(0);
  });

  test('reaches the four corner cells', () => {
    const grid = makeGrid([]);
    expect(setSolidAt(grid, 0, 0, true)).toBe(true);
    expect(setSolidAt(grid, W - 1, 0, true)).toBe(true);
    expect(setSolidAt(grid, 0, H - 1, true)).toBe(true);
    expect(setSolidAt(grid, W - 1, H - 1, true)).toBe(true);
    expect(grid.solid[0]).toBe(1);
    expect(grid.solid[W - 1]).toBe(1);
    expect(grid.solid[(H - 1) * W]).toBe(1);
    expect(grid.solid[H * W - 1]).toBe(1);
    expect(countSolid(grid)).toBe(4);
  });

  test('out-of-range or non-integer coordinates return false and leave every cell unchanged', () => {
    const tiles = [
      { row: 0, col: 0 },
      { row: 4, col: 9 },
      { row: 5, col: 0 },
    ];
    for (const outside of ['solid', 'open'] as const) {
      const grid = buildSolidGrid(W, H, TS, tiles, { outside });
      const before = Array.from(grid.solid);
      const rejected: ReadonlyArray<readonly [number, number]> = [
        [-1, 0],
        [0, -1],
        [W, 0],
        [0, H],
        // col = W on row 4 would alias to (row 5, col 0) through a raw index.
        [W, 4],
        [-1, 5],
        [0.5, 0],
        // 0.5 * W is a whole number, so a raw index would hit (row 0, col 5).
        [0, 0.5],
        [Number.NaN, 0],
        [0, Number.NaN],
        [Number.POSITIVE_INFINITY, 0],
      ];
      for (const [col, row] of rejected) {
        expect(setSolidAt(grid, col, row, true)).toBe(false);
        expect(setSolidAt(grid, col, row, false)).toBe(false);
      }
      expect(Array.from(grid.solid)).toEqual(before);
    }
  });

  test('a cell opened by setSolidAt stops blocking isBlockedAABB and moveAndSlideInto', () => {
    const grid = makeGrid([{ row: 0, col: 1 }]);
    const out = { x: 0, y: 0 };

    expect(isBlockedAABB(grid, 24, 8, 4, 4)).toBe(true);
    moveAndSlideInto(grid, 8, 8, 16, 0, 4, 4, out);
    expect(out.x).toBe(8);

    expect(setSolidAt(grid, 1, 0, false)).toBe(true);

    expect(isBlockedAABB(grid, 24, 8, 4, 4)).toBe(false);
    moveAndSlideInto(grid, 8, 8, 16, 0, 4, 4, out);
    expect(out.x).toBe(24);
    expect(out.y).toBe(8);
  });

  test('a cell closed by setSolidAt starts blocking', () => {
    const grid = makeGrid([]);
    expect(isBlockedAABB(grid, 24, 8, 4, 4)).toBe(false);
    setSolidAt(grid, 1, 0, true);
    expect(isBlockedAABB(grid, 24, 8, 4, 4)).toBe(true);
  });
});

describe('isSolidAt', () => {
  test('reads the cell at (col, row), not (row, col)', () => {
    const grid = makeGrid([{ row: 3, col: 5 }]);
    expect(isSolidAt(grid, 5, 3)).toBe(true);
    expect(isSolidAt(grid, 3, 5)).toBe(false);
    expect(isSolidAt(grid, 0, 0)).toBe(false);
  });

  test('reads back what setSolidAt wrote', () => {
    const grid = makeGrid([]);
    setSolidAt(grid, 2, 7, true);
    expect(isSolidAt(grid, 2, 7)).toBe(true);
    setSolidAt(grid, 2, 7, false);
    expect(isSolidAt(grid, 2, 7)).toBe(false);
  });

  test('treats any non-zero cell as solid, like isBlockedAABB', () => {
    const grid = makeGrid([]);
    grid.solid[4 * W + 4] = 7;
    expect(isSolidAt(grid, 4, 4)).toBe(true);
  });

  test("outside the grid is solid on an outside: 'solid' grid", () => {
    const grid = makeGrid([]);
    expect(isSolidAt(grid, -1, 0)).toBe(true);
    expect(isSolidAt(grid, 0, -1)).toBe(true);
    expect(isSolidAt(grid, W, 0)).toBe(true);
    expect(isSolidAt(grid, 0, H)).toBe(true);
    expect(isSolidAt(grid, 0.5, 0)).toBe(true);
    expect(isSolidAt(grid, Number.NaN, 0)).toBe(true);
  });

  test("outside the grid is empty on an outside: 'open' grid", () => {
    // Row 5 col 0 is solid: col = W on row 4 must not alias onto it.
    const grid = buildSolidGrid(W, H, TS, [{ row: 5, col: 0 }], { outside: 'open' });
    expect(isSolidAt(grid, -1, 0)).toBe(false);
    expect(isSolidAt(grid, 0, -1)).toBe(false);
    expect(isSolidAt(grid, W, 4)).toBe(false);
    expect(isSolidAt(grid, 0, H)).toBe(false);
    expect(isSolidAt(grid, 0, 5.5)).toBe(false);
    expect(isSolidAt(grid, Number.NaN, 0)).toBe(false);
    expect(isSolidAt(grid, 0, 5)).toBe(true);
  });
});
