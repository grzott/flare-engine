# Flare Engine — Technology Dependencies

> Last updated: 2026-12-19

---

## Peer Dependencies (user installs)

### Declared peers

Every peer a published `@flare-engine/*` manifest declares, read from `peerDependencies` and
`peerDependenciesMeta` on 2026-12-19. The manifests are the source of truth, and
`bun run check:peers` fails when a package omits a peer that one of its dependencies requires. A
peer that is required by one package and optional in another, or that packages declare with
different ranges, has one row for each. Package names
in the last column drop the `@flare-engine/` scope.

| Peer                             | Range      | Optional | Role in Flare                                 | Declared by                                                                                                          |
| -------------------------------- | ---------- | -------- | --------------------------------------------- | -------------------------------------------------------------------------------------------------------------------- |
| `react`                          | `>=19.0.0` | no       | Components, hooks and provider contexts       | `achievements`, `analytics`, `devtools`, `engine`, `errors`, `haptics`, `iap`, `leaderboards`, `react`, `ui`, `ui-fx`, `ui-shop` |
| `react-native`                   | `>=0.79.0` | no       | Native host                                   | `devtools`, `engine`, `iap-revenuecat`, `react`, `ui`, `ui-shop`                                                     |
| `react-native`                   | `>=0.86.0` | yes      | Same; the `.` entry of `ui-fx`                | `ui-fx`                                                                                                              |
| `react-dom`                      | `>=19.0.0` | yes      | React DOM host                                | `ui-fx`                                                                                                              |
| `@shopify/react-native-skia`     | `>=2.0.0`  | no       | GPU rendering, Atlas API, Canvas              | `engine`, `react`                                                                                                    |
| `@shopify/react-native-skia`     | `>=2.0.0`  | yes      | Same; optional for these packages             | `postfx`, `shapes`                                                                                                   |
| `@shopify/react-native-skia`     | `>=2.14.0` | yes      | Same; native snapshot effects                 | `ui-fx`                                                                                                              |
| `react-native-reanimated`        | `>=4.1.0`  | no       | UI-thread animation runtime (ADR-0012 row 11) | `engine`, `react`                                                                                                    |
| `react-native-reanimated`        | `>=4.7.0`  | yes      | Same                                          | `ui-fx`                                                                                                              |
| `react-native-worklets`          | `>=0.7.0`  | no       | Native scene-capture dispatch (ADR-0002)      | `engine`, `react`                                                                                                    |
| `react-native-worklets`          | `>=0.13.0` | yes      | Animation worklets                            | `ui-fx`                                                                                                              |
| `react-native-safe-area-context` | `>=4.0.0`  | no       | Safe-area insets                              | `engine`, `react`                                                                                                    |
| `react-native-safe-area-context` | `>=4.0.0`  | yes      | Same; toasts on native                        | `ui-fx`                                                                                                              |
| `react-native-web`               | `>=0.20.0` | yes      | React Native on the web                       | `react`                                                                                                              |
| `canvaskit-wasm`                 | `>=0.40.0` | yes      | Skia CanvasKit-WASM backend for the web       | `react`, `render-web`, `ui-fx`                                                                                       |
| `react-native-audio-api`         | `>=0.3.0`  | yes      | Native C++ audio engine (Software Mansion)    | `audio`, `engine`                                                                                                    |
| `@sentry/react-native`           | `>=5.0.0`  | yes      | Sentry error reporter                         | `errors`                                                                                                             |
| `react-native-purchases`         | `>=8.0.0`  | no       | RevenueCat SDK                                | `iap-revenuecat`                                                                                                     |
| `modern-screenshot`              | `*`        | yes      | Element capture for web snapshot effects      | `ui-fx`                                                                                                              |
| `expo-modules-core`              | `>=58.0.0` | yes      | Links the Android display-mode module         | `ui-fx`                                                                                                              |
| `@shopify/flash-list`            | `>=2.0.1`  | yes      | Animated rows in FlashList                    | `ui-fx`                                                                                                              |
| `@legendapp/list`                | `>=3.7.2`  | yes      | Animated rows in Legend List                  | `ui-fx`                                                                                                              |

