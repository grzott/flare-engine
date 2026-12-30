<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/assets/readme/wordmark-on-dark.svg">
    <img alt="Flare Engine" src="docs/assets/readme/wordmark-on-light.svg" width="420">
  </picture>
</h1>

<p align="center"><strong>Open-source 2D engine for React Native and the web</strong></p>

<p align="center">
  <a href="https://github.com/grzott/flare-engine/actions/workflows/ci.yml"><img src="https://github.com/grzott/flare-engine/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="https://www.npmjs.com/package/@flare-engine/engine"><img src="https://img.shields.io/npm/v/@flare-engine/engine" alt="npm"></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-Apache--2.0-blue" alt="License: Apache-2.0"></a>
  <a href="./tsconfig.base.json"><img src="https://img.shields.io/badge/TypeScript-strict-3178c6" alt="TypeScript: strict"></a>
</p>

<p align="center">
  <a href="https://flareengine.dev/showcases/"><strong>Showcases</strong></a> ·
  <a href="https://flareengine.dev/guides/overview/"><strong>Docs</strong></a> ·
  <a href="https://flareengine.dev/getting-started/"><strong>Getting started</strong></a> ·
  <a href="https://github.com/grzott/flare-engine/discussions"><strong>Discussions</strong></a>
</p>

<p align="center">
  <a href="https://flareengine.dev/showcases/"><img src="docs/assets/readme/showcases.gif" alt="Three Flare demo games running in the browser: Overrun, Causeway and Reroute" width="720"></a>
</p>

