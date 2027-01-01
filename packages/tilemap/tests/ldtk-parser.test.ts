import { describe, expect, test } from 'bun:test';
import { parseLDtk, parseLDtkEntities } from '../src/ldtk-parser.js';
import { extractColliders } from '../src/tilemap-collider.js';
import { decodeGidFlags, getTileSourceRect, getTilesetForGid } from '../src/tilemap-data.js';
import { entitiesLdtk } from './fixtures/entities-ldtk.js';
import { expectParseError } from './fixtures/expect-parse-error.js';
import { twoTilesetIntGridLdtk } from './fixtures/two-tileset-intgrid.js';

describe('parseLDtk', () => {
  test('parses a single level', () => {
    const json = makeLDtkJSON();
    const maps = parseLDtk(json);
    expect(maps).toHaveLength(1);
    const map = maps[0]!;
    expect(map.width).toBe(10);
    expect(map.height).toBe(8);
    expect(map.tileWidth).toBe(16);
    expect(map.tileHeight).toBe(16);
  });

  test('parses IntGrid layers', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'Collision',
              __type: 'IntGrid',
              __cWid: 3,
              __cHei: 2,
              __gridSize: 16,
              visible: false,
              __opacity: 0.5,
              intGridCsv: [1, 0, 1, 0, 1, 0],
              gridTiles: [],
              autoLayerTiles: [],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    expect(map.layers).toEqual([
      {
        type: 'tile',
        name: 'Collision',
        width: 3,
        height: 2,
        tiles: new Uint32Array([1, 0, 1, 0, 1, 0]),
        visible: false,
        opacity: 0.5,
        offsetX: 0,
        offsetY: 0,
        properties: {},
      },
    ]);
  });

  test('parses Tiles layers', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'Ground',
              __type: 'Tiles',
              __cWid: 3,
              __cHei: 2,
              __gridSize: 16,
              __tilesetDefUid: 1,
              __tilesetRelPath: 'tileset.png',
              visible: true,
              __opacity: 1,
              gridTiles: [
                { px: [0, 0], src: [0, 0], f: 0, t: 0 },
                { px: [16, 0], src: [16, 0], f: 0, t: 1 },
                { px: [32, 16], src: [32, 0], f: 0, t: 2 },
              ],
              autoLayerTiles: [],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    const layer = map.layers[0]!;
    expect(layer.type).toBe('tile');
    if (layer.type === 'tile') {
      expect(layer.name).toBe('Ground');
      expect(layer.tiles).toBeInstanceOf(Uint32Array);
      // firstGid fallback=1 (no matching def), so gid = 1 + t
      expect(layer.tiles[0]).toBe(1); // (0,0) → t=0 → gid=1
      expect(layer.tiles[1]).toBe(2); // (1,0) → t=1 → gid=2
      expect(layer.tiles[10 * 1 + 2]).toBe(3); // (2,1) → t=2 → gid=3
    }
  });

  test('parses AutoLayer tiles from autoLayerTiles, not the empty gridTiles (F057)', () => {
    // Real LDtk JSON emits BOTH arrays on every layer instance — an AutoLayer's
    // gridTiles is always []; its rule-generated tiles live in autoLayerTiles.
    // A fixture that omits gridTiles here (as every fixture in this suite did)
    // would still pass against the `gridTiles ?? autoLayerTiles` bug this
    // pins, since `??` never falls through on an empty array.
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'AutoGround',
              __type: 'AutoLayer',
              __cWid: 3,
              __cHei: 2,
              __gridSize: 16,
              __tilesetDefUid: 1,
              __tilesetRelPath: 'tileset.png',
              visible: true,
              __opacity: 1,
              intGridCsv: [],
              gridTiles: [],
              autoLayerTiles: [
                { px: [0, 0], src: [0, 0], f: 0, t: 0 },
                { px: [16, 0], src: [16, 0], f: 0, t: 1 },
                { px: [32, 16], src: [32, 0], f: 0, t: 2 },
              ],
              entityInstances: [],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    const layer = map.layers[0]!;
    expect(layer.type).toBe('tile');
    if (layer.type === 'tile') {
      expect(layer.name).toBe('AutoGround');
      expect(layer.tiles).toBeInstanceOf(Uint32Array);
      // firstGid fallback=1 (no matching def), so gid = 1 + t
      expect(layer.tiles[0]).toBe(1); // (0,0) → t=0 → gid=1
      expect(layer.tiles[1]).toBe(2); // (1,0) → t=1 → gid=2
      expect(layer.tiles[10 * 1 + 2]).toBe(3); // (2,1) → t=2 → gid=3
    }
  });

  test('parses Entities layers', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'Entities',
              __type: 'Entities',
              __cWid: 10,
              __cHei: 8,
              __gridSize: 16,
              visible: false,
              __opacity: 0.5,
              gridTiles: [],
              autoLayerTiles: [],
              entityInstances: [
                {
                  __identifier: 'Player',
                  __grid: [2, 3],
                  __pivot: [0.5, 0.5],
                  iid: 'abc',
                  width: 24,
                  height: 12,
                  px: [40, 56],
                  fieldInstances: [{ __identifier: 'health', __value: 100, __type: 'Int' }],
                },
              ],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    // LDtk entities carry no numeric id or rotation: id is the 1-based index, rotation 0.
    expect(map.layers).toEqual([
      {
        type: 'object',
        name: 'Entities',
        objects: [
          {
            id: 1,
            name: 'Player',
            type: 'Player',
            x: 40,
            y: 56,
            width: 24,
            height: 12,
            rotation: 0,
            properties: { health: 100 },
          },
        ],
        visible: false,
        opacity: 0.5,
        properties: {},
      },
    ]);
  });

  test('parses multiple levels', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({ identifier: 'Level_0' }),
        makeLevel({ identifier: 'Level_1', pxWid: 320, pxHei: 256 }),
      ],
    });
    const maps = parseLDtk(json);
    expect(maps).toHaveLength(2);
    expect(maps[1]!.width).toBe(20); // 320/16
    expect(maps[1]!.height).toBe(16); // 256/16
  });

  test('parses level field instances as properties', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          fieldInstances: [{ __identifier: 'biome', __value: 'forest', __type: 'String' }],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    expect(map.properties.biome).toBe('forest');
  });

  test('creates tileset refs for used tilesets', () => {
    const json = makeLDtkJSON({
      defs: {
        tilesets: [
          {
            uid: 1,
            identifier: 'Terrain',
            relPath: 'terrain.png',
            pxWid: 80,
            pxHei: 32,
            tileGridSize: 8,
            __cWid: 10,
            __cHei: 4,
          },
        ],
      },
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'Ground',
              __type: 'Tiles',
              __cWid: 10,
              __cHei: 8,
              __gridSize: 16,
              __tilesetDefUid: 1,
              __tilesetRelPath: 'terrain.png',
              visible: false,
              __opacity: 0.5,
              gridTiles: [],
              autoLayerTiles: [],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    // An LDtk tileset is square (tileGridSize 8); 10 x 4 cells = 40 tiles.
    expect(map.tilesets).toEqual([
      {
        firstGid: 1,
        name: 'Terrain',
        tileWidth: 8,
        tileHeight: 8,
        columns: 10,
        tileCount: 40,
        image: 'terrain.png',
        imageWidth: 80,
        imageHeight: 32,
        tileProperties: new Map(),
        solidTiles: new Set(),
      },
    ]);
    // The level is 160 x 128 px on a 16 px grid: a 10 x 8 layer with no tile placed.
    expect(map.layers).toEqual([
      {
        type: 'tile',
        name: 'Ground',
        width: 10,
        height: 8,
        tiles: new Uint32Array(80),
        visible: false,
        opacity: 0.5,
        offsetX: 0,
        offsetY: 0,
        properties: {},
      },
    ]);
  });

  test('reverses LDtk layer order (bottom-first)', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            {
              __identifier: 'Foreground',
              __type: 'IntGrid',
              __cWid: 3,
              __cHei: 2,
              __gridSize: 16,
              visible: true,
              __opacity: 1,
              intGridCsv: [0, 0, 0, 0, 0, 0],
              gridTiles: [],
              autoLayerTiles: [],
            },
            {
              __identifier: 'Background',
              __type: 'IntGrid',
              __cWid: 3,
              __cHei: 2,
              __gridSize: 16,
              visible: true,
              __opacity: 1,
              intGridCsv: [1, 1, 1, 1, 1, 1],
              gridTiles: [],
              autoLayerTiles: [],
            },
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    // Background should come first (bottom), Foreground second (top)
    expect(map.layers[0]!.name).toBe('Background');
    expect(map.layers[1]!.name).toBe('Foreground');
  });

  test('a tile whose px lies outside the level is dropped', () => {
    const tile = (px: [number, number], t: number) => ({ px, src: [t * 16, 0], f: 0, t });
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          pxWid: 32,
          pxHei: 32,
          layerInstances: [
            {
              __identifier: 'Ground',
              __type: 'Tiles',
              __cWid: 2,
              __cHei: 2,
              __gridSize: 16,
              __tilesetDefUid: 1,
              __tilesetRelPath: 'tileset.png',
              visible: true,
              __opacity: 1,
              // The level is 2x2 cells. Only (16, 16) is inside it; a raw row * width + col
              // index would alias (32, 0) onto cell (0, 1) and (-16, 16) onto cell (1, 0).
              gridTiles: [
                tile([32, 0], 1),
                tile([0, 32], 2),
                tile([-16, 16], 3),
                tile([16, 16], 0),
              ],
              autoLayerTiles: [],
            },
          ],
        }),
      ],
    });
    const layer = parseLDtk(json)[0]!.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(Array.from(layer.tiles)).toEqual([0, 0, 0, 1]);
  });

  test('two non-empty IntGrid layers get consecutive synthetic tilesets, bottom layer first', () => {
    const intGrid = (name: string, intGridCsv: number[]) => ({
      __identifier: name,
      __type: 'IntGrid',
      __cWid: 2,
      __cHei: 1,
      __gridSize: 16,
      visible: true,
      __opacity: 1,
      intGridCsv,
      gridTiles: [],
      autoLayerTiles: [],
    });
    const json = makeLDtkJSON({
      levels: [
        makeLevel({ layerInstances: [intGrid('Hazards', [2, 1]), intGrid('Walls', [3, 0])] }),
      ],
    });
    const map = parseLDtk(json)[0]!;

    // Walls is the bottom layer, so it is numbered first: values 1..3 take gids 1..3 and
    // Hazards starts at 4. A synthetic tileset is one row of `tileCount` imageless cells.
    expect(map.tilesets).toEqual([
      {
        firstGid: 1,
        name: 'Walls',
        tileWidth: 16,
        tileHeight: 16,
        columns: 3,
        tileCount: 3,
        image: '',
        imageWidth: 0,
        imageHeight: 0,
        tileProperties: new Map(),
        solidTiles: new Set([2]),
      },
      {
        firstGid: 4,
        name: 'Hazards',
        tileWidth: 16,
        tileHeight: 16,
        columns: 2,
        tileCount: 2,
        image: '',
        imageWidth: 0,
        imageHeight: 0,
        tileProperties: new Map(),
        solidTiles: new Set([0, 1]),
      },
    ]);
    expect(map.layers.map((layer) => layer.name)).toEqual(['Walls', 'Hazards']);
    const [walls, hazards] = map.layers;
    if (walls?.type !== 'tile' || hazards?.type !== 'tile') throw new Error('expected tile layers');
    expect(Array.from(walls.tiles)).toEqual([3, 0]);
    expect(Array.from(hazards.tiles)).toEqual([5, 4]);
  });

  test('a level size that is not a multiple of the grid size rounds up to whole cells', () => {
    const map = parseLDtk(makeLDtkJSON({ levels: [makeLevel({ pxWid: 170, pxHei: 120 })] }))[0]!;
    // 170 / 16 = 10.625 → 11 columns; 120 / 16 = 7.5 → 8 rows.
    expect(map.width).toBe(11);
    expect(map.height).toBe(8);
  });
});

