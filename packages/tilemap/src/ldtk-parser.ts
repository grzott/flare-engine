import { TilemapParseError } from './parse-error.js';
import { describeValue, setOwn } from './parse-util.js';
import type { MapObject, ObjectLayer, TileLayer, TilemapData, TilesetRef } from './tilemap-data.js';
import { createTilemapData } from './tilemap-data.js';

// Flip bits of a gid, as the renderer reads them (tilemap-data.ts owns the public mask).
const FLIP_H = 0x80000000;
const FLIP_V = 0x40000000;

// ----- LDtk JSON types -----

interface LDtkFieldInstance {
  __identifier: string;
  __value: unknown;
  __type: string;
}

interface LDtkEntityInstance {
  __identifier: string;
  __grid: [number, number];
  __pivot: [number, number];
  __tile?: { x: number; y: number; w: number; h: number };
  iid: string;
  width: number;
  height: number;
  px: [number, number];
  fieldInstances?: LDtkFieldInstance[];
}

interface LDtkTileInstance {
  px: [number, number];
  src: [number, number];
  f?: number; // flip flags: bit 0 = X flip, bit 1 = Y flip
  t: number; // tile ID
}

interface LDtkLayerInstance {
  __identifier: string;
  __type: string;
  __cWid: number;
  __cHei: number;
  __gridSize?: number;
  /** Layer offset in pixels, definition and instance offsets summed. Tile `px` does not include it. */
  __pxTotalOffsetX?: number;
  __pxTotalOffsetY?: number;
  __tilesetDefUid?: number;
  __tilesetRelPath?: string;
  visible: boolean;
  __opacity: number;
  intGridCsv?: number[];
  // Real LDtk output always emits both arrays on every layer instance — only
  // one is ever populated per __type (an AutoLayer's gridTiles is always []).
  // Required (not optional) so a fixture omitting the unused one, as every
  // fixture here did before F057, cannot pass this module's own types.
  gridTiles: LDtkTileInstance[];
  autoLayerTiles: LDtkTileInstance[];
  entityInstances?: LDtkEntityInstance[];
}

interface LDtkTilesetDef {
  uid: number;
  identifier: string;
  relPath: string;
  pxWid: number;
  pxHei: number;
  tileGridSize: number;
  /** Pixels between the image edge and the first tile. */
  padding?: number;
  /** Pixels between neighbouring tiles. */
  spacing?: number;
  __cWid: number;
  __cHei: number;
}

interface LDtkLevel {
  identifier: string;
  uid: number;
  pxWid: number;
  pxHei: number;
  worldX: number;
  worldY: number;
  /** `null` in a project that saves its levels to separate files. */
  layerInstances?: LDtkLayerInstance[] | null;
  fieldInstances?: LDtkFieldInstance[] | null;
}

interface LDtkJSON {
  defaultGridSize: number;
  externalLevels?: boolean;
  defs: {
    tilesets: LDtkTilesetDef[];
  };
  levels: LDtkLevel[];
}

export interface ParseLDtkOptions {
  /** Predicate deciding whether an IntGrid value marks a solid cell. Default: value > 0. */
  intGridSolid?: (value: number) => boolean;
}

export interface LDtkEntity {
  /** LDtk entity identifier (its type, e.g. "Player") — the key you switch on to decide what to spawn. */
  id: string;
  /** Entity position in pixels (LDtk px, pivot-adjusted per the parser convention). */
  x: number;
  y: number;
  /** Entity box size in pixels. */
  width: number;
  height: number;
  /** Custom field instances, keyed by field identifier. */
  fields: Record<string, unknown>;
}

/**
 * Extract every LDtk entity from a parsed map as a flat, spawn-ready list —
 * the LDtk-entity → ECS spawn convention. Walks all object layers; tile layers are skipped.
 */
export function parseLDtkEntities(map: TilemapData): LDtkEntity[] {
  const entities: LDtkEntity[] = [];
  for (const layer of map.layers) {
    if (layer.type !== 'object') continue;
    for (const obj of layer.objects) {
      entities.push({
        id: obj.type,
        x: obj.x,
        y: obj.y,
        width: obj.width,
        height: obj.height,
        fields: obj.properties,
      });
    }
  }
  return entities;
}

/**
 * Parse an LDtk JSON project into an array of TilemapData (one per level).
 * Returns all levels with their tile and entity layers.
 *
 * A level's cell size is the `__gridSize` its Tiles and AutoLayer layers
 * share; in a level without one, the `__gridSize` its IntGrid layers share;
 * else `defaultGridSize`. An IntGrid layer on another grid than its level keeps
 * its own `width`, `height` and cells, but `extractColliders` places them with
 * the level's cell size. A tile's flip flags become the H and V flip bits of
 * its gid, and a layer's `__pxTotalOffsetX` / `__pxTotalOffsetY` become its
 * `offsetX` / `offsetY`.
 *
 * Throws TilemapParseError for unsupported formats (externalLevels, Tiles and
 * AutoLayer layers of one level on different grid sizes, invalid input).
 */
