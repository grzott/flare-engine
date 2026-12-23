import { describe, expect, spyOn, test } from 'bun:test';
import { Camera2D, SpriteBatch, tint } from '@flare-engine/render';
import type { TileAnimation, TileLayer, TilemapData, TilesetRef } from '../src/tilemap-data.js';
import { TilemapRenderer } from '../src/tilemap-renderer.js';
import { makeLayer, makeMap, makeTileset } from './fixtures/builders.js';

// The module namespace, so a test can spy on an export the renderer must not call.
const tilemapData = await import('../src/tilemap-data.js');

function mockImage() {
  return {
    width: () => 160,
    height: () => 160,
    readPixels: (): Uint8Array | null => null,
  };
}

/** A 10x10 map filled with gid 1 from a 10-column, 100-tile `terrain` tileset. */
function makeGroundMap(): TilemapData {
  const layer = makeLayer(10, 10, new Array<number>(100).fill(1));
  return makeMap([layer], [makeTileset({ columns: 10, tileCount: 100 })]);
}

/** Flushes `batch` and returns each queued tile's [dstX, dstY], sorted by row then column. */
function queuedCells(batch: SpriteBatch): [number, number][] {
  const cells: [number, number][] = [];
  batch.flush((_image, commands) => {
    for (const cmd of commands) cells.push([cmd.dstX, cmd.dstY]);
  });
  return cells.sort((a, b) => a[1] - b[1] || a[0] - b[0]);
}

describe('TilemapRenderer', () => {
  test('creates a renderer with a map', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    expect(renderer.map).toBe(map);
    expect(renderer.batch.count).toBe(0);
  });

  test('draws tiles within camera bounds', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(64, 64); // 4x4 tiles visible
    camera.x = 32; // center at (32, 32)
    camera.y = 32;

    let count = -1;
    renderer.draw(camera, (batch) => {
      count = batch.count;
    });
    // View (0, 0)..(64, 64). The far edge is inclusive: column 4 and row 4 start exactly
    // on it and are kept, so cols 0..4 x rows 0..4 = 25 tiles.
    expect(count).toBe(25);
  });

  test('culls tiles outside camera bounds', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(32, 32); // 2x2 tiles viewport
    camera.x = 16; // center at (16, 16) → world (0,0) to (32,32)
    camera.y = 16;

    let count = -1;
    renderer.draw(camera, (batch) => {
      count = batch.count;
    });
    // View (0, 0)..(32, 32), far edge inclusive: cols 0..2 x rows 0..2 = 9 of the 100 tiles.
    expect(count).toBe(9);
  });

  test('a camera away from the map origin queues exactly the cells its view touches', () => {
    const renderer = new TilemapRenderer(makeGroundMap());
    renderer.setTilesetImage('terrain', mockImage());

    const camera = new Camera2D();
    camera.setViewport(32, 32);
    camera.x = 88; // view x 72..104 → columns 4 (64..80), 5 (80..96), 6 (96..112)
    camera.y = 56; // view y 40..72 → rows 2 (32..48), 3 (48..64), 4 (64..80)

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    expect(queuedCells(external)).toEqual([
      [64, 32],
      [80, 32],
      [96, 32],
      [64, 48],
      [80, 48],
      [96, 48],
      [64, 64],
      [80, 64],
      [96, 64],
    ]);
  });

  test('culling follows a non-zero layer offset', () => {
    const map = makeGroundMap();
    const layer = map.layers[0] as TileLayer;
    layer.offsetX = 20;
    layer.offsetY = -6;
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const camera = new Camera2D();
    camera.setViewport(32, 32);
    camera.x = 88; // view x 72..104; column c spans 16c + 20 .. 16c + 36 → columns 3, 4, 5
    camera.y = 56; // view y 40..72; row r spans 16r - 6 .. 16r + 10 → rows 2, 3, 4

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    expect(queuedCells(external)).toEqual([
      [68, 26],
      [84, 26],
      [100, 26],
      [68, 42],
      [84, 42],
      [100, 42],
      [68, 58],
      [84, 58],
      [100, 58],
    ]);
  });

  test('skips invisible layers', () => {
    const map = makeGroundMap();
    (map.layers[0]! as TileLayer).visible = false;
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    let count = -1;
    renderer.draw(camera, (batch) => {
      count = batch.count;
    });
    expect(count).toBe(0);
  });

  test('skips tiles with no tileset image', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    // Don't set any tileset image

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    let count = -1;
    renderer.draw(camera, (batch) => {
      count = batch.count;
    });
    expect(count).toBe(0);
  });

  test('skips empty tiles (gid 0)', () => {
    const map = makeGroundMap();
    // Make half the tiles empty
    const layer = map.layers[0] as TileLayer;
    for (let i = 0; i < layer.tiles.length; i += 2) {
      layer.tiles[i] = 0;
    }
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    let fullCount = 0;
    // First get fully visible tile count with all tiles
    const fullMap = makeGroundMap();
    const fullRenderer = new TilemapRenderer(fullMap);
    fullRenderer.setTilesetImage('terrain', image);
    fullRenderer.draw(camera, (batch) => {
      fullCount = batch.count;
    });

    // The camera covers the whole 10x10 map: all 100 tiles, then the 50 at odd indices.
    expect(fullCount).toBe(100);

    let count = -1;
    renderer.draw(camera, (batch) => {
      count = batch.count;
    });
    expect(count).toBe(50);
  });
});

