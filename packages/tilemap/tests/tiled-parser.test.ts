import { describe, expect, test } from 'bun:test';
import { parseTiled } from '../src/tiled-parser.js';
import { extractColliders } from '../src/tilemap-collider.js';
import { decodeGidFlags, getTilesetForGid } from '../src/tilemap-data.js';
import { expectParseError } from './fixtures/expect-parse-error.js';
import { twoTilesetFlippedTmj } from './fixtures/two-tileset-flipped.js';

/** Asserts `parseTiled(json)` throws a TilemapParseError prefixed `parseTiled: ` that has every fragment. */
function expectTiledError(json: unknown, ...fragments: (string | RegExp)[]): void {
  expectParseError(() => parseTiled(json), /^parseTiled: /, ...fragments);
}

describe('parseTiled', () => {
  test('parses a minimal orthogonal map', () => {
    const json = makeTiledJSON();
    const map = parseTiled(json);
    expect(map.width).toBe(4);
    expect(map.height).toBe(3);
    expect(map.tileWidth).toBe(16);
    expect(map.tileHeight).toBe(16);
  });

  test('parses map properties', () => {
    const json = makeTiledJSON({
      properties: [{ name: 'author', type: 'string', value: 'test' }],
    });
    const map = parseTiled(json);
    expect(map.properties.author).toBe('test');
  });

  test('parses tile layers', () => {
    const json = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 4,
          height: 3,
          data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          visible: false,
          opacity: 0.5,
          properties: [{ name: 'depth', type: 'int', value: 2 }],
        },
      ],
    });
    const map = parseTiled(json);
    expect(map.layers).toEqual([
      {
        type: 'tile',
        name: 'ground',
        width: 4,
        height: 3,
        tiles: new Uint32Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]),
        visible: false,
        opacity: 0.5,
        offsetX: 0,
        offsetY: 0,
        properties: { depth: 2 },
      },
    ]);
  });

  test('TileLayer.tiles is a Uint32Array that preserves flip-bit GIDs', () => {
    // 0x80000000 (H-flip bit set) exceeds Float32Array's 24-bit mantissa —
    // Uint32Array is the only typed-array form that holds it exactly.
    const flippedGid = 5 + 0x80000000;
    const json = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 2,
          height: 1,
          data: [1, flippedGid],
          visible: true,
          opacity: 1,
        },
      ],
    });
    const map = parseTiled(json);
    const layer = map.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(layer.tiles).toBeInstanceOf(Uint32Array);
    expect(layer.tiles[1]).toBe(flippedGid);
  });

  test('parses tile layer offset', () => {
    const json = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'fg',
          width: 4,
          height: 3,
          data: new Array(12).fill(0),
          visible: true,
          opacity: 0.5,
          offsetx: 8,
          offsety: -4,
        },
      ],
    });
    const map = parseTiled(json);
    const layer = map.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(layer.offsetX).toBe(8);
    expect(layer.offsetY).toBe(-4);
    expect(layer.opacity).toBe(0.5);
  });

  test('parses object layers', () => {
    const json = makeTiledJSON({
      layers: [
        {
          type: 'objectgroup',
          name: 'entities',
          visible: false,
          opacity: 0.5,
          properties: [{ name: 'group', type: 'string', value: 'spawns' }],
          objects: [
            {
              id: 7,
              name: 'spawn',
              type: 'PlayerSpawn',
              x: 32,
              y: 48,
              width: 24,
              height: 12,
              rotation: 90,
              properties: [{ name: 'direction', type: 'string', value: 'right' }],
            },
          ],
        },
      ],
    });
    const map = parseTiled(json);
    expect(map.layers).toEqual([
      {
        type: 'object',
        name: 'entities',
        objects: [
          {
            id: 7,
            name: 'spawn',
            type: 'PlayerSpawn',
            x: 32,
            y: 48,
            width: 24,
            height: 12,
            rotation: 90,
            properties: { direction: 'right' },
          },
        ],
        visible: false,
        opacity: 0.5,
        properties: { group: 'spawns' },
      },
    ]);
  });

  test('parses tilesets', () => {
    const json = makeTiledJSON({
      tilesets: [
        {
          firstgid: 5,
          name: 'terrain',
          tilewidth: 16,
          tileheight: 8,
          columns: 10,
          tilecount: 40,
          image: 'terrain.png',
          imagewidth: 160,
          imageheight: 32,
        },
      ],
    });
    const map = parseTiled(json);
    expect(map.tilesets).toEqual([
      {
        firstGid: 5,
        name: 'terrain',
        tileWidth: 16,
        tileHeight: 8,
        columns: 10,
        tileCount: 40,
        image: 'terrain.png',
        imageWidth: 160,
        imageHeight: 32,
        tileProperties: new Map(),
        solidTiles: new Set(),
      },
    ]);
  });

  test('parses tileset solid tiles', () => {
    const json = makeTiledJSON({
      tilesets: [
        {
          firstgid: 1,
          name: 'tiles',
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 16,
          image: 'tiles.png',
          imagewidth: 64,
          imageheight: 64,
          tiles: [
            { id: 0, properties: [{ name: 'solid', type: 'bool', value: true }] },
            { id: 3, type: 'solid' },
            { id: 5, properties: [{ name: 'collision', type: 'bool', value: true }] },
          ],
        },
      ],
    });
    const map = parseTiled(json);
    const ts = map.tilesets[0]!;
    expect(ts.solidTiles.has(0)).toBe(true);
    expect(ts.solidTiles.has(3)).toBe(true);
    expect(ts.solidTiles.has(5)).toBe(true);
    expect(ts.solidTiles.has(1)).toBe(false);
  });

  test('parses tileset tile properties', () => {
    const json = makeTiledJSON({
      tilesets: [
        {
          firstgid: 1,
          name: 'tiles',
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 16,
          image: 'tiles.png',
          imagewidth: 64,
          imageheight: 64,
          tiles: [{ id: 2, properties: [{ name: 'damage', type: 'int', value: 10 }] }],
        },
      ],
    });
    const map = parseTiled(json);
    const ts = map.tilesets[0]!;
    expect(ts.tileProperties.get(2)).toEqual({ damage: 10 });
    expect(ts.tileProperties.has(0)).toBe(false);
  });

  test('sorts tilesets by firstGid', () => {
    const json = makeTiledJSON({
      tilesets: [
        {
          firstgid: 51,
          name: 'second',
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 16,
          image: 'b.png',
          imagewidth: 64,
          imageheight: 64,
        },
        {
          firstgid: 1,
          name: 'first',
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 50,
          image: 'a.png',
          imagewidth: 64,
          imageheight: 200,
        },
      ],
    });
    const map = parseTiled(json);
    expect(map.tilesets[0]!.name).toBe('first');
    expect(map.tilesets[1]!.name).toBe('second');
  });

  test('uses class field as type for objects', () => {
    const json = makeTiledJSON({
      layers: [
        {
          type: 'objectgroup',
          name: 'objs',
          visible: true,
          opacity: 1,
          objects: [
            { id: 1, name: 'npc', class: 'Enemy', x: 0, y: 0, width: 16, height: 16, rotation: 0 },
          ],
        },
      ],
    });
    const map = parseTiled(json);
    const layer = map.layers[0]!;
    if (layer.type !== 'object') throw new Error('expected an object layer');
    expect(layer.objects[0]!.type).toBe('Enemy');
  });
});

