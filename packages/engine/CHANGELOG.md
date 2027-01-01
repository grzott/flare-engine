# @flare-engine/engine

## 0.5.4

### Patch Changes

- Updated dependencies [853a099]
- Updated dependencies [b5102f2]
- Updated dependencies [706163d]
- Updated dependencies [589be6b]
  - @flare-engine/tilemap@0.5.4
  - @flare-engine/react@0.5.4
  - @flare-engine/scene@0.5.4
  - @flare-engine/animation@0.5.4
  - @flare-engine/assets@0.5.4
  - @flare-engine/audio@0.5.4
  - @flare-engine/core@0.5.4
  - @flare-engine/debug@0.5.4
  - @flare-engine/dynamics@0.5.4
  - @flare-engine/ecs@0.5.4
  - @flare-engine/events@0.5.4
  - @flare-engine/input@0.5.4
  - @flare-engine/math@0.5.4
  - @flare-engine/particles@0.5.4
  - @flare-engine/physics@0.5.4
  - @flare-engine/postfx@0.5.4
  - @flare-engine/render@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [d432509]
- Updated dependencies [2acdb11]
- Updated dependencies [a5d1c14]
- Updated dependencies [0e192e0]
- Updated dependencies [376afbb]
- Updated dependencies [a78a756]
  - @flare-engine/react@0.5.3
  - @flare-engine/events@0.5.3
  - @flare-engine/physics@0.5.3
  - @flare-engine/scene@0.5.3
  - @flare-engine/audio@0.5.3
  - @flare-engine/particles@0.5.3
  - @flare-engine/animation@0.5.3
  - @flare-engine/assets@0.5.3
  - @flare-engine/core@0.5.3
  - @flare-engine/debug@0.5.3
  - @flare-engine/dynamics@0.5.3
  - @flare-engine/ecs@0.5.3
  - @flare-engine/input@0.5.3
  - @flare-engine/math@0.5.3
  - @flare-engine/postfx@0.5.3
  - @flare-engine/render@0.5.3
  - @flare-engine/tilemap@0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: `createTier2Wiring` now reports a provider call that rejects. It called `track`, `submitScore` and `unlock` without keeping the promise they may return, so a provider that rejected, such as a leaderboard whose `submitScore` fails while the network is down, left an unhandled promise rejection that no caller could catch. The wiring still does not wait for the call, but a rejection is now passed to `console.error` with the name of the call, for example `[createTier2Wiring] leaderboards.submitScore() rejected`, followed by the error. A provider that returns nothing or a promise that resolves is called as before.

  <!-- symbols-ok: submitScore -->

