import { describe, expect, test } from 'bun:test';
import { extractColliders } from '../src/tilemap-collider.js';
import type { ObjectLayer, TileLayer, TilemapData } from '../src/tilemap-data.js';
import { makeLayer, makeMap, makeTileset } from './fixtures/builders.js';

function makeSolidMap(): TilemapData {
  // 4x3 grid, tiles 1-12
  // Tileset: local IDs 0 and 2 are solid (GIDs 1 and 3)
  const layer = makeLayer(4, 3, [1, 2, 3, 0, 5, 6, 7, 8, 9, 10, 11, 12]);
  const tileset = makeTileset({ name: 'tiles', solidTiles: new Set([0, 2]) });
  return makeMap([layer], [tileset]);
}

// 'ground' (2 solid tiles) under 'decoration', where all 12 tiles are GID 1 (local 0, solid).
function makeTwoLayerMap(): TilemapData {
  const map = makeSolidMap();
  map.layers.push(makeLayer(4, 3, new Array<number>(12).fill(1), { name: 'decoration' }));
  return map;
}

describe('extractColliders', () => {
  test('extracts colliders for solid tiles', () => {
    const map = makeSolidMap();
    const colliders = extractColliders(map);

    // Solid local IDs: 0, 2
    // GID 1 = local 0 (solid) → at (0,0)
    // GID 2 = local 1 (not solid)
    // GID 3 = local 2 (solid) → at (2,0)
    // GID 0 = empty → skipped
    // GID 5 = local 4 (not solid)
    // etc.
    expect(colliders).toHaveLength(2);
  });

  test('collider positions are tile centers', () => {
    const map = makeSolidMap();
    const colliders = extractColliders(map);

    // GID 1 at col=0, row=0: center = (8, 8)
    const c0 = colliders.find((c) => c.col === 0 && c.row === 0);
    expect(c0).toBeDefined();
    expect(c0!.x).toBe(8); // 0*16 + 16*0.5
    expect(c0!.y).toBe(8);

    // GID 3 at col=2, row=0: center = (40, 8)
    const c1 = colliders.find((c) => c.col === 2 && c.row === 0);
    expect(c1).toBeDefined();
    expect(c1!.x).toBe(40); // 2*16 + 8
    expect(c1!.y).toBe(8);
  });

  test('collider shapes are AABB with tile dimensions', () => {
    const map = makeSolidMap();
    const colliders = extractColliders(map);
    for (const c of colliders) {
      expect(c.shape.type).toBe('aabb');
      expect(c.shape.hw).toBe(8); // 16/2
      expect(c.shape.hh).toBe(8);
    }
  });

  test('filters by layer name', () => {
    const map = makeTwoLayerMap();

    // Only extract from 'ground' layer
    const groundColliders = extractColliders(map, 'ground');
    expect(groundColliders).toHaveLength(2);

    // Extract from 'decoration' layer — all 12 are GID 1 (local 0, solid)
    const decoColliders = extractColliders(map, 'decoration');
    expect(decoColliders).toHaveLength(12);
  });

  test('with no layer name, extracts from every tile layer in layer order', () => {
    const colliders = extractColliders(makeTwoLayerMap());

    // 2 from 'ground', then 12 from 'decoration'.
    expect(colliders).toHaveLength(14);
    expect(colliders.slice(0, 2).map((c) => c.gid)).toEqual([1, 3]);
    expect(colliders.slice(2).every((c) => c.gid === 1)).toBe(true);
  });

  test('an object layer between the tile layers is skipped, not a stopping point', () => {
    const map = makeTwoLayerMap();
    const objects: ObjectLayer = {
      type: 'object',
      name: 'entities',
      objects: [
        {
          id: 1,
          name: 'crate',
          type: 'Crate',
          x: 0,
          y: 0,
          width: 16,
          height: 16,
          rotation: 0,
          properties: {},
        },
      ],
      visible: true,
      opacity: 1,
      properties: {},
    };
    map.layers.splice(1, 0, objects);

    expect(extractColliders(map)).toHaveLength(14);
    expect(extractColliders(map, 'entities')).toEqual([]);
  });

  test('a layer name matching no layer returns an empty array', () => {
    expect(extractColliders(makeTwoLayerMap(), 'missing')).toEqual([]);
  });

  test('returns empty array when no solid tiles', () => {
    const map = makeSolidMap();
    // Clear solid tiles
    map.tilesets[0]!.solidTiles.clear();
    const colliders = extractColliders(map);
    expect(colliders).toHaveLength(0);
  });

  test('applies layer offset to positions', () => {
    const map = makeSolidMap();
    (map.layers[0] as TileLayer).offsetX = 100;
    (map.layers[0] as TileLayer).offsetY = 50;
    const colliders = extractColliders(map);

    const c0 = colliders.find((c) => c.col === 0 && c.row === 0);
    expect(c0!.x).toBe(108); // 0*16 + 8 + 100
    expect(c0!.y).toBe(58); // 0*16 + 8 + 50
  });

  test('stores gid on colliders', () => {
    const map = makeSolidMap();
    const colliders = extractColliders(map);
    const c0 = colliders.find((c) => c.col === 0 && c.row === 0);
    expect(c0!.gid).toBe(1);
    const c1 = colliders.find((c) => c.col === 2 && c.row === 0);
    expect(c1!.gid).toBe(3);
  });
});

