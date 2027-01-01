# @flare-engine/scene

## 0.5.4

### Patch Changes

- 589be6b: `SceneManager` now keeps `onExit` and `onEnter` in balance when `push()` calls overlap, and an `onPreload` that throws no longer blocks an animated `go()`.

  Before, two `push()` calls made while the first was still preloading gave the current scene `onExit` twice, and the scene that landed first got no `onExit` when the second landed on it. A `pop()` during a preload left the scene it revealed without an `onExit` too. Now a covered scene gets one `onExit` until it is entered again, and a scene that a push lands on gets `onExit` first. When several pushes over one scene reject, that scene gets `onEnter` once.

  Before, an `onPreload` that threw, instead of returning a rejected promise, made an animated `go()` reject and left its target pending, so every later `push()` and `pop()` was ignored until the next `go()` or `destroy()`. Now a throw is handled like a rejection: the error is logged with `console.error` when `__DEV__` is set, and the target is entered once the fade-out ends.

  - @flare-engine/ecs@0.5.4
  - @flare-engine/math@0.5.4
  - @flare-engine/render@0.5.4

## 0.5.3

### Patch Changes

- 376afbb: `SceneManager.push()` now ignores a scene that is already on the stack.

  Before, a `push()` of a stacked scene put the same instance on the stack a second time, unless the earlier `push()` was made in the same tick. A later `pop()` then gave that scene `onExit` and `onDestroy` and left it as the current scene, where it kept getting `onUpdate` and `onDraw`. The scene below got no `onEnter` until a second `pop()`. A pause button tapped on two frames was enough to reach this.

  Now such a `push()` adds nothing, whether the scene is on top of the stack or lower in it: no scene gets a lifecycle call, `stackSize` and `current` are unchanged, and the call's `data` and `options` are not used. It logs a warning with `console.warn` when `__DEV__` is set.

  What this changes for existing code: a `push()` of a stacked scene no longer runs that scene's `onEnter` again, so it can no longer be used to hand new data to a scene that is already showing. To return to a scene lower on the stack, use `pop()`, which passes `options.data` to the scene it reveals. To start a scene again from a fresh instance, use `go()`.

  - @flare-engine/ecs@0.5.3
  - @flare-engine/math@0.5.3
  - @flare-engine/render@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `SceneManager` now handles `go()`, `push()` and `destroy()` calls that overlap a scene still being loaded. With no transition set, which is the default, or with no current scene, `go()` and `push()` wait for the target's `onPreload` and then enter it, and until now nothing checked that the target was still wanted. Every call waits at least one microtask, so two calls made without awaiting the first were enough, as when React StrictMode runs an effect twice or a button is tapped twice.

  - **`go()` after `go()`.** The later call wins. The earlier target gets `onDestroy` and never `onInit` or `onEnter`, as a target superseded during a fade-out already did. Before, both scenes ended on the stack. `go()` to the same name twice entered one instance twice, the first time before its `onInit` when `onPreload` was asynchronous; it now builds a fresh instance for the second call, so `onPreload` runs once for each.
  - **`destroy()` during a load.** The scene being loaded gets `onDestroy` and is not entered. Before, it was initialized and entered on the destroyed manager once its preload resolved.
  - **`go()` or `destroy()` during a `push()`.** The pushed scene gets `onDestroy` and is not put on the stack. If the scene below is still current when the preload settles, as it is while an animated `go()` fades out, it gets `onEnter()` with no data to balance the `onExit` the push gave it.
  - **`push()` of a scene that is still loading.** The second call adds nothing: it settles when that load does, and its `data` and `options` are not used. Before, the scene below got `onExit` twice and the pushed scene was entered twice, once before its `onInit`, and was on the stack twice.
  - **`push()` twice in one tick of a scene that is already initialized.** The same rule holds for a scene popped with `keep: true`, as when a pause button is tapped twice: the second call adds nothing and settles after the first has entered the scene. Before, the scene below got `onExit` twice and the kept scene was entered twice and was on the stack twice.

  A superseded call still resolves, or rejects with the `onPreload` error, when its preload settles. Calls that are awaited one after the other behave as before.

  One order changes for calls that overlap and both land. A scene's `onInit` now runs immediately before its own `onEnter`, so another call's `onInit` no longer runs between the two. `go('game')` followed in the same tick by an overlay `push('hud')` called `onInit` on both scenes and then `onEnter` on both; it now runs `game` `onInit` and `onEnter`, then `hud` `onInit` and `onEnter`. The same holds for a `push()` made from a scene's `onInit` and for two `push()` calls of different scenes. The stack ends the same.

  A scene is no longer drawn after its own `onUpdate` took it off the stack. `go()` with no transition, or `pop()`, called from `onUpdate` destroys the scene at once, and the manager then called `onDraw` on it in the same `update()`. `onDraw` is now skipped for a scene that is no longer at its place on the stack. A scene that started a `push()` or an animated `go()` is still on the stack and is still drawn.

  <!-- symbols-ok: onPreload, onInit, onEnter, onExit, onDestroy, onUpdate, onDraw -->

- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/ecs@0.5.2
  - @flare-engine/render@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/ecs@0.5.1
- @flare-engine/math@0.5.1
- @flare-engine/render@0.5.1

## 0.5.0

### Patch Changes

- bc4e664: **Fixed:** an instant `SceneManager.go()` or a `push()` whose target's `onPreload` rejects still
  rejects with that error, and now leaves the manager retryable. The target gets `onDestroy` and is
  dropped, so the next `go()` / `push()` of its name builds a fresh instance and runs `onPreload` →
  `onInit` → `onEnter`; previously the retry skipped `onPreload` and `onInit`. After a rejected
  non-overlay `push()` the scene below gets `onEnter()` with no data, balancing the `onExit` the push
  gave it; previously it stayed exited and the retry exited it a second time. A rejected overlay
  `push()` gives the scene below no call. An animated `go()` is unchanged.
- Updated dependencies [a676668]
- Updated dependencies [6dd0c9d]
- Updated dependencies [8c4ae4f]
- Updated dependencies [43f951f]
- Updated dependencies [737bb89]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [1d64629]
- Updated dependencies [cd21f4b]
  - @flare-engine/ecs@0.5.0
  - @flare-engine/math@0.5.0
  - @flare-engine/render@0.5.0

## 0.4.19

### Patch Changes

- 8e3dd85: `SceneManager.go()` called from a scene's `onEnter` now takes effect under an animated transition.
  When the scene entered at the end of a fade-out called `go(name)` from its `onEnter`, the manager
  started its fade-in over the fade-out that call had just begun, so the new target was never entered
  and stayed pending: `push()` and `pop()` were then ignored. The fade-out to the new target now
  runs — the scene that redirected stays current until it ends, then gets `onExit` and `onDestroy`,
  and the target gets `onInit` and `onEnter` with the data passed to that `go()`.

  Likewise, an instant `go()` (after `setTransition(noneTransition())`) or a `destroy()` made from
  that `onEnter` no longer leaves a fade-in running. No exported symbol or signature changes.

- Updated dependencies [7662231]
- Updated dependencies [ab40c8f]
- Updated dependencies [193822a]
- Updated dependencies [f7b0b67]
  - @flare-engine/math@0.4.19
  - @flare-engine/render@0.4.19
  - @flare-engine/ecs@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/ecs@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/render@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [a78517b]
  - @flare-engine/render@0.4.17
  - @flare-engine/ecs@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/ecs@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render@0.4.16

## 0.4.15

### Patch Changes

- Updated dependencies [12d1b36]
  - @flare-engine/render@0.4.15
  - @flare-engine/ecs@0.4.15
  - @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- Updated dependencies [ea64817]
- Updated dependencies [dc99446]
  - @flare-engine/ecs@0.4.14
  - @flare-engine/math@0.4.14
  - @flare-engine/render@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [28b1b40]
- Updated dependencies [b12959f]
  - @flare-engine/render@0.4.13
  - @flare-engine/ecs@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- 8cd3c55: `SceneManager.push()` and `pop()` called while an animated `go()` is still fading out are now ignored, with a one-time dev warning per manager. Before, a `push` of the pending scene entered it without `onInit`, and the scene was then destroyed and initialized again when the fade-out ended; a `pop` after that push destroyed the pending scene, which was still initialized and entered afterwards; and a `pop` of an older scene with the same name could leave the pending scene without `onDestroy` once a later `go()` superseded it. Both calls work again as soon as the target scene has entered.
