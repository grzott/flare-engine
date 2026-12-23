# @flare-engine/cli

Node-only dev tool. Three commands: `flare pack-atlas` (sprite folder → TexturePacker-compatible JSON + atlas PNG), `flare tiled-to-flare` (Tiled `.tmj` → normalized runtime JSON for `@flare-engine/tilemap`), and `flare new` (runs `@flare-engine/create` at this CLI's own version). Programmatic equivalents (`packAtlas`, `convertTiled`) are exported so CI and integration tests can call them without shelling out.

## Install

```sh
bun add -d @flare-engine/cli
```

Requires Node 20+; uses `sharp` for image work and `commander` for arg parsing.

## Usage

```sh
flare pack-atlas ./sprites --out ./assets --padding 2 --max-size 2048 --format png
flare tiled-to-flare ./maps/zone1.tmj --out ./assets/zone1.json          # embeds tilesets (default)
flare tiled-to-flare ./maps/zone1.tmj --out ./assets/zone1.json --no-embed-tilesets  # keep external refs (not consumable by parseTiled)
flare new my-game --template shmup --package-manager bun
```

Or programmatically:

```ts
import { packAtlas, convertTiled } from '@flare-engine/cli';

await packAtlas({ input: './sprites', out: './assets', padding: 2 });
```

## Command notes

`pack-atlas`:

- Without `--out`, the atlas is written next to the sprites. The next run with the same `--name` and `--format` leaves that atlas out of the sprites; it recognizes it by the `atlas.json` beside it. If a source sprite has the atlas image's own file name (`atlas.png` by default), the command stops instead of overwriting it: pass `--out` or `--name`.
- An atlas PNG left by a run with another `--name`, or from before a change to `--format webp`, is packed as a sprite like any other PNG. Delete it first.
- `--max-size` limits each side of the atlas. The command fails when the sprites need more than one atlas of that size, or when one sprite is larger than it.

`tiled-to-flare`:

- The map's `orientation`, `infinite` and custom `properties` are copied to the output, so `parseTiled` rejects an infinite or non-orthogonal map after conversion as it does before.
- A tileset's `margin` and `spacing` are copied to the output, so `parseTiled` gets them as it does from the original map.
- A group layer's `visible`, `opacity` and offset are applied to the layers inside it. Object layers have no offset in the output, so a group's offset moves the tiles in the group and not the objects: add it to their positions yourself.
- An embedded tileset's `image` path is rewritten to be relative to the source map's folder. Paths in the output are not adjusted for `--out`.
- An external tileset must be JSON (`.tsj`). A `.tsx` (XML) tileset stops the command with a message that names the file.
- The folder of `--out` is created when it does not exist.

`flare new` needs `npx` on your `PATH`. On macOS and Linux, if `npx` cannot be started, the command prints the `bunx` command to run instead. On Windows the shell reports the missing command itself.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-enginecli-node-only).

## License

Apache-2.0