describe('TilemapRenderer.drawInto', () => {
  test('queues tiles into an external batch, not into renderer.batch', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    // The camera covers the whole 10x10 map.
    expect(external.count).toBe(100);
    expect(renderer.batch.count).toBe(0);
  });

  test('drawInto queues the same tile count as draw()', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    const image = mockImage();
    renderer.setTilesetImage('terrain', image);

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    // Count tiles via draw()
    let drawCount = 0;
    renderer.draw(camera, (batch) => {
      drawCount = batch.count;
    });

    // Count tiles via drawInto() into a fresh batch
    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    expect(external.count).toBe(drawCount);
  });

  test('drawInto defers flushing to the caller (queues without consuming)', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    // drawInto must NOT flush: a flush returns commands to the pool and drops the
    // count to 0. The commands stay queued for the caller to flush once.
    const queued = external.count;
    expect(queued).toBeGreaterThan(0);

    // The caller owns the single flush and receives exactly what drawInto queued.
    let flushedTotal = 0;
    external.flush((_image, commands) => {
      flushedTotal += commands.length;
    });
    expect(flushedTotal).toBe(queued);
  });
});

describe('TilemapRenderer — layer opacity and draw options', () => {
  function fullCamera() {
    const camera = new Camera2D();
    camera.setViewport(160, 160);
    camera.x = 80;
    camera.y = 80;
    return camera;
  }

  function flushAll(batch: SpriteBatch) {
    const commands: Array<{ alpha: number; effect: unknown }> = [];
    let runs = 0;
    batch.flush((_image, run) => {
      runs++;
      for (const cmd of run) commands.push({ alpha: cmd.alpha, effect: cmd.effect });
    });
    return { commands, runs };
  }

  test('a layer with opacity 0.4 queues every tile with alpha 0.4', () => {
    const map = makeGroundMap();
    (map.layers[0] as TileLayer).opacity = 0.4;
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const external = new SpriteBatch();
    renderer.drawInto(fullCamera(), external);

    const { commands } = flushAll(external);
    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) expect(cmd.alpha).toBe(0.4);
  });

  test('alphaScale multiplies layer.opacity', () => {
    const map = makeGroundMap();
    (map.layers[0] as TileLayer).opacity = 0.5;
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const external = new SpriteBatch();
    renderer.drawInto(fullCamera(), external, { alphaScale: 0.5 });

    const { commands } = flushAll(external);
    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) expect(cmd.alpha).toBe(0.25);
  });

  test('drawInto with a shared effect sets it on every tile and keeps one batch run', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    const night = tint({ r: 0.2, g: 0.2, b: 0.6, a: 1 }, 0.5);

    const external = new SpriteBatch();
    renderer.drawInto(fullCamera(), external, { effect: night });

    const { commands, runs } = flushAll(external);
    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) expect(cmd.effect).toBe(night);
    expect(runs).toBe(1);
  });

  test('draw(camera, flush, opts) threads the same options', () => {
    const map = makeGroundMap();
    (map.layers[0] as TileLayer).opacity = 0.8;
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    const night = tint({ r: 0.2, g: 0.2, b: 0.6, a: 1 }, 0.5);

    let seen = 0;
    renderer.draw(
      fullCamera(),
      (batch) => {
        const { commands, runs } = flushAll(batch);
        seen = commands.length;
        for (const cmd of commands) {
          expect(cmd.alpha).toBe(0.4);
          expect(cmd.effect).toBe(night);
        }
        expect(runs).toBe(1);
      },
      { effect: night, alphaScale: 0.5 },
    );
    expect(seen).toBeGreaterThan(0);
  });

  test('the two-argument call is unchanged: alpha 1, no effect', () => {
    const map = makeGroundMap();
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const external = new SpriteBatch();
    renderer.drawInto(fullCamera(), external);

    const { commands, runs } = flushAll(external);
    expect(commands.length).toBeGreaterThan(0);
    for (const cmd of commands) {
      expect(cmd.alpha).toBe(1);
      expect(cmd.effect).toBeUndefined();
    }
    expect(runs).toBe(1);
  });
});