- Updated dependencies [9a25896]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
- Updated dependencies [14ea816]
- Updated dependencies [240fa90]
- Updated dependencies [e49f0fc]
- Updated dependencies [115ad3a]
- Updated dependencies [47dd32f]
- Updated dependencies [8f3b7c0]
- Updated dependencies [43f814f]
- Updated dependencies [2e9cc63]
  - @flare-engine/ecs@0.4.12
  - @flare-engine/math@0.4.12
  - @flare-engine/render@0.4.12

## 0.4.11

### Patch Changes

- 5d358de: `SceneManager`: a `go()` issued while an animated `go()` is still fading out now destroys the
  superseded target (`onDestroy`, never `onInit` / `onEnter`) and drops it from the cache, so a later
  `push()` or `go()` of that name builds and initializes a fresh instance instead of reviving an
  uninitialized one. `destroy()` does the same to a pending target. An instant `go()` now ends any
  transition in progress: a pending fade-out is cancelled, so the stale target can no longer replace
  the new scene, and a running fade-in stops.
- 4328873: Internal refactor: `SceneManager` now tears the scene stack down through one private helper instead of four copies of the same loop, and an instant `go()` no longer walks the already-emptied stack a second time. Lifecycle order and exports are unchanged.
  - @flare-engine/ecs@0.4.11
  - @flare-engine/math@0.4.11
  - @flare-engine/render@0.4.11

## 0.4.10

### Patch Changes

- Updated dependencies [89cc4cc]
- Updated dependencies [30fba17]
- Updated dependencies [1d79926]
- Updated dependencies [d2339b2]
  - @flare-engine/ecs@0.4.10
  - @flare-engine/render@0.4.10
  - @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- ccf09e0: `SceneManager.push(name, data?, options?)` takes a `ScenePushOptions` with `overlay?: boolean`. An
  overlay scene is updated and drawn after the scene below instead of replacing it: the scene below
  gets no `onExit` on the push and no `onEnter` on the matching `pop()`, and nested overlays update
  and draw bottom-up (each scene `onUpdate` then `onDraw`). A transition started while an overlay is
  up keeps driving the whole live stack. A plain `push` (no options, `{}` or `{ overlay: false }`) is
  unchanged. `update()` stays allocation-free: it walks the existing stack from the lowest scene not
  under an overlay, tracked by a parallel flag array kept in lockstep with the stack.
- 7622c15: `SceneManager.pop(options?)` takes a `ScenePopOptions` with `keep?: boolean` and `data?: unknown`.
  With `keep: true` the popped scene gets `onExit` only and stays initialized, so the next `push` of
  its name goes straight to `onEnter` instead of re-running `onPreload` → `onInit`; a later `go()`
  (instant or animated) or `destroy()` still calls `onDestroy` on a kept scene that was never pushed
  again, and `go()` to the kept name restarts it from a fresh instance. `data` is forwarded to the
  revealed scene's `onEnter`, as `go` and `push` already do; it is dropped when the popped scene was
  an overlay, which gives the scene below no `onEnter`. A plain `pop()` (no options, `{}` or
  `{ keep: false }`) is unchanged: `onExit` + `onDestroy`, then `onEnter()` below.
  - @flare-engine/ecs@0.4.9
  - @flare-engine/math@0.4.9
  - @flare-engine/render@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/ecs@0.4.8
- @flare-engine/math@0.4.8
- @flare-engine/render@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/ecs@0.4.7
- @flare-engine/math@0.4.7
- @flare-engine/render@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/ecs@0.4.6
- @flare-engine/math@0.4.6
- @flare-engine/render@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/ecs@0.4.5
  - @flare-engine/math@0.4.5
  - @flare-engine/render@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/ecs@0.4.4
- @flare-engine/math@0.4.4
- @flare-engine/render@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/ecs@0.4.3
- @flare-engine/math@0.4.3
- @flare-engine/render@0.4.3

## 0.4.2

### Patch Changes

- Updated dependencies [785a3b2]
  - @flare-engine/render@0.4.2
  - @flare-engine/ecs@0.4.2
  - @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/ecs@0.4.1
