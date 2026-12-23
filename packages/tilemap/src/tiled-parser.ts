import { TilemapParseError } from './parse-error.js';
import { describeValue, setOwn } from './parse-util.js';
import type {
  MapLayer,
  MapObject,
  ObjectLayer,
  TileAnimation,
  TileLayer,
  TilemapData,
  TilesetRef,
} from './tilemap-data.js';
import { createTilemapData } from './tilemap-data.js';

// ----- Tiled JSON types (.tmj format) -----

interface TiledProperty {
  name: string;
  type: string;
  value: unknown;
}

interface TiledTileLayer {
  type: 'tilelayer';
  name: string;
  width: number;
  height: number;
  /** A number[] in a .tmj file; a map built in code may pass a typed array. */
  data: ArrayLike<number> | string;
  encoding?: string;
  compression?: string;
  chunks?: unknown[];
  visible: boolean;
  opacity: number;
  offsetx?: number;
  offsety?: number;
  properties?: TiledProperty[];
}

interface TiledObject {
  id: number;
  name: string;
  type?: string;
  class?: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  properties?: TiledProperty[];
}

interface TiledObjectLayer {
  type: 'objectgroup';
  name: string;
  objects: TiledObject[];
  visible: boolean;
  opacity: number;
  properties?: TiledProperty[];
}

type TiledLayer = TiledTileLayer | TiledObjectLayer;

interface TiledAnimationFrame {
  tileid: number;
  /** Milliseconds. */
  duration: number;
}

interface TiledTile {
  id: number;
  properties?: TiledProperty[];
  type?: string;
  class?: string;
  animation?: TiledAnimationFrame[];
}

interface TiledTileset {
  firstgid: number;
  name: string;
  tilewidth: number;
  tileheight: number;
  columns: number;
  tilecount: number;
  image: string;
  imagewidth: number;
  imageheight: number;
  margin?: number;
  spacing?: number;
  tiles?: TiledTile[];
  properties?: TiledProperty[];
  source?: string;
}

interface TiledMapJSON {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  orientation: string;
  infinite?: boolean;
  layers: TiledLayer[];
  tilesets: TiledTileset[];
  properties?: TiledProperty[];
}

/**
 * Convert Tiled properties array to a Record. `where` names the owner (map, layer,
 * tile, object) in the error thrown when `props` is present but not an array, or
 * holds an entry that is not an object.
 */
function parseProperties(
  props: TiledProperty[] | null | undefined,
  where: string,
): Record<string, unknown> {
  if (props === undefined || props === null) return {};
  if (!Array.isArray(props)) {
    throw new TilemapParseError(
      `parseTiled: ${where} has "properties" of type ${describeValue(props)} — expected an array of { name, type, value } entries, as Tiled exports them.`,
    );
  }
  const result: Record<string, unknown> = {};
  for (let i = 0; i < props.length; i++) {
    const p: TiledProperty | null | undefined = props[i];
    if (p === null || typeof p !== 'object') {
      throw new TilemapParseError(
        `parseTiled: ${where} has properties[${i}] of type ${describeValue(p)} — expected a { name, type, value } entry.`,
      );
    }
    setOwn(result, p.name, p.value);
  }
  return result;
}

/**
 * Build a tile's Tiled animation (frame durations in ms) into cumulative seconds.
 * Returns `undefined` for an empty animation or one whose durations sum to 0 —
 * such a tile draws as authored.
 */
function parseTileAnimation(ts: TiledTileset, tile: TiledTile): TileAnimation | undefined {
  const source = tile.animation;
  if (source === undefined || source.length === 0) return undefined;
  const frames = new Uint32Array(source.length);
  const ends = new Float64Array(source.length);
  // Summed in ms and divided once per frame so integer-ms inputs give exact seconds.
  let totalMs = 0;
  for (let i = 0; i < source.length; i++) {
    const frame = source[i]!;
    const tileid = frame.tileid;
    const duration = frame.duration;
    if (!Number.isInteger(tileid) || tileid < 0 || tileid >= ts.tilecount) {
      throw new TilemapParseError(
        `parseTiled: tileset "${ts.name}" tile ${tile.id} animation frame ${i} has tileid ${tileid} — expected an integer in [0, ${ts.tilecount}).`,
      );
    }
    if (!Number.isFinite(duration) || duration < 0) {
      throw new TilemapParseError(
        `parseTiled: tileset "${ts.name}" tile ${tile.id} animation frame ${i} has duration ${duration} — expected a finite number of milliseconds >= 0.`,
      );
    }
    totalMs += duration;
    frames[i] = tileid;
    ends[i] = totalMs / 1000;
  }
  if (totalMs === 0) return undefined;
  return { frames, ends, duration: totalMs / 1000 };
}