describe('parseTiled — flip-bit fixture', () => {
  test('parses the two-tileset flipped fixture without error', () => {
    const map = parseTiled(twoTilesetFlippedTmj);
    expect(map.tilesets).toHaveLength(2);
    expect(map.tilesets[0]!.name).toBe('terrain');
    expect(map.tilesets[1]!.name).toBe('props');
  });

  test('the five flip variants of GID 19 survive parsing and resolve to props, not terrain', () => {
    const map = parseTiled(twoTilesetFlippedTmj);
    const layer = map.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    // Row 0: plain, H, V, D. Row 1: H+V+D, then terrain GID 1 and two empty cells.
    expect(Array.from(layer.tiles)).toEqual([
      19, 2147483667, 1073741843, 536870931, 3758096403, 1, 0, 0,
    ]);
    const flags = Array.from(layer.tiles.subarray(0, 5), (gid) => decodeGidFlags(gid));
    expect(flags).toEqual([
      { horizontal: false, vertical: false, diagonal: false },
      { horizontal: true, vertical: false, diagonal: false },
      { horizontal: false, vertical: true, diagonal: false },
      { horizontal: false, vertical: false, diagonal: true },
      { horizontal: true, vertical: true, diagonal: true },
    ]);
    for (const gid of layer.tiles.subarray(0, 5)) {
      expect(getTilesetForGid(map.tilesets, gid)?.name).toBe('props');
    }
    expect(getTilesetForGid(map.tilesets, layer.tiles[5]!)?.name).toBe('terrain');
  });

  test('extractColliders finds all five flipped solid tiles and no terrain tiles', () => {
    const map = parseTiled(twoTilesetFlippedTmj);
    const colliders = extractColliders(map);
    // 5 solid tiles: unflipped + H + V + D in row 0, the all-flipped variant of GID 19 at
    // (col 0, row 1). 16x16 tiles, so a centre is (col * 16 + 8, row * 16 + 8).
    const shape = { type: 'aabb', hw: 8, hh: 8 } as const;
    expect(colliders).toEqual([
      { x: 8, y: 8, shape, col: 0, row: 0, gid: 19 },
      { x: 24, y: 8, shape, col: 1, row: 0, gid: 19 },
      { x: 40, y: 8, shape, col: 2, row: 0, gid: 19 },
      { x: 56, y: 8, shape, col: 3, row: 0, gid: 19 },
      { x: 8, y: 24, shape, col: 0, row: 1, gid: 19 },
    ]);
  });

  test('all collider gids are the masked GID (19)', () => {
    const map = parseTiled(twoTilesetFlippedTmj);
    const colliders = extractColliders(map);
    for (const c of colliders) {
      expect(c.gid).toBe(19);
    }
  });
});

