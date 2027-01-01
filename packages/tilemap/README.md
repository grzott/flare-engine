# @flare-engine/tilemap

Tiled `.tmj` and LDtk parsing + culled rendering + collider extraction. `parseTiled` / `parseLDtk` return a normalized `TilemapData`; `TilemapRenderer` owns its own `SpriteBatch` and only queues tiles inside the camera bounds; `drawInto(camera, batch, opts?)` queues into a caller-owned batch for single-flush z-ordering with sprites, honouring each layer's `opacity` and taking an optional shared `effect` / `alphaScale`; `extractColliders` produces collision shapes for `@flare-engine/physics`; `getTileAt` / `setTileAt` read and write one cell of a tile layer, bounds-checked.

## Install

```sh
bun add @flare-engine/tilemap
```

## Usage

```ts
import { parseTiled, TilemapRenderer, extractColliders } from '@flare-engine/tilemap';
import type { SkImageLike } from '@flare-engine/assets';
import { Camera2D } from '@flare-engine/render';

declare const rawMap: unknown;
declare const tilesetImage: SkImageLike;

const data = parseTiled(rawMap);

// renderer takes only the map; images are registered per tileset name
const renderer = new TilemapRenderer(data);
renderer.setTilesetImage('terrain', tilesetImage);

const camera = new Camera2D();
camera.setViewport(800, 600);

// draw culls to camera bounds; flush owns the actual draw calls
renderer.draw(camera, (batch) =>
  batch.flush((image, commands) => {
    // hand off image + commands to your Skia drawAtlas bridge
  }),
);

const colliders = extractColliders(data);
```

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-enginetilemap).

## What the parsers read

Both parsers throw `TilemapParseError` for a map they cannot represent, and for a malformed one: a missing or wrongly sized tile layer `data`, a missing `objects` or tile array, an entry that is not an object among properties, tiles, objects, levels, layer instances, entities or fields.

`parseTiled`:

- A tileset's `margin` and `spacing` are kept on `TilesetRef.margin` / `TilesetRef.spacing` (absent when 0), and `getTileSourceRect` / `getTileSourceRectInto` apply them.
- An image-collection tileset (no sheet, `columns: 0`) parses, so a map that uses one for object sprites loads. `TilemapRenderer` does not draw tiles from it.
- A tile layer's `data` must hold exactly `width * height` gids, the layer's own `width` and `height`. A map built in code may pass a typed array for it.

`parseLDtk`:

- A tile's X and Y flip flags become the horizontal and vertical flip bits of its gid, so `TilemapRenderer` mirrors it and `decodeGidFlags` reports it.
- A tileset's `padding` and `spacing` become `TilesetRef.margin` / `TilesetRef.spacing` (absent when 0), and `getTileSourceRect` / `getTileSourceRectInto` apply them.
- A layer's total pixel offset (`__pxTotalOffsetX` / `__pxTotalOffsetY`) becomes `TileLayer.offsetX` / `offsetY` on Tiles, AutoLayer and IntGrid layers. Entity positions are the level-space `px` LDtk stores, without the layer offset.
- A level's tile size is the grid size its Tiles and AutoLayer layers share, which may differ from the project's default grid size. Those layers on different grid sizes in one level throw: `TilemapData` has one tile size, and their tiles are indexed by it. A level without a Tiles or AutoLayer layer takes the grid size its IntGrid layers share, and the default grid size when they disagree. An Entities layer may use any grid.
- An IntGrid layer may be on another grid than the tile layers of its level, a finer one for collision for example. It parses with its own `width`, `height` and cells, and its tileset entry (named after the layer, present once the layer has a non-zero cell) carries the layer's cell size as `tileWidth` / `tileHeight`. `extractColliders` places colliders with the map's tile size, so build the colliders of such a layer from its cells yourself.

## Culling under a rotated camera

`TilemapRenderer` culls to the camera's bounds, `Camera2D.getBoundsInto`. When `camera.rotation` is not 0 those are the axis-aligned box around the turned view, so the screen is always covered and some tiles past its corners are queued too.

## Animated tiles

Tiled per-tile animations are parsed onto `TilesetRef.animations` (local tile id → `TileAnimation` with `frames`, cumulative `ends` in seconds and `duration`). They play when you pass `time` in seconds — e.g. your clock's elapsed — in the `drawInto` / `draw` opts; without it every tile draws as authored. LDtk has no tile animation. Colliders and `getTileAt` always see the authored tile.

```ts
import type { Camera2D, SpriteBatch } from '@flare-engine/render';
import type { TilemapRenderer } from '@flare-engine/tilemap';

declare const renderer: TilemapRenderer;
declare const camera: Camera2D;
declare const batch: SpriteBatch;
declare const elapsed: number; // seconds since the scene started, advanced by your game clock

renderer.drawInto(camera, batch, { time: elapsed });
```

## License

Apache-2.0