- Updated dependencies [11723ea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [97f1384]
- Updated dependencies [7bcc3ba]
- Updated dependencies [72b7b63]
- Updated dependencies [7bcc3ba]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [260daea]
- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [7bcc3ba]
- Updated dependencies [1bd9f3f]
- Updated dependencies [1184634]
- Updated dependencies [6be82ea]
- Updated dependencies [5b58d0d]
  - @flare-engine/audio@0.5.2
  - @flare-engine/animation@0.5.2
  - @flare-engine/assets@0.5.2
  - @flare-engine/core@0.5.2
  - @flare-engine/debug@0.5.2
  - @flare-engine/dynamics@0.5.2
  - @flare-engine/ecs@0.5.2
  - @flare-engine/input@0.5.2
  - @flare-engine/physics@0.5.2
  - @flare-engine/postfx@0.5.2
  - @flare-engine/react@0.5.2
  - @flare-engine/render@0.5.2
  - @flare-engine/scene@0.5.2
  - @flare-engine/tilemap@0.5.2
  - @flare-engine/math@0.5.2
  - @flare-engine/particles@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- Updated dependencies [7f40518]
  - @flare-engine/react@0.5.1
  - @flare-engine/animation@0.5.1
  - @flare-engine/assets@0.5.1
  - @flare-engine/audio@0.5.1
  - @flare-engine/core@0.5.1
  - @flare-engine/debug@0.5.1
  - @flare-engine/dynamics@0.5.1
  - @flare-engine/ecs@0.5.1
  - @flare-engine/events@0.5.1
  - @flare-engine/input@0.5.1
  - @flare-engine/math@0.5.1
  - @flare-engine/particles@0.5.1
  - @flare-engine/physics@0.5.1
  - @flare-engine/postfx@0.5.1
  - @flare-engine/render@0.5.1
  - @flare-engine/scene@0.5.1
  - @flare-engine/tilemap@0.5.1

## 0.5.0

### Minor Changes

- c140b37: **Breaking:** the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0` (#375,
  ADR-0012 row 11). Both packages also peer `react-native-worklets >=0.7.0`, and Reanimated's
  compatibility table pairs Reanimated 4.0.x with worklets 0.4.x only, so the old range admitted a
  pairing that upstream does not support. A project with Reanimated 4.0.x installed now gets a
  peer-range warning on install, or an install error under strict peer resolution. No source code
  changes.

  **Migration:** install `react-native-reanimated` 4.1 or newer. Expo SDK 58 pins 4.7.1.

### Patch Changes

- Updated dependencies [0f940e0]
- Updated dependencies [50e3e36]
- Updated dependencies [b1cde9a]
- Updated dependencies [529f0e1]
- Updated dependencies [c30751a]
- Updated dependencies [52cbaf5]
- Updated dependencies [35ef71d]
- Updated dependencies [119138a]
- Updated dependencies [03ea65d]
- Updated dependencies [333fdb0]
- Updated dependencies [db11a06]
- Updated dependencies [2524d90]
- Updated dependencies [a676668]
- Updated dependencies [6dd0c9d]
- Updated dependencies [8c4ae4f]
- Updated dependencies [43f951f]
- Updated dependencies [737bb89]
- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [4bc54a5]
- Updated dependencies [e4c2c22]
- Updated dependencies [92789c3]
- Updated dependencies [bb37cad]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [169304d]
- Updated dependencies [0f940e0]
- Updated dependencies [6d8a77b]
- Updated dependencies [7f65211]
- Updated dependencies [bde62b5]
- Updated dependencies [c140b37]
- Updated dependencies [346de30]
- Updated dependencies [1d64629]
- Updated dependencies [cd21f4b]
- Updated dependencies [bc4e664]
- Updated dependencies [7dcc51b]
  - @flare-engine/assets@0.5.0
  - @flare-engine/audio@0.5.0
  - @flare-engine/core@0.5.0
  - @flare-engine/debug@0.5.0
  - @flare-engine/ecs@0.5.0
  - @flare-engine/events@0.5.0
  - @flare-engine/input@0.5.0
  - @flare-engine/math@0.5.0
  - @flare-engine/particles@0.5.0
  - @flare-engine/physics@0.5.0
  - @flare-engine/postfx@0.5.0
  - @flare-engine/react@0.5.0
  - @flare-engine/render@0.5.0
  - @flare-engine/scene@0.5.0
  - @flare-engine/animation@0.5.0
  - @flare-engine/dynamics@0.5.0
  - @flare-engine/tilemap@0.5.0

## 0.4.19

### Patch Changes

- 7662231: Announces the 0.5.0 changes that had not been announced yet ([ADR-0012](https://github.com/grzott/flare-engine/blob/main/docs/design/adr-0012-0-5-0-breaking-set.md), rows 5-11). Nothing changes behaviour in this release. The one addition is `createStatsTracker()`.

  - **math:** `springIn`, `springOut` and `springInOut` are `@deprecated` and are removed in 0.5.0. Use `easeInBack`, `easeOutBack` and `easeInOutBack`, which return the same values. (`springInOut` and `easeInOutBack` round differently only where the result is subnormal.)
  - **debug:** new `createStatsTracker()`, which returns a `StatsTrackerHandle`. It has the same members as the `StatsTracker` class (`stats`, `updateFromClock`, `setEntityCount`, `setDrawCalls`, `reset`) and allocates nothing after creation. The `StatsTracker` class is `@deprecated` and is removed in 0.5.0. To migrate, replace `new StatsTracker()` with `createStatsTracker()`, and change any `StatsTracker` type annotation to `StatsTrackerHandle`.
  - **ui:** in 0.5.0, `FocusManagerOptions.refocusOnUnregister` defaults to `false`: when the focused node unregisters, focus clears to `null`. Pass `refocusOnUnregister: true` to keep re-homing to the first node in tab order.
  - **shapes:** the `glow: 'friendly'` and `glow: 'hazard'` strings are deprecated and are removed in 0.5.0. Pass a `GlowSpec` instead.
    - `'friendly'` becomes `{ color: friendlyGlowArgb(), width: 3 }`, which paints the same pixels.
    - `'hazard'` becomes `{ color: hazardGlowArgb(), width: 1 }`. It keeps the colour and the 1 px of stroke, but it is one ring instead of two, and its inner edge sits 2.5 px outside the shape's radius instead of 0.75 px.
    - `applyHazardGlow` stays exported, for drawing the two-ring look yourself.
    - The strings are deprecated in the `glow` JSDoc and the README, not with a `@deprecated` tag: TypeScript cannot attach one to a single member of a string union.
  - **particles:** in 0.5.0, the `color` option of `drawParticles` defaults to `true`. Pass `color: false` to keep drawing without colour.
  - **audio:** in 0.5.0, `AudioContextLike.createBufferSource` returns `AudioBufferSourceNodeLike | PromiseLike<AudioBufferSourceNodeLike>`, so the asynchronous `react-native-audio-api` web context type-checks. A context that returns a node at once still satisfies the new type. Code that calls `createBufferSource()` itself has to await the result, or narrow it.
  - **react, engine:** in 0.5.0, the `react-native-reanimated` peer floor rises from `>=4.0.0` to `>=4.1.0`. Reanimated 4.0.x supports only worklets 0.4.x, but both packages already require worklets `>=0.7.0`, and 4.1.x is the first Reanimated line that supports it. Expo SDK 58 pins Reanimated 4.7.1.

  `SceneManager.pop()` keeps destroying the popped scene by default; ADR-0012 declines that flip (#179).

- Updated dependencies [7662231]
- Updated dependencies [ab40c8f]
- Updated dependencies [193822a]
- Updated dependencies [9e6b6ba]
- Updated dependencies [0503969]
- Updated dependencies [193822a]
- Updated dependencies [834b4d2]
- Updated dependencies [f7b0b67]
- Updated dependencies [8e3dd85]
- Updated dependencies [64a7af9]
  - @flare-engine/math@0.4.19
  - @flare-engine/debug@0.4.19
  - @flare-engine/particles@0.4.19
  - @flare-engine/audio@0.4.19
  - @flare-engine/react@0.4.19
  - @flare-engine/render@0.4.19
  - @flare-engine/ecs@0.4.19
  - @flare-engine/physics@0.4.19
  - @flare-engine/scene@0.4.19
  - @flare-engine/tilemap@0.4.19
  - @flare-engine/animation@0.4.19
  - @flare-engine/assets@0.4.19
  - @flare-engine/core@0.4.19
  - @flare-engine/dynamics@0.4.19
  - @flare-engine/events@0.4.19
  - @flare-engine/input@0.4.19
  - @flare-engine/postfx@0.4.19

## 0.4.18

### Patch Changes

- ed5c68c: The README and the package description no longer call `./headless` safe for web-only and Node projects (#505). Docs only: no behaviour change.

  **Why the old wording was wrong.** At runtime `./headless` imports no React Native, but installing `@flare-engine/engine` still installs React Native, Skia, Reanimated and Worklets. They are the package's required peers, and its `@flare-engine/react` dependency requires them too.

  **What the README adds**, in a new section, "Web and Node without React Native":

  - install only the leaf packages (`core`, `ecs`, `render`, …), which declare no required React Native peer;
  - build the few subsystems `createGame` would construct;
  - in Node, set `loop.tick` and `loop.cancelTick` before `start()`, since Node has no `requestAnimationFrame`.

- Updated dependencies [1f14230]
  - @flare-engine/react@0.4.18
  - @flare-engine/animation@0.4.18
  - @flare-engine/assets@0.4.18
  - @flare-engine/audio@0.4.18
  - @flare-engine/core@0.4.18
  - @flare-engine/debug@0.4.18
  - @flare-engine/dynamics@0.4.18
  - @flare-engine/ecs@0.4.18
  - @flare-engine/events@0.4.18
  - @flare-engine/input@0.4.18
  - @flare-engine/math@0.4.18
  - @flare-engine/particles@0.4.18
  - @flare-engine/physics@0.4.18
  - @flare-engine/postfx@0.4.18
  - @flare-engine/render@0.4.18
  - @flare-engine/scene@0.4.18
  - @flare-engine/tilemap@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [4ccd239]
- Updated dependencies [2c309af]
- Updated dependencies [a78517b]
  - @flare-engine/assets@0.4.17
  - @flare-engine/react@0.4.17
  - @flare-engine/render@0.4.17
  - @flare-engine/animation@0.4.17
  - @flare-engine/audio@0.4.17
  - @flare-engine/core@0.4.17
  - @flare-engine/debug@0.4.17
  - @flare-engine/dynamics@0.4.17
  - @flare-engine/ecs@0.4.17
  - @flare-engine/events@0.4.17
  - @flare-engine/input@0.4.17
  - @flare-engine/math@0.4.17
  - @flare-engine/particles@0.4.17
  - @flare-engine/physics@0.4.17
  - @flare-engine/postfx@0.4.17
  - @flare-engine/scene@0.4.17
  - @flare-engine/tilemap@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/animation@0.4.16
- @flare-engine/assets@0.4.16
- @flare-engine/audio@0.4.16
- @flare-engine/core@0.4.16
- @flare-engine/debug@0.4.16
- @flare-engine/dynamics@0.4.16
- @flare-engine/ecs@0.4.16
- @flare-engine/events@0.4.16
- @flare-engine/input@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/particles@0.4.16
- @flare-engine/physics@0.4.16
- @flare-engine/postfx@0.4.16
- @flare-engine/react@0.4.16
- @flare-engine/render@0.4.16
- @flare-engine/scene@0.4.16
- @flare-engine/tilemap@0.4.16

## 0.4.15

### Patch Changes

- Updated dependencies [12d1b36]
  - @flare-engine/render@0.4.15
  - @flare-engine/animation@0.4.15
  - @flare-engine/assets@0.4.15
  - @flare-engine/audio@0.4.15
  - @flare-engine/core@0.4.15
  - @flare-engine/debug@0.4.15
  - @flare-engine/dynamics@0.4.15
  - @flare-engine/ecs@0.4.15
  - @flare-engine/events@0.4.15
  - @flare-engine/input@0.4.15
  - @flare-engine/math@0.4.15
  - @flare-engine/particles@0.4.15
  - @flare-engine/physics@0.4.15
  - @flare-engine/postfx@0.4.15
  - @flare-engine/react@0.4.15
  - @flare-engine/scene@0.4.15
  - @flare-engine/tilemap@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [ea64817]
- Updated dependencies [dc99446]
  - @flare-engine/ecs@0.4.14
  - @flare-engine/animation@0.4.14
  - @flare-engine/assets@0.4.14
  - @flare-engine/audio@0.4.14
  - @flare-engine/core@0.4.14
  - @flare-engine/debug@0.4.14
  - @flare-engine/dynamics@0.4.14
  - @flare-engine/events@0.4.14
  - @flare-engine/input@0.4.14
  - @flare-engine/math@0.4.14
  - @flare-engine/particles@0.4.14
  - @flare-engine/physics@0.4.14
  - @flare-engine/postfx@0.4.14
  - @flare-engine/react@0.4.14
  - @flare-engine/render@0.4.14
  - @flare-engine/scene@0.4.14
  - @flare-engine/tilemap@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [5fd35c2]
- Updated dependencies [968f114]
- Updated dependencies [28b1b40]
- Updated dependencies [b12959f]
  - @flare-engine/postfx@0.4.13
  - @flare-engine/assets@0.4.13
  - @flare-engine/render@0.4.13
  - @flare-engine/particles@0.4.13
  - @flare-engine/animation@0.4.13
  - @flare-engine/audio@0.4.13
  - @flare-engine/core@0.4.13
  - @flare-engine/debug@0.4.13
  - @flare-engine/dynamics@0.4.13
  - @flare-engine/ecs@0.4.13
  - @flare-engine/events@0.4.13
  - @flare-engine/input@0.4.13
  - @flare-engine/math@0.4.13
  - @flare-engine/physics@0.4.13
  - @flare-engine/react@0.4.13
  - @flare-engine/scene@0.4.13
  - @flare-engine/tilemap@0.4.13

## 0.4.12

### Patch Changes

- 5139cef: Three new exports for reading and writing one map cell, also re-exported by `@flare-engine/engine`. `setSolidAt(grid, col, row, solid)` in `@flare-engine/physics` marks a `SolidGrid` cell solid or empty and returns `true`; when `col` or `row` is out of range or not an integer it writes nothing and returns `false`. `isSolidAt(grid, col, row)` reads a cell; coordinates that name no cell follow the grid's `outside` rule, so they are solid on an `outside: 'solid'` grid and empty on an `'open'` one. `setTileAt(layer, col, row, gid)` in `@flare-engine/tilemap` writes a raw GID into a `TileLayer` cell that `getTileAt` and the renderer read back, with the same `true` / `false` return. None of them allocates. The `topdown` template's door code and its tests now call these instead of computing the row-major index by hand.
- Updated dependencies [e514b36]
- Updated dependencies [750248a]
- Updated dependencies [7ae22a5]
- Updated dependencies [e30c4fa]
- Updated dependencies [78d7f8e]
- Updated dependencies [d61c2a8]
- Updated dependencies [c4fdd87]
- Updated dependencies [9a25896]
- Updated dependencies [ad28054]
- Updated dependencies [612f23c]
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
- Updated dependencies [d9a3bb5]
- Updated dependencies [98e0d23]
- Updated dependencies [2a3fe72]
- Updated dependencies [18a00d3]
- Updated dependencies [14ea816]
- Updated dependencies [240fa90]
- Updated dependencies [e49f0fc]
- Updated dependencies [115ad3a]
- Updated dependencies [47dd32f]
- Updated dependencies [8f3b7c0]
- Updated dependencies [43f814f]
- Updated dependencies [2e9cc63]
- Updated dependencies [8cd3c55]
- Updated dependencies [5139cef]
- Updated dependencies [71f6986]
  - @flare-engine/animation@0.4.12
  - @flare-engine/assets@0.4.12
  - @flare-engine/audio@0.4.12
  - @flare-engine/core@0.4.12
  - @flare-engine/ecs@0.4.12
  - @flare-engine/events@0.4.12
  - @flare-engine/input@0.4.12
  - @flare-engine/math@0.4.12
  - @flare-engine/render@0.4.12
  - @flare-engine/react@0.4.12
  - @flare-engine/physics@0.4.12
  - @flare-engine/postfx@0.4.12
  - @flare-engine/scene@0.4.12
  - @flare-engine/tilemap@0.4.12
  - @flare-engine/debug@0.4.12
  - @flare-engine/dynamics@0.4.12
  - @flare-engine/particles@0.4.12

## 0.4.11

### Patch Changes

- 1c8e561: The main entry now re-exports `@flare-engine/engine/headless` instead of repeating its export list,
  so the two entries cannot drift. The exported names are unchanged.
- Updated dependencies [8138538]
- Updated dependencies [2689999]
- Updated dependencies [90e0e7c]
- Updated dependencies [49210ba]
- Updated dependencies [5d358de]
- Updated dependencies [4328873]
  - @flare-engine/animation@0.4.11
  - @flare-engine/audio@0.4.11
  - @flare-engine/debug@0.4.11
  - @flare-engine/scene@0.4.11
  - @flare-engine/assets@0.4.11
  - @flare-engine/core@0.4.11
  - @flare-engine/dynamics@0.4.11
  - @flare-engine/ecs@0.4.11
  - @flare-engine/events@0.4.11
  - @flare-engine/input@0.4.11
  - @flare-engine/math@0.4.11
  - @flare-engine/particles@0.4.11
  - @flare-engine/physics@0.4.11
  - @flare-engine/postfx@0.4.11
  - @flare-engine/react@0.4.11
  - @flare-engine/render@0.4.11
  - @flare-engine/tilemap@0.4.11

## 0.4.10

### Patch Changes

- 0b7ea24: Exports `SkOffscreenSurfaceLike`, the surface `SkiaModuleLike.Surface.Make` and `MakeOffscreen`
  return, from `@flare-engine/react` and the `@flare-engine/engine` umbrella, so a host typing a fake
  Skia module can name it. It was declared as `SkSurfaceLike` but never exported; the new name avoids
  clashing with `@flare-engine/assets`' different `SkSurfaceLike`. Nothing else changes.
- Updated dependencies [756f4c1]
- Updated dependencies [dec518b]
- Updated dependencies [27952f7]
- Updated dependencies [be02a9c]
- Updated dependencies [266593b]
- Updated dependencies [bd5e641]
- Updated dependencies [2d2663a]
- Updated dependencies [89cc4cc]
- Updated dependencies [be02a9c]
- Updated dependencies [dffe095]
- Updated dependencies [10ca079]
- Updated dependencies [0b7ea24]
- Updated dependencies [30fba17]
- Updated dependencies [1d79926]
- Updated dependencies [d2339b2]
- Updated dependencies [e369682]
  - @flare-engine/audio@0.4.10
  - @flare-engine/debug@0.4.10
  - @flare-engine/dynamics@0.4.10
  - @flare-engine/ecs@0.4.10
  - @flare-engine/input@0.4.10
  - @flare-engine/physics@0.4.10
  - @flare-engine/react@0.4.10
  - @flare-engine/render@0.4.10
  - @flare-engine/tilemap@0.4.10
  - @flare-engine/animation@0.4.10
  - @flare-engine/assets@0.4.10
  - @flare-engine/core@0.4.10
  - @flare-engine/events@0.4.10
  - @flare-engine/math@0.4.10
  - @flare-engine/particles@0.4.10
  - @flare-engine/postfx@0.4.10
  - @flare-engine/scene@0.4.10

## 0.4.9

### Patch Changes

- Updated dependencies [ccf09e0]
- Updated dependencies [7622c15]
  - @flare-engine/scene@0.4.9
  - @flare-engine/animation@0.4.9
  - @flare-engine/assets@0.4.9
  - @flare-engine/audio@0.4.9
  - @flare-engine/core@0.4.9
  - @flare-engine/debug@0.4.9
  - @flare-engine/dynamics@0.4.9
  - @flare-engine/ecs@0.4.9
  - @flare-engine/events@0.4.9
  - @flare-engine/input@0.4.9
  - @flare-engine/math@0.4.9
  - @flare-engine/particles@0.4.9
  - @flare-engine/physics@0.4.9
  - @flare-engine/postfx@0.4.9
  - @flare-engine/react@0.4.9
  - @flare-engine/render@0.4.9
  - @flare-engine/tilemap@0.4.9

## 0.4.8

### Patch Changes

- Updated dependencies [971029b]
- Updated dependencies [980e807]
- Updated dependencies [40a43d3]
  - @flare-engine/react@0.4.8
  - @flare-engine/tilemap@0.4.8
  - @flare-engine/animation@0.4.8
  - @flare-engine/assets@0.4.8
  - @flare-engine/audio@0.4.8
  - @flare-engine/core@0.4.8
  - @flare-engine/debug@0.4.8
  - @flare-engine/dynamics@0.4.8
  - @flare-engine/ecs@0.4.8
  - @flare-engine/events@0.4.8
  - @flare-engine/input@0.4.8
  - @flare-engine/math@0.4.8
  - @flare-engine/particles@0.4.8
  - @flare-engine/physics@0.4.8
  - @flare-engine/postfx@0.4.8
  - @flare-engine/render@0.4.8
  - @flare-engine/scene@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/animation@0.4.7
- @flare-engine/assets@0.4.7
- @flare-engine/audio@0.4.7
- @flare-engine/core@0.4.7
- @flare-engine/debug@0.4.7
- @flare-engine/dynamics@0.4.7
- @flare-engine/ecs@0.4.7
- @flare-engine/events@0.4.7
- @flare-engine/input@0.4.7
- @flare-engine/math@0.4.7
- @flare-engine/particles@0.4.7
- @flare-engine/physics@0.4.7
- @flare-engine/postfx@0.4.7
- @flare-engine/react@0.4.7
- @flare-engine/render@0.4.7
- @flare-engine/scene@0.4.7
- @flare-engine/tilemap@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/animation@0.4.6
- @flare-engine/assets@0.4.6
- @flare-engine/audio@0.4.6
- @flare-engine/core@0.4.6
- @flare-engine/debug@0.4.6
- @flare-engine/dynamics@0.4.6
- @flare-engine/ecs@0.4.6
- @flare-engine/events@0.4.6
- @flare-engine/input@0.4.6
- @flare-engine/math@0.4.6
- @flare-engine/particles@0.4.6
- @flare-engine/physics@0.4.6
- @flare-engine/postfx@0.4.6
- @flare-engine/react@0.4.6
- @flare-engine/render@0.4.6
- @flare-engine/scene@0.4.6
- @flare-engine/tilemap@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/animation@0.4.5
  - @flare-engine/assets@0.4.5
  - @flare-engine/audio@0.4.5
  - @flare-engine/core@0.4.5
  - @flare-engine/debug@0.4.5
  - @flare-engine/dynamics@0.4.5
  - @flare-engine/ecs@0.4.5
  - @flare-engine/events@0.4.5
  - @flare-engine/input@0.4.5
  - @flare-engine/math@0.4.5
  - @flare-engine/particles@0.4.5
  - @flare-engine/physics@0.4.5
  - @flare-engine/postfx@0.4.5
  - @flare-engine/react@0.4.5
  - @flare-engine/render@0.4.5
  - @flare-engine/scene@0.4.5
  - @flare-engine/tilemap@0.4.5

## 0.4.4

### Patch Changes

- Updated dependencies
  - @flare-engine/react@0.4.4
  - @flare-engine/animation@0.4.4
  - @flare-engine/assets@0.4.4
  - @flare-engine/audio@0.4.4
  - @flare-engine/core@0.4.4
  - @flare-engine/debug@0.4.4
  - @flare-engine/dynamics@0.4.4
  - @flare-engine/ecs@0.4.4
  - @flare-engine/events@0.4.4
  - @flare-engine/input@0.4.4
  - @flare-engine/math@0.4.4
  - @flare-engine/particles@0.4.4
  - @flare-engine/physics@0.4.4
  - @flare-engine/postfx@0.4.4
  - @flare-engine/render@0.4.4
  - @flare-engine/scene@0.4.4
  - @flare-engine/tilemap@0.4.4

## 0.4.3

### Patch Changes

- aa21b75: FREEZE-FIX-3: `react-native-audio-api` is now an optional peer of `@flare-engine/audio` and
  `@flare-engine/engine`. Per ADR-0010.

  Neither package imports it: `AudioManager` types the audio context structurally and the app passes
  one in. As a required peer, npm and bun installed it into every app that depends on
  `@flare-engine/engine`, all three starter templates included, and Expo autolinked and compiled it
  whether or not the app played a sound. On Windows that native build cannot complete with the stock
  Android toolchain (its object paths run past the 260-character limit), so a fresh scaffold could not
  build for Android there.

  If your app plays audio on native and relied on that automatic install, add the package yourself
  (`bun add react-native-audio-api`). Until you do, bundling fails with "Unable to resolve module
  react-native-audio-api". Apps that never used it drop an unused native module. No exported name,
  signature or type changes.

- Updated dependencies [aa21b75]
  - @flare-engine/audio@0.4.3
  - @flare-engine/animation@0.4.3
  - @flare-engine/assets@0.4.3
  - @flare-engine/core@0.4.3
  - @flare-engine/debug@0.4.3
  - @flare-engine/dynamics@0.4.3
  - @flare-engine/ecs@0.4.3
  - @flare-engine/events@0.4.3
  - @flare-engine/input@0.4.3
  - @flare-engine/math@0.4.3
  - @flare-engine/particles@0.4.3
  - @flare-engine/physics@0.4.3
  - @flare-engine/postfx@0.4.3
  - @flare-engine/react@0.4.3
  - @flare-engine/render@0.4.3
  - @flare-engine/scene@0.4.3
  - @flare-engine/tilemap@0.4.3

## 0.4.2

### Patch Changes

- Updated dependencies [785a3b2]
  - @flare-engine/render@0.4.2
  - @flare-engine/animation@0.4.2
  - @flare-engine/assets@0.4.2
  - @flare-engine/audio@0.4.2
  - @flare-engine/core@0.4.2
  - @flare-engine/debug@0.4.2
  - @flare-engine/dynamics@0.4.2
  - @flare-engine/ecs@0.4.2
  - @flare-engine/events@0.4.2
  - @flare-engine/input@0.4.2
  - @flare-engine/math@0.4.2
  - @flare-engine/particles@0.4.2
  - @flare-engine/physics@0.4.2
  - @flare-engine/postfx@0.4.2
  - @flare-engine/react@0.4.2
  - @flare-engine/scene@0.4.2
  - @flare-engine/tilemap@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/animation@0.4.1
- @flare-engine/assets@0.4.1
- @flare-engine/audio@0.4.1
- @flare-engine/core@0.4.1
- @flare-engine/debug@0.4.1
- @flare-engine/dynamics@0.4.1
- @flare-engine/ecs@0.4.1
- @flare-engine/events@0.4.1
- @flare-engine/input@0.4.1
- @flare-engine/math@0.4.1
- @flare-engine/particles@0.4.1
- @flare-engine/physics@0.4.1
- @flare-engine/postfx@0.4.1
- @flare-engine/react@0.4.1
- @flare-engine/render@0.4.1
- @flare-engine/scene@0.4.1
- @flare-engine/tilemap@0.4.1

## 0.4.0

### Minor Changes

- 599cd30: OSS-M10: additive blend, flipX/flipY, drawNineSlice, cullBounds — per ADR-0006.

  **Breaking (SpriteDrawCommand):** three new required fields — `blend: 'normal' | 'additive'`,
  `flipX: boolean`, `flipY: boolean` — have been added to `SpriteDrawCommand`. Code that
  constructs a `SpriteDrawCommand` literal must now provide all three. The scope is `restricted`
  with no public consumers, so the break is a controlled migration; it is the reason this ships as
  a `minor` and lands pre-freeze rather than post-flip.

  **Additive blend:** `SpriteData.blend?` / `SpriteBatch.draw()` / `SpriteBatch.drawRaw()` accept
  `'normal' | 'additive'`. The value is a batch-key field — sprites with different blend modes form
  separate runs. Additive uses Skia `BlendMode.Plus` (kPlus = 12). `PaintLike.setBlendMode?` is
  optional; mocks that omit it silently stay in SrcOver (the Skia default).

  **flipX / flipY:** `SpriteData.flipX? / .flipY?` mirror a sprite about its centre. Mirrored
  sprites are routed through `drawImageRect` with a canvas `scale(±1, ±1)` transform — one draw
  call per sprite (per-sprite cost, documented). Not compatible with rotation; combine only with
  `rotation = 0`. RSXform cannot express a one-axis mirror (negative-determinant transform);
  this path is the explicit workaround. flip + outline effect falls back to the plain stretch
  paint (outline's two-pass SRC_IN path is incompatible with the single-drawImageRect flip path).

  **drawNineSlice:** `drawNineSlice(batch, image, frame, x, y, w, h, inset, effect?, alpha?)`
  splits a source frame into a 3×3 grid and draws each non-degenerate slice via `drawImageRect`.
  Corners draw at natural size; edges and centre stretch. Reads `batch.cullBounds` for a coarse
  AABB precheck before drawing any slices.

  **SpriteBatch.cullBounds / setCullBounds / clearCullBounds:** opt-in viewport culling bounds on
  the batch. Read by `drawNineSlice`; set via `setCullBounds(minX, minY, maxX, maxY)` (zero-alloc
  in steady state — one object allocated on first call, mutated thereafter). Disabled with
  `clearCullBounds()`.

  <!-- symbols-ok: BlendMode.Plus -->
  <!-- reason: Skia's blend-mode enum member, named because additive blending maps onto it; not a
       Flare export. -->

- 7b4f56f: Dispatch the native scene capture through `scheduleOnUI` from `react-native-worklets` instead of
  Reanimated's deprecated, curried `runOnUI`. Per ADR-0002.

  Two things this fixes. `runOnUI` is deprecated in Reanimated 4 and the peer range was open-ended
  (`>=3.19.1`), so a consumer on a future Reanimated 5 would have satisfied the declared range and
  got a silent runtime break on the native render path. And `runOnUI(fn)` is curried, so it allocated
  a wrapper closure on every frame inside `onPreRender` — the one place `AGENTS.md` forbids
  allocation.

  **Breaking:** `@flare-engine/react` now peers `react-native-reanimated >=4.0.0` and
  `react-native-worklets >=0.7.0`, and Reanimated 4 is New-Architecture-only, so old-architecture
  apps are no longer supported. Every `@flare-engine/create` template already ships both packages at
  these versions, so scaffolded apps need no change.

  Dropping old-architecture support costs nothing testable: no `@flare-engine/create` template could ever
  produce such an app, because all three pin Expo 57 / RN 0.86 and `expo prebuild` silently overrides
  an `app.json` opt-out. The earlier `>=3.19.1` floor was chosen to keep those apps viable, but Flare
  was never run on one — so the engine was shipping a promise it could not verify. Both shipped
  READMEs now state the New-Architecture requirement outright.

### Patch Changes

- 1c4ece5: XR-12: declare the `react-native-reanimated` peer on the barrel. `@flare-engine/engine` re-exports `GameView`, which requires Reanimated since the UI-thread scene capture landed, but the peer was only declared on `@flare-engine/react` — so an npm/pnpm/yarn consumer of the barrel resolved without it and crashed on first render.
- Updated dependencies [63d7dad]
- Updated dependencies [3573ff6]
- Updated dependencies [88b6907]
- Updated dependencies [4ac7c58]
- Updated dependencies [599cd30]
- Updated dependencies [b5d0a97]
- Updated dependencies [2740004]
- Updated dependencies [ddd8116]
- Updated dependencies [da81c97]
- Updated dependencies [14b532e]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [c50c515]
- Updated dependencies [2afc6d9]
- Updated dependencies [84c6268]
- Updated dependencies [6d6668c]
- Updated dependencies [9ed4ac6]
- Updated dependencies [c5b8c01]
- Updated dependencies [7b4f56f]
- Updated dependencies [a630580]
- Updated dependencies [96f6893]
- Updated dependencies [0ef1aec]
  - @flare-engine/physics@0.4.0
  - @flare-engine/tilemap@0.4.0
  - @flare-engine/input@0.4.0
  - @flare-engine/render@0.4.0
  - @flare-engine/particles@0.4.0
  - @flare-engine/math@0.4.0
  - @flare-engine/ecs@0.4.0
  - @flare-engine/core@0.4.0
  - @flare-engine/postfx@0.4.0
  - @flare-engine/react@0.4.0
  - @flare-engine/scene@0.4.0
  - @flare-engine/animation@0.4.0
  - @flare-engine/assets@0.4.0
  - @flare-engine/audio@0.4.0
  - @flare-engine/debug@0.4.0
  - @flare-engine/dynamics@0.4.0
  - @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [8701b58]
- Updated dependencies [1645606]
- Updated dependencies [1645606]
- Updated dependencies [b617e49]
- Updated dependencies [1645606]
- Updated dependencies [9a58db7]
- Updated dependencies [1645606]
  - @flare-engine/dynamics@0.3.1
  - @flare-engine/ecs@0.3.1
  - @flare-engine/physics@0.3.1
  - @flare-engine/postfx@0.3.1
  - @flare-engine/render@0.3.1
  - @flare-engine/react@0.3.1
  - @flare-engine/scene@0.3.1
  - @flare-engine/animation@0.3.1
  - @flare-engine/assets@0.3.1
  - @flare-engine/audio@0.3.1
  - @flare-engine/core@0.3.1
  - @flare-engine/debug@0.3.1
  - @flare-engine/events@0.3.1
  - @flare-engine/input@0.3.1
  - @flare-engine/math@0.3.1
  - @flare-engine/particles@0.3.1
  - @flare-engine/tilemap@0.3.1

## 0.3.0

### Minor Changes

- d5286bc: New package `@flare-engine/dynamics`: 2D rigid bodies over oriented boxes — SAT plus reference/
  incident face clipping for 1-2 point contact manifolds, and a sequential-impulse solver with
  Coulomb friction, restitution, and Baumgarte de-penetration. Bodies are plain objects with mutable
  `position` / `velocity`; all per-step structures are pooled per world, so `step()` allocates
  nothing in steady state. Complements `@flare-engine/physics`, which stays collision detection only.

  `@flare-engine/engine` re-exports the six-name `dynamics` barrel (`createWorld`, `addBody`,
  `createBody`, `step`, plus `Body`/`World` aliased as `DynamicsBody`/`DynamicsWorld` to avoid
  colliding with the `ecs` `World` class already in the umbrella).

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- abdb991: README truth pass (ui / integration / tooling tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme` — all 41 packages green) and api-specs links are absolute.

  - Snippets corrected to the real API: `ui` `Button` takes `label` (not children); `react` `<VirtualJoystick onStateChange={…}>` inside a component (the empty-arrow parse error is gone); `devtools` `DevtoolsProvider` requires `snapshot`/`world`/`loop` and `useEntityInspector` exposes `entities` (not `components`); `testing` demonstrates the utility without the unavailable `expect` global; `ui-shop`/`iap`/`achievements` declare their context/store/gate placeholders with the real exported types (`NoopIAPProvider`, `AchievementsStore`, `canAccessContent`).
  - `create-flare-app` (private) had its showcase link pointed at flareengine.dev.

  (Root `README.md`/`CONTRIBUTING.md` also updated — status block to the 0.3.0 lockstep/October public flip, restricted-npm section removed, lockstep versioning story, flarerpg.org disambiguation, stub→shipping honesty for the tier-2 + haptics rows — but those are repo-root docs, not shipped in any tarball.)