describe('parseLDtk — two-tileset IntGrid fixture', () => {
  test('tilesets are assigned deterministic firstGids sorted by uid (ascending)', () => {
    const maps = parseLDtk(twoTilesetIntGridLdtk);
    const map = maps[0]!;
    // uid=1 (TileA) → firstGid=1; uid=7 (TileB) → firstGid=17; Walls → firstGid=33
    expect(map.tilesets[0]!.name).toBe('TileA');
    expect(map.tilesets[0]!.firstGid).toBe(1);
    expect(map.tilesets[1]!.name).toBe('TileB');
    expect(map.tilesets[1]!.firstGid).toBe(17);
    expect(map.tilesets[2]!.name).toBe('Walls');
    expect(map.tilesets[2]!.firstGid).toBe(33);
    expect(map.tilesets).toHaveLength(3);
    // Tilesets must be in ascending firstGid order for getTilesetForGid
    for (let i = 1; i < map.tilesets.length; i++) {
      expect(map.tilesets[i]!.firstGid).toBeGreaterThan(map.tilesets[i - 1]!.firstGid);
    }
  });

  test('TilesB tile stores correct absolute GID = 20, and firstGids are stable (core regression)', () => {
    const maps = parseLDtk(twoTilesetIntGridLdtk);
    const map = maps[0]!;
    // Deterministic uid-sort guarantees: TileA (uid=1) → firstGid=1, TileB (uid=7) → firstGid=17.
    // If sort were dropped and uids iterated as [7,1]: TileB gets firstGid=1, TileA gets firstGid=17.
    // Then TilesB tile t=3 → gid = 1+3 = 4 (wrong), not 20 (correct).
    // The VALUE assertion on the stored gid is what catches the regression —
    // getTilesetForGid(gid) alone would self-resolve to TileB regardless of ordering.
    expect(map.tilesets.find((t) => t.name === 'TileA')!.firstGid).toBe(1);
    expect(map.tilesets.find((t) => t.name === 'TileB')!.firstGid).toBe(17);

    const tilesBLayer = map.layers.find((l) => l.name === 'TilesB');
    expect(tilesBLayer?.type).toBe('tile');
    if (tilesBLayer?.type === 'tile') {
      const gid = tilesBLayer.tiles[0]!; // tile at (0,0), t=3
      expect(gid).toBe(20); // 17 + 3; if sort dropped: 1+3=4, failing here
      expect(getTilesetForGid(map.tilesets, gid)?.name).toBe('TileB');
    }
  });

  test('extractColliders returns non-empty list with correct wall count', () => {
    const maps = parseLDtk(twoTilesetIntGridLdtk);
    const map = maps[0]!;
    // Walls is 3 wide, intGridCsv=[1,2,0,1,0,2]: solid cells (0,0), (1,0), (0,1), (2,1) — the
    // only layer with solidTiles set. Value 1 is gid 33, value 2 is gid 34; 16x16 cells, so a
    // centre is (col * 16 + 8, row * 16 + 8).
    const shape = { type: 'aabb', hw: 8, hh: 8 } as const;
    expect(extractColliders(map)).toEqual([
      { x: 8, y: 8, shape, col: 0, row: 0, gid: 33 },
      { x: 24, y: 8, shape, col: 1, row: 0, gid: 34 },
      { x: 8, y: 24, shape, col: 0, row: 1, gid: 33 },
      { x: 40, y: 24, shape, col: 2, row: 1, gid: 34 },
    ]);
  });

  test('intGridSolid predicate changes which cells are solid', () => {
    // Default predicate (v > 0): values 1 and 2 are both solid → 4 colliders
    const mapsDefault = parseLDtk(twoTilesetIntGridLdtk);
    const defaultCount = extractColliders(mapsDefault[0]!).length;

    // Custom predicate (v === 2): only value 2 is solid → 2 colliders
    const mapsCustom = parseLDtk(twoTilesetIntGridLdtk, { intGridSolid: (v) => v === 2 });
    const customCount = extractColliders(mapsCustom[0]!).length;

    expect(defaultCount).toBe(4);
    expect(customCount).toBe(2);
  });
});