describe('parseTiled — validation errors', () => {
  test('throws TilemapParseError for infinite maps', () => {
    const bad = makeTiledJSON({ infinite: true });
    expectTiledError(bad, /[Ii]nfinite/);
  });

  test('throws TilemapParseError for non-orthogonal orientation', () => {
    const bad = makeTiledJSON({ orientation: 'isometric' });
    expectTiledError(bad, 'orthogonal');
  });

  test('throws TilemapParseError for external tileset (source field present)', () => {
    const bad = makeTiledJSON({
      tilesets: [{ firstgid: 1, source: 'terrain.tsj' }],
    });
    expectTiledError(bad, /embed/i);
  });

  test('throws TilemapParseError for base64-encoded layer (encoding: base64)', () => {
    const bad = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 4,
          height: 3,
          data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
          encoding: 'base64',
          visible: true,
          opacity: 1,
        },
      ],
    });
    expectTiledError(bad, 'CSV');
  });

  test('throws TilemapParseError for compressed layer data (compression, no encoding)', () => {
    // `data` stays a number array so only the `compression` check can reject it.
    const bad = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 4,
          height: 3,
          data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          compression: 'zlib',
          visible: true,
          opacity: 1,
        },
      ],
    });
    expectTiledError(bad, 'CSV');
  });

  test('throws TilemapParseError for chunked layer data on a non-infinite map', () => {
    // `data` stays a number array so only the `chunks` check can reject it.
    const bad = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 4,
          height: 3,
          data: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
          chunks: [],
          visible: true,
          opacity: 1,
        },
      ],
    });
    expectTiledError(bad, 'CSV');
  });

  test('throws TilemapParseError for string layer data with no encoding field', () => {
    const bad = makeTiledJSON({
      layers: [
        {
          type: 'tilelayer',
          name: 'ground',
          width: 4,
          height: 3,
          data: 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA==',
          visible: true,
          opacity: 1,
        },
      ],
    });
    expectTiledError(bad, 'CSV');
  });

  test('throws TilemapParseError for group layer (unsupported type)', () => {
    const bad = makeTiledJSON({
      layers: [{ type: 'group', name: 'myGroup', layers: [] }],
    });
    expectTiledError(bad, /unsupported/i, '"group"');
  });

  test('throws TilemapParseError for imagelayer (unsupported type)', () => {
    const bad = makeTiledJSON({
      layers: [{ type: 'imagelayer', name: 'bg', image: 'bg.png' }],
    });
    expectTiledError(bad, /unsupported/i, '"imagelayer"');
  });

  test('throws TilemapParseError (not TypeError) for non-map input', () => {
    for (const bad of [{}, null, 'garbage', 42, { width: 4, height: 3 }]) {
      expectTiledError(bad, 'not a Tiled map JSON');
    }
  });
});

