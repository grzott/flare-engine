---
'@flare-engine/tilemap': patch
---

`parseLDtk` reads three things it used to drop, and `parseTiled` reads tileset padding.

- **LDtk tile flips.** A tile's X and Y flip flags were ignored, so a tile flipped by hand or by an auto-layer rule drew unflipped. They are now the horizontal and vertical flip bits of the gid, which `TilemapRenderer` mirrors and `decodeGidFlags` reports.
- **LDtk layer offsets.** A Tiles, AutoLayer or IntGrid layer came out with `offsetX` and `offsetY` of 0 whatever its offset in LDtk. They now carry the layer's `__pxTotalOffsetX` / `__pxTotalOffsetY`, so the layer draws, and `extractColliders` places its colliders, where LDtk shows it. If you added the offset yourself, remove that. Entity positions are unchanged: they stay the level-space pixels LDtk stores.
- **LDtk layer grid size.** Every level was sized and indexed with the project's `defaultGridSize`. A level whose layers use a finer grid lost tiles (several landed in one cell) and got IntGrid colliders at the wrong place and size. The level now takes the grid size its Tiles and AutoLayer layers share, and a level without such a layer takes the one its IntGrid layers share: `TilemapData.tileWidth` / `tileHeight`, the map size in cells and the colliders follow it. An IntGrid layer on another grid than its level still parses, with its own `width`, `height` and cells as before. `extractColliders` places every layer's colliders with the map's tile size, so it does not suit such a layer.
- **Tiled tileset `margin` and `spacing`.** They were dropped, so on a padded or extruded sheet tiles were sampled from the wrong pixels: with a margin of 1 and a spacing of 2, the 16 px tile in column 1, row 1 was read from (16, 16) instead of (19, 19). `TilesetRef` has two new optional fields, `margin` and `spacing`, which `parseTiled` sets when they are above 0, and `getTileSourceRect` / `getTileSourceRectInto` apply them. A hand-built `TilesetRef` without them reads as before.

`TilemapRenderer` no longer leaves out tiles that are on screen under a rotated camera. It culls with `Camera2D.getBoundsInto`, which ignored `rotation`. That is fixed in `@flare-engine/render`, released with this version: the bounds of a rotated camera are the axis-aligned box around the turned view, so every tile inside that box is queued. An unrotated camera queues what it did.

`TilemapRenderer` also skips the tiles of a tileset that has no columns, which is how a Tiled image-collection tileset parses. With an image registered under that tileset's name, such a tile was queued with a source position of `NaN`. A map that carries an image-collection tileset still parses.

A property or field named `__proto__` is now stored as an ordinary entry, in both parsers. With an object value it used to replace the prototype of the property bag instead: the bag listed no keys while reads found the value's keys, and a tile whose `__proto__` value held `solid: true` became solid. With a primitive value it was dropped.

More malformed input throws `TilemapParseError` where it threw a `TypeError`:

- In `parseTiled`: a tile layer without `data`, an object layer whose `objects` is missing or not an array, a tileset whose `tiles` is an object or a number, and a `null` entry in a `properties`, `tiles` or `objects` array.
- In `parseLDtk`: a `null` level, layer instance, tile, entity, field instance or tileset definition, an object where the `layerInstances`, `entityInstances` or `fieldInstances` array belongs, a Tiles layer without `gridTiles`, an AutoLayer without `autoLayerTiles`, and a tile or an entity without `px`.

An LDtk entity without `fieldInstances` parses with no fields. A tile layer `data` held in a typed array, which a map built in code may pass, parses as it did.

Four kinds of input that parsed before now throw `TilemapParseError`:

- A Tiled tile layer whose `data` is not an array or a typed array of exactly `width * height` entries, or which has no numeric `width` and `height` of its own. It used to parse into a layer with too few or too many tiles. Tiled never writes one; a hand-written fixture can.
- An LDtk level whose Tiles and AutoLayer layers are on different grid sizes. Their tiles are indexed by the one tile size `TilemapData` has, so those layers cannot all be placed; before, a layer off the default grid was indexed with the wrong cell size. The message names the two layers. An IntGrid or Entities layer may use any grid.
- An LDtk level that needs `defaultGridSize`, in a project where it is missing or not a number above 0. A level needs it when none of its Tiles, AutoLayer and IntGrid layers carries a `__gridSize` above 0, or when only its IntGrid layers carry one and they disagree. It used to come back with a width and height of `NaN`.
- A number, a string or a boolean where one of the entries or arrays named above belongs. Where such a value did not already throw a `TypeError`, it was skipped or read as an entry with no fields; as an LDtk level it gave a map with a width and height of `NaN`.

<!-- symbols-ok: __pxTotalOffsetX, __pxTotalOffsetY, defaultGridSize, __proto__, fieldInstances, layerInstances, entityInstances, gridTiles, autoLayerTiles, __gridSize, TypeError, NaN -->