describe('parseLDtkEntities', () => {
  test('extracts two entities with correct id, position, size, and fields', () => {
    const map = parseLDtk(entitiesLdtk)[0]!;
    const entities = parseLDtkEntities(map);
    expect(entities).toHaveLength(2);

    const player = entities.find((e) => e.id === 'Player')!;
    expect(player.id).toBe('Player');
    expect(player.x).toBe(40);
    expect(player.y).toBe(56);
    expect(player.width).toBe(16);
    expect(player.height).toBe(16);
    expect(player.fields).toEqual({ health: 100 });

    const enemy = entities.find((e) => e.id === 'Enemy')!;
    expect(enemy.id).toBe('Enemy');
    expect(enemy.x).toBe(96);
    expect(enemy.y).toBe(32);
    expect(enemy.width).toBe(24);
    expect(enemy.height).toBe(24);
    expect(enemy.fields).toEqual({ patrol: true, speed: 40 });
  });

  test('a tile layer beside the entity layer contributes no entities', () => {
    const map = parseLDtk(entitiesLdtk)[0]!;
    // The fixture really has a tile layer holding a tile, so there is something to skip.
    const ground = map.layers[0]!;
    if (ground.type !== 'tile') throw new Error('expected a tile layer');
    expect(ground.tiles[0]).toBe(1);
    expect(map.layers[1]!.type).toBe('object');
    expect(parseLDtkEntities(map).map((e) => e.id)).toEqual(['Player', 'Enemy']);
  });

  test('returns empty array when no entity layers are present', () => {
    const map = parseLDtk(makeLDtkJSON())[0]!;
    expect(parseLDtkEntities(map)).toHaveLength(0);
  });
});

