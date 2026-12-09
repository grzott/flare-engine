import type { MapLayer, TileLayer, TilemapData, TilesetRef } from '../../src/tilemap-data.js';

/**
 * A tileset of 16x16 tiles, 4 columns by 4 rows, starting at gid 1. The image name and size
 * follow from the name, columns, tile count and tile size unless overridden.
 */
export function makeTileset(overrides: Partial<TilesetRef> = {}): TilesetRef {
  const name = overrides.name ?? 'terrain';
  const tileWidth = overrides.tileWidth ?? 16;
  const tileHeight = overrides.tileHeight ?? 16;
  const columns = overrides.columns ?? 4;
  const tileCount = overrides.tileCount ?? 16;
  return {
    firstGid: 1,
    name,
    tileWidth,
    tileHeight,
    columns,
    tileCount,
    image: `${name}.png`,
    imageWidth: columns * tileWidth,
    imageHeight: Math.ceil(tileCount / columns) * tileHeight,
    tileProperties: new Map(),
    solidTiles: new Set(),
    ...overrides,
  };
}

/** A visible, opaque, unshifted tile layer named `ground` holding `gids` in row-major order. */
export function makeLayer(
  width: number,
  height: number,
  gids: ArrayLike<number>,
  overrides: Partial<TileLayer> = {},
): TileLayer {
  return {
    type: 'tile',
    name: 'ground',
    width,
    height,
    tiles: Uint32Array.from(gids),
    visible: true,
    opacity: 1,
    offsetX: 0,
    offsetY: 0,
    properties: {},
    ...overrides,
  };
}

/** A map sized to its first tile layer, with the tile size of its first tileset (16x16 if none). */
export function makeMap(
  layers: MapLayer[],
  tilesets: TilesetRef[],
  overrides: Partial<TilemapData> = {},
): TilemapData {
  const first = layers.find((layer) => layer.type === 'tile');
  return {
    width: first?.width ?? 0,
    height: first?.height ?? 0,
    tileWidth: tilesets[0]?.tileWidth ?? 16,
    tileHeight: tilesets[0]?.tileHeight ?? 16,
    layers,
    tilesets,
    properties: {},
    ...overrides,
  };
}
