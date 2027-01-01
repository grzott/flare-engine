# @flare-engine/tilemap

## 0.5.4

### Patch Changes

- 853a099: `parseLDtk` now reads a tileset's `padding` and `spacing`.

  Before, both were dropped, so every tile of a tileset with a border or gaps between its tiles was drawn from the wrong pixels of the image. Now they become `TilesetRef.margin` and `TilesetRef.spacing`, as `parseTiled` already does for a Tiled tileset, and `getTileSourceRect` and `TilemapRenderer` apply them. A tileset without padding and spacing parses as before.

  - @flare-engine/assets@0.5.4
  - @flare-engine/math@0.5.4
  - @flare-engine/physics@0.5.4
  - @flare-engine/render@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [a5d1c14]
  - @flare-engine/physics@0.5.3
  - @flare-engine/assets@0.5.3
  - @flare-engine/math@0.5.3
  - @flare-engine/render@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `parseLDtk` reads three things it used to drop, and `parseTiled` reads tileset padding.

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

- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/assets@0.5.2
  - @flare-engine/physics@0.5.2
  - @flare-engine/render@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/assets@0.5.1
- @flare-engine/math@0.5.1
- @flare-engine/physics@0.5.1
- @flare-engine/render@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [0f940e0]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [6d8a77b]
- Updated dependencies [7f65211]
- Updated dependencies [1d64629]
- Updated dependencies [cd21f4b]
  - @flare-engine/assets@0.5.0
  - @flare-engine/math@0.5.0
  - @flare-engine/physics@0.5.0
  - @flare-engine/render@0.5.0

## 0.4.19

### Patch Changes