describe('parseLDtk — validation errors', () => {
  test('throws TilemapParseError (not TypeError) for input that is not an LDtk project', () => {
    // The last two get past the `levels` check and stop at `defs`, then at `defs.tilesets`.
    for (const bad of [{}, null, 'x', 42, { levels: [] }, { levels: [], defs: {} }]) {
      expectParseError(() => parseLDtk(bad), 'parseLDtk: ', 'not an LDtk project JSON');
    }
  });

  test('throws TilemapParseError for externalLevels: true', () => {
    const bad = {
      externalLevels: true,
      defaultGridSize: 16,
      defs: { tilesets: [] },
      levels: [],
    };
    expectParseError(() => parseLDtk(bad), 'parseLDtk: ', 'externalLevels');
  });
});

/** A Tiles / AutoLayer / IntGrid / Entities layer instance on a 16 px grid, with both tile arrays empty. */
function makeLayerInst(overrides: Record<string, unknown> = {}) {
  return {
    __identifier: 'Ground',
    __type: 'Tiles',
    __cWid: 10,
    __cHei: 8,
    __gridSize: 16,
    visible: true,
    __opacity: 1,
    gridTiles: [],
    autoLayerTiles: [],
    ...overrides,
  };
}

describe('parseLDtk — tile flip bits', () => {
  test('f bit 0 (X flip) and bit 1 (Y flip) become the H and V bits of the gid', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __type: 'AutoLayer',
              autoLayerTiles: [
                { px: [0, 0], src: [16, 0], f: 0, t: 1 },
                { px: [16, 0], src: [16, 0], f: 1, t: 1 },
                { px: [32, 0], src: [16, 0], f: 2, t: 1 },
                { px: [48, 0], src: [16, 0], f: 3, t: 1 },
              ],
            }),
          ],
        }),
      ],
    });
    const layer = parseLDtk(json)[0]!.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(Array.from(layer.tiles.subarray(0, 4))).toEqual([
      2,
      2 + 0x80000000,
      2 + 0x40000000,
      2 + 0xc0000000,
    ]);
    expect(decodeGidFlags(layer.tiles[1]!)).toEqual({
      horizontal: true,
      vertical: false,
      diagonal: false,
    });
    expect(decodeGidFlags(layer.tiles[2]!)).toEqual({
      horizontal: false,
      vertical: true,
      diagonal: false,
    });
    expect(decodeGidFlags(layer.tiles[3]!)).toEqual({
      horizontal: true,
      vertical: true,
      diagonal: false,
    });
  });

  test('a tile without an f field parses unflipped', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [makeLayerInst({ gridTiles: [{ px: [0, 0], src: [16, 0], t: 1 }] })],
        }),
      ],
    });
    const layer = parseLDtk(json)[0]!.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(layer.tiles[0]).toBe(2);
  });

  test('a flipped solid tile still resolves to its tileset', () => {
    const json = makeLDtkJSON({
      defs: {
        tilesets: [
          {
            uid: 1,
            identifier: 'Terrain',
            relPath: 'terrain.png',
            pxWid: 64,
            pxHei: 64,
            tileGridSize: 16,
            __cWid: 4,
            __cHei: 4,
          },
        ],
      },
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __tilesetDefUid: 1,
              gridTiles: [{ px: [16, 0], src: [48, 0], f: 3, t: 3 }],
            }),
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    const layer = map.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(getTilesetForGid(map.tilesets, layer.tiles[1]!)?.name).toBe('Terrain');
  });
});

