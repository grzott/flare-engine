# create-flare-app

## 0.5.4

## 0.5.3

### Patch Changes

- 5c8a312: The README of each scaffolded app (the blank, topdown and shmup templates) now starts with the browser. "Run in a browser" comes first, with the install and web commands, and says that it needs no Android SDK and no Xcode. The section that was "Develop" follows it as "Run on a phone". Only the README files change.
- a5d1c14: `moveAndSlideSweptInto` is a swept version of `moveAndSlideInto` for a `SolidGrid`, and the `topdown` template now moves its player with it.

  `moveAndSlideInto` tests each axis once, at its destination. A step longer than the grid's `tileSize` can therefore end on the far side of a wall, and a blocked axis keeps its old value, so a body can rest up to one step short of the wall. Its results are unchanged; its TSDoc, the package README, the API spec and the tilemap collision recipe now state this limit.

  `moveAndSlideSweptInto` takes the same arguments and writes into the same `out` object. Each axis advances one tile at a time, by tile index, stops at the first blocked tile and ends touching that tile's edge, or the map edge on an `outside: 'solid'` grid. A move that meets nothing returns exactly `x + dx` and `y + dy`. The cost of a call grows with the tiles crossed, up to the grid's width or height, so a very large delta on an `outside: 'open'` grid returns at once. An axis whose delta is not finite is left unchanged. A body that starts inside a solid tile gets the single destination test of `moveAndSlideInto`, so it can still leave.

  In an app made from the `topdown` template the player now stops touching a wall where it used to stop up to one frame's movement short of it. Its `tests/tilemap.test.ts` expects the contact position.

## 0.5.2

### Patch Changes

- 7bcc3ba: One fix to the `shmup` template and three to the scaffolder.

  - **The `shmup` template drew its playfield half a screen to the right and down.** The template lays the game out from the top-left corner, but a `Camera2D` starts centred on world (0, 0) and nothing moved it. By the camera's own world-to-screen transform, on a 412 by 915 screen the player's start (160, 600) was at screen (366, 1057.5), below the bottom edge, and enemies entered at mid-height. The template now moves the camera to the middle of the viewport each frame, with `anchorCameraTopLeft` in `src/logic.ts`, so world and screen coordinates are the same and the player starts at (160, 600). The template's own tests cover it. An app you already scaffolded is not changed: copy the function and its call in `src/App.tsx` from a new scaffold.
  - **A failed install did not say that the project was there.** The error was `<pm> install exited with code N`, and running the scaffolder again failed because the folder was no longer empty. The error from `scaffoldApp` and `flare-create` now also names the project folder and the install command to run in it. On macOS and Linux, when the package manager cannot be started at all, it says `could not run <pm>` with the reason, where it said `exited with code 1`. On Windows the shell that runs the install reports the missing command itself and exits with code 1, as before.
  - **`flare-create` printed its prefix twice** in front of an error from the scaffolder, as in `[flare-create] [flare-create] invalid app name: bad name`. It prints it once.
  - On Windows the install was started through a shell with a separate argument list. Node 24 prints the DEP0190 deprecation warning for that form. The scaffolder now hands the shell one command line, for which Node 24 prints no warning.

  <!-- symbols-ok: anchorCameraTopLeft, DEP0190 -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).

## 0.5.1

## 0.5.0

### Patch Changes

- 2169712: **Changed:** the `blank`, `topdown` and `shmup` templates are now formatted and linted with the
  repo's Biome config, so a scaffolded app starts in one style: single quotes, sorted imports, lines
  within 100 columns, and LF line endings in `babel.config.js`, `metro.config.js` and `tsconfig.json`
  (they shipped with CRLF). `babel.config.js` exports an arrow function instead of a `function`
  expression, and the shmup template drops a `biome-ignore` comment that suppressed nothing. No
  template's behaviour changes.

## 0.4.19

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

### Patch Changes