- 64a7af9: `parseTiled` now throws `TilemapParseError` for two malformed inputs that used to escape as a raw
  `TypeError` (#509). No exported symbol or signature changes.

  - **`properties` that is not an array.** Tiled exports `properties` as an array of
    `{ name, type, value }` entries. Any other present value — the object form
    `"properties": { "solid": true }`, for one — on the map, a tile layer, an object layer, an object
    or a tileset tile is rejected, and the message names the owner: `map`, `layer "<name>"`,
    `layer "<name>" object <id>` or `tileset "<name>" tile <id>`. An absent or `null` `properties`
    still gives `{}`.
  - **A `tilesets` or `layers` entry that is not an object.** A `null` entry threw a `TypeError`; it
    now throws `TilemapParseError` naming the index, e.g. `tilesets[1] is null`.

  Three inputs that did not throw a `TypeError` before also change:

  - A `properties` of `false`, `0` or `""` was read as empty; it is now rejected like any other
    non-array.
  - A non-empty string `properties` was iterated character by character and produced a junk
    `undefined` key; it is now rejected.
  - A primitive `tilesets` entry (a string or number) was accepted and produced a tileset with
    `undefined` fields; it is now rejected. A primitive `layers` entry already threw
    `TilemapParseError` as an unsupported layer type and now reports its index instead.

  Entries inside a `properties` array, and the other fields of a tileset, layer, tile or object, are
  not validated by this change.

- Updated dependencies [7662231]
- Updated dependencies [ab40c8f]
- Updated dependencies [9e6b6ba]
- Updated dependencies [0503969]
- Updated dependencies [193822a]
- Updated dependencies [f7b0b67]
  - @flare-engine/math@0.4.19
  - @flare-engine/render@0.4.19
  - @flare-engine/physics@0.4.19
  - @flare-engine/assets@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/assets@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/physics@0.4.18
- @flare-engine/render@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [4ccd239]
- Updated dependencies [a78517b]
  - @flare-engine/assets@0.4.17
  - @flare-engine/render@0.4.17
  - @flare-engine/math@0.4.17
  - @flare-engine/physics@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/assets@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/physics@0.4.16
- @flare-engine/render@0.4.16

## 0.4.15

### Patch Changes

- Updated dependencies [12d1b36]
  - @flare-engine/render@0.4.15
  - @flare-engine/assets@0.4.15
  - @flare-engine/math@0.4.15
  - @flare-engine/physics@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/assets@0.4.14
- @flare-engine/math@0.4.14
- @flare-engine/physics@0.4.14
- @flare-engine/render@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [28b1b40]
- Updated dependencies [b12959f]
  - @flare-engine/assets@0.4.13
  - @flare-engine/render@0.4.13
  - @flare-engine/math@0.4.13
  - @flare-engine/physics@0.4.13

## 0.4.12

### Patch Changes

- 5139cef: Three new exports for reading and writing one map cell, also re-exported by `@flare-engine/engine`. `setSolidAt(grid, col, row, solid)` in `@flare-engine/physics` marks a `SolidGrid` cell solid or empty and returns `true`; when `col` or `row` is out of range or not an integer it writes nothing and returns `false`. `isSolidAt(grid, col, row)` reads a cell; coordinates that name no cell follow the grid's `outside` rule, so they are solid on an `outside: 'solid'` grid and empty on an `'open'` one. `setTileAt(layer, col, row, gid)` in `@flare-engine/tilemap` writes a raw GID into a `TileLayer` cell that `getTileAt` and the renderer read back, with the same `true` / `false` return. None of them allocates. The `topdown` template's door code and its tests now call these instead of computing the row-major index by hand.
- 71f6986: `TilemapRenderer` now resolves the tileset and its image once per run of consecutive tiles from the same tileset, instead of scanning `map.tilesets` and looking the image up by name for every visible tile. The images are read by name once per draw, so `setTilesetImage` still takes effect on the next draw. Internal only: no exported name or signature changes, and the queued draw commands are unchanged.
- Updated dependencies [750248a]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
- Updated dependencies [61b0297]
- Updated dependencies [a652a40]
- Updated dependencies [80b087b]
- Updated dependencies [efe54ad]
- Updated dependencies [a851faa]
- Updated dependencies [14ea816]
- Updated dependencies [240fa90]
- Updated dependencies [e49f0fc]
- Updated dependencies [115ad3a]
- Updated dependencies [47dd32f]
- Updated dependencies [8f3b7c0]
- Updated dependencies [43f814f]
- Updated dependencies [2e9cc63]
- Updated dependencies [5139cef]
  - @flare-engine/assets@0.4.12
  - @flare-engine/math@0.4.12
  - @flare-engine/render@0.4.12
  - @flare-engine/physics@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/assets@0.4.11
- @flare-engine/math@0.4.11
- @flare-engine/physics@0.4.11
- @flare-engine/render@0.4.11

## 0.4.10

### Patch Changes

- 1d79926: A frame renderer now draws a flipped sprite with its `rotation`: it rotates about the anchor point,
  as the atlas path does, and then mirrors about the sprite centre — still one `drawImageRect` per
  flipped sprite. Before, a `flipX`/`flipY` command drew mirrored but unrotated, whatever its
  `rotation`. A flip with zero rotation draws exactly as before; stretch without flip is unchanged.
  Tiled's diagonal-only and all-three-bits tiles, which `TilemapRenderer` queues as a flip plus a
  quarter turn, now draw with the turn.
- e369682: `parseTiled` reads Tiled per-tile animations (`tiles[].animation`) onto `TilesetRef.animations`, an
  optional `Map<localId, TileAnimation>` set only when a tileset has an animated tile. A
  `TileAnimation` holds `frames: Uint32Array` (local ids), cumulative `ends: Float64Array` in seconds
  and the cycle `duration`; Tiled's millisecond durations are summed and converted once. A frame
  `tileid` that is not an integer in `[0, tilecount)` or a negative or non-finite `duration` throws
  `TilemapParseError` naming the tileset and tile; an empty animation or one whose durations sum to 0
  is not registered. `TilemapDrawOptions` gains `time?: number` (seconds): with a finite `time`,
  `drawInto` / `draw` source each animated tile from the frame at `time mod duration` (a boundary
  belongs to the next frame, negative time wraps forward) while flip bits still come from the authored
  gid, with no allocation in the tile loop. Without `time` the authored tile draws as before; colliders
  and `getTileAt` are unchanged. `TileAnimation` is exported. LDtk is untouched.
- Updated dependencies [10ca079]
- Updated dependencies [30fba17]
- Updated dependencies [1d79926]
- Updated dependencies [d2339b2]
  - @flare-engine/physics@0.4.10
  - @flare-engine/render@0.4.10
  - @flare-engine/assets@0.4.10
  - @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/assets@0.4.9
- @flare-engine/math@0.4.9
- @flare-engine/physics@0.4.9
- @flare-engine/render@0.4.9

## 0.4.8

### Patch Changes

- 980e807: `TilemapRenderer` now draws Tiled's flip bits instead of stripping them: a horizontally or
  vertically flipped GID queues the tile with the sprite batch's `flipX` / `flipY`, and the diagonal
  bit becomes a quarter turn about the tile centre combined with the flip Tiled defines (D+H is 90°
  clockwise, D+V is 90° counter-clockwise). Before, every tile drew unflipped. Tileset resolution and
  collider extraction already handled flipped GIDs and are unchanged. The two combinations that need
  both a flip and a turn (the diagonal bit alone, and all three bits) queue the correct command, but
  `@flare-engine/render`'s flip draw path does not yet apply `rotation`, so they still draw without
  the turn until that lands.
- 40a43d3: `TilemapRenderer` now draws `TileLayer.opacity`: every queued tile carries the layer's opacity as its
  `alpha`, so a layer authored at 40 % in Tiled or LDtk renders at 40 % instead of fully opaque. Both
  parsers already populated the field; the renderer never read it. `drawInto(camera, batch)` and
  `draw(camera, flush)` take an optional third argument `{ effect?, alphaScale? }`
  (`TilemapDrawOptions`): `effect` is set on every tile command, so one shared `tint()` instance can
  cover the ground in the same batch run as the actors, and `alphaScale` multiplies each layer's
  opacity (default 1). The two-argument calls are unchanged. No per-tile allocation: the fields pass
  positionally into `SpriteBatch.drawRaw`.
  - @flare-engine/assets@0.4.8
  - @flare-engine/math@0.4.8
  - @flare-engine/physics@0.4.8
  - @flare-engine/render@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/assets@0.4.7
- @flare-engine/math@0.4.7
- @flare-engine/physics@0.4.7
- @flare-engine/render@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/assets@0.4.6
- @flare-engine/math@0.4.6
- @flare-engine/physics@0.4.6
- @flare-engine/render@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/assets@0.4.5
  - @flare-engine/math@0.4.5
  - @flare-engine/physics@0.4.5
  - @flare-engine/render@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/assets@0.4.4
- @flare-engine/math@0.4.4
- @flare-engine/physics@0.4.4
- @flare-engine/render@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/assets@0.4.3
- @flare-engine/math@0.4.3
- @flare-engine/physics@0.4.3
- @flare-engine/render@0.4.3

## 0.4.2

### Patch Changes

- Updated dependencies [785a3b2]
  - @flare-engine/render@0.4.2
  - @flare-engine/assets@0.4.2
  - @flare-engine/math@0.4.2
  - @flare-engine/physics@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/assets@0.4.1
- @flare-engine/math@0.4.1
- @flare-engine/physics@0.4.1
- @flare-engine/render@0.4.1

## 0.4.0

### Patch Changes

- 63d7dad: HYG13/HYG16-PRE: bound the raycast broadphase walk; select AutoLayer tiles by `__type`. Per ADR-0004.

  `CollisionWorld.raycast` now rejects a non-finite `maxDist` (returns `null`) instead of reaching
  `SpatialIndex`'s cell-range loop with an infinite bound. `SpatialIndex.query`/`insert`/`update` also
  clamp the derived cell range to the packed key's supported extent (±2,097,152 world units), so an
  entity positioned at an infinite coordinate (`setPosition(e, Infinity, y)`) no longer hangs the JS
  thread or grows a broadphase bucket without bound. An unbounded ray must now pass a large finite
  `maxDist` (e.g. the map's diagonal) — "cast until it leaves the world" is not a supported contract
  for a uniform-grid broadphase.

  `parseLDtk` selected an AutoLayer's tiles with `layer.gridTiles ?? layer.autoLayerTiles`, which never
  falls through to `autoLayerTiles` because a real AutoLayer's `gridTiles` is `[]`, not `null`/`undefined`
  — every LDtk AutoLayer (the standard way to author auto-tiled terrain) parsed as an empty, all-zero
  layer with no error. Selection is now keyed on `layer.__type === 'AutoLayer'`, matching the field LDtk
  itself keys on; `gridTiles`/`autoLayerTiles` on the parser's internal `LDtkLayerInstance` type are no
  longer optional, documenting that real LDtk output always carries both arrays. This is accurate
  self-documentation, not a typecheck guardrail: `parseLDtk(json: unknown)` narrows via a bare
  `as LDtkJSON` assertion, so a fixture omitting either field still compiles.

- 88b6907: Exactly-touching shapes never collide; `TileLayer.tiles` is `readonly`. Per ADR-0004.

  `shapeOverlap` tested box-vs-circle with `<=` while box-vs-box and circle-vs-circle used `<`, so a
  circle resting exactly on a box face or corner collided (raising `onEnter`) where two touching boxes
  did not. All three pairs are now strict. `overlapInto` already was, except for a zero-radius circle
  exactly on a box edge, which returned a depth-0 overlap and now returns `null` — so `shapeOverlap`
  and `overlapInto(...) !== null` agree on every input. A zero-radius circle strictly inside a box
  still collides, as a zero-size box does.

  `TileLayer.tiles` gains the `readonly` modifier `SolidGrid.solid` already carries. Assigning a new
  array to `layer.tiles` stops compiling; writing cells (`layer.tiles[i] = gid`) is unchanged.

- 14b532e: PF-1b: settle four small published-surface findings in `tilemap` before the freeze. Per ADR-0004.

  - `TileLayer.tiles` is now `Uint32Array`, not `number[]` (owner-decided). `Uint32Array`, not `Float32Array` — a 24-bit mantissa cannot hold Tiled's flip-bit GIDs (`0x80000000` and up). This is a **type** decision for bulk numeric data, matching the repo's own convention — not a measured perf change: there is no tilemap benchmark, and the SMI-to-double transition this avoids is V8-only, while Hermes (the primary RN target) already stores every `number[]` element boxed. `parseTiled` and `parseLDtk` both build it with `Uint32Array.from`/`new Uint32Array(n)`; `getTileAt`'s `?? 0` stays (unreachable at runtime — the caller's bounds check guarantees an in-range index — but still required by `noUncheckedIndexedAccess`, which types every typed-array read as `number | undefined`).
  - `TileData` — an exported interface nothing in the repo constructed or read — is deleted, along with its barrel export.
  - `getTileSourceRectInto(tileset, gid, out)` is added as the zero-alloc form of `getTileSourceRect`, which now delegates to it. `TilemapRenderer`'s per-tile draw loop switches from its own inlined copy of the same math to the shared `…Into` form via a reusable buffer.
  - `parseTiled` now validates its input the same way `parseLDtk` already does (`typeof json === 'object'`, array/number checks) and throws `TilemapParseError` instead of a raw `TypeError` on garbage input.

  <!-- symbols-ok: noUncheckedIndexedAccess -->
  <!-- reason: a TypeScript compiler flag from tsconfig.base.json, not an exported symbol. It is
       named here because it is the reason getTileAt keeps its `?? 0` after the Uint32Array switch:
       under that flag a typed-array index read is still `number | undefined`. -->

- Updated dependencies [63d7dad]
- Updated dependencies [88b6907]
- Updated dependencies [599cd30]
- Updated dependencies [b5d0a97]
- Updated dependencies [da81c97]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [2afc6d9]
- Updated dependencies [84c6268]
  - @flare-engine/physics@0.4.0
  - @flare-engine/render@0.4.0
  - @flare-engine/math@0.4.0
  - @flare-engine/assets@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [1645606]
- Updated dependencies [b617e49]
- Updated dependencies [1645606]
  - @flare-engine/physics@0.3.1
  - @flare-engine/render@0.3.1
  - @flare-engine/assets@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- bee807c: tilemap: Tiled GID flip bits + correct LDtk pipeline.

  **Tiled flip bits.** Add `GID_FLIP_MASK` (`0x1fffffff`), `stripGidFlags(gid)`, `decodeGidFlags(gid): TileFlipFlags`. Every GID consumer now masks the high flip bits before resolving: `getTilesetForGid` and `getTileSourceRect`, plus the collider and renderer local-id lookups. Flipped tiles previously resolved to the _last_ tileset and lost their solid flags; they now resolve the correct tileset and keep colliders. `TileCollider.gid` stores the masked (real) global id. Render-time flip _transforms_ remain a documented limitation (post-launch).

  **LDtk pipeline.** `parseLDtk` resolves each tile through its layer's tileset (`__tilesetDefUid` → `firstGid`) instead of assuming the first tileset; `firstGid`s are assigned deterministically by sorting tileset uids ascending. IntGrid layers now populate `solidTiles` (value `> 0` is solid by default) so `extractColliders` returns correct, non-empty colliders for LDtk maps. New `parseLDtk(json, options?)` with `ParseLDtkOptions.intGridSolid` predicate.

  **Parser honesty.** New `TilemapParseError`. `parseTiled` throws actionable errors on infinite, base64/compressed/chunked, external-tileset, and non-orthogonal maps instead of silently producing wrong data; `parseLDtk` throws on non-project input and `externalLevels` projects.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

- 358a348: Add `parseLDtkEntities(map)` + `LDtkEntity` — flatten LDtk object layers into spawn-ready `{ id, x, y, width, height, fields }` for the LDtk-entity → ECS spawn convention; `id` is the entity identifier. Authoring-pipeline docs added to api-specs.md; cli flag-drift corrected (`--embed-tilesets` → `--no-embed-tilesets` in README and api-specs).

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [d032b4b]
- Updated dependencies [b113ca3]
- Updated dependencies [e271eb2]
- Updated dependencies [d69c329]
- Updated dependencies [3ab5f93]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [a920170]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
- Updated dependencies [938ef11]
  - @flare-engine/math@0.3.0
  - @flare-engine/physics@0.3.0
  - @flare-engine/assets@0.3.0
  - @flare-engine/render@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/assets@0.2.1
  - @flare-engine/render@0.2.1
  - @flare-engine/math@0.2.1
  - @flare-engine/physics@0.2.1

## 0.2.0

### Minor Changes

- Add `drawInto` (Berek parity).

## 0.1.0

### Minor Changes

- Initial release.
