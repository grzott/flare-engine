import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import type {
  TiledConvertOptions,
  TiledLayer,
  TiledMap,
  TiledObject,
  TiledObjectLayer,
  TiledProperty,
  TiledResult,
  TiledTile,
  TiledTileLayer,
  TiledTileset,
} from './types.js';

/** Raw layer shape as Tiled writes it — a superset covering group/image layers, which are dropped. */
interface RawTiledLayer {
  type: 'tilelayer' | 'objectgroup' | 'imagelayer' | 'group';
  name: string;
  visible?: boolean;
  opacity?: number;
  width?: number;
  height?: number;
  data?: number[];
  objects?: TiledObject[];
  offsetx?: number;
  offsety?: number;
  properties?: TiledProperty[];
  layers?: RawTiledLayer[];
}

interface RawTiledTilesetRef {
  firstgid: number;
  source?: string;
  name?: string;
  tilewidth?: number;
  tileheight?: number;
  columns?: number;
  tilecount?: number;
  image?: string;
  imagewidth?: number;
  imageheight?: number;
  margin?: number;
  spacing?: number;
  tiles?: TiledTile[];
  properties?: TiledProperty[];
}

interface RawTiledMap {
  width: number;
  height: number;
  tilewidth: number;
  tileheight: number;
  orientation?: string;
  infinite?: boolean;
  properties?: TiledProperty[];
  layers: RawTiledLayer[];
  tilesets: RawTiledTilesetRef[];
}

/** What a layer takes from the groups around it. */
interface GroupState {
  visible: boolean;
  opacity: number;
  offsetx: number;
  offsety: number;
}

function absPath(p: string, base: string): string {
  return isAbsolute(p) ? p : resolve(base, p);
}

/**
 * Tiled takes the format from "Save as type", not the extension, so a `.tmj`
 * may hold TMX (XML). JSON can never start with `<`, so a leading one (after an
 * optional BOM and whitespace) is the whole check — no XML parsing.
 */
function looksLikeXml(raw: string): boolean {
  return /^﻿?\s*</.test(raw);
}

/** JSON.parse rejects the byte order mark some editors put at the start of a UTF-8 file. */
function stripBom(raw: string): string {
  return raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
}

const URL_OR_DRIVE = /^[a-z][a-z0-9+.-]*:/i;

/**
 * Tiled stores a tileset's image path relative to the tileset file. Once the
 * tileset is inlined, the path has to work from the map's folder instead.
 */
function rebaseTilesetImage(image: string, tilesetDir: string, mapDir: string): string {
  if (image === '' || tilesetDir === mapDir || isAbsolute(image) || URL_OR_DRIVE.test(image)) {
    return image;
  }
  return relative(mapDir, resolve(tilesetDir, image)).split(sep).join('/');
}

async function resolveTileset(
  ref: RawTiledTilesetRef,
  mapDir: string,
  embed: boolean,
): Promise<TiledTileset> {
  let data: RawTiledTilesetRef = ref;
  if (ref.source && embed) {
    const srcPath = absPath(ref.source, mapDir);
    const raw = await readFile(srcPath, 'utf8');
    if (looksLikeXml(raw)) {
      throw new Error(
        `[tiled-to-flare] ${srcPath} is a TSX (XML) tileset, not JSON. ` +
          'Export it from Tiled as a JSON tileset (*.tsj) and point the map at that file, or embed the tileset in the map, and run again.',
      );
    }
    const external = JSON.parse(stripBom(raw)) as RawTiledTilesetRef;
    data = { ...external, firstgid: ref.firstgid };
    if (external.image !== undefined) {
      data.image = rebaseTilesetImage(external.image, dirname(srcPath), mapDir);
    }
  }
  const tileset: TiledTileset = {
    name: data.name ?? 'tileset',
    firstgid: data.firstgid,
    tilewidth: data.tilewidth ?? 0,
    tileheight: data.tileheight ?? 0,
    columns: data.columns ?? 0,
    tilecount: data.tilecount ?? 0,
    image: data.image ?? '',
    imagewidth: data.imagewidth ?? 0,
    imageheight: data.imageheight ?? 0,
  };
  if (data.margin !== undefined) tileset.margin = data.margin;
  if (data.spacing !== undefined) tileset.spacing = data.spacing;
  if (data.tiles) tileset.tiles = data.tiles;
  if (data.properties) tileset.properties = data.properties;
  if (ref.source && !embed) tileset.source = ref.source;
  return tileset;
}

/**
 * In Tiled a group's visibility, opacity and offset apply to everything inside
 * it, so each layer leaves its groups with those folded in. A layer outside any
 * group is returned untouched. `convertLayer` writes no offset for an object
 * layer, so there the folded offset has no effect.
 */
