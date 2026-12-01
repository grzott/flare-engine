# @flare-engine/ui-fx

Animated wrappers for React Native, react-native-web and React DOM components.

**Status: private, not published.** The package is being built towards 0.5.0 and has no public API
yet. Design: [docs/plans/ui-fx-2026-11.md](https://github.com/grzott/flare-engine/blob/main/docs/plans/ui-fx-2026-11.md).

## Entry points

- **`.`** — React Native and react-native-web. Never imports Skia.
- **`./dom`** — plain React DOM. Never imports `react-native`, Reanimated or Skia.
- **`./core`** — the headless maths. Imports `@flare-engine/math` only.
- **`./fx`** — the snapshot-effect host. Conditional exports pick the file: `react-native` resolves
  the RN-Skia host, `browser` and `default` resolve the CanvasKit host.
- **`./flash-list`** — `FlareFlashList`, for FlashList v2. The only entry that imports
  `@shopify/flash-list`, an optional peer.
- **`./legend-list`** — `FlareLegendList`, for Legend List v3. The only entry that imports
  `@legendapp/list`, an optional peer.

Each entry currently exports only `UI_FX_ENTRY`, a marker naming the entry that was resolved.

## Support matrix

### Which components can be animated

| What | Live presets (slide, path, fade, live emerge, press) | Snapshot presets (shatter, grains, dust, shader emerge) |
|---|---|---|
| A component whose ref reaches a host view (RN) or DOM element | Yes, through `createFlareComponent` | Yes, where capture works |
| A component that takes no ref, drops host props it does not declare, or has several roots (e.g. `@flare-engine/ui`) | Yes, inside `FlareView` / `FlareDiv` | Yes, captured through the wrapper |
| Virtualised list rows (FlatList, FlashList, Legend, any keyed DOM list) | Yes, through `FlareItem` / `FlareList`, keyed on identity | Yes, while the row is rendered |
| Native surfaces: video, maps, camera, WebView, SurfaceView-backed canvases, DRM content | Yes (transform and opacity apply to the view) | **Often blank.** The Android capture special-cases TextureView and SurfaceView; falls back to live |
| Web: cross-origin images without CORS, `<iframe>`, `<video>` frames, WebGL canvases without `preserveDrawingBuffer`, `backdrop-filter` backgrounds | Yes | **Partial or blank**; falls back to live |

So every RN and React component can take every live preset. Snapshot presets work on everything
the platform can rasterise, and fall back to a live preset where it cannot.

### Observed on the web

The table above is the design. This one is what `e2e/run.mjs` saw (`bun --cwd packages/ui-fx e2e`;
the script runs under Node). It serves two Vite fixtures, React DOM on the `./dom` entry and
react-native-web on the `.` entry with `react-native` aliased to `react-native-web`, and plays 13
presets on every component: `fade`, `slide`, `slide` along a path, `press`, live `emerge`, `flip`,
a `defineLivePreset` preset, `shatter`, `disintegrate`, `dust`, `iris`, shader `emerge` and a
`shaderEffect`. Each page is loaded twice: with `modernScreenshotRasterizer()` set, and with no
rasterizer, where every snapshot preset has to play its live fallback.

A run passes when it ends:

- **`onFx` components** (`FlareDiv`, `FlareSpan`, `FlareImg`, `FlareLi`, `FlareButton` and a
  `createFlareComponent` component on DOM; `FlareView`, `FlareText`, `FlareImage`,
  `FlarePressable`, `FlareButton` and a `createFlareComponent` component on react-native-web):
  the enter on mount and a `useFlareFx().play()` each report
  `onFx({ phase: 'end', finished: true })`.
- **Components without `onFx`** (`FlareList`, `FlareFlatList`, `FlareModal`, `FlareToaster`,
  `FlareTooltip`): the content is shown once the enter is over, and removed once the exit is. A
  `FlareItem` outside a list has nothing to make it exit, so only its enter is checked.

A page also fails on any console error, and unless its WebGL contexts are exactly one per FX host
that drew. A host holds no context before its first snapshot effect.

Last run: 2026-12-01, Linux, headless, React 19.2.0, react-native-web 0.21.4, modern-screenshot
4.7.0, canvaskit-wasm 0.42.0.

| Browser | Fixture | Rasterizer | Runs that ended | Console errors | WebGL contexts | Snapshot runs drawn on the overlay |
|---|---|---|---|---|---|---|
| Chromium (Google Chrome 158.0.8127.36) | React DOM | modern-screenshot | 260 of 260 | 0 | 7 for the 7 hosts that drew | 120 of 120 |
| Chromium (same) | React DOM | none | 260 of 260 | 0 | 0 | 0 of 120: all played the live fallback |
| Chromium (same) | react-native-web | modern-screenshot | 273 of 273 | 0 | 7 for the 7 hosts that drew | 102 of 126 |
| Chromium (same) | react-native-web | none | 273 of 273 | 0 | 0 | 0 of 126: all played the live fallback |
| Firefox | both | both | **not run**: Playwright's Firefox was not installed on the machine | | | |
| WebKit (desktop Safari's engine) | both | both | **not run**: Playwright's WebKit was not installed on the machine | | | |
| iOS Safari | both | both | **unverified (Apple deferred)** | | | |
| iOS, React Native | | | **unverified (Apple deferred)** | | | |
| Android, React Native | | | not covered: this script drives browsers only | | | |

What the Chromium rows do and do not show:

- The 7 hosts are the page's own `FlareFxHost` and the one each `FlareModal` mounts, once per
  snapshot preset.
- **On react-native-web, `FlareToaster` and `FlareTooltip` played the live fallback of every
  snapshot preset even with a rasterizer set**: the 24 runs missing from 126. Their content is
  rendered in the overlay layer of `FlareProvider`, which is outside the `FlareFxHost` mounted
  inside that provider, so it finds no host. On React DOM the same two components drew on the
  overlay.
- Whether a snapshot run drew on the overlay or fell back is observed (the host hides the element
  at handoff), not asserted: a capture the browser cannot take falls back by design.
- The run used the machine's Google Chrome through Playwright's `chrome` channel, because
  Playwright's own Chromium was not installed either.
- The workspace resolves `react-native-reanimated` 4.2.1 and `react-native-worklets` 0.7.4, below
  this package's peer floors. The react-native-web fixture imports them but animates through the
  Web Animations API, so the run says nothing about Reanimated.
- `press` was played as an enter and through `play()`. The `press` prop, driven by a pointer, is
  not part of the run.

## Peer dependencies

`react >=19.0.0` is required. Every other peer is optional and belongs to one platform: `react-dom`,
`react-native`, `react-native-reanimated`, `react-native-worklets`, `@shopify/react-native-skia`,
`canvaskit-wasm`, `modern-screenshot`, `react-native-safe-area-context` and `expo-modules-core`.