- @flare-engine/math@0.4.1
- @flare-engine/render@0.4.1

## 0.4.0

### Patch Changes

- 6d6668c: PF-7: settle the published surface of `react`, `scene` and `storage` before the 0.4.0 freeze. Per ADR-0004.

  - `GameView`'s `safeArea` prop: the shipped JSDoc and API spec already promised a zero-insets
    fallback when no `<SafeAreaProvider>` ancestor is mounted, but the code called
    `useSafeAreaInsets()` unconditionally, which throws in that exact situation — so the fallback
    never existed and an app trusting the docs got a blank screen and a stack trace. `GameView` now
    reads `useContext(SafeAreaInsetsContext)` directly (still called unconditionally, per the hook
    rules) and falls back to `{ top: 0, right: 0, bottom: 0, left: 0 }` when it is `null` or when
    `safeArea` is supplied explicitly. `useSafeAreaInsets` is no longer called.
  - `SceneFactory` is now `(world: World, camera: Camera2D) => Scene` instead of `() => Scene`.
    `SceneManager` always overwrote `scene.world`/`scene.camera` after calling the factory, so a
    factory that returned a real, pre-populated `World` — the only shape the published `Scene`
    interface's required `world`/`camera` fields allow without a forbidden `null!` — silently lost
    it. The manager now passes the `World`/`Camera2D` it created into the factory instead. A
    zero-argument `() => Scene` factory remains assignable to `SceneFactory`, so existing factories
    that build their own world/camera are unaffected.
  - `DocumentStore.load()` never persists over a document it could not read. Previously, a stored
    version newer than the app's (store rollback, side-loaded APK, staged-rollout revert) or a
    throwing consumer migration fell into the same silent-fallback path as corrupt JSON — returning
    `parse(undefined)` **and writing it back to the adapter**, destroying a well-formed document that
    a newer build could otherwise have read. `load()` now persists the fallback only when the stored
    data was never a valid envelope to begin with (bad JSON, wrong shape); on a migration failure it
    returns the fallback for that call only and leaves the stored bytes untouched, so reinstalling a
    build that can read the document recovers it. `load()` still never throws. Two things this does
    NOT change, on purpose: the caller has no signal that its data survived versus was truly absent
    (a reason channel was considered and deferred — more design than this row holds), and
    `createStorage.loadSlot` still throws in the equivalent case, so the two stores now deliberately
    diverge; see `api-specs.md` for the documented split.

- Updated dependencies [599cd30]
- Updated dependencies [da81c97]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [2afc6d9]
- Updated dependencies [0ef1aec]
  - @flare-engine/render@0.4.0
  - @flare-engine/math@0.4.0
  - @flare-engine/ecs@0.4.0

## 0.3.1

### Patch Changes

- 1645606: Fix scene activation stall: extract `_finishOutPhase()` from `_updateTransition`, add a generation token so superseded `go()` settle handlers bail early, and re-drive activation from the surviving settle handler so the scene activates even when `update()` has stopped.
- Updated dependencies [1645606]
- Updated dependencies [1645606]
  - @flare-engine/ecs@0.3.1
  - @flare-engine/render@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

### Patch Changes

- c9325ac: scene: fix restart building stale World/Camera2D, fix transition path skipping onPreload await, add dev-mode warning for unknown scene names.

  `go(sameScene)` now destroys and evicts the current instance before calling `_getOrCreate`, so restart always produces a fresh `World` and `Camera2D`. The transition path starts `onPreload` concurrently with the fade-out and holds at end-of-out until the Promise resolves before calling `onInit`/`onEnter` — matching the instant path's existing `await` semantics. Calling `go(unknownName)` emits a `console.warn` listing the unknown name and all registered scene names when `__DEV__` is true.

- Updated dependencies [6a10aa9]
- Updated dependencies [47ad74f]
- Updated dependencies [e271eb2]
- Updated dependencies [3ab5f93]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
- Updated dependencies [938ef11]
  - @flare-engine/math@0.3.0
  - @flare-engine/ecs@0.3.0
  - @flare-engine/render@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Updated dependencies []:
  - @flare-engine/render@0.2.1
  - @flare-engine/ecs@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