describe('parseLDtk — tileset padding and spacing', () => {
  // The 72 px image holds 4 x 4 tiles of 16 px: 1 px padding, 2 px between tiles.
  const parseSheet = (extra: Record<string, unknown>) => {
    const tileset = {
      uid: 1,
      identifier: 'Padded',
      relPath: 'padded.png',
      pxWid: 72,
      pxHei: 72,
      tileGridSize: 16,
      __cWid: 4,
      __cHei: 4,
      ...extra,
    };
    const layer = makeLayerInst({ __tilesetDefUid: 1, gridTiles: [{ px: [0, 0], f: 0, t: 5 }] });
    const [map] = parseLDtk(
      makeLDtkJSON({
        defs: { tilesets: [tileset] },
        levels: [makeLevel({ layerInstances: [layer] })],
      }),
    );
    return map!.tilesets[0]!;
  };

  test('both are kept on the tileset and move the source rect', () => {
    const ts = parseSheet({ padding: 1, spacing: 2 });
    expect(ts.margin).toBe(1);
    expect(ts.spacing).toBe(2);
    const origins = [0, 1, 5, 15].map((id) => {
      const { x, y } = getTileSourceRect(ts, ts.firstGid + id);
      return [x, y];
    });
    expect(origins).toEqual([
      [1, 1],
      [19, 1],
      [19, 19],
      [55, 55],
    ]);
  });

  test('padding alone and spacing alone each apply', () => {
    const padding = parseSheet({ padding: 3, spacing: 0 });
    expect(getTileSourceRect(padding, padding.firstGid + 5)).toMatchObject({ x: 19, y: 19 });
    const spacing = parseSheet({ padding: 0, spacing: 4 });
    expect(getTileSourceRect(spacing, spacing.firstGid + 5)).toMatchObject({ x: 20, y: 20 });
  });

  test('zero or absent values leave the tileset without margin and spacing', () => {
    for (const extra of [{}, { padding: 0, spacing: 0 }]) {
      const ts = parseSheet(extra);
      expect(Object.hasOwn(ts, 'margin')).toBe(false);
      expect(Object.hasOwn(ts, 'spacing')).toBe(false);
      expect(getTileSourceRect(ts, ts.firstGid + 5)).toMatchObject({ x: 16, y: 16 });
    }
  });
});