export function parseLDtk(json: unknown, options: ParseLDtkOptions = {}): TilemapData[] {
  if (
    !json ||
    typeof json !== 'object' ||
    !Array.isArray((json as Record<string, unknown>).levels) ||
    !(json as Record<string, unknown>).defs ||
    !Array.isArray(((json as Record<string, unknown>).defs as Record<string, unknown>).tilesets)
  ) {
    throw new TilemapParseError(
      'parseLDtk: input is not an LDtk project JSON (missing defs.tilesets or levels).',
    );
  }

  const data = json as LDtkJSON;

  if (data.externalLevels === true) {
    throw new TilemapParseError(
      'parseLDtk: projects with "Save levels to separate files" (externalLevels) are not supported. Disable it in LDtk ▸ Project settings and re-save.',
    );
  }

  const isSolid = options.intGridSolid ?? ((v) => v > 0);

  const tilesetDefs = new Map<number, LDtkTilesetDef>();
  for (let i = 0; i < data.defs.tilesets.length; i++) {
    const ts = data.defs.tilesets[i];
    requireObject(ts, `defs.tilesets[${i}]`, 'a tileset definition');
    tilesetDefs.set(ts.uid, ts);
  }

  const results: TilemapData[] = [];

  for (let levelIndex = 0; levelIndex < data.levels.length; levelIndex++) {
    const level = data.levels[levelIndex];
    requireObject(level, `levels[${levelIndex}]`, 'a level object');
    const levelName = `level "${level.identifier}"`;
    const layers = listOrEmpty(level.layerInstances, `${levelName} "layerInstances"`);
    for (let i = 0; i < layers.length; i++) {
      requireObject(layers[i], `${levelName} layerInstances[${i}]`, 'a layer instance');
    }

    const gridSize = levelGridSize(levelName, layers, data.defaultGridSize);
    const mapWidth = Math.ceil(level.pxWid / gridSize);
    const mapHeight = Math.ceil(level.pxHei / gridSize);
    const map = createTilemapData(mapWidth, mapHeight, gridSize, gridSize);

    readFields(map.properties, level.fieldInstances, levelName);

    // Pass 1: collect tile-layer tileset uids, sort ascending, assign deterministic firstGids.
    // Tilesets must be sorted by firstGid (ascending) for getTilesetForGid's early-break.
    const firstGidByUid = new Map<number, number>();
    let nextFirstGid = 1;

    const usedTileUids = new Set<number>();
    for (const layerInst of layers) {
      if (isTileLayer(layerInst) && layerInst.__tilesetDefUid !== undefined) {
        usedTileUids.add(layerInst.__tilesetDefUid);
      }
    }

    const sortedUids = Array.from(usedTileUids).sort((a, b) => a - b);
    for (const uid of sortedUids) {
      const def = tilesetDefs.get(uid);
      if (!def) continue;
      const columns = def.__cWid;
      const tileCount = def.__cWid * def.__cHei;
      firstGidByUid.set(uid, nextFirstGid);
      const ref: TilesetRef = {
        firstGid: nextFirstGid,
        name: def.identifier,
        tileWidth: def.tileGridSize,
        tileHeight: def.tileGridSize,
        columns,
        tileCount,
        image: def.relPath,
        imageWidth: def.pxWid,
        imageHeight: def.pxHei,
        tileProperties: new Map(),
        solidTiles: new Set(),
      };
      if (typeof def.padding === 'number' && def.padding > 0) ref.margin = def.padding;
      if (typeof def.spacing === 'number' && def.spacing > 0) ref.spacing = def.spacing;
      map.tilesets.push(ref);
      nextFirstGid += tileCount;
    }

    // Pass 2: parse layers in reverse order (LDtk stores top-first; emit bottom-first).
    for (let i = layers.length - 1; i >= 0; i--) {
      const layerInst = layers[i]!;

      if (layerInst.__type === 'IntGrid') {
        // IntGrid layers are treated as collision grids; IntGrid layers that also
        // carry auto-render tiles keep collision only (visual auto-tiles are M4 scope).
        const csv = layerInst.intGridCsv;
        const cellCount = layerInst.__cWid * layerInst.__cHei;
        const tiles = new Uint32Array(cellCount);
        const intFirstGid = nextFirstGid;
        let maxLocal = 0;
        let hasNonZero = false;
        const solidSet = new Set<number>();

        if (csv) {
          for (let j = 0; j < csv.length; j++) {
            const v = csv[j] ?? 0;
            if (v > 0) {
              hasNonZero = true;
              const localId = v - 1;
              if (localId > maxLocal) maxLocal = localId;
              tiles[j] = intFirstGid + localId;
              if (isSolid(v)) solidSet.add(localId);
            }
          }
        }

        if (hasNonZero) {
          const tileCount = maxLocal + 1;
          // The layer's own cell size, which is not the level's when the layer is on another grid.
          const cellSize = usableGridSize(layerInst) ?? gridSize;
          map.tilesets.push({
            firstGid: intFirstGid,
            name: layerInst.__identifier,
            tileWidth: cellSize,
            tileHeight: cellSize,
            columns: tileCount,
            tileCount,
            image: '',
            imageWidth: 0,
            imageHeight: 0,
            tileProperties: new Map(),
            solidTiles: solidSet,
          });
          nextFirstGid += tileCount;
        }

        map.layers.push({
          type: 'tile',
          name: layerInst.__identifier,
          width: layerInst.__cWid,
          height: layerInst.__cHei,
          tiles,
          visible: layerInst.visible,
          opacity: layerInst.__opacity,
          offsetX: layerInst.__pxTotalOffsetX ?? 0,
          offsetY: layerInst.__pxTotalOffsetY ?? 0,
          properties: {},
        });
      } else if (isTileLayer(layerInst)) {
        const firstGid = firstGidByUid.get(layerInst.__tilesetDefUid ?? -1) ?? 1;
        map.layers.push(
          parseTilesLayer(layerInst, mapWidth, mapHeight, gridSize, firstGid, levelName),
        );
      } else if (layerInst.__type === 'Entities') {
        map.layers.push(parseEntitiesLayer(layerInst, levelName));
      }
    }

    results.push(map);
  }

  return results;
}