describe('TilemapRenderer — flip-bit source rect (regression)', () => {
  // Exercises the `(gid & GID_FLIP_MASK) - tileset.firstGid` mask at tilemap-renderer.ts.
  // Without the mask: localId = 2147483667 - 17 = 2147483650,
  //   srcRow = floor(2147483650 / 4) = 536870912, srcY = 536870912 * 16 = 8589934592 (wrong).
  // With the mask: localId = 19 - 17 = 2, srcRow = 0, srcY = 0 (correct).
  test('H-flipped tile uses same source rect as unflipped tile', () => {
    // Real unsigned Tiled H-flip form: 19 + 0x80000000 = 2147483667 (positive float64).
    // Authored with + (not |) to mirror actual JSON values Tiled exports.
    const FLIP_H_UINT = 0x80000000; // 2147483648 as float64 Number
    const flippedGid = 19 + FLIP_H_UINT; // 2147483667

    // Layer: col 0 = unflipped gid 19 (props, local 2), col 1 = H-flipped gid 2147483667.
    // Both map to localId=2, srcCol=2, srcRow=0 → srcX=32, srcY=0.
    const map = makeMap(
      [makeLayer(2, 1, [19, flippedGid])],
      [makeTileset(), makeTileset({ name: 'props', firstGid: 17 })],
    );

    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    const propsImage = mockImage();
    renderer.setTilesetImage('props', propsImage);

    const camera = new Camera2D();
    camera.setViewport(64, 32);
    camera.x = 16;
    camera.y = 8;

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    const captured: Array<{ srcX: number; srcY: number; dstX: number }> = [];
    external.flush((_image, commands) => {
      for (const cmd of commands) {
        captured.push({ srcX: cmd.srcX, srcY: cmd.srcY, dstX: cmd.dstX });
      }
    });

    expect(captured).toHaveLength(2);
    const unflipped = captured.find((c) => c.dstX === 0)!;
    const flipped = captured.find((c) => c.dstX === 16)!;
    expect(unflipped.srcX).toBe(32); // localId=2, col 2 of 4 → 2*16
    expect(unflipped.srcY).toBe(0); // row 0
    // Without mask: srcY = floor(2147483650 / 4) * 16 = 8589934592 — fails here
    expect(flipped.srcX).toBe(32);
    expect(flipped.srcY).toBe(0);
  });
});

describe('TilemapRenderer — flipped GIDs draw mirrored', () => {
  // Unsigned Tiled bit values, combined with + as Tiled's JSON exports them.
  const H = 0x80000000;
  const V = 0x40000000;
  const D = 0x20000000;
  const GID = 3; // firstGid 1, local id 2 → srcX 32, srcY 0
  const QUARTER = Math.PI / 2;

  // cols 0..7: plain, H, V, H+V, D+H, D+V, D, D+H+V
  const gids = [
    GID,
    GID + H,
    GID + V,
    GID + H + V,
    GID + D + H,
    GID + D + V,
    GID + D,
    GID + D + H + V,
  ];
  const expected: Array<{ flipX: boolean; flipY: boolean; rotation: number }> = [
    { flipX: false, flipY: false, rotation: 0 },
    { flipX: true, flipY: false, rotation: 0 },
    { flipX: false, flipY: true, rotation: 0 },
    { flipX: true, flipY: true, rotation: 0 },
    { flipX: false, flipY: false, rotation: QUARTER },
    { flipX: false, flipY: false, rotation: -QUARTER },
    { flipX: false, flipY: true, rotation: QUARTER },
    { flipX: true, flipY: false, rotation: QUARTER },
  ];

  interface Captured {
    srcX: number;
    srcY: number;
    dstX: number;
    dstY: number;
    flipX: boolean;
    flipY: boolean;
    rotation: number;
    anchorX: number;
    anchorY: number;
  }

  function drawRow(offsetX = 0, offsetY = 0): Captured[] {
    const map = makeMap([makeLayer(8, 1, gids, { offsetX, offsetY })], [makeTileset()]);

    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());

    const camera = new Camera2D();
    camera.setViewport(128, 16);
    camera.x = 64;
    camera.y = 8;

    const external = new SpriteBatch();
    renderer.drawInto(camera, external);

    const captured: Captured[] = [];
    external.flush((_image, commands) => {
      for (const cmd of commands) {
        captured.push({
          srcX: cmd.srcX,
          srcY: cmd.srcY,
          dstX: cmd.dstX,
          dstY: cmd.dstY,
          flipX: cmd.flipX,
          flipY: cmd.flipY,
          rotation: cmd.rotation,
          anchorX: cmd.anchorX,
          anchorY: cmd.anchorY,
        });
      }
    });
    captured.sort((a, b) => a.dstX - b.dstX);
    return captured;
  }

  test('every flip combination maps to the Tiled table, turns about the tile centre and stays in its cell', () => {
    const captured = drawRow();
    expect(captured).toHaveLength(8);
    for (let col = 0; col < 8; col++) {
      const cmd = captured[col]!;
      const want = expected[col]!;
      expect(cmd.dstX).toBe(col * 16);
      expect(cmd.dstY).toBe(0);
      expect(cmd.srcX).toBe(32);
      expect(cmd.srcY).toBe(0);
      expect(cmd.flipX).toBe(want.flipX);
      expect(cmd.flipY).toBe(want.flipY);
      expect(cmd.rotation).toBe(want.rotation);
      expect(cmd.anchorX).toBe(0.5);
      expect(cmd.anchorY).toBe(0.5);
    }
  });

  test('an H-flipped tile honours the layer offset', () => {
    const captured = drawRow(4, 6);
    expect(captured).toHaveLength(8);
    const cmd = captured[1]!;
    expect(cmd.flipX).toBe(true);
    expect(cmd.dstX).toBe(1 * 16 + 4);
    expect(cmd.dstY).toBe(6);
  });
});