describe('parseLDtk — layer grid size', () => {
  /** A 32x16 px level whose layers sit on an 8 px grid (4x2 cells) in a 16 px project. */
  function eightPxLevel(extraLayers: Record<string, unknown>[] = []) {
    return makeLDtkJSON({
      defaultGridSize: 16,
      levels: [
        makeLevel({
          pxWid: 32,
          pxHei: 16,
          layerInstances: [
            ...extraLayers,
            makeLayerInst({
              __identifier: 'Walls',
              __type: 'IntGrid',
              __cWid: 4,
              __cHei: 2,
              __gridSize: 8,
              intGridCsv: [0, 0, 0, 1, 0, 0, 0, 0],
            }),
            makeLayerInst({
              __identifier: 'Ground',
              __cWid: 4,
              __cHei: 2,
              __gridSize: 8,
              gridTiles: [
                { px: [0, 0], src: [0, 0], f: 0, t: 0 },
                { px: [8, 0], src: [8, 0], f: 0, t: 1 },
                { px: [16, 0], src: [16, 0], f: 0, t: 2 },
                { px: [24, 8], src: [24, 0], f: 0, t: 3 },
              ],
            }),
          ],
        }),
      ],
    });
  }

  test('layers on a grid other than defaultGridSize keep every tile in its own cell', () => {
    const map = parseLDtk(eightPxLevel())[0]!;
    expect(map.width).toBe(4);
    expect(map.height).toBe(2);
    expect(map.tileWidth).toBe(8);
    expect(map.tileHeight).toBe(8);
    const ground = map.layers[0]!;
    if (ground.type !== 'tile') throw new Error('expected a tile layer');
    expect(ground.width).toBe(4);
    expect(ground.height).toBe(2);
    expect(Array.from(ground.tiles)).toEqual([1, 2, 3, 0, 0, 0, 0, 4]);
  });

  test('an IntGrid wall on that grid collides where LDtk shows it', () => {
    const colliders = extractColliders(parseLDtk(eightPxLevel())[0]!, 'Walls');
    expect(colliders).toHaveLength(1);
    const wall = colliders[0]!;
    expect([wall.col, wall.row, wall.x, wall.y]).toEqual([3, 0, 28, 4]);
    expect(wall.shape).toEqual({ type: 'aabb', hw: 4, hh: 4 });
  });

  test('an Entities layer on another grid does not count', () => {
    const map = parseLDtk(
      eightPxLevel([makeLayerInst({ __identifier: 'Spawns', __type: 'Entities', __gridSize: 16 })]),
    )[0]!;
    expect(map.tileWidth).toBe(8);
    expect(map.layers.map((layer) => layer.name)).toEqual(['Ground', 'Walls', 'Spawns']);
  });

  test('Tiles and AutoLayer layers on different grids in one level throw, naming both layers', () => {
    const json = eightPxLevel([
      makeLayerInst({
        __identifier: 'Detail',
        __type: 'AutoLayer',
        __cWid: 2,
        __cHei: 1,
        __gridSize: 16,
      }),
    ]);
    expectParseError(
      () => parseLDtk(json),
      'parseLDtk: ',
      'level "Level_0"',
      'layer "Detail" (16 px)',
      'layer "Ground" (8 px)',
    );
  });

  /** A 32x16 px level: IntGrid layers `intGrids` above a 16 px Tiles layer `Ground` of two tiles. */
  function levelWithGround(intGrids: Record<string, unknown>[], defaultGridSize = 16) {
    return makeLDtkJSON({
      defaultGridSize,
      defs: {
        tilesets: [
          {
            uid: 1,
            identifier: 'Terrain',
            relPath: 'terrain.png',
            pxWid: 32,
            pxHei: 16,
            tileGridSize: 16,
            __cWid: 2,
            __cHei: 1,
          },
        ],
      },
      levels: [
        makeLevel({
          pxWid: 32,
          pxHei: 16,
          layerInstances: [
            ...intGrids,
            makeLayerInst({
              __cWid: 2,
              __cHei: 1,
              __tilesetDefUid: 1,
              gridTiles: [
                { px: [0, 0], src: [0, 0], f: 0, t: 0 },
                { px: [16, 0], src: [16, 0], f: 0, t: 1 },
              ],
            }),
          ],
        }),
      ],
    });
  }

  const fineWalls = makeLayerInst({
    __identifier: 'Walls',
    __type: 'IntGrid',
    __cWid: 4,
    __cHei: 2,
    __gridSize: 8,
    intGridCsv: [0, 0, 0, 1, 0, 0, 0, 0],
  });

  test('an IntGrid layer finer than the tile layers parses: the level takes the tile grid, the layer keeps its cells', () => {
    const map = parseLDtk(levelWithGround([fineWalls]))[0]!;
    expect([map.width, map.height, map.tileWidth, map.tileHeight]).toEqual([2, 1, 16, 16]);
    const [ground, walls] = map.layers;
    if (ground?.type !== 'tile' || walls?.type !== 'tile') throw new Error('expected tile layers');
    expect([ground.name, ground.width, ground.height]).toEqual(['Ground', 2, 1]);
    expect(Array.from(ground.tiles)).toEqual([1, 2]);
    expect([walls.name, walls.width, walls.height]).toEqual(['Walls', 4, 2]);
    expect(Array.from(walls.tiles)).toEqual([0, 0, 0, 3, 0, 0, 0, 0]);
    // The layer's own cell size stays readable on its synthetic tileset.
    const wallSet = getTilesetForGid(map.tilesets, 3);
    expect([wallSet?.name, wallSet?.tileWidth, wallSet?.tileHeight]).toEqual(['Walls', 8, 8]);
  });

  test('a level with only IntGrid layers takes the grid they share', () => {
    const json = makeLDtkJSON({
      defaultGridSize: 16,
      levels: [makeLevel({ pxWid: 32, pxHei: 16, layerInstances: [fineWalls] })],
    });
    const map = parseLDtk(json)[0]!;
    expect([map.width, map.height, map.tileWidth, map.tileHeight]).toEqual([4, 2, 8, 8]);
  });

  test('IntGrid layers that disagree, with no tile layer, leave the level on defaultGridSize', () => {
    const coarse = makeLayerInst({
      __identifier: 'Zones',
      __type: 'IntGrid',
      __cWid: 2,
      __cHei: 1,
      __gridSize: 16,
      intGridCsv: [1, 0],
    });
    const json = makeLDtkJSON({
      defaultGridSize: 32,
      levels: [makeLevel({ pxWid: 32, pxHei: 16, layerInstances: [fineWalls, coarse] })],
    });
    const map = parseLDtk(json)[0]!;
    expect([map.width, map.height, map.tileWidth, map.tileHeight]).toEqual([1, 1, 32, 32]);
    expect(map.layers.map((layer) => (layer.type === 'tile' ? layer.width : -1))).toEqual([2, 4]);
  });

  test('a __gridSize that is not a number above 0 is read as an absent one', () => {
    for (const gridSize of [0, -8, null, '8', Number.NaN]) {
      const json = makeLDtkJSON({
        defaultGridSize: 16,
        levels: [
          makeLevel({
            pxWid: 32,
            pxHei: 16,
            layerInstances: [makeLayerInst({ __cWid: 2, __cHei: 1, __gridSize: gridSize })],
          }),
        ],
      });
      const map = parseLDtk(json)[0]!;
      expect([map.width, map.height, map.tileWidth, map.tileHeight]).toEqual([2, 1, 16, 16]);
    }
  });

  test('a level without tile or IntGrid layers uses defaultGridSize', () => {
    const map = parseLDtk(
      makeLDtkJSON({
        defaultGridSize: 32,
        levels: [
          makeLevel({
            layerInstances: [makeLayerInst({ __type: 'Entities', __gridSize: 8 })],
          }),
        ],
      }),
    )[0]!;
    expect([map.width, map.height, map.tileWidth, map.tileHeight]).toEqual([5, 4, 32, 32]);
  });
});

