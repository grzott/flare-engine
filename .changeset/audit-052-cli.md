---
'@flare-engine/cli': patch
---

Fixes to the three `flare` commands, and to `packAtlas` and `convertTiled` behind the first two.

`flare pack-atlas`:

- **Running it again without `--out` packed the atlas into itself.** The atlas is written next to the sprites by default, and the next run read `atlas.png` as one more sprite. With a 16 by 16 and an 8 by 8 sprite, the first run wrote a 26 by 16 atlas with two frames, the second a 44 by 26 atlas with a third frame called `atlas`, the third 44 by 54. A run now leaves out the atlas image an earlier run wrote to the same place. It knows that image by the `atlas.json` beside it, which names this tool and the image, so runs with the same `--name` and `--format` give the same atlas. Only the image at the run's own output path is left out: an atlas PNG that a run with another `--name` wrote, or one from before you changed to `--format webp`, is still packed as a sprite until you delete it.
- **A source sprite with the atlas's own file name was overwritten.** In the same default setup, a sprite called `atlas.png` was replaced by the atlas. The run now stops with an error that names the file and says to pass `--out` or `--name`. A file whose name differs only in case counts too where the file system treats the two names as one file. The same error stops a run that would write over an atlas PNG of its own whose `atlas.json` a `--format webp` run has rewritten since; it says to delete that file.
- **`--max-size` did not hold for a single sprite larger than it.** A folder holding one 300 by 40 sprite, packed with `--max-size 64`, wrote a 300 by 40 atlas. It now fails with the same "do not fit" error as sprites that need more than one atlas. A sprite of exactly the limit still packs.

`flare tiled-to-flare`:

- **The map's `orientation`, `infinite` and custom `properties` were dropped.** `parseTiled` rejects an infinite or a non-orthogonal map, but accepted both after conversion, and a map's own custom properties came back empty. The three are now copied to the output when the map has them, so `parseTiled` gives the same rejection or the same properties either way. `TiledMap` has them as optional members.
- **A tileset's `margin` and `spacing` were dropped.** `parseTiled` reads both from this release on, but a tileset with a margin of 1 and a spacing of 2 came back from it with neither after conversion. The two are now copied to the output when the tileset has them, for a tileset embedded from a file and for one written in the map. `TiledTileset` has them as optional members.
- **A group's visibility, opacity and offset were lost when its layers were flattened.** A tile layer inside a hidden group came out visible, at full opacity and without the group's offset. Each layer now carries what its groups set: it is hidden when a group around it is, opacities are multiplied, and offsets are added. Visibility and opacity apply to an object layer as well. An object layer has no offset in the output, so a group's offset does not move its objects. **If a group with an offset holds both tile layers and object layers, converting the map again moves its tiles by that offset and leaves its objects where they were.** In earlier output neither moved; now the tiles are off from the objects by the group's offset. Add the offset to those objects' positions yourself, or remove the group's offset in Tiled and move its contents instead.
- **An embedded tileset from another folder kept an image path that only worked from the tileset's folder.** For `maps/zone.tmj` using `../tilesets/terrain.tsj` with the image `terrain.png`, the output said `terrain.png`; it now says `../tilesets/terrain.png`. A tileset beside the map, an absolute path and a URL are left as they are. Paths in the output stay relative to the source map's folder, also when `--out` points elsewhere.
- **An external tileset saved as XML (`.tsx`) failed with the runtime's JSON parse error and no file name.** The error now names the tileset file and says to export it as a JSON tileset or to embed it in the map. A map or a JSON tileset that starts with a UTF-8 byte order mark is now read instead of failing the same way.
- **`--out` into a folder that does not exist failed** with a "no such file or directory" error. The folder is now created, as `pack-atlas` creates its own.

`flare new`:

- On macOS and Linux, when `npx` cannot be started, the command exited with code 1 and printed nothing. It now prints the reason and the `bunx` command that runs the same scaffolder. On Windows the shell that starts `npx` reports the missing command itself and the command exits with code 1, as before.
- On Windows it started `npx` through a shell with a separate argument list. Node 24 prints the DEP0190 deprecation warning for that form. It now hands the shell one command line, for which Node 24 prints no warning.

<!-- symbols-ok: DEP0190 -->