describe('TilemapRenderer — animated tiles', () => {
  // Unsigned Tiled flip bits, combined with + as Tiled's JSON exports them.
  const H = 0x80000000;
  const V = 0x40000000;
  const D = 0x20000000;
  const QUARTER = Math.PI / 2;

  // 4-column tileset, firstGid 1. Local 0 (gid 1) is animated over row 1 of the
  // sheet — frames 4, 5, 6 → src (0,16), (16,16), (32,16) — so every frame differs
  // from the authored local 0 at src (0,0). Local 3 (gid 4, src (48,0)) is static.
  const ANIMATED_GID = 1;
  const STATIC_GID = 4;

  function makeAnimation(): TileAnimation {
    return {
      frames: Uint32Array.of(4, 5, 6),
      ends: Float64Array.of(0.1, 0.35, 0.5),
      duration: 0.5,
    };
  }

  function makeAnimatedMap(gids: number[]): TilemapData {
    const tileset = makeTileset({ animations: new Map([[0, makeAnimation()]]) });
    return makeMap([makeLayer(gids.length, 1, gids)], [tileset]);
  }

  function rowCamera(cols: number) {
    const camera = new Camera2D();
    camera.setViewport(cols * 16, 16);
    camera.x = cols * 8;
    camera.y = 8;
    return camera;
  }

  interface Captured {
    srcX: number;
    srcY: number;
    dstX: number;
    flipX: boolean;
    flipY: boolean;
    rotation: number;
  }

  function capture(batch: SpriteBatch): Captured[] {
    const captured: Captured[] = [];
    batch.flush((_image, commands) => {
      for (const cmd of commands) {
        captured.push({
          srcX: cmd.srcX,
          srcY: cmd.srcY,
          dstX: cmd.dstX,
          flipX: cmd.flipX,
          flipY: cmd.flipY,
          rotation: cmd.rotation,
        });
      }
    });
    captured.sort((a, b) => a.dstX - b.dstX);
    return captured;
  }

  function drawRow(gids: number[], opts?: { time?: number; alphaScale?: number }): Captured[] {
    const renderer = new TilemapRenderer(makeAnimatedMap(gids));
    renderer.setTilesetImage('terrain', mockImage());
    const external = new SpriteBatch();
    if (opts === undefined) renderer.drawInto(rowCamera(gids.length), external);
    else renderer.drawInto(rowCamera(gids.length), external, opts);
    const captured = capture(external);
    expect(captured).toHaveLength(gids.length);
    return captured;
  }

  function src(cmd: Captured): [number, number] {
    return [cmd.srcX, cmd.srcY];
  }

  test('time 0 draws the first frame, not the authored tile', () => {
    expect(src(drawRow([ANIMATED_GID], { time: 0 })[0]!)).toEqual([0, 16]);
  });

  test('a time inside the first frame still draws the first frame', () => {
    expect(src(drawRow([ANIMATED_GID], { time: 0.05 })[0]!)).toEqual([0, 16]);
  });

  test('a time exactly on the first frame boundary draws the next frame', () => {
    expect(src(drawRow([ANIMATED_GID], { time: 0.1 })[0]!)).toEqual([16, 16]);
  });

  test('a time inside the last frame draws the last frame', () => {
    expect(src(drawRow([ANIMATED_GID], { time: 0.4 })[0]!)).toEqual([32, 16]);
  });

  test('a time past the duration wraps around the cycle', () => {
    // 1.2 s = two full 0.5 s cycles + 0.2 s → second frame.
    expect(src(drawRow([ANIMATED_GID], { time: 1.2 })[0]!)).toEqual([16, 16]);
  });

  test('a negative time wraps forward from the end of the cycle', () => {
    // -0.1 s → 0.4 s into the cycle → third frame.
    expect(src(drawRow([ANIMATED_GID], { time: -0.1 })[0]!)).toEqual([32, 16]);
  });

  test('flip bits of the authored gid survive on an animated tile', () => {
    const captured = drawRow(
      [ANIMATED_GID + H, ANIMATED_GID + V, ANIMATED_GID + D + H, ANIMATED_GID + D + V],
      { time: 0.2 },
    );
    for (const cmd of captured) expect(src(cmd)).toEqual([16, 16]);
    expect(captured[0]!.flipX).toBe(true);
    expect(captured[0]!.flipY).toBe(false);
    expect(captured[0]!.rotation).toBe(0);
    expect(captured[1]!.flipX).toBe(false);
    expect(captured[1]!.flipY).toBe(true);
    expect(captured[1]!.rotation).toBe(0);
    expect(captured[2]!.flipX).toBe(false);
    expect(captured[2]!.flipY).toBe(false);
    expect(captured[2]!.rotation).toBe(QUARTER);
    expect(captured[3]!.flipX).toBe(false);
    expect(captured[3]!.flipY).toBe(false);
    expect(captured[3]!.rotation).toBe(-QUARTER);
  });

  test('an unanimated tile is unchanged when time is set', () => {
    const captured = drawRow([ANIMATED_GID, STATIC_GID], { time: 0.2 });
    expect(src(captured[0]!)).toEqual([16, 16]);
    expect(src(captured[1]!)).toEqual([48, 0]);
  });

  test('the two-argument drawInto draws the authored tile', () => {
    const captured = drawRow([ANIMATED_GID, STATIC_GID]);
    expect(src(captured[0]!)).toEqual([0, 0]);
    expect(src(captured[1]!)).toEqual([48, 0]);
  });

  test('opts without time draw the authored tile', () => {
    expect(src(drawRow([ANIMATED_GID], { alphaScale: 0.5 })[0]!)).toEqual([0, 0]);
  });

  test('a non-finite time draws the authored tile', () => {
    for (const time of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      expect(src(drawRow([ANIMATED_GID], { time })[0]!)).toEqual([0, 0]);
    }
  });

  test('draw(camera, flush, opts) threads time the same way', () => {
    const renderer = new TilemapRenderer(makeAnimatedMap([ANIMATED_GID]));
    renderer.setTilesetImage('terrain', mockImage());
    let seen: Captured[] = [];
    renderer.draw(
      rowCamera(1),
      (batch) => {
        seen = capture(batch);
      },
      { time: 0.4 },
    );
    expect(seen).toHaveLength(1);
    expect(src(seen[0]!)).toEqual([32, 16]);
  });

  test('a tileset without animations draws the authored tile when time is set', () => {
    const map = makeAnimatedMap([ANIMATED_GID]);
    delete map.tilesets[0]!.animations;
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    const external = new SpriteBatch();
    renderer.drawInto(rowCamera(1), external, { time: 0.2 });
    const captured = capture(external);
    expect(captured).toHaveLength(1);
    expect(src(captured[0]!)).toEqual([0, 0]);
  });
});