describe('parseLDtk — layer pixel offset', () => {
  test('__pxTotalOffsetX / Y become the offset of Tiles, AutoLayer and IntGrid layers', () => {
    const offset = { __pxTotalOffsetX: 8, __pxTotalOffsetY: -4 };
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __identifier: 'Walls',
              __type: 'IntGrid',
              __cWid: 2,
              __cHei: 1,
              intGridCsv: [0, 1],
              ...offset,
            }),
            makeLayerInst({ __identifier: 'Auto', __type: 'AutoLayer', ...offset }),
            makeLayerInst({ __identifier: 'Ground', ...offset }),
          ],
        }),
      ],
    });
    const map = parseLDtk(json)[0]!;
    for (const layer of map.layers) {
      if (layer.type !== 'tile') throw new Error('expected a tile layer');
      expect([layer.name, layer.offsetX, layer.offsetY]).toEqual([layer.name, 8, -4]);
    }
    expect(map.layers).toHaveLength(3);
    // The wall at cell (1, 0): centre (24, 8) on the 16 px grid, shifted by the layer offset.
    const wall = extractColliders(map, 'Walls')[0]!;
    expect([wall.x, wall.y]).toEqual([32, 4]);
  });

  test('a tile keeps the cell its px names: px does not include the layer offset', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __pxTotalOffsetX: 8,
              __pxTotalOffsetY: -4,
              gridTiles: [{ px: [16, 16], src: [0, 0], f: 0, t: 0 }],
            }),
          ],
        }),
      ],
    });
    const layer = parseLDtk(json)[0]!.layers[0]!;
    if (layer.type !== 'tile') throw new Error('expected a tile layer');
    expect(layer.tiles[10 * 1 + 1]).toBe(1);
  });
});

describe('parseLDtk — a field named __proto__', () => {
  test('a level field named __proto__ is an own property and leaves the prototype alone', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          fieldInstances: [
            { __identifier: '__proto__', __value: { injected: true }, __type: 'String' },
          ],
        }),
      ],
    });
    const props = parseLDtk(json)[0]!.properties;
    expect(Object.keys(props)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(props)).toBe(Object.prototype);
    expect(props.injected).toBeUndefined();
  });

  test('an entity field named __proto__ is an own property and leaves the prototype alone', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __type: 'Entities',
              entityInstances: [
                {
                  __identifier: 'Chest',
                  iid: 'c',
                  width: 16,
                  height: 16,
                  px: [0, 0],
                  fieldInstances: [
                    { __identifier: '__proto__', __value: { injected: true }, __type: 'String' },
                  ],
                },
              ],
            }),
          ],
        }),
      ],
    });
    const fields = parseLDtkEntities(parseLDtk(json)[0]!)[0]!.fields;
    expect(Object.keys(fields)).toEqual(['__proto__']);
    expect(Object.getPrototypeOf(fields)).toBe(Object.prototype);
    expect(fields.injected).toBeUndefined();
  });
});

