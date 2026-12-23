import type { Rect } from '@flare-engine/math';

/** Low 29 bits of a Tiled GID — Tiled stores flip state in the high 3 bits. */
export const GID_FLIP_MASK = 0x1fffffff;

const FLIP_H = 0x80000000;
const FLIP_V = 0x40000000;
const FLIP_D = 0x20000000;

/** Flip state encoded in the high bits of a Tiled GID. */
export interface TileFlipFlags {
  horizontal: boolean;
  vertical: boolean;
  diagonal: boolean;
}

/** Strip the Tiled flip bits from a raw GID, returning the real global tile id. */
export function stripGidFlags(gid: number): number {
  return gid & GID_FLIP_MASK;
}

/**
 * Decode the Tiled flip bits encoded in the high bits of a raw GID.
 * Note: `gid & 0x80000000` yields a negative Int32 when the bit is set;
 * compare with `!== 0`, not `> 0`.
 */
export function decodeGidFlags(gid: number): TileFlipFlags {
  return {
    horizontal: (gid & FLIP_H) !== 0,
    vertical: (gid & FLIP_V) !== 0,
    diagonal: (gid & FLIP_D) !== 0,
  };
}

/** A layer of tiles in a grid. */
export interface TileLayer {
  readonly type: 'tile';
  /** Layer name. */
  name: string;
  /** Grid width in tiles. */
  width: number;
  /** Grid height in tiles. */
  height: number;
  /**
   * Flat array of tile GIDs (row-major, length = width * height). `Uint32Array`,
   * not `Float32Array` — a 24-bit mantissa cannot hold Tiled's flip-bit GIDs
   * (`0x80000000` and up). This is a type decision for bulk numeric data per the
   * repo convention, not a measured perf change.
   *
   * `readonly` like `SolidGrid.solid`: the array cannot be swapped out from under a
   * parsed map, but its cells stay writable (`layer.tiles[i] = gid`).
   */
  readonly tiles: Uint32Array;
  /** Visibility flag. */
  visible: boolean;
  /** Opacity (0–1). */
  opacity: number;
  /** Layer offset in pixels. */
  offsetX: number;
  offsetY: number;
  /** Custom properties. */
  properties: Record<string, unknown>;
}

/** An object in an object layer. */
export interface MapObject {
  /** Object ID. */
  id: number;
  /** Object name. */
  name: string;
  /** Object type/class. */
  type: string;
  /** Position in pixels. */
  x: number;
  y: number;
  /** Size in pixels. */
  width: number;
  height: number;
  /** Rotation in degrees. */
  rotation: number;
  /** Custom properties. */
  properties: Record<string, unknown>;
}

/** A layer of objects. */
export interface ObjectLayer {
  readonly type: 'object';
  /** Layer name. */
  name: string;
  /** Objects in the layer. */
  objects: MapObject[];
  /** Visibility flag. */
  visible: boolean;
  /** Opacity (0–1). */
  opacity: number;
  /** Custom properties. */
  properties: Record<string, unknown>;
}

/** Union of layer types. */
export type MapLayer = TileLayer | ObjectLayer;

/**
 * A Tiled per-tile animation, parsed into flat per-frame arrays so a renderer
 * can resolve the current frame without allocating.
 */
export interface TileAnimation {
  /** Local tile id of each frame, in order. */
  frames: Uint32Array;
  /** Cumulative end time of each frame, in seconds (frame i covers [ends[i-1], ends[i])). */
  ends: Float64Array;
  /** Total cycle length, seconds. */
  duration: number;
}

/** Information about a tileset used in the map. */
export interface TilesetRef {
  /** First GID in this tileset. */
  firstGid: number;
  /** Tileset name. */
  name: string;
  /** Tile width in pixels. */
  tileWidth: number;
  /** Tile height in pixels. */
  tileHeight: number;
  /**
   * Number of columns in the tileset image. 0 for a Tiled image-collection
   * tileset, which has no sheet: `TilemapRenderer` does not draw its tiles.
   */
  columns: number;
  /** Total tile count. */
  tileCount: number;
  /** Image source path (may need resolving). */
  image: string;
  /** Image width in pixels. */
  imageWidth: number;
  /** Image height in pixels. */
  imageHeight: number;
  /** Per-tile properties (indexed by local tile ID). */
  tileProperties: Map<number, Record<string, unknown>>;
  /** Tile IDs marked as solid/collision. */
  solidTiles: Set<number>;
  /** Pixels between the image edge and the first tile, on both axes. Absent reads as 0. */
  margin?: number;
  /** Pixels between neighbouring tiles, on both axes. Absent reads as 0. */
  spacing?: number;
  /** Tiled per-tile animations keyed by local tile id; absent when no tile is animated. */
  animations?: Map<number, TileAnimation>;
}