describe('TilemapRenderer — drawInto stays on the non-allocating forms', () => {
  // JS cannot observe a transient object literal directly. What can be measured is that
  // drawInto never reaches the two allocating forms it has `…Into` replacements for:
  // `camera.getBounds()` (a Rect per draw) and `getTileSourceRect()` (a Rect per tile).
  test('200 animated draws never call camera.getBounds or getTileSourceRect', () => {
    const anim: TileAnimation = {
      frames: Uint32Array.of(4, 5, 6),
      ends: Float64Array.of(0.1, 0.35, 0.5),
      duration: 0.5,
    };
    const tileset = makeTileset({ animations: new Map([[0, anim]]) });
    const map = makeMap([makeLayer(4, 1, [1, 1 + 0x80000000, 4, 1])], [tileset]);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    const camera = new Camera2D();
    camera.setViewport(64, 16);
    camera.x = 32;
    camera.y = 8;
    const external = new SpriteBatch();

    const getBounds = spyOn(camera, 'getBounds');
    const getTileSourceRect = spyOn(tilemapData, 'getTileSourceRect');
    try {
      for (let i = 0; i < 200; i++) {
        renderer.drawInto(camera, external, { time: i * 0.037 - 1 });
        expect(external.count).toBe(4);
        external.flush(() => {});
      }
      expect(getBounds).toHaveBeenCalledTimes(0);
      expect(getTileSourceRect).toHaveBeenCalledTimes(0);

      // Not vacuous: both spies are live and count a call made through them.
      camera.getBounds();
      tilemapData.getTileSourceRect(tileset, 1);
      expect(getBounds).toHaveBeenCalledTimes(1);
      expect(getTileSourceRect).toHaveBeenCalledTimes(1);
    } finally {
      getBounds.mockRestore();
      getTileSourceRect.mockRestore();
    }
  });
});