describe('parseLDtk — malformed entries', () => {
  test('a null level throws TilemapParseError naming its index', () => {
    const json = makeLDtkJSON({ levels: [makeLevel(), null] });
    expectParseError(() => parseLDtk(json), 'parseLDtk: ', 'levels[1] is null');
  });

  test('a non-object level throws TilemapParseError naming its index', () => {
    expectParseError(
      () => parseLDtk(makeLDtkJSON({ levels: ['Level_0'] })),
      'parseLDtk: ',
      'levels[0] is string',
    );
  });

  test('an entity without fieldInstances parses with no fields', () => {
    const json = makeLDtkJSON({
      levels: [
        makeLevel({
          layerInstances: [
            makeLayerInst({
              __type: 'Entities',
              entityInstances: [
                { __identifier: 'Chest', iid: 'c', width: 16, height: 16, px: [8, 24] },
              ],
            }),
          ],
        }),
      ],
    });
    expect(parseLDtkEntities(parseLDtk(json)[0]!)).toEqual([
      { id: 'Chest', x: 8, y: 24, width: 16, height: 16, fields: {} },
    ]);
  });

  test('a project without a usable defaultGridSize throws instead of returning a NaN-sized map', () => {
    for (const defaultGridSize of [undefined, null, 0, -16, Number.NaN, '16']) {
      expectParseError(
        () => parseLDtk(makeLDtkJSON({ defaultGridSize })),
        'parseLDtk: ',
        '"defaultGridSize"',
      );
    }
  });

  test('a level whose layers carry no __gridSize needs defaultGridSize too', () => {
    const { __gridSize: _gridSize, ...bareLayer } = makeLayerInst();
    const levels = [makeLevel({ layerInstances: [bareLayer] })];
    expect(parseLDtk(makeLDtkJSON({ levels }))[0]!.tileWidth).toBe(16);
    expectParseError(
      () => parseLDtk(makeLDtkJSON({ defaultGridSize: undefined, levels })),
      'parseLDtk: ',
      '"defaultGridSize" is undefined',
    );
  });

  test('a level whose layers carry a __gridSize parses without defaultGridSize', () => {
    const levels = [makeLevel({ layerInstances: [makeLayerInst()] })];
    const map = parseLDtk(makeLDtkJSON({ defaultGridSize: undefined, levels }))[0]!;
    expect([map.width, map.height, map.tileWidth]).toEqual([10, 8, 16]);
  });

  /** A project of one level holding `layer`. */
  function withLayer(layer: unknown) {
    return makeLDtkJSON({ levels: [makeLevel({ layerInstances: [layer] })] });
  }

  test('a null or non-object layer instance throws TilemapParseError naming level and index', () => {
    expectParseError(
      () => parseLDtk(withLayer(null)),
      'parseLDtk: level "Level_0" layerInstances[0] is null',
    );
    expectParseError(
      () => parseLDtk(withLayer('Ground')),
      'parseLDtk: level "Level_0" layerInstances[0] is string',
    );
  });

  test('layerInstances that is not an array throws; null reads as no layers', () => {
    expectParseError(
      () => parseLDtk(makeLDtkJSON({ levels: [makeLevel({ layerInstances: {} })] })),
      'parseLDtk: level "Level_0" "layerInstances" is object',
    );
    const map = parseLDtk(makeLDtkJSON({ levels: [makeLevel({ layerInstances: null })] }))[0]!;
    expect(map.layers).toEqual([]);
  });

  test('a Tiles layer without gridTiles and an AutoLayer without autoLayerTiles throw naming the array', () => {
    const { gridTiles: _gridTiles, ...noGridTiles } = makeLayerInst();
    expectParseError(
      () => parseLDtk(withLayer(noGridTiles)),
      'parseLDtk: level "Level_0" layer "Ground" has "gridTiles" of type undefined',
    );
    const { autoLayerTiles: _autoLayerTiles, ...noAutoTiles } = makeLayerInst({
      __type: 'AutoLayer',
    });
    expectParseError(
      () => parseLDtk(withLayer(noAutoTiles)),
      'parseLDtk: level "Level_0" layer "Ground" has "autoLayerTiles" of type undefined',
    );
  });

  test('a null tile, and a tile without px, throw naming layer and index', () => {
    const tile = { px: [0, 0], src: [0, 0], f: 0, t: 0 };
    expectParseError(
      () => parseLDtk(withLayer(makeLayerInst({ gridTiles: [tile, null] }))),
      'parseLDtk: level "Level_0" layer "Ground" gridTiles[1] is null',
    );
    expectParseError(
      () => parseLDtk(withLayer(makeLayerInst({ gridTiles: [{ src: [0, 0], f: 0, t: 0 }] }))),
      'parseLDtk: level "Level_0" layer "Ground" gridTiles[0] has no "px"',
    );
  });

  test('a null entity, and an entity without px, throw naming layer and index', () => {
    const spawns = (entityInstances: unknown) =>
      withLayer(makeLayerInst({ __identifier: 'Spawns', __type: 'Entities', entityInstances }));
    expectParseError(
      () => parseLDtk(spawns([null])),
      'parseLDtk: level "Level_0" layer "Spawns" entityInstances[0] is null',
    );
    expectParseError(
      () => parseLDtk(spawns([{ __identifier: 'Chest', iid: 'c', width: 16, height: 16 }])),
      'parseLDtk: level "Level_0" layer "Spawns" entityInstances[0] has no "px"',
    );
    expectParseError(
      () => parseLDtk(spawns({})),
      'parseLDtk: level "Level_0" layer "Spawns" "entityInstances" is object',
    );
  });

  test('a null field instance throws naming its owner, on a level and on an entity', () => {
    expectParseError(
      () => parseLDtk(makeLDtkJSON({ levels: [makeLevel({ fieldInstances: [null] })] })),
      'parseLDtk: level "Level_0" fieldInstances[0] is null',
    );
    const chest = {
      __identifier: 'Chest',
      iid: 'c',
      width: 16,
      height: 16,
      px: [8, 24],
      fieldInstances: [{ __identifier: 'loot', __value: 'gold', __type: 'String' }, null],
    };
    expectParseError(
      () =>
        parseLDtk(
          withLayer(
            makeLayerInst({
              __identifier: 'Spawns',
              __type: 'Entities',
              entityInstances: [chest],
            }),
          ),
        ),
      'parseLDtk: level "Level_0" layer "Spawns" entity "Chest" fieldInstances[1] is null',
    );
  });

  test('a null tileset definition throws naming its index', () => {
    expectParseError(
      () => parseLDtk(makeLDtkJSON({ defs: { tilesets: [null] } })),
      'parseLDtk: defs.tilesets[0] is null',
    );
  });
});

function makeLevel(overrides: Record<string, unknown> = {}) {
  return {
    identifier: 'Level_0',
    uid: 0,
    pxWid: 160,
    pxHei: 128,
    worldX: 0,
    worldY: 0,
    layerInstances: [],
    ...overrides,
  };
}

function makeLDtkJSON(overrides: Record<string, unknown> = {}) {
  return {
    defaultGridSize: 16,
    defs: { tilesets: [] },
    levels: [makeLevel()],
    ...overrides,
  };
}