/** Complete parsed tilemap data — format-independent. */
export interface TilemapData {
  /** Map width in tiles. */
  width: number;
  /** Map height in tiles. */
  height: number;
  /** Tile width in pixels. */
  tileWidth: number;
  /** Tile height in pixels. */
  tileHeight: number;
  /** All layers in order. */
  layers: MapLayer[];
  /** Tilesets referenced by this map. */
  tilesets: TilesetRef[];
  /** Custom map properties. */
  properties: Record<string, unknown>;
}

/** Create an empty TilemapData. */
export function createTilemapData(
  width: number,
  height: number,
  tileWidth: number,
  tileHeight: number,
): TilemapData {
  return {
    width,
    height,
    tileWidth,
    tileHeight,
    layers: [],
    tilesets: [],
    properties: {},
  };
}

/** Get a tile GID at a grid position from a tile layer. Returns 0 if out of bounds. */
export function getTileAt(layer: TileLayer, col: number, row: number): number {
  if (col < 0 || col >= layer.width || row < 0 || row >= layer.height) return 0;
  // The `?? 0` is unreachable at runtime (the bounds check above guarantees an
  // in-range index into a hole-free Uint32Array) — it satisfies noUncheckedIndexedAccess,
  // which types every typed-array index read as `number | undefined`.
  return layer.tiles[row * layer.width + col] ?? 0;
}

/**
 * Write a tile GID at a grid position in a tile layer; `getTileAt` and the
 * renderer read it back. Returns `true` when the cell was written, `false` (and
 * writes nothing) when the position is out of bounds or not an integer.
 * The GID is stored raw, Tiled flip bits included. Zero-alloc.
 */
export function setTileAt(layer: TileLayer, col: number, row: number, gid: number): boolean {
  if (col < 0 || col >= layer.width || row < 0 || row >= layer.height) return false;
  // A fractional col/row can still land on a whole index (row 0.5 on an even
  // width), which would write a different cell than the one named.
  if (!Number.isInteger(col) || !Number.isInteger(row)) return false;
  layer.tiles[row * layer.width + col] = gid;
  return true;
}

/** Get the tileset that owns a given GID. Handles Tiled flip bits in the high bits. */
export function getTilesetForGid(tilesets: TilesetRef[], gid: number): TilesetRef | undefined {
  const id = gid & GID_FLIP_MASK;
  // Tilesets are ordered by firstGid; find the last one where firstGid <= id
  let result: TilesetRef | undefined;
  for (const ts of tilesets) {
    if (ts.firstGid <= id) {
      result = ts;
    } else {
      break;
    }
  }
  return result;
}

/**
 * Compute the source rect in a tileset image for a given GID into `out`. Strips
 * Tiled flip bits and honours the tileset's `margin` and `spacing`. Zero-alloc.
 */
export function getTileSourceRectInto(tileset: TilesetRef, gid: number, out: Rect): Rect {
  const localId = (gid & GID_FLIP_MASK) - tileset.firstGid;
  const col = localId % tileset.columns;
  const row = Math.floor(localId / tileset.columns);
  const margin = tileset.margin ?? 0;
  const spacing = tileset.spacing ?? 0;
  out.x = margin + col * (tileset.tileWidth + spacing);
  out.y = margin + row * (tileset.tileHeight + spacing);
  out.width = tileset.tileWidth;
  out.height = tileset.tileHeight;
  return out;
}

/** Compute the source rect in a tileset image for a given GID. Strips Tiled flip bits and honours `margin` and `spacing`. */
export function getTileSourceRect(tileset: TilesetRef, gid: number): Rect {
  return getTileSourceRectInto(tileset, gid, { x: 0, y: 0, width: 0, height: 0 });
}