describe('TilemapRenderer — tileset and image resolved once per run', () => {
  const H = 0x80000000;
  const V = 0x40000000;
  const D = 0x20000000;

  // terrain owns gids 1..16, props owns 17..32; both are 4 columns of 16px tiles.
  const A = 2;
  const B = 18;

  // Recorded from the per-tile renderer (before resolution was memoised per run).
  const GOLDEN_OVERLAP: string[] = [
    'terrain | src 16,0,16,16 | dst 0,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'props | src 48,0,16,16 | dst 16,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'terrain | src 16,0,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
  ];
  const GOLDEN_PAST_END: string[] = [
    'props | src 16,0,16,16 | dst 0,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'props | src 48,80,16,16 | dst 16,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'props | src 16,0,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
  ];
  const GOLDEN_UNSORTED: string[] = [
    'terrain | src 48,64,16,16 | dst 0,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'terrain | src 48,64,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'terrain | src 0,64,16,16 | dst 48,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
  ];
  const GOLDEN_STATIC: string[] = [
    'terrain | src 16,0,16,16 | dst 0,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'terrain | src 16,0,16,16 | dst 16,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip x- | normal | plain',
    'props | src 16,0,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'props | src 16,0,16,16 | dst 48,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -y | normal | plain',
    'terrain | src 16,0,16,16 | dst 64,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 1q | flip -- | normal | plain',
    'props | src 32,0,16,16 | dst 0,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'props | src 32,0,16,16 | dst 16,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot 1q | flip -y | normal | plain',
    'props | src 32,0,16,16 | dst 32,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip xy | normal | plain',
    'terrain | src 32,16,16,16 | dst 48,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    'terrain | src 16,0,16,16 | dst 64,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot -1q | flip -- | normal | plain',
    'props | src 48,48,16,16 | dst 80,16,16,16 | anchor 0.5,0.5 | alpha 1 | rot 1q | flip x- | normal | plain',
    'props | src 32,0,16,16 | dst 20,-8,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip x- | normal | plain',
    'terrain | src 16,0,16,16 | dst 36,-8,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -y | normal | plain',
    'terrain | src 48,48,16,16 | dst 68,-8,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
    'props | src 0,0,16,16 | dst 84,-8,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
  ];
  const GOLDEN_ANIMATED: string[] = [
    'terrain | src 16,16,16,16 | dst 0,0,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
    'terrain | src 16,16,16,16 | dst 16,0,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip x- | normal | plain',
    'props | src 16,0,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
    'props | src 16,0,16,16 | dst 48,0,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -y | normal | plain',
    'terrain | src 16,16,16,16 | dst 64,0,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 1q | flip -- | normal | plain',
    'props | src 32,32,16,16 | dst 0,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
    'props | src 32,32,16,16 | dst 16,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 1q | flip -y | normal | plain',
    'props | src 32,32,16,16 | dst 32,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip xy | normal | plain',
    'terrain | src 32,16,16,16 | dst 48,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 0q | flip -- | normal | plain',
    'terrain | src 16,16,16,16 | dst 64,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot -1q | flip -- | normal | plain',
    'props | src 48,48,16,16 | dst 80,16,16,16 | anchor 0.5,0.5 | alpha 0.5 | rot 1q | flip x- | normal | plain',
    'props | src 32,32,16,16 | dst 20,-8,16,16 | anchor 0.5,0.5 | alpha 0.25 | rot 0q | flip x- | normal | plain',
    'terrain | src 16,16,16,16 | dst 36,-8,16,16 | anchor 0.5,0.5 | alpha 0.25 | rot 0q | flip -y | normal | plain',
    'terrain | src 48,48,16,16 | dst 68,-8,16,16 | anchor 0.5,0.5 | alpha 0.25 | rot 0q | flip -- | normal | plain',
    'props | src 0,0,16,16 | dst 84,-8,16,16 | anchor 0.5,0.5 | alpha 0.25 | rot 0q | flip -- | normal | plain',
  ];

  const terrainTileset = (tileCount = 16) => makeTileset({ tileCount });
  const propsTileset = () => makeTileset({ name: 'props', firstGid: 17 });

  function gridLayer(gids: number[], width = gids.length): TileLayer {
    return makeLayer(width, gids.length / width, gids);
  }

  function makeRunMap(layers: TileLayer[], tilesets?: TilesetRef[]): TilemapData {
    return makeMap(layers, tilesets ?? [terrainTileset(), propsTileset()]);
  }

  function mapCamera(map: TilemapData) {
    const camera = new Camera2D();
    camera.setViewport(map.width * 16, map.height * 16);
    camera.x = map.width * 8;
    camera.y = map.height * 8;
    return camera;
  }

  // The tileset owning a gid is found by walking `map.tilesets`, so every walk
  // the renderer starts is one resolution.
  function countTilesetWalks(map: TilemapData): () => number {
    const tilesets = map.tilesets;
    const walk = tilesets[Symbol.iterator].bind(tilesets);
    let walks = 0;
    tilesets[Symbol.iterator] = () => {
      walks++;
      return walk();
    };
    return () => walks;
  }

  // One line per queued command, in queue order, naming the image by label.
  function dump(batch: SpriteBatch, labels: Map<unknown, string>): string[] {
    const lines: string[] = [];
    batch.flush((_image, commands) => {
      for (const c of commands) {
        lines.push(
          [
            labels.get(c.image) ?? '?',
            `src ${c.srcX},${c.srcY},${c.srcW},${c.srcH}`,
            `dst ${c.dstX},${c.dstY},${c.dstW},${c.dstH}`,
            `anchor ${c.anchorX},${c.anchorY}`,
            `alpha ${c.alpha}`,
            `rot ${c.rotation / (Math.PI / 2)}q`,
            `flip ${c.flipX ? 'x' : '-'}${c.flipY ? 'y' : '-'}`,
            `${c.blend}${c.stretch ? ' stretch' : ''}`,
            c.effect === undefined ? 'plain' : 'effect',
          ].join(' | '),
        );
      }
    });
    return lines;
  }

  function drawRunMap(
    map: TilemapData,
    images: Record<string, ReturnType<typeof mockImage>>,
    opts?: { time?: number; alphaScale?: number },
  ): string[] {
    const renderer = new TilemapRenderer(map);
    const labels = new Map<unknown, string>();
    for (const [name, image] of Object.entries(images)) {
      renderer.setTilesetImage(name, image);
      labels.set(image, name);
    }
    const batch = new SpriteBatch();
    renderer.drawInto(mapCamera(map), batch, opts);
    return dump(batch, labels);
  }

  function drawnImages(renderer: TilemapRenderer, map: TilemapData): unknown[] {
    const batch = new SpriteBatch();
    renderer.drawInto(mapCamera(map), batch);
    const images: unknown[] = [];
    batch.flush((_image, commands) => {
      for (const c of commands) images.push(c.image);
    });
    return images;
  }

  function expectSameImages(actual: unknown[], expected: unknown[]): void {
    expect(actual).toHaveLength(expected.length);
    for (let i = 0; i < expected.length; i++) expect(actual[i]).toBe(expected[i]);
  }

  test('a row of two same-tileset runs resolves twice, not once per tile', () => {
    const map = makeRunMap([gridLayer([1, 2, 3, 4, 17, 18, 19, 20])]);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    renderer.setTilesetImage('props', mockImage());
    const batch = new SpriteBatch();
    const walks = countTilesetWalks(map);

    renderer.drawInto(mapCamera(map), batch);

    expect(batch.count).toBe(8);
    expect(walks()).toBe(2);
  });

  test('mixed runs A A B B A resolve three times', () => {
    const map = makeRunMap([gridLayer([A, A, B, B, A])]);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    renderer.setTilesetImage('props', mockImage());
    const batch = new SpriteBatch();
    const walks = countTilesetWalks(map);

    renderer.drawInto(mapCamera(map), batch);

    expect(batch.count).toBe(5);
    expect(walks()).toBe(3);
  });

  test('empty, flipped and animated tiles do not break a run', () => {
    const tilesets = [terrainTileset(), propsTileset()];
    tilesets[0]!.animations = new Map([
      [1, { frames: Uint32Array.of(4, 5), ends: Float64Array.of(0.1, 0.2), duration: 0.2 }],
    ]);
    const map = makeRunMap([gridLayer([A, 0, A + H, 3 + D + V, 0, B, B + H + V])], tilesets);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    renderer.setTilesetImage('props', mockImage());
    const batch = new SpriteBatch();
    const walks = countTilesetWalks(map);

    renderer.drawInto(mapCamera(map), batch, { time: 0.15 });

    expect(batch.count).toBe(5);
    expect(walks()).toBe(2);
  });

  test('a run of tiles whose tileset has no image still resolves once', () => {
    const map = makeRunMap([gridLayer([A, A, A, B, B])]);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('props', mockImage());
    const batch = new SpriteBatch();
    const walks = countTilesetWalks(map);

    renderer.drawInto(mapCamera(map), batch);

    expect(batch.count).toBe(2);
    expect(walks()).toBe(2);
  });

  test('a tileset without an image skips its tiles and draws the rest in place', () => {
    const map = makeRunMap([gridLayer([A, A, B, B, A])]);
    expect(drawRunMap(map, { props: mockImage() })).toEqual([
      'props | src 16,0,16,16 | dst 32,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
      'props | src 16,0,16,16 | dst 48,0,16,16 | anchor 0.5,0.5 | alpha 1 | rot 0q | flip -- | normal | plain',
    ]);
  });

  test('setTilesetImage mid-session takes effect on the next draw', () => {
    const map = makeRunMap([gridLayer([A, A, B, B, A])]);
    const renderer = new TilemapRenderer(map);
    const terrain = mockImage();
    const props = mockImage();
    const terrain2 = mockImage();

    renderer.setTilesetImage('terrain', terrain);
    expectSameImages(drawnImages(renderer, map), [terrain, terrain, terrain]);

    renderer.setTilesetImage('props', props);
    expectSameImages(drawnImages(renderer, map), [terrain, terrain, props, props, terrain]);

    renderer.setTilesetImage('terrain', terrain2);
    expectSameImages(drawnImages(renderer, map), [terrain2, terrain2, props, props, terrain2]);
  });

  test('an image set before its tileset joins the map is used once the tileset is there', () => {
    const map = makeRunMap([gridLayer([A, B])], [terrainTileset()]);
    const renderer = new TilemapRenderer(map);
    const terrain = mockImage();
    const props = mockImage();
    renderer.setTilesetImage('terrain', terrain);
    renderer.setTilesetImage('props', props);

    // Gid 18 has no tileset of its own yet, so it falls to the last one below it.
    expectSameImages(drawnImages(renderer, map), [terrain, terrain]);

    map.tilesets.push(propsTileset());
    expectSameImages(drawnImages(renderer, map), [terrain, props]);
  });

  test('a gid inside an earlier tileset tile count but past the next firstGid uses the later tileset', () => {
    const tilesets = [terrainTileset(100), propsTileset()];
    const map = makeRunMap([gridLayer([A, 20, A])], tilesets);
    expect(drawRunMap(map, { terrain: mockImage(), props: mockImage() })).toEqual(GOLDEN_OVERLAP);
  });

  test('a gid past the last tileset tile count still draws from the last tileset', () => {
    const map = makeRunMap([gridLayer([B, 40, B])]);
    expect(drawRunMap(map, { terrain: mockImage(), props: mockImage() })).toEqual(GOLDEN_PAST_END);
  });

  test('tilesets out of firstGid order resolve as a front-to-back walk does', () => {
    const tilesets = [propsTileset(), terrainTileset()];
    const map = makeRunMap([gridLayer([20, 5, 20, 17])], tilesets);
    expect(drawRunMap(map, { terrain: mockImage(), props: mockImage() })).toEqual(GOLDEN_UNSORTED);
  });

  test('two layers of flipped and animated tiles over two tilesets queue the recorded commands', () => {
    const tilesets = [terrainTileset(), propsTileset()];
    tilesets[0]!.animations = new Map([
      [
        1,
        { frames: Uint32Array.of(4, 5, 6), ends: Float64Array.of(0.1, 0.35, 0.5), duration: 0.5 },
      ],
    ]);
    tilesets[1]!.animations = new Map([
      [2, { frames: Uint32Array.of(9, 10), ends: Float64Array.of(0.2, 0.4), duration: 0.4 }],
    ]);
    const ground = gridLayer(
      [A, A + H, B, B + V, A + D + H, 0, 19, 19 + D, 19 + H + V, 7, A + D + V, 32 + D + H + V],
      6,
    );
    const overlay = gridLayer([0, 19 + H, A + V, 0, 16, 17], 6);
    overlay.opacity = 0.5;
    overlay.offsetX = 4;
    overlay.offsetY = -8;
    const map = makeRunMap([ground, overlay], tilesets);
    const images = { terrain: mockImage(), props: mockImage() };

    expect(drawRunMap(map, images)).toEqual(GOLDEN_STATIC);
    expect(drawRunMap(map, images, { time: 0.3, alphaScale: 0.5 })).toEqual(GOLDEN_ANIMATED);
  });
});