describe('parseTiled — malformed properties and entries (#509)', () => {
  const tileset = {
    firstgid: 1,
    name: 't',
    tilewidth: 16,
    tileheight: 16,
    tilecount: 1,
    columns: 1,
    image: 't.png',
    imagewidth: 16,
    imageheight: 16,
    margin: 0,
    spacing: 0,
  };
  const tileLayer = {
    type: 'tilelayer',
    name: 'g',
    width: 1,
    height: 1,
    data: [1],
    visible: true,
    opacity: 1,
    x: 0,
    y: 0,
  };
  const objectLayer = { type: 'objectgroup', name: 'objs', visible: true, opacity: 1, objects: [] };
  const object = { id: 7, name: 'spawn', x: 0, y: 0, width: 16, height: 16, rotation: 0 };
  const base = {
    orientation: 'orthogonal',
    infinite: false,
    width: 1,
    height: 1,
    tilewidth: 16,
    tileheight: 16,
    layers: [tileLayer],
    tilesets: [tileset],
  };

  test('the well-formed base map parses', () => {
    const map = parseTiled(base);
    expect(map.properties).toEqual({});
    expect(map.layers[0]!.properties).toEqual({});
    expect(map.tilesets).toHaveLength(1);
  });

  test('object-form properties on the map throw TilemapParseError naming the map', () => {
    expectTiledError({ ...base, properties: { solid: true } }, 'map has "properties"', 'array');
  });

  test('object-form properties on a tile layer throw TilemapParseError naming the layer', () => {
    expectTiledError(
      { ...base, layers: [{ ...tileLayer, properties: { solid: true } }] },
      'layer "g" has "properties"',
    );
  });

  test('object-form properties on an object layer throw TilemapParseError naming the layer', () => {
    expectTiledError(
      { ...base, layers: [{ ...objectLayer, properties: { solid: true } }] },
      'layer "objs" has "properties"',
    );
  });

  test('object-form properties on a tile throw TilemapParseError naming tileset and tile', () => {
    expectTiledError(
      { ...base, tilesets: [{ ...tileset, tiles: [{ id: 0, properties: { solid: true } }] }] },
      'tileset "t" tile 0 has "properties"',
    );
  });

  test('object-form properties on an object throw TilemapParseError naming layer and object', () => {
    expectTiledError(
      {
        ...base,
        layers: [{ ...objectLayer, objects: [{ ...object, properties: { solid: true } }] }],
      },
      'layer "objs" object 7 has "properties"',
    );
  });

  test('a non-array, non-object properties value throws TilemapParseError', () => {
    expectTiledError({ ...base, properties: 'solid' }, 'map has "properties"', 'string');
  });

  test('a null tileset entry throws TilemapParseError naming its index', () => {
    expectTiledError({ ...base, tilesets: [null] }, 'tilesets[0]', 'null');
    expectTiledError({ ...base, tilesets: [tileset, null] }, 'tilesets[1]', 'null');
  });

  test('a non-object tileset entry throws TilemapParseError naming its index', () => {
    expectTiledError({ ...base, tilesets: ['terrain.tsj'] }, 'tilesets[0]', 'string');
  });

  test('a null layer entry throws TilemapParseError naming its index', () => {
    expectTiledError({ ...base, layers: [null] }, 'layers[0]', 'null');
    expectTiledError({ ...base, layers: [tileLayer, null] }, 'layers[1]', 'null');
  });

  test('a non-object layer entry throws TilemapParseError naming its index', () => {
    expectTiledError({ ...base, layers: [42] }, 'layers[0]', 'number');
  });

  test('absent, null and empty properties still yield {}', () => {
    for (const properties of [undefined, null, []]) {
      const map = parseTiled({
        ...base,
        properties,
        layers: [
          { ...tileLayer, properties },
          { ...objectLayer, properties, objects: [{ ...object, properties }] },
        ],
        tilesets: [{ ...tileset, tiles: [{ id: 0, properties }] }],
      });
      expect(map.properties).toEqual({});
      expect(map.layers[0]!.properties).toEqual({});
      const objects = map.layers[1]!;
      expect(objects.properties).toEqual({});
      if (objects.type !== 'object') throw new Error('expected an object layer');
      expect(objects.objects[0]!.properties).toEqual({});
      expect(map.tilesets[0]!.tileProperties.size).toBe(0);
    }
  });
});

