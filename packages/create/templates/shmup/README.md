# {{APP_NAME}}

A Flare engine app scaffolded from the `{{TEMPLATE_ID}}` template.

## Run in a browser

```bash
bun install
bun run web
```

This needs no Android SDK and no Xcode, so start here.

The `web` script copies CanvasKit's wasm binary into `public/` before starting
Metro, because Skia on web is CanvasKit and it has to be served alongside the
bundle. Starting the dev server any other way — `bun run start` then pressing
`w` — skips that copy and the canvas stays blank.

The binary is ~8 MB and is `.gitignore`d: it is a copy of
`canvaskit-wasm/bin/full/canvaskit.wasm`, reproduced by the script on demand.
It must be the `full` build; the smaller default build is ABI-incompatible with
the loader.

## Run on a phone

```bash
bun run android   # or: bun run ios
```

`@shopify/react-native-skia` is a **native** module, so this template needs a
dev build — it cannot run in Expo Go. `bun run start` then pressing `a`/`i`
opens Expo Go and red-screens with a missing-native-module error. `bun run
android` builds and installs a dev client instead; after that first build,
`bun run start` attaches to it normally.

The first Android build takes a few minutes and needs the Android SDK plus a
JDK. Three things that will otherwise cost you an afternoon:

- **On Windows, install CMake 3.31.6 and enable long paths.** The Android SDK's
  default CMake 3.22.1 ships a ninja that ignores Windows long-path support,
  and React Native's codegen nests build paths past 260 characters even from a
  short project path.
  Install the SDK's CMake 3.31.6 with `sdkmanager "cmake;3.31.6"` or in Android
  Studio (SDK Manager > SDK Tools > Show Package Details > CMake 3.31.6), and
  enable `LongPathsEnabled` from an administrator PowerShell:

  ```powershell
  New-ItemProperty -Path HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force
  ```

  `plugins/with-windows-cmake.js` writes `cmake.dir` into
  `android/local.properties` at prebuild, picking the newest installed 3.x
  CMake from 3.31.6. Stay on 3.x: Skia declares a minimum CMake version that
  CMake 4 no longer accepts.
- **Build from a short path.** Skia's CMake step generates paths ~120
  characters longer than your project directory, and Windows still fails at 260
  (`CreateProcess error=2`). `C:\src\my-app` is fine; a deep temp path is not.
- **Do not remove `trustedDependencies` from `package.json`.** Bun blocks
  install scripts it does not trust, and Skia's `postinstall` is what unpacks
  its prebuilt binaries. Without it the install still succeeds and the Android
  build fails minutes later with `Could not find libskia.a`.

## What this template demonstrates

A vertical shooter built around one idea: the game logic lives in a module
that imports neither React nor Skia, so it runs under `bun test` with no mocks.

- `src/logic.ts` — all the rules: fire and spawn timers, bullet-enemy AABB hits, and the score. Its only imports are `@flare-engine/ecs` and `@flare-engine/render`; `src/App.tsx` is the shell that builds the atlas, spawns the player, and wires `onUpdate`.
- Tag components: `Bullet` and `Enemy` are `defineComponent` tags with no data. They select entities for the two queries and tell the cull callback which pool a `Position` goes back to.
- Engine systems: `setupShmup` registers `createMovementSystem` (priority 0) and `createBoundsCullSystem` (priority 2). They run when `App.tsx` calls `ctx.world.step(dt)` in `onUpdate`; the game loop does not step the world for you.
- Pooled `Position` objects: `createShmupState` pre-allocates `MAX_BULLETS` and `MAX_ENEMIES` of them. `fireBullet` and `spawnEnemy` pop one, and skip the spawn when the pool is empty; a hit or a cull pushes it back. Every bullet shares one `Velocity` and one `Sprite` object, and so does every enemy.
- Queries registered once: `createShmupState` calls `world.query` for bullets and for enemies at setup, and `stepShmup` walks their `entities` arrays by index each frame.
- A camera anchored to the top-left corner: a `Camera2D` draws its `x`/`y` at the centre of the viewport, so `anchorCameraTopLeft` moves it to the middle of the viewport each frame. World (0, 0) is then the screen's top-left corner, which is the layout the player clamp, the spawn lanes and the cull box assume.
- A `VirtualJoystick` moves the player, and the score `Text` re-renders only when a kill lands.

## Layout

- `src/App.tsx` — root component; mounts `<GameView>` and configures the Flare game loop.
- `src/logic.ts` — headless game logic: tag components, pools, system setup, and `stepShmup`.
- `index.ts` — Expo entry that registers `App` as the root component (native).
- `index.web.ts` — web entry; awaits `LoadSkiaWeb()` **before** importing `App`.
  `package.json`'s `main` is extensionless so Metro resolves the right entry per
  platform. The split is required: RN-Skia's web module reads `global.CanvasKit`
  when it is first imported, so importing `App` any earlier leaves Skia hollow.
- `scripts/copy-canvaskit.mjs` — copies the CanvasKit wasm into `public/` for the
  web build.
- `plugins/with-windows-cmake.js` — Expo config plugin; on Windows, points the
  Android build at the SDK's CMake 3.31.6 or a newer 3.x (see Run on a phone).
- `tests/` — headless tests; `tests/logic.test.ts` covers `src/logic.ts` (see Tests).
- `app.json` — Expo configuration.

## Tests

```bash
bun test
```

Runs `tests/logic.test.ts` — headless tests over a real `World` with no Skia or React Native: AABB overlap, the camera anchor against a real `Camera2D`, bullet and enemy pool exhaustion without throwing, culled bullets returning every `Position` to the pool, and a bullet-enemy hit destroying both, scoring, and returning both pools.

The tests use Bun's runner (`bun:test`), so they need Bun even when the app was
installed with npm or pnpm. Install it with `npm install -g bun` (or run
`npx bun test` without a global install), then run `bun test`.

## Docs

- [Flare engine](https://github.com/grzott/flare-engine)