/** A typed array of numbers, which a map built in code may carry where JSON has a number[]. */
function isTypedArray(value: unknown): boolean {
  return ArrayBuffer.isView(value) && !(value instanceof DataView);
}

/**
 * Parse a Tiled .tmj (JSON) map into TilemapData.
 * Supports orthogonal maps with CSV tile layers and object layers.
 * Throws TilemapParseError for unsupported formats (infinite, non-orthogonal,
 * external tilesets, base64/compressed/chunked layer data).
 */
export function parseTiled(json: unknown): TilemapData {
  if (
    !json ||
    typeof json !== 'object' ||
    typeof (json as Record<string, unknown>).width !== 'number' ||
    typeof (json as Record<string, unknown>).height !== 'number' ||
    !Array.isArray((json as Record<string, unknown>).layers) ||
    !Array.isArray((json as Record<string, unknown>).tilesets)
  ) {
    throw new TilemapParseError(
      'parseTiled: input is not a Tiled map JSON (missing width/height/layers/tilesets).',
    );
  }

  const data = json as TiledMapJSON;

  if (data.infinite === true) {
    throw new TilemapParseError(
      'parseTiled: infinite maps are not supported. In Tiled: Map ▸ Map Properties ▸ set "Infinite" to false, then re-export.',
    );
  }
  if (data.orientation && data.orientation !== 'orthogonal') {
    throw new TilemapParseError(
      `parseTiled: orientation "${data.orientation}" is not supported — only orthogonal maps are supported.`,
    );
  }

  const map = createTilemapData(data.width, data.height, data.tilewidth, data.tileheight);
  map.properties = parseProperties(data.properties, 'map');

  // Parse tilesets
  for (let i = 0; i < data.tilesets.length; i++) {
    const ts = data.tilesets[i]!;
    if (ts === null || typeof ts !== 'object') {
      throw new TilemapParseError(
        `parseTiled: tilesets[${i}] is ${describeValue(ts)} — expected a tileset object.`,
      );
    }
    if (ts.source !== undefined) {
      throw new TilemapParseError(
        `parseTiled: external tileset "${ts.source}" is not supported. Embed tilesets on export (Tiled ▸ Map ▸ "Embed tilesets") or run it through \`flare tiled-to-flare\` (which embeds tilesets by default).`,
      );
    }

    const tileProperties = new Map<number, Record<string, unknown>>();
    const solidTiles = new Set<number>();
    let animations: Map<number, TileAnimation> | undefined;

    if (ts.tiles) {
      if (!Array.isArray(ts.tiles)) {
        throw new TilemapParseError(
          `parseTiled: tileset "${ts.name}" has "tiles" of type ${describeValue(ts.tiles)} — expected an array of tile objects, as Tiled exports them.`,
        );
      }
      for (let t = 0; t < ts.tiles.length; t++) {
        const tile: TiledTile | null | undefined = ts.tiles[t];
        if (tile === null || typeof tile !== 'object') {
          throw new TilemapParseError(
            `parseTiled: tileset "${ts.name}" has tiles[${t}] of type ${describeValue(tile)} — expected a tile object.`,
          );
        }
        const props = parseProperties(tile.properties, `tileset "${ts.name}" tile ${tile.id}`);
        if (Object.keys(props).length > 0) {
          tileProperties.set(tile.id, props);
        }
        // Mark as solid if it has a "collision" or "solid" property, or type/class is "solid"
        const tileType = tile.type ?? tile.class ?? '';
        if (tileType === 'solid' || props.solid === true || props.collision === true) {
          solidTiles.add(tile.id);
        }
        const animation = parseTileAnimation(ts, tile);
        if (animation !== undefined) {
          animations ??= new Map();
          animations.set(tile.id, animation);
        }
      }
    }

    const ref: TilesetRef = {
      firstGid: ts.firstgid,
      name: ts.name,
      tileWidth: ts.tilewidth,
      tileHeight: ts.tileheight,
      columns: ts.columns,
      tileCount: ts.tilecount,
      image: ts.image,
      imageWidth: ts.imagewidth,
      imageHeight: ts.imageheight,
      tileProperties,
      solidTiles,
    };
    if (typeof ts.margin === 'number' && ts.margin > 0) ref.margin = ts.margin;
    if (typeof ts.spacing === 'number' && ts.spacing > 0) ref.spacing = ts.spacing;
    if (animations !== undefined) ref.animations = animations;
    map.tilesets.push(ref);
  }

  // Sort tilesets by firstGid
  map.tilesets.sort((a, b) => a.firstGid - b.firstGid);

  // Parse layers
  for (let i = 0; i < data.layers.length; i++) {
    const layer = data.layers[i]!;
    if (layer === null || typeof layer !== 'object') {
      throw new TilemapParseError(
        `parseTiled: layers[${i}] is ${describeValue(layer)} — expected a layer object.`,
      );
    }
    map.layers.push(parseLayer(layer));
  }

  return map;
}