describe('parseTiled — tile animations', () => {
  // A 4x4 tileset (tilecount 16) whose `tiles[]` carries the per-tile animation arrays.
  function withTiles(tiles: unknown[]) {
    return makeTiledJSON({
      tilesets: [
        {
          firstgid: 1,
          name: 'water',
          tilewidth: 16,
          tileheight: 16,
          columns: 4,
          tilecount: 16,
          image: 'water.png',
          imagewidth: 64,
          imageheight: 64,
          tiles,
        },
      ],
    });
  }

  test('an animated tile yields frames, cumulative ends in seconds and the cycle duration', () => {
    const map = parseTiled(
      withTiles([
        {
          id: 3,
          animation: [
            { tileid: 3, duration: 100 },
            { tileid: 7, duration: 250 },
            { tileid: 11, duration: 150 },
          ],
        },
      ]),
    );
    const ts = map.tilesets[0]!;
    const anim = ts.animations!.get(3)!;
    expect(anim.frames).toBeInstanceOf(Uint32Array);
    expect(Array.from(anim.frames)).toEqual([3, 7, 11]);
    expect(anim.ends).toBeInstanceOf(Float64Array);
    // Tiled durations are milliseconds; ends are cumulative seconds.
    expect(Array.from(anim.ends)).toEqual([0.1, 0.35, 0.5]);
    expect(anim.duration).toBe(0.5);
  });

  test('a one-frame animation registers with its single end equal to the duration', () => {
    const map = parseTiled(withTiles([{ id: 0, animation: [{ tileid: 5, duration: 1000 }] }]));
    const anim = map.tilesets[0]!.animations!.get(0)!;
    expect(Array.from(anim.frames)).toEqual([5]);
    expect(Array.from(anim.ends)).toEqual([1]);
    expect(anim.duration).toBe(1);
  });

  test('animated tiles keep their properties and solid flag', () => {
    const map = parseTiled(
      withTiles([
        {
          id: 2,
          type: 'solid',
          properties: [{ name: 'damage', type: 'int', value: 4 }],
          animation: [
            { tileid: 2, duration: 200 },
            { tileid: 6, duration: 200 },
          ],
        },
      ]),
    );
    const ts = map.tilesets[0]!;
    expect(ts.solidTiles.has(2)).toBe(true);
    expect(ts.tileProperties.get(2)).toEqual({ damage: 4 });
    expect(Array.from(ts.animations!.get(2)!.frames)).toEqual([2, 6]);
  });

  test('a tileset without animated tiles has no animations field', () => {
    const map = parseTiled(
      withTiles([{ id: 1, properties: [{ name: 'solid', type: 'bool', value: true }] }]),
    );
    const ts = map.tilesets[0]!;
    expect('animations' in ts).toBe(false);
    expect(ts.animations).toBeUndefined();
  });

  test('an empty animation array is not registered', () => {
    const map = parseTiled(withTiles([{ id: 0, animation: [] }]));
    expect(map.tilesets[0]!.animations).toBeUndefined();
  });

  test('an animation whose durations sum to 0 is not registered', () => {
    const map = parseTiled(
      withTiles([
        {
          id: 0,
          animation: [
            { tileid: 0, duration: 0 },
            { tileid: 1, duration: 0 },
          ],
        },
        { id: 4, animation: [{ tileid: 4, duration: 100 }] },
      ]),
    );
    const animations = map.tilesets[0]!.animations!;
    expect(animations.has(0)).toBe(false);
    expect(animations.has(4)).toBe(true);
    expect(animations.size).toBe(1);
  });

  test('throws TilemapParseError for a frame tileid outside [0, tilecount)', () => {
    for (const tileid of [16, -1, 100]) {
      const bad = withTiles([
        {
          id: 2,
          animation: [
            { tileid: 2, duration: 100 },
            { tileid, duration: 100 },
          ],
        },
      ]);
      expectTiledError(bad, 'water', 'tile 2', String(tileid));
    }
  });

  test('throws TilemapParseError for a non-integer frame tileid', () => {
    for (const tileid of [1.5, Number.NaN, '3']) {
      const bad = withTiles([{ id: 0, animation: [{ tileid, duration: 100 }] }]);
      expectTiledError(bad, 'water', 'tile 0');
    }
  });

  test('throws TilemapParseError for a negative frame duration', () => {
    const bad = withTiles([
      {
        id: 5,
        animation: [
          { tileid: 5, duration: 100 },
          { tileid: 6, duration: -1 },
        ],
      },
    ]);
    expectTiledError(bad, 'water', 'tile 5', '-1');
  });

  test('throws TilemapParseError for a NaN or infinite frame duration', () => {
    // JSON cannot carry these, but parseTiled accepts in-memory objects.
    for (const duration of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
      const bad = withTiles([{ id: 5, animation: [{ tileid: 5, duration }] }]);
      expectTiledError(bad, 'water', 'tile 5');
    }
  });
});

function makeTiledJSON(overrides: Record<string, unknown> = {}) {
  return {
    width: 4,
    height: 3,
    tilewidth: 16,
    tileheight: 16,
    orientation: 'orthogonal',
    layers: [],
    tilesets: [],
    ...overrides,
  };
}