Flare is a set of TypeScript packages for animation, particles, physics, gamification and small
games. The same code renders through [React Native Skia](https://wcandillon.github.io/react-native-skia/)
on phones and through CanvasKit in the browser. Use the whole engine, or take one package into the app
you already have.

**Try it in your browser, no install:** [flareengine.dev/showcases](https://flareengine.dev/showcases/)
runs four playable demos and five animations on the published packages.

## Quick start

```bash
npm create @flare-engine my-game   # templates: blank, topdown, shmup
cd my-game
npm run web
```

That opens the blank template in your browser. Pick a template with `-- --template <name>`; with
bun, use `bunx @flare-engine/create my-game` and `bun run web`. (`npm create flare-app` is a
different, unrelated package.)

### Run it on a phone

The templates are Expo apps with native modules (Skia, Reanimated), so on a phone a scaffolded app
runs in a [development build](https://docs.expo.dev/develop/development-builds/introduction/) via
`expo run:android` / `expo run:ios` (`npm run android` / `npm run ios` in the template). It does not
run in Expo Go: `npm run start` then pressing `a`/`i` red-screens with a missing-native-module
error.

On Windows, Android builds need the Android SDK's CMake 3.31.6 and Windows long paths enabled; the
scaffolded app's README has the steps.

### Add one package to an existing app

Gamification maths, with no renderer:

```bash
npm install @flare-engine/progression
```

```ts
import { createUpgradeTrack, resolveTier } from '@flare-engine/progression';

const track = createUpgradeTrack({ base: 500, growth: 1.5, cap: 10 });
const price = track.price(3); // 1688, i.e. round(500 * 1.5^3)
const tier = resolveTier([{ at: 1, tier: 'bronze' }, { at: 10, tier: 'silver' }], 5); // 'bronze'
```

Or animate a React component you already have:

```bash
npm install @flare-engine/ui-fx
```

```tsx
import { press, slide } from '@flare-engine/ui-fx/core';
import { FlareButton, FlareDiv, FlareProvider } from '@flare-engine/ui-fx/dom';
import type { ReactNode } from 'react';

const cardEnter = slide({ from: 'bottom' });
const pressed = press();

export function App(): ReactNode {
  return (
    <FlareProvider>
      <FlareDiv enter={cardEnter}>Slides in on mount</FlareDiv>
      <FlareButton type="button" press={pressed}>
        Press me
      </FlareButton>
    </FlareProvider>
  );
}
```

That is the React DOM entry of [`@flare-engine/ui-fx`](packages/ui-fx/README.md) (Beta). The same
presets run on React Native and react-native-web, and the snapshot effects (shatter, disintegrate,
dust) need one more component, the host; the package README has all three quickstarts.

Every package README carries its own example, and CI typechecks all of them.

## What you can build

<table>
  <tr>
    <td align="center" width="33%"><a href="https://flareengine.dev/showcases/physarum-network/"><img src="docs/assets/readme/physarum-network.jpg" alt="Physarum network animation" width="240"></a><br><sub><b>Physarum network</b> · slime-mould transport<br><code>@flare-engine/simulation</code></sub></td>
    <td align="center" width="33%"><a href="https://flareengine.dev/showcases/spacetime-lattice/"><img src="docs/assets/readme/spacetime-lattice.jpg" alt="Spacetime lattice animation" width="240"></a><br><sub><b>Spacetime lattice</b> · N-body merger<br><code>@flare-engine/simulation</code></sub></td>
    <td align="center" width="33%"><a href="https://flareengine.dev/showcases/nuclear-reaction/"><img src="docs/assets/readme/nuclear-reaction.jpg" alt="Nuclear reactor animation" width="240"></a><br><sub><b>Nuclear reactor</b> · emergent chain reaction<br><code>@flare-engine/ecs</code></sub></td>
  </tr>
  <tr>
    <td align="center"><a href="https://flareengine.dev/showcases/map/"><img src="docs/assets/readme/procedural-map.jpg" alt="Procedural map animation" width="240"></a><br><sub><b>Procedural map</b> · seeded cartography<br><code>@flare-engine/pathfinding</code></sub></td>
    <td align="center"><a href="https://flareengine.dev/showcases/logo/"><img src="docs/assets/readme/logo-reveal.jpg" alt="Logo reveal animation" width="240"></a><br><sub><b>Logo reveal</b> · hand-written shader<br><code>@flare-engine/postfx</code></sub></td>
    <td align="center"><a href="https://flareengine.dev/showcases/reroute/"><img src="docs/assets/readme/reroute.jpg" alt="Reroute tower-defense demo" width="240"></a><br><sub><b>Reroute</b> · playable tower defense<br><code>@flare-engine/pathfinding</code></sub></td>
  </tr>
</table>

Each tile opens the live demo. Most have a guide that rebuilds them from first principles.

## Why Flare

- **One codebase, two renderers.** React Native Skia on device, CanvasKit in the browser.
- **Take only what you need.** 43 tree-shakeable packages on a strict downward-only dependency graph,
  all on one lockstep version.
- **Built for the frame budget.** Zero-allocation hot paths, and sprites batched through Skia's Atlas
  API.
- **Gates, not promises.** CI typechecks every package README example, and a steady-state particle
  emitter that allocates fails the build.

## Platform status

| Platform                                                      | Status                     |
| ------------------------------------------------------------- | -------------------------- |
| React Native on a real Android device                         | verified                   |
| React Native on iOS                                           | not yet tested on a device |
| Web: desktop Chrome and Firefox, Android Chrome on a Pixel 7   | verified                   |
| Web: Safari and iOS Safari                                    | not yet verified           |

The React Native path requires the New Architecture (Reanimated 4). The browser runs are recorded in
the [manual test protocol](docs/plans/manual-test-protocol.md).

The packages need TypeScript 5.5 or later. `bun run check:ts-floor` typechecks every package's
published type declarations with TypeScript 5.5.

## Project status

**Open source since October 2026.** Every `@flare-engine/*` package is public on npm, and releases
from `0.4.5` on are published from CI with npm provenance.

- 43 scoped `@flare-engine/*` packages, scaffolder included, versioned in **lockstep**: one shared
  version across the whole scope, cut together with Changesets.
- Real consumers, not just a workspace: the demos on [flareengine.dev](https://flareengine.dev) run on
  the published packages in the browser, and Pan Tvardowski, a private, unreleased game in alpha,
  consumes the engine from npm on a real Android device.
- Not affiliated with [FLARE (flarerpg.org)](https://flarerpg.org), a separate action-RPG game
  engine. This project is the `@flare-engine/*` TypeScript packages for React Native and the web.
- Roadmap: [docs/plans/roadmap.md](docs/plans/roadmap.md)

## How this is built

Flare is built with an **AI-directed agent workflow**: the implementation is written by coding
agents, and the architecture, decisions, gates and review are the author's. Scoped builder agents
work from a written queue and are instructed never to commit; the coordinating session does, after
the gate. Where that work can go is enforced in the harness, not by convention: an agent's push is
refused unless it targets a `claude/*` branch, and `main` takes changes only through pull requests
whose `ci` and `risk-gate` checks pass. A pull request that moves the public API, a manifest, the
harness, a workflow, a licence or the gate itself, or changes the source of a package that handles
save data or purchases, is held until the owner approves it
([risk-policy.json](.github/risk-policy.json)). A gate is only accepted once it has been proven able
to fail.

This is stated because it changes how to read the repository: the commit history is dense, and the
docs are unusually explicit about their own past errors. Both are artifacts of the method. It is not
code generated from a prompt and shipped unread; the engineering is in the decisions, the contracts
and the verification. See [CONTRIBUTING.md](CONTRIBUTING.md#how-this-is-built) for what that means
for a contributor.

## Packages

43 packages on one version. Each name opens the package README.

### Start here

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/engine`](packages/engine/README.md) | shipping | `createGame()` convenience + umbrella re-exports |
| [`@flare-engine/react`](packages/react/README.md) | shipping | `<GameView>`, hooks, `<VirtualJoystick>`, `<VirtualButton>`, `<LoadingScreen>` |
| [`@flare-engine/render-web`](packages/render-web/README.md) | shipping | Web analog of `react` — composes `render` + `postfx` via CanvasKit-WASM |
| [`@flare-engine/create`](packages/create/README.md) | shipping | `npm create @flare-engine` — blank / topdown / shmup templates |
| [`@flare-engine/cli`](packages/cli/README.md) | shipping | `flare pack-atlas`, `flare tiled-to-flare`, `flare new` |

<details>
<summary><b>The other 38 packages, by area</b></summary>

### Core and ECS

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/math`](packages/math/README.md) | shipping | Vec2, Rect, Transform, Mat3, Color, Penner easings, seeded RNG, intersections |
| [`@flare-engine/events`](packages/events/README.md) | shipping | Type-safe `EventEmitter` and `Signal` |
| [`@flare-engine/core`](packages/core/README.md) | shipping | `GameLoop`, `Clock`, `AppLifecycle`, `ScreenManager`, coroutines, pool |
| [`@flare-engine/ecs`](packages/ecs/README.md) | shipping | ECS with numeric entities, Map-backed components and bitmask-matched queries — `World`, `Query`, systems, prefabs, FSM |
| [`@flare-engine/scene`](packages/scene/README.md) | shipping | `SceneManager`, lifecycle, fade/slide transitions |
| [`@flare-engine/input`](packages/input/README.md) | shipping | `InputManager`, pointer/touch, gestures, joystick/button state |
| [`@flare-engine/assets`](packages/assets/README.md) | shipping | `AssetManager`, TexturePacker/Aseprite parser, procedural atlas |
| [`@flare-engine/audio`](packages/audio/README.md) | shipping | `AudioManager`, `SFXPool`, music crossfade, channels |

### Rendering and motion

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/render`](packages/render/README.md) | shipping | Skia Atlas `SpriteBatch`, `Camera2D`, sprite effects, BMFont text |
| [`@flare-engine/postfx`](packages/postfx/README.md) | shipping | Skia RuntimeEffect stack: CRT, bloom, vignette, grayscale-flash |
| [`@flare-engine/particles`](packages/particles/README.md) | shipping | Pooled emitters, immediate-mode Skia rendering |
| [`@flare-engine/shapes`](packages/shapes/README.md) | shipping | Procedural 2D shape primitives + SVG path escape hatch — prototype without art |
| [`@flare-engine/animation`](packages/animation/README.md) | shipping | Sprite animator, tweens (Penner easings), springs, timelines |
| [`@flare-engine/ui`](packages/ui/README.md) | shipping | Skia-free UI kit: Panel / Button / Label / List / Modal / HUDBar + focus nav |
| [`@flare-engine/ui-fx`](packages/ui-fx/README.md) | beta — no production consumer | Enter, exit and press animations for an app's own React Native, react-native-web and React DOM components: lists, modals, toasts, tooltips, and snapshot effects such as shatter and disintegrate |

### Worlds and simulation

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/dynamics`](packages/dynamics/README.md) | shipping | 2D rigid bodies — OBB contact manifolds, sequential-impulse solver, friction |
| [`@flare-engine/physics`](packages/physics/README.md) | shipping | AABB `CollisionWorld`, spatial index, raycasting |
| [`@flare-engine/simulation`](packages/simulation/README.md) | shipping | N-body gravity, Verlet/leapfrog integrators, wave-packet ripple pool |
| [`@flare-engine/pathfinding`](packages/pathfinding/README.md) | beta — no production consumer | A\* grid + JPS + convex-polygon navmesh (no flow fields). A\* and JPS share the no-corner-cutting rule; JPS delegates to A\* on weighted grids — see the package README |
| [`@flare-engine/tilemap`](packages/tilemap/README.md) | shipping | Tiled `.tmj` + LDtk parsers, culled renderer, collider extraction |
| [`@flare-engine/dialogue`](packages/dialogue/README.md) | shipping | Branching dialogue graph, runtime evaluator |

### Gamification and monetization

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/progression`](packages/progression/README.md) | shipping | Upgrade tracks, pity-aware drop tables, unlock DAG, tier + collectible registry |
| [`@flare-engine/achievements`](packages/achievements/README.md) | shipping | Interface + no-op + in-memory / storage-backed providers; platform adapters post-launch |
| [`@flare-engine/leaderboards`](packages/leaderboards/README.md) | shipping | Interface + no-op + in-memory provider (`createMemoryLeaderboards`); platform adapters post-launch |
| [`@flare-engine/analytics`](packages/analytics/README.md) | shipping | Interface + no-op + in-memory + console providers; vendor adapters post-launch |
| [`@flare-engine/iap`](packages/iap/README.md) | shipping | Interface + no-op provider + `ProductCatalog` + `EntitlementStore` + content gates |
| [`@flare-engine/iap-revenuecat`](packages/iap-revenuecat/README.md) | shipping | Concrete RevenueCat `IAPProvider` adapter (lazy `react-native-purchases`) |
| [`@flare-engine/ui-shop`](packages/ui-shop/README.md) | shipping | `ShopScreen` + `PaywallModal` + `RestorePurchasesButton` consuming `IAPContext` |

### App services

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/storage`](packages/storage/README.md) | shipping | Typed KV persistence — MMKV / IndexedDB / memory adapters |
| [`@flare-engine/errors`](packages/errors/README.md) | shipping | Error boundary + structured crash payload + pluggable transport |
| [`@flare-engine/a11y`](packages/a11y/README.md) | shipping (light) | Reduced-motion + contrast tokens (screen-reader deferred) |
| [`@flare-engine/haptics`](packages/haptics/README.md) | shipping | `HapticsProvider` interface + Noop / Expo / Web-Vibration providers + context |
| [`@flare-engine/localization`](packages/localization/README.md) | shipping | String tables, ICU plurals, locale resolution |
| [`@flare-engine/deep-links`](packages/deep-links/README.md) | shipping | URL → scene router, history API, `Linking` integration |
| [`@flare-engine/share`](packages/share/README.md) | shipping | `captureScreenshotAsync()` + Web Share API + `expo-sharing` fallback |

### Testing and debugging

| Package | Status | Description |
| --- | --- | --- |
| [`@flare-engine/testing`](packages/testing/README.md) | shipping | Deterministic fake clock, test world, mock input, scene snapshots |
| [`@flare-engine/debug`](packages/debug/README.md) | shipping | FPS widget, stats, time controls, overlay |
| [`@flare-engine/devtools`](packages/devtools/README.md) | shipping | Entity inspector + time scrub + pause/step (broader profiling post-launch) |

Full API contracts live in [docs/design/api-specs.md](docs/design/api-specs.md).

</details>

## Architecture

43 scoped `@flare-engine/*` packages with strict downward-only dependencies: a package may depend only
on an equal-or-lower tier, never a higher one (see [AGENTS.md](AGENTS.md)). Every package shares one
lockstep version, is tree-shakeable, and builds to dual CJS+ESM with `.d.ts`. The layer diagram and
the tier of every package live in
[docs/design/architecture.md](docs/design/architecture.md#layer-diagram), the single source of truth;
`scripts/check-deps-tiers.mjs` enforces it.

## Contributing

From a clone of this repository:

```bash
bun install
bun run build
bun run test
```

`bun packages/create/src/bin.ts my-game` runs the scaffolder from source. Read
[CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request.

<details>
<summary><b>Tech stack</b></summary>

| Area               | Choice                                                                                             |
| ------------------ | -------------------------------------------------------------------------------------------------- |
| Runtime            | [Bun](https://bun.sh)                                                                              |
| Monorepo           | [Turborepo](https://turbo.build)                                                                   |
| Lint + Format      | [Biome](https://biomejs.dev)                                                                       |
| Build              | [tsdown](https://tsdown.dev) (dual CJS/ESM + `.d.ts`)                                              |
| Test               | Bun test                                                                                           |
| Commits            | Conventional Commits (commitlint + Husky)                                                          |
| Versioning         | [Changesets](https://github.com/changesets/changesets) (lockstep — one shared version across every `@flare-engine/*` package) |
| Rendering (native) | [`@shopify/react-native-skia`](https://wcandillon.github.io/react-native-skia/)                       |
| Rendering (web)    | CanvasKit WASM                                                                                     |
| Audio              | [`react-native-audio-api`](https://github.com/software-mansion/react-native-audio-api) / Web Audio |

Tooling rationale: see the Tooling section of [docs/design/architecture.md](docs/design/architecture.md).

</details>

## Documentation

- [flareengine.dev](https://flareengine.dev) — guides, concepts and live showcases
- [CHANGELOG.md](CHANGELOG.md) — what changed, per lockstep release
- [AGENTS.md](AGENTS.md) — conventions, commands, architecture summary
- [CONTRIBUTING.md](CONTRIBUTING.md) — how to contribute
- [docs/README.md](docs/README.md) — full documentation index
- [docs/design/](docs/design/) — architecture, API specs, dependencies, ecosystem
- [docs/plans/roadmap.md](docs/plans/roadmap.md) — roadmap
- [docs/references/](docs/references/) — benchmarks, CanvasKit parity, CLI tooling

## Support

Flare has one maintainer. Support is **best-effort, and there is no SLA**:

- **Issues** are triaged on a roughly weekly cadence. Reports with a minimal reproduction get looked at first.
- **Pull requests** are welcome, and review may be slow. For anything larger than a bug fix, open an issue first so the design can be agreed before you write the code.
- **Security** reports follow [SECURITY.md](SECURITY.md) — please don't open a public issue for a vulnerability.

This is stated up front so expectations are set: quiet stretches are normal for a project this size and are not a sign it has been abandoned.

## License

[Apache-2.0](./LICENSE)

Published versions `0.1.0`–`0.2.1` were released under MIT and remain MIT on npm; `0.3.0` and later are Apache-2.0.