/** Throws unless `value` is an object, which every entry of an LDtk list is. */
function requireObject(value: unknown, where: string, what: string): asserts value is object {
  if (value === null || typeof value !== 'object') {
    throw new TilemapParseError(
      `parseLDtk: ${where} is ${describeValue(value)} — expected ${what}.`,
    );
  }
}

/** `list` itself, or an empty list when it is absent or `null`. Throws for anything else. */
function listOrEmpty<T>(list: readonly T[] | null | undefined, where: string): readonly T[] {
  if (list === undefined || list === null) return [];
  if (!Array.isArray(list)) {
    throw new TilemapParseError(
      `parseLDtk: ${where} is ${describeValue(list)} — expected an array.`,
    );
  }
  return list;
}

/** Copy LDtk field instances into `bag`, keyed by field identifier. `where` names their owner. */
function readFields(
  bag: Record<string, unknown>,
  fields: readonly LDtkFieldInstance[] | null | undefined,
  where: string,
): void {
  const list = listOrEmpty(fields, `${where} "fieldInstances"`);
  for (let i = 0; i < list.length; i++) {
    const field = list[i];
    requireObject(field, `${where} fieldInstances[${i}]`, 'a field instance');
    setOwn(bag, field.__identifier, field.__value);
  }
}

function isTileLayer(layer: LDtkLayerInstance): boolean {
  return layer.__type === 'Tiles' || layer.__type === 'AutoLayer';
}

/** A layer's `__gridSize` when it is a number above 0. A hand-written fixture may leave it out. */
function usableGridSize(layer: LDtkLayerInstance): number | undefined {
  const size: unknown = layer.__gridSize;
  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : undefined;
}

/**
 * The cell size of a level. Tiles and AutoLayer tiles are indexed by it, so it
 * is the `__gridSize` those layers share, and two of them on different grids
 * cannot both be placed: `TilemapData` carries one tile size. A level without
 * such a layer takes the `__gridSize` its IntGrid layers share, and the
 * project's `defaultGridSize` when they have none or disagree. An IntGrid layer
 * carries its own `__cWid` / `__cHei`, so one on another grid still parses; an
 * Entities layer has a grid too, but its entities are placed in pixels.
 */