function parseLayer(layer: TiledLayer): MapLayer {
  if (layer.type === 'tilelayer') return parseTileLayer(layer);
  if (layer.type === 'objectgroup') return parseObjectLayer(layer);
  const l = layer as { type: string; name?: string };
  throw new TilemapParseError(
    `parseTiled: layer "${l.name ?? ''}" has unsupported type "${l.type}". Only tilelayer and objectgroup are supported — flatten group layers and remove image layers before export.`,
  );
}

function parseTileLayer(layer: TiledTileLayer): TileLayer {
  if (
    (layer.encoding !== undefined && layer.encoding !== 'csv') ||
    layer.compression !== undefined ||
    layer.chunks !== undefined
  ) {
    throw new TilemapParseError(
      'parseTiled: base64/compressed/chunked (infinite) layer data is not supported. In Tiled export options set Tile Layer Format to "CSV".',
    );
  }
  if (typeof layer.data === 'string') {
    throw new TilemapParseError(
      'parseTiled: base64/compressed/chunked (infinite) layer data is not supported. In Tiled export options set Tile Layer Format to "CSV".',
    );
  }
  if (!Array.isArray(layer.data) && !isTypedArray(layer.data)) {
    throw new TilemapParseError(
      `parseTiled: layer "${layer.name}" has "data" of type ${describeValue(layer.data)} — expected an array of width * height gids, as Tiled exports a CSV tile layer.`,
    );
  }
  if (typeof layer.width !== 'number' || typeof layer.height !== 'number') {
    throw new TilemapParseError(
      `parseTiled: layer "${layer.name}" has "width" of type ${describeValue(layer.width)} and "height" of type ${describeValue(layer.height)} — expected two numbers, as Tiled writes them on every tile layer.`,
    );
  }
  if (layer.data.length !== layer.width * layer.height) {
    throw new TilemapParseError(
      `parseTiled: layer "${layer.name}" has ${layer.data.length} entries in "data" — expected width * height (${layer.width} x ${layer.height} = ${layer.width * layer.height}).`,
    );
  }
  // layer.data is a number[] or a typed array here — Uint32Array.from preserves
  // flip-bit GIDs (values up to 0xffffffff), unlike a Float32Array's 24-bit mantissa.
  return {
    type: 'tile',
    name: layer.name,
    width: layer.width,
    height: layer.height,
    tiles: Uint32Array.from(layer.data),
    visible: layer.visible,
    opacity: layer.opacity,
    offsetX: layer.offsetx ?? 0,
    offsetY: layer.offsety ?? 0,
    properties: parseProperties(layer.properties, `layer "${layer.name}"`),
  };
}

function parseObjectLayer(layer: TiledObjectLayer): ObjectLayer {
  if (!Array.isArray(layer.objects)) {
    throw new TilemapParseError(
      `parseTiled: layer "${layer.name}" has "objects" of type ${describeValue(layer.objects)} — expected an array of objects.`,
    );
  }
  const objects: MapObject[] = [];
  for (let i = 0; i < layer.objects.length; i++) {
    const obj: TiledObject | null | undefined = layer.objects[i];
    if (obj === null || typeof obj !== 'object') {
      throw new TilemapParseError(
        `parseTiled: layer "${layer.name}" has objects[${i}] of type ${describeValue(obj)} — expected an object.`,
      );
    }
    objects.push({
      id: obj.id,
      name: obj.name,
      type: obj.type ?? obj.class ?? '',
      x: obj.x,
      y: obj.y,
      width: obj.width,
      height: obj.height,
      rotation: obj.rotation,
      properties: parseProperties(obj.properties, `layer "${layer.name}" object ${obj.id}`),
    });
  }

  return {
    type: 'object',
    name: layer.name,
    objects,
    visible: layer.visible,
    opacity: layer.opacity,
    properties: parseProperties(layer.properties, `layer "${layer.name}"`),
  };
}