describe('extractColliders — later rows on a non-square tile size', () => {
  // 3x3 grid of 16x8 tiles. Local id 2 (gid 3) is solid. Row 0 holds no solid tile:
  // the solids are an H-flipped gid 3 at (col 2, row 1) and a plain gid 3 at (col 0, row 2).
  function makeWideTileMap(offsetX = 0, offsetY = 0): TilemapData {
    const layer = makeLayer(3, 3, [1, 2, 0, 0, 1, 3 + 0x80000000, 3, 0, 2], { offsetX, offsetY });
    const tileset = makeTileset({ name: 'tiles', tileHeight: 8, solidTiles: new Set([2]) });
    return makeMap([layer], [tileset]);
  }

  test('a collider is the tile centre with half extents (tileWidth / 2, tileHeight / 2)', () => {
    // (col 2, row 1): x = 2*16 + 8 = 40, y = 1*8 + 4 = 12.
    // (col 0, row 2): x = 0*16 + 8 = 8,  y = 2*8 + 4 = 20.
    expect(extractColliders(makeWideTileMap())).toEqual([
      { x: 40, y: 12, shape: { type: 'aabb', hw: 8, hh: 4 }, col: 2, row: 1, gid: 3 },
      { x: 8, y: 20, shape: { type: 'aabb', hw: 8, hh: 4 }, col: 0, row: 2, gid: 3 },
    ]);
  });

  test('the layer offset shifts the centre and leaves col, row and the shape alone', () => {
    expect(extractColliders(makeWideTileMap(100, 50))).toEqual([
      { x: 140, y: 62, shape: { type: 'aabb', hw: 8, hh: 4 }, col: 2, row: 1, gid: 3 },
      { x: 108, y: 70, shape: { type: 'aabb', hw: 8, hh: 4 }, col: 0, row: 2, gid: 3 },
    ]);
  });
});

describe('extractColliders — flip-bit regression', () => {
  // Tileset layout: tileset1 firstGid=1 tileCount=10 (no solids),
  //                 tileset2 firstGid=11 tileCount=10 (local id 2 = solid → GID 13).
  // A flipped variant of GID 13 (unsigned: 13 + 0x80000000 = 2147483661) is placed in the layer.
  // Uses arithmetic addition (+) to represent the real Tiled on-disk form (positive float64).

  function makeFlippedMap(): TilemapData {
    const ts1 = makeTileset({ columns: 5, tileCount: 10 });
    const ts2 = makeTileset({
      name: 'props',
      firstGid: 11,
      columns: 5,
      tileCount: 10,
      solidTiles: new Set([2]), // local id 2 is solid → GID 13
    });

    const flippedGid = 13 + 0x80000000; // H-flipped GID 13 (props, local 2) — real unsigned Tiled value
    // terrain (not solid), flipped-solid, empty
    return makeMap([makeLayer(3, 1, [1, flippedGid, 0])], [ts1, ts2]);
  }

  test('flipped solid tile in tileset #2 resolves to tileset #2 (not #1)', () => {
    const map = makeFlippedMap();
    const colliders = extractColliders(map);
    expect(colliders).toHaveLength(1);
    expect(colliders[0]!.col).toBe(1);
  });

  test('collider gid is the masked (stripped) gid', () => {
    const map = makeFlippedMap();
    const colliders = extractColliders(map);
    // Stored gid must be the real id (flip bits stripped) so downstream lookups work
    expect(colliders[0]!.gid).toBe(13);
  });

  test('collider position is correct for the flipped tile', () => {
    const map = makeFlippedMap();
    const colliders = extractColliders(map);
    // col=1, row=0: center = (1*16 + 8, 0*16 + 8) = (24, 8)
    expect(colliders[0]!.x).toBe(24);
    expect(colliders[0]!.y).toBe(8);
  });
});
