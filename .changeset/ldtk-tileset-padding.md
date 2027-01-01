---
'@flare-engine/tilemap': patch
---

`parseLDtk` now reads a tileset's `padding` and `spacing`.

Before, both were dropped, so every tile of a tileset with a border or gaps between its tiles was drawn from the wrong pixels of the image. Now they become `TilesetRef.margin` and `TilesetRef.spacing`, as `parseTiled` already does for a Tiled tileset, and `getTileSourceRect` and `TilemapRenderer` apply them. A tileset without padding and spacing parses as before.
