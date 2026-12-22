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

## Layout

- `src/App.tsx` — root component; mounts `<GameView>` and configures the Flare game loop.
- `index.ts` — Expo entry that registers `App` as the root component (native).
- `index.web.ts` — web entry; awaits `LoadSkiaWeb()` **before** importing `App`.
  `package.json`'s `main` is extensionless so Metro resolves the right entry per
  platform. The split is required: RN-Skia's web module reads `global.CanvasKit`
  when it is first imported, so importing `App` any earlier leaves Skia hollow.
- `scripts/copy-canvaskit.mjs` — copies the CanvasKit wasm into `public/` for the
  web build.
- `plugins/with-windows-cmake.js` — Expo config plugin; on Windows, points the
  Android build at the SDK's CMake 3.31.6 or a newer 3.x (see Run on a phone).
- `app.json` — Expo configuration.

## Docs

- [Flare engine](https://github.com/grzott/flare-engine)