`@flare-engine/ui-fx` has higher floors than the rest of the engine, so an app that uses both needs
the higher ones. Which of its entries needs which peer is in
[its README](../../packages/ui-fx/README.md#peer-dependencies).

### Phase 11 additions

These are not declared peers: no manifest lists them, and the app installs the ones it uses.

| Package             | Role in Flare                                                          | Required by                             |
| ------------------- | ---------------------------------------------------------------------- | --------------------------------------- |
| `react-native-mmkv` | Synchronous C++ KV store (MMKV adapter — interface-gated, no hard dep) | `@flare-engine/storage` (adapter param) |
| `expo-sharing`      | Native share sheet fallback when Web Share API absent                  | `@flare-engine/share`                   |
| `expo-linking`      | Native URL handling for deep links                                     | `@flare-engine/deep-links`              |

### Tooling (dev-only, bundled by CLIs)

| Package           | Role                                            | Used by                                 |
| ----------------- | ----------------------------------------------- | --------------------------------------- |
| `commander`       | CLI argument parsing                            | `@flare-engine/cli`, `@flare-engine/create` |
| `sharp`           | Image decode / resize / encode for atlas packer | `@flare-engine/cli` (`pack-atlas`)      |
| `maxrects-packer` | Rectangle bin-packing for texture atlases       | `@flare-engine/cli` (`pack-atlas`)      |

---

## Internal Dependencies (bundled/used at build)

_None._ No package bundles a third-party runtime dependency; the broadphase is first-party
(`SpatialIndex` in `@flare-engine/physics`). `rbush` was evaluated and not adopted — see
[architecture.md](architecture.md).

### 0.2.0 package dependencies (internal, workspace)

| Package                     | Internal dep      | Peer dep                        |
| --------------------------- | ----------------- | ------------------------------- |
| `@flare-engine/simulation`  | `@flare-engine/math` | —                            |
| `@flare-engine/progression` | `@flare-engine/math` | —                            |
| `@flare-engine/haptics`     | —                 | `react` (`>=19.0.0`)            |
| `@flare-engine/render-web`  | `@flare-engine/render`, `@flare-engine/postfx` | `canvaskit-wasm >=0.40.0` (optional) |

---

## ECS Options Evaluated

| Library  | DL/week | Stars | Approach                                           | Verdict            |
| -------- | ------- | ----- | -------------------------------------------------- | ------------------ |
| bitECS   | 4.4K    | —     | SoA data-oriented, high performance, ~5KB          | Good perf, weak DX |
| miniplex | 2.5K    | 1K    | Object entities, archetype queries, React bindings | Best DX, npm stale |

**Decision:** Build a custom ECS with miniplex-style ergonomics: numeric entities, components in a `Map` per `ComponentDef`, and a bitmask per entity for query matching (`api-specs.md`, ecs). An SoA typed-array path for hot components is deferred, not available: it is added only if benchmarks show it matters. Avoids dependency on potentially unmaintained libraries.

---

## Physics Options Evaluated

| Library   | DL/week | TS?      | Approach                                                  | Verdict               |
| --------- | ------- | -------- | --------------------------------------------------------- | --------------------- |
| planck.js | 142K    | Yes      | Box2D TS port, idiomatic API. Published 8 days ago.       | Best for full physics |
| matter.js | 267K    | No       | JS, community @types. DOM assumptions. 2yr since publish. | Aging, DOM-coupled    |
| rapier2d  | 839     | Bindings | Rust/WASM. Hermes WASM support limited.                   | Not viable on RN      |

**Decision (superseded 2026-08-16):** Two-tier physics, both tiers first-party and zero-dep. Built-in
AABB detection in `@flare-engine/physics`; rigid-body response in `@flare-engine/dynamics` (OBB
contact manifolds + sequential-impulse solver), lifted from a real consumer rather than wrapping
planck.js. **No planck.js dependency or peer dependency was ever added**, and none is planned:
`dynamics` is the rigid-body answer, not a stopgap (owner decision, 2026-11-12, #67). This
paragraph is the single source for that decision; other docs link here.

---

## Audio Options Evaluated

| Library                | DL/week | Approach                                    | Verdict                    |
| ---------------------- | ------- | ------------------------------------------- | -------------------------- |
| react-native-audio-api | 30K     | Web Audio API, native C++, Software Mansion | Best — low latency, native |
| expo-av                | —       | Expo managed, higher latency                | Not game-oriented          |
| react-native-sound     | —       | Community, aging                            | Deprecated direction       |

**Decision:** `react-native-audio-api` as peer dep. Web Audio API gives `AudioBufferSourceNode.start()` for lowest latency JS playback. Same team as Reanimated. An **optional** peer since ADR-0010: the engine never imports it, and as a required peer npm and bun installed and autolinked it into every app, audio or not.

---

## Skia Rendering Capabilities Detail

### Atlas API

```tsx
<Atlas
  image={texture} // SkImage — sprite sheet
  sprites={sprites} // SkRect[] — source rectangles
  transforms={xforms} // RSXform[] — pos/rot/scale per sprite
  colors={colors} // Optional tinting per sprite
/>
```

- `useRSXformBuffer` — worklet on UI thread, zero FFI cost. **Flare does not use this.** It is
  listed here as a Skia capability, not as a description of Flare's render path — the engine builds
  its transforms on the JS thread and batches through `drawAtlas`. See
  [architecture.md](architecture.md) § Rendering Pipeline. (Noted 2026-09-08 after this line was
  read as a Flare claim.)
- `useRectBuffer` — animate source rectangles (sprite animation)
- `useTexture` — create GPU textures from React elements
- Single GPU draw call regardless of sprite count

### Picture API (Immediate Mode)

```tsx
const picture = usePicture((canvas) => {
  canvas.drawCircle(x, y, r, paint);
  // dynamic draw commands each frame
});
return <Picture picture={picture} />;
```

Best for particles and dynamic entity counts.

### Available Skia Effects for Games

| Game effect       | Skia API                                   |
| ----------------- | ------------------------------------------ |
| Tint              | `<BlendColor color="red" mode="multiply">` |
| Hit flash (white) | `<BlendColor color="white" mode="srcIn">`  |
| Grayscale         | `<ColorMatrix matrix={grayscaleMatrix}>`   |
| Outline           | `Skia.RuntimeEffect.Make(skslShader)`      |
| Colorblind modes  | `<ColorMatrix matrix={protanopiaMatrix}>`  |

---

## Storage for Game Saves

| Library           | DL/week | Stars | Approach                                                |
| ----------------- | ------- | ----- | ------------------------------------------------------- |
| react-native-mmkv | 784K    | 8.3K  | Synchronous C++ KV store, ~30x faster than AsyncStorage |

MMKV is the standard for game save data on RN. Synchronous reads mean no async loading screens for save files.

---

## Build Tooling Decisions

| Tool       | Role                     | Why chosen                                            |
| ---------- | ------------------------ | ----------------------------------------------------- |
| Bun        | Runtime, PM, test runner | Fast, built-in test runner, Zig-based                 |
| Turborepo  | Monorepo orchestrator    | Simple, fast, works with Bun                          |
| Biome      | Lint + format            | Single Rust binary, ~100x faster than ESLint+Prettier |
| tsdown     | Package bundler          | Rolldown-based; dual CJS+ESM + .d.ts generation       |
| Changesets | SemVer versioning        | Manual control, lockstep (`fixed`) across the scope   |