// The cull rect is Camera2D.getBoundsInto, from the built @flare-engine/render: the renderer adds
// nothing for rotation, so these fail against a render build whose bounds ignore it.
describe('TilemapRenderer — rotated camera', () => {
  /** A 40x40 map of 16 px tiles, every cell gid 1. */
  function makeBigMap(): TilemapData {
    const layer = makeLayer(40, 40, new Array<number>(1600).fill(1));
    return makeMap([layer], [makeTileset()]);
  }

  /** The cells `renderer` queues for `camera`, as a set of "col,row" keys. */
  function queuedCellKeys(renderer: TilemapRenderer, camera: Camera2D): Set<string> {
    const batch = new SpriteBatch();
    renderer.drawInto(camera, batch);
    const keys = new Set<string>();
    batch.flush((_image, commands) => {
      for (const cmd of commands)
        keys.add(`${Math.floor(cmd.dstX / 16)},${Math.floor(cmd.dstY / 16)}`);
    });
    return keys;
  }

  /** The cell under every 8th screen pixel of the viewport, edges included. */
  function cellsOnScreen(camera: Camera2D): Set<string> {
    const keys = new Set<string>();
    for (let sy = 0; sy <= camera.viewportHeight; sy += 8) {
      for (let sx = 0; sx <= camera.viewportWidth; sx += 8) {
        const world = camera.screenToWorld(sx, sy);
        keys.add(`${Math.floor(world.x / 16)},${Math.floor(world.y / 16)}`);
      }
    }
    return keys;
  }

  function makeCamera(rotation: number): Camera2D {
    const camera = new Camera2D();
    camera.setViewport(320, 96);
    camera.x = 320;
    camera.y = 320;
    camera.rotation = rotation;
    return camera;
  }

  test('a quarter-turned camera queues the tiles of the turned view, not of the unturned one', () => {
    const renderer = new TilemapRenderer(makeBigMap());
    renderer.setTilesetImage('terrain', mockImage());
    const camera = makeCamera(Math.PI / 2);

    const queued = queuedCellKeys(renderer, camera);
    // The turned 320x96 view covers world x 272..368, y 160..480.
    expect(queued.has('20,10')).toBe(true); // (320, 160): the top of the turned view
    expect(queued.has('20,29')).toBe(true); // (320, 479): its bottom
    for (const key of cellsOnScreen(camera)) expect(queued.has(key)).toBe(true);
    // Nothing from the unturned view's sides: x 160..256 and x 384..480 are off screen.
    expect(queued.has('12,20')).toBe(false);
    expect(queued.has('27,20')).toBe(false);
  });

  test('at any angle every tile under the screen is queued', () => {
    const renderer = new TilemapRenderer(makeBigMap());
    renderer.setTilesetImage('terrain', mockImage());
    for (const rotation of [0.3, -0.7, 1.2, 2.5, Math.PI, -Math.PI / 2, 4]) {
      const camera = makeCamera(rotation);
      const queued = queuedCellKeys(renderer, camera);
      for (const key of cellsOnScreen(camera)) expect(queued.has(key)).toBe(true);
    }
  });

  test('a zoomed rotated camera culls with the zoomed view', () => {
    const renderer = new TilemapRenderer(makeBigMap());
    renderer.setTilesetImage('terrain', mockImage());
    const camera = makeCamera(Math.PI / 2);
    camera.zoom = 2;

    const queued = queuedCellKeys(renderer, camera);
    for (const key of cellsOnScreen(camera)) expect(queued.has(key)).toBe(true);
    // Zoom 2 halves the view: world x 296..344, y 240..400.
    expect(queued.has('20,12')).toBe(false);
    expect(queued.has('20,27')).toBe(false);
  });

  test('an unrotated camera queues exactly what it did', () => {
    const renderer = new TilemapRenderer(makeBigMap());
    renderer.setTilesetImage('terrain', mockImage());
    const batch = new SpriteBatch();
    renderer.drawInto(makeCamera(0), batch);
    // View x 160..480, y 272..368, far edges inclusive: cols 10..30 x rows 17..23.
    expect(batch.count).toBe(21 * 7);
  });
});

describe('TilemapRenderer — tileset without a sheet', () => {
  test('tiles of a tileset with 0 columns are skipped even when an image is set for it', () => {
    const terrain = makeTileset({ tileCount: 4 });
    const sprites = makeTileset({ name: 'sprites', firstGid: 5, columns: 0, tileCount: 2 });
    const map = makeMap([makeLayer(3, 1, [1, 5, 2])], [terrain, sprites]);
    const renderer = new TilemapRenderer(map);
    renderer.setTilesetImage('terrain', mockImage());
    renderer.setTilesetImage('sprites', mockImage());
    const camera = new Camera2D();
    camera.setViewport(48, 16);
    camera.x = 24;
    camera.y = 8;
    const batch = new SpriteBatch();

    renderer.drawInto(camera, batch);

    const drawn: number[][] = [];
    batch.flush((_image, commands) => {
      for (const cmd of commands) drawn.push([cmd.srcX, cmd.srcY, cmd.dstX, cmd.dstY]);
    });
    expect(drawn.sort((a, b) => a[2]! - b[2]!)).toEqual([
      [0, 0, 0, 0],
      [16, 0, 32, 0],
    ]);
  });
});