- 360657d: Headless entry + barrel honesty. `@flare-engine/engine` gains a `./headless` subpath export (14 RN-free packages + `createGame` + tier2-wiring; no `@flare-engine/react`, no `@flare-engine/postfx`) for web-only and Node consumers. Root barrel is now an explicit curated set: `@flare-engine/postfx` added (with `CompiledShader` aliased as `PostFxCompiledShader` and `SkImageLike` as `PostFxSkImageLike` to avoid render/assets clashes); `export * from @flare-engine/react` replaced with named re-exports (`GameConfig` aliased as `GameViewConfig` to avoid clashing with `createGame`'s own `GameConfig`). Package description updated to reflect the curated set.

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.
- Updated dependencies [d5286bc]
- Updated dependencies [6a10aa9]
- Updated dependencies [6d439f7]
- Updated dependencies [d032b4b]
- Updated dependencies [c2b1429]
- Updated dependencies [3f1986c]
- Updated dependencies [b3f4f08]
- Updated dependencies [cfa69ce]
- Updated dependencies [47ad74f]
- Updated dependencies [b113ca3]
- Updated dependencies [076651e]
- Updated dependencies [e271eb2]
- Updated dependencies [5aecfb6]
- Updated dependencies [d69c329]
- Updated dependencies [3ab5f93]
- Updated dependencies [c9325ac]
- Updated dependencies [65358b8]
- Updated dependencies [bee807c]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [68d22b2]
- Updated dependencies [abdb991]
- Updated dependencies [84fd0a3]
- Updated dependencies [2736317]
- Updated dependencies [a920170]
- Updated dependencies [358a348]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
- Updated dependencies [938ef11]
- Updated dependencies [a24ea87]
- Updated dependencies [8b05108]
- Updated dependencies [9d4bf5e]
  - @flare-engine/dynamics@0.3.0
  - @flare-engine/math@0.3.0
  - @flare-engine/events@0.3.0
  - @flare-engine/physics@0.3.0
  - @flare-engine/input@0.3.0
  - @flare-engine/react@0.3.0
  - @flare-engine/audio@0.3.0
  - @flare-engine/postfx@0.3.0
  - @flare-engine/ecs@0.3.0
  - @flare-engine/assets@0.3.0
  - @flare-engine/animation@0.3.0
  - @flare-engine/core@0.3.0
  - @flare-engine/render@0.3.0
  - @flare-engine/scene@0.3.0
  - @flare-engine/particles@0.3.0
  - @flare-engine/tilemap@0.3.0
  - @flare-engine/debug@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/assets@0.2.1
  - @flare-engine/audio@0.2.1
  - @flare-engine/debug@0.2.1
  - @flare-engine/input@0.2.1
  - @flare-engine/render@0.2.1
  - @flare-engine/scene@0.2.1
  - @flare-engine/animation@0.2.1
  - @flare-engine/core@0.2.1
  - @flare-engine/ecs@0.2.1
  - @flare-engine/events@0.2.1
  - @flare-engine/math@0.2.1
  - @flare-engine/particles@0.2.1
  - @flare-engine/physics@0.2.1
  - @flare-engine/react@0.2.1
  - @flare-engine/tilemap@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