function flattenLayers(layers: RawTiledLayer[]): RawTiledLayer[] {
  const out: RawTiledLayer[] = [];
  const walk = (ls: RawTiledLayer[], group: GroupState | null): void => {
    for (const l of ls) {
      if (l.type !== 'group' && group === null) {
        out.push(l);
        continue;
      }
      const state: GroupState = {
        visible: (group?.visible ?? true) && l.visible !== false,
        opacity: (group?.opacity ?? 1) * (typeof l.opacity === 'number' ? l.opacity : 1),
        offsetx: (group?.offsetx ?? 0) + (l.offsetx ?? 0),
        offsety: (group?.offsety ?? 0) + (l.offsety ?? 0),
      };
      if (l.type === 'group') {
        if (l.layers) walk(l.layers, state);
        continue;
      }
      const folded: RawTiledLayer = { ...l, visible: state.visible, opacity: state.opacity };
      if (state.offsetx !== 0 || l.offsetx !== undefined) folded.offsetx = state.offsetx;
      if (state.offsety !== 0 || l.offsety !== undefined) folded.offsety = state.offsety;
      out.push(folded);
    }
  };
  walk(layers, null);
  return out;
}

/**
 * Route a layer through as Tiled-shaped `TiledLayer`, keeping every field
 * `parseTiled` reads (offsets, properties, and — for objects — rotation, which
 * passes through untouched since `objects` is not re-mapped).
 */
function convertLayer(layer: RawTiledLayer): TiledLayer | null {
  const visible = layer.visible !== false;
  const opacity = typeof layer.opacity === 'number' ? layer.opacity : 1;
  if (layer.type === 'tilelayer') {
    const tile: TiledTileLayer = {
      type: 'tilelayer',
      name: layer.name,
      width: layer.width ?? 0,
      height: layer.height ?? 0,
      data: layer.data ?? [],
      visible,
      opacity,
    };
    if (layer.offsetx !== undefined) tile.offsetx = layer.offsetx;
    if (layer.offsety !== undefined) tile.offsety = layer.offsety;
    if (layer.properties) tile.properties = layer.properties;
    return tile;
  }
  if (layer.type === 'objectgroup') {
    const obj: TiledObjectLayer = {
      type: 'objectgroup',
      name: layer.name,
      objects: layer.objects ?? [],
      visible,
      opacity,
    };
    if (layer.properties) obj.properties = layer.properties;
    return obj;
  }
  return null;
}

/**
 * Convert a Tiled `.tmj` JSON map into Tiled-shaped runtime JSON, accepted
 * directly by `@flare-engine/tilemap`'s `parseTiled` — this is a pass-through of
 * the original layer/tileset objects (not a re-projection), so `type`,
 * `properties`, tileset `tiles[]`, object `rotation` and layer `offsetx`/`offsety`
 * all survive. Flattens group layers, resolves external tilesets (when
 * `embedTilesets`), and drops image/editor-only layers.
 *
 * The map's `orientation`, `infinite` and `properties` are copied when present,
 * so `parseTiled` rejects an infinite or non-orthogonal map after conversion as
 * it does before. A tileset's `margin` and `spacing` are copied when present,
 * embedded or inlined. A group's `visible`, `opacity` and offset are folded into
 * the layers inside it; an object layer has no offset in the output, neither its
 * own nor a group's, so objects stay where they are while the tile layers of an
 * offset group move. An embedded tileset's `image` is rewritten to be relative to
 * the source map's folder. The folder of the output path is created when missing.
 */
export async function convertTiled(opts: TiledConvertOptions): Promise<TiledResult> {
  const inputPath = absPath(opts.input, process.cwd());
  const outPath = opts.out
    ? absPath(opts.out, process.cwd())
    : join(dirname(inputPath), `${basename(inputPath).replace(/\.(tmj|json)$/i, '')}.flare.json`);
  const embed = opts.embedTilesets !== false;

  const raw = await readFile(inputPath, 'utf8');
  if (looksLikeXml(raw)) {
    throw new Error(
      `[tiled-to-flare] ${inputPath} is a TMX (XML) map, not JSON. ` +
        'Re-save it in Tiled with "Save as type" set to "JSON map files (*.tmj *.json)" and run again.',
    );
  }
  const parsed = JSON.parse(stripBom(raw)) as RawTiledMap;
  const mapDir = dirname(inputPath);

  const tilesets: TiledTileset[] = [];
  for (const ref of parsed.tilesets ?? []) {
    tilesets.push(await resolveTileset(ref, mapDir, embed));
  }

  const layers: TiledLayer[] = [];
  for (const l of flattenLayers(parsed.layers ?? [])) {
    const converted = convertLayer(l);
    if (converted) layers.push(converted);
  }

  const map: TiledMap = {
    width: parsed.width,
    height: parsed.height,
    tilewidth: parsed.tilewidth,
    tileheight: parsed.tileheight,
    tilesets,
    layers,
  };
  if (parsed.orientation !== undefined) map.orientation = parsed.orientation;
  if (parsed.infinite !== undefined) map.infinite = parsed.infinite;
  if (parsed.properties !== undefined) map.properties = parsed.properties;

  await mkdir(dirname(outPath), { recursive: true });
  await writeFile(outPath, `${JSON.stringify(map, null, 2)}\n`, 'utf8');
  return { outPath, layers, tilesets, map };
}