- e37fff5: The `blank`, `topdown` and `shmup` templates now ship an Expo config plugin, `plugins/with-windows-cmake.js`, for Android builds on Windows: at prebuild it writes a cmake.dir entry into `android/local.properties` pointing at the newest Android SDK CMake that is 3.31.6 or later and still 3.x (3.31.6 is the version verified to ship a ninja that handles long paths), and leaves an entry you wrote yourself alone. The SDK's default CMake 3.22.1 ships a ninja that ignores Windows long paths, which the build needs at any project location; CMake 4 is never selected because Skia's build declares a minimum version that CMake 4 no longer accepts. When no such CMake is installed the plugin points the entry at 3.31.6 and prints the install command, so the next build works once it is installed, and it warns when Windows long paths are disabled, with the command that enables them. The plugin does nothing on macOS and Linux, and the template README and the root README now list the two Windows steps.

## 0.4.12

### Patch Changes

- 5139cef: Three new exports for reading and writing one map cell, also re-exported by `@flare-engine/engine`. `setSolidAt(grid, col, row, solid)` in `@flare-engine/physics` marks a `SolidGrid` cell solid or empty and returns `true`; when `col` or `row` is out of range or not an integer it writes nothing and returns `false`. `isSolidAt(grid, col, row)` reads a cell; coordinates that name no cell follow the grid's `outside` rule, so they are solid on an `outside: 'solid'` grid and empty on an `'open'` one. `setTileAt(layer, col, row, gid)` in `@flare-engine/tilemap` writes a raw GID into a `TileLayer` cell that `getTileAt` and the renderer read back, with the same `true` / `false` return. None of them allocates. The `topdown` template's door code and its tests now call these instead of computing the row-major index by hand.

## 0.4.11

### Patch Changes

- e5b58a8: Moves the `blank`, `topdown` and `shmup` templates from Expo SDK 57 to Expo SDK 58: React Native
  0.88.1, React 19.3.0, `@shopify/react-native-skia` 2.14.0, Reanimated 4.7.1 with worklets 0.13.0,
  `react-native-safe-area-context` ~5.11.1 and `react-native-web` ~0.21.4, as listed in
  `expo@58`'s `bundledNativeModules.json`. Every `@flare-engine/*` peer floor is satisfied by the
  new set; `canvaskit-wasm` stays at 0.41.0, the version RN-Skia 2.14.0 pins.
- 0b60e18: Internal refactor: the CLI's `--template` parser now validates through `isTemplateId` and builds its error message and help text from the keys of `TEMPLATES`, so the template ids are listed in one place. No behaviour or API change.

## 0.4.10

### Patch Changes

- 0d2a3d0: Fix the `flare-create` next-step hint hard-coding `bun run start` regardless of the detected
  package manager. Every template manifest carried `postInstall: 'bun run start'` and the CLI printed
  it verbatim, so an npm or pnpm user was told to run a `bun` command, and even with Bun `start` is
  the Expo Go path that every template README warns red-screens on the native Skia module. The
  manifests now carry `run android` without a manager prefix and the CLI prints
  `next: cd <name> && <pm> run android (or: <pm> run ios)` from the detected manager; the
  `--skip-install` line carries the same next step after `<pm> install` instead of only the install
  command. The topdown and shmup READMEs now tell npm/pnpm users that the template tests run on
  Bun's runner and how to get it.
- 89cc4cc: The shmup template registers systems with `sys.worldFn` instead of the deprecated `sys._worldFn`.

## 0.4.9

## 0.4.8

## 0.4.7

## 0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.

## 0.4.4

## 0.4.3

## 0.4.2

## 0.4.1

## 0.4.0

### Patch Changes

- 0d8afc9: The scaffolder ships as `@flare-engine/create` (bin `flare-create`), published with the rest of the
  scope. Per ADR-0007.

  The unscoped name it was developed under, `create-flare-app`, was never published by this project
  and has belonged to an unrelated npm package since 2026-09-11, so `npm create flare-app` runs that
  package instead. Scaffold with `npm create @flare-engine my-game` (npm, pnpm and yarn map a bare
  `@flare-engine` to `@flare-engine/create`) or `bunx @flare-engine/create my-game`; programmatic use
  imports `scaffoldApp` from `@flare-engine/create`. Templates and options are unchanged.

  `flare new` previously ran `npx create-flare-app`, which now resolves to the other package. It now
  runs `@flare-engine/create` pinned to the CLI's own version, which lockstep versioning guarantees
  exists, so it can never pick up an unscoped package of the same name.

## 0.3.1

## 0.3.0

## 0.2.1

Initial published changelog. Versions before this were cut in lockstep with `@flare-engine/*`
without a per-package changelog entry.
