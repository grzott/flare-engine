# @flare-engine/animation

## 0.5.4

### Patch Changes

- @flare-engine/assets@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/assets@0.5.3
- @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `updateTweens` now copes with an `onComplete` callback that calls `clearTweens` on the manager being updated, for example to drop every tween when a fade-out ends. It wrote the completed tween's slot after the callback had emptied the list. With the completing tween anywhere but first, the list was left with empty slots and the next `updateTweens` threw a `TypeError`; a tween chained with `chainTween` was put back into the cleared list; and a tween the callback added after clearing was dropped when the completing tween was first. The list now holds what the callback left: nothing, or the tweens it added. A clear from a callback also ends that `updateTweens` call, so every tween the callback added after the clear is first updated by the next call. An `addTween` from a callback that does not clear is unchanged: that tween is updated in the same call.

  `tickStepSequence` and `updateAnimator` ignore a `dt` that is not finite: they return the current step or frame and change nothing. `Infinity` made `tickStepSequence`, and `updateAnimator` on a looping animation, never return. `NaN` was stored in `elapsed`, where it stays whatever is added to it. One case is kept: `updateAnimator` with `Infinity` on a non-looping animation still ends it on its last frame.

  A `NaN` duration is no longer accepted where a duration must be above 0. `periodicTween`, `createStepSequence` and `createTimedModifier` throw for it, and `updateAnimator` throws for a `NaN` `frameDuration`, each with the error it already had for 0 and negative values. `Infinity` is still accepted: an infinite step holds the sequence on that step and an infinite modifier never runs out.

  A tween whose `duration` is `NaN` now completes on its first `updateTween`, like one with a zero or negative duration: its value is `to`, `done` is set and `onComplete` runs. Before, `updateTween` returned `NaN` for it and did not complete it.

  <!-- symbols-ok: onComplete, frameDuration, TypeError, NaN, Infinity -->

- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/assets@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/assets@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [0f940e0]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/assets@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/assets@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/assets@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [4ccd239]
  - @flare-engine/assets@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/assets@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/assets@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/assets@0.4.14
- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
  - @flare-engine/assets@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- e514b36: `spring(value, target, config)` now throws a `RangeError` naming the field when `mass` is not above 0, `stiffness` or `damping` is negative, or any of the three is `NaN` or infinite. Before, these were accepted, and `updateSpring` then produced `NaN`, a value that ran away without bound, or (with `stiffness: 0`) motion that ignored the damping or never moved; none of them ever gave a usable spring. `stiffness: 0` and `damping: 0` are still valid. Only the config passed to `spring()` is checked: later edits to `s.config` are not, so `updateSpring` stays check-free.
- Updated dependencies [750248a]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/assets@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- 8138538: `updateSpring` advances with the exact damped-oscillator solution instead of one semi-implicit
  Euler step of the whole `dt`, so a clamped 0.25 s hitch frame no longer blows a default spring up
  (one such frame carried a displacement of 1 to −5.25 and the series diverged; now the spring's
  energy never grows, so a spring released from rest stays within its starting displacement) and n
  steps of `dt` equal one step of n·`dt`. Trajectories at
  ordinary frame rates differ slightly from the old Euler steps; settle thresholds and `atRest`
  behaviour are unchanged.
- 2689999: `tween()` without an `easing` argument now defaults to `linear` from `@flare-engine/math` instead of a module-private copy of the same function, so `tween(0, 1, 1).easing === linear` holds. Values are unchanged. The `chainTween` JSDoc now states that only `TweenManager` / `updateTweens` follows the chain and `updateTween` does not, and the `updateTween` JSDoc no longer claims to advance to a chained tween; that behaviour is unchanged.
  - @flare-engine/assets@0.4.11
  - @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/assets@0.4.10
- @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/assets@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/assets@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/assets@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/assets@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/assets@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/assets@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/assets@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/assets@0.4.2
- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/assets@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0
  - @flare-engine/assets@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/assets@0.3.1
- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 076651e: input-validation + prototype-safety hardening: hang guards (throw on non-positive frameDuration/maxPolyphony/fixedDt), Object.hasOwn prototype-safe lookups in dialogue graph/runner and localization manager/format, re-entrancy fixes for clock tickSchedules (splice-by-indexOf), coroutine update (undefined guard), and AppLifecycle background idempotency.
- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [b113ca3]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [a920170]
  - @flare-engine/math@0.3.0
  - @flare-engine/assets@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/assets@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Add step-sequence cursor and `TimedModifier`.

## 0.1.0

### Minor Changes

- Initial release.