function levelGridSize(
  levelName: string,
  layers: readonly LDtkLayerInstance[],
  defaultGridSize: unknown,
): number {
  let tileGrid: number | undefined;
  let tileGridOwner = '';
  let intGrid: number | undefined;
  let intGridsAgree = true;
  for (const layer of layers) {
    const size = usableGridSize(layer);
    if (size === undefined) continue;
    if (isTileLayer(layer)) {
      if (tileGrid === undefined) {
        tileGrid = size;
        tileGridOwner = layer.__identifier;
      } else if (size !== tileGrid) {
        throw new TilemapParseError(
          `parseLDtk: ${levelName} has layer "${layer.__identifier}" (${size} px) and layer "${tileGridOwner}" (${tileGrid} px) on different grid sizes. Tiles and AutoLayer layers of one level must share a grid size — give them the same grid size in the LDtk layer settings and re-save.`,
        );
      }
    } else if (layer.__type === 'IntGrid') {
      if (intGrid === undefined) intGrid = size;
      else if (size !== intGrid) intGridsAgree = false;
    }
  }
  if (tileGrid !== undefined) return tileGrid;
  if (intGrid !== undefined && intGridsAgree) return intGrid;
  if (
    typeof defaultGridSize !== 'number' ||
    !Number.isFinite(defaultGridSize) ||
    defaultGridSize <= 0
  ) {
    throw new TilemapParseError(
      `parseLDtk: "defaultGridSize" is ${typeof defaultGridSize === 'number' ? defaultGridSize : describeValue(defaultGridSize)} — expected a number above 0.`,
    );
  }
  return defaultGridSize;
}

function parseTilesLayer(
  layer: LDtkLayerInstance,
  mapWidth: number,
  mapHeight: number,
  gridSize: number,
  firstGid: number,
  levelName: string,
): TileLayer {
  const tiles = new Uint32Array(mapWidth * mapHeight);
  // An AutoLayer's tiles live in autoLayerTiles; its gridTiles is always [].
  // `gridTiles ?? autoLayerTiles` picked the empty gridTiles for every
  // AutoLayer, since `??` only falls through on null/undefined, never on `[]`
  // — select by __type instead, which is the field LDtk itself keys on.
  const key = layer.__type === 'AutoLayer' ? 'autoLayerTiles' : 'gridTiles';
  const tileInstances: readonly LDtkTileInstance[] | null | undefined = layer[key];
  const where = `${levelName} layer "${layer.__identifier}"`;
  if (!Array.isArray(tileInstances)) {
    throw new TilemapParseError(
      `parseLDtk: ${where} has "${key}" of type ${describeValue(tileInstances)} — expected an array of tiles, as LDtk writes it on every ${layer.__type} layer.`,
    );
  }

  for (let i = 0; i < tileInstances.length; i++) {
    const ti: LDtkTileInstance | null | undefined = tileInstances[i];
    requireObject(ti, `${where} ${key}[${i}]`, 'a tile');
    if (ti.px === undefined || ti.px === null) {
      throw new TilemapParseError(
        `parseLDtk: ${where} ${key}[${i}] has no "px" — expected its [x, y] position in pixels.`,
      );
    }
    const col = Math.floor(ti.px[0] / gridSize);
    const row = Math.floor(ti.px[1] / gridSize);
    if (col >= 0 && col < mapWidth && row >= 0 && row < mapHeight) {
      // Added, not OR-ed: `|` would turn a gid with the H bit into a negative Int32.
      const flags = ti.f ?? 0;
      tiles[row * mapWidth + col] =
        firstGid + ti.t + (flags & 1 ? FLIP_H : 0) + (flags & 2 ? FLIP_V : 0);
    }
  }

  return {
    type: 'tile',
    name: layer.__identifier,
    width: mapWidth,
    height: mapHeight,
    tiles,
    visible: layer.visible,
    opacity: layer.__opacity,
    offsetX: layer.__pxTotalOffsetX ?? 0,
    offsetY: layer.__pxTotalOffsetY ?? 0,
    properties: {},
  };
}

function parseEntitiesLayer(layer: LDtkLayerInstance, levelName: string): ObjectLayer {
  const where = `${levelName} layer "${layer.__identifier}"`;
  const entities = listOrEmpty(layer.entityInstances, `${where} "entityInstances"`);
  const objects: MapObject[] = [];
  for (let i = 0; i < entities.length; i++) {
    const ent = entities[i];
    requireObject(ent, `${where} entityInstances[${i}]`, 'an entity');
    if (ent.px === undefined || ent.px === null) {
      throw new TilemapParseError(
        `parseLDtk: ${where} entityInstances[${i}] has no "px" — expected its [x, y] position in pixels.`,
      );
    }
    const props: Record<string, unknown> = {};
    readFields(props, ent.fieldInstances, `${where} entity "${ent.__identifier}"`);
    objects.push({
      id: i + 1,
      name: ent.__identifier,
      type: ent.__identifier,
      x: ent.px[0],
      y: ent.px[1],
      width: ent.width,
      height: ent.height,
      rotation: 0,
      properties: props,
    });
  }

  return {
    type: 'object',
    name: layer.__identifier,
    objects,
    visible: layer.visible,
    opacity: layer.__opacity,
    properties: {},
  };
}
