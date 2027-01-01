# @flare-engine/testing

## 0.5.4

### Patch Changes

- @flare-engine/assets@0.5.4
- @flare-engine/core@0.5.4
- @flare-engine/ecs@0.5.4
- @flare-engine/input@0.5.4
- @flare-engine/math@0.5.4
- @flare-engine/render@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/assets@0.5.3
- @flare-engine/core@0.5.3
- @flare-engine/ecs@0.5.3
- @flare-engine/input@0.5.3
- @flare-engine/math@0.5.3
- @flare-engine/render@0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: `serializeScene` now copies component data. A snapshot held the world's own component objects, so when a system changed a component in place, every earlier snapshot of that world changed with it, and `snapshotsEqual` on a before and an after snapshot of the same world returned `true`. A snapshot now keeps the values it was taken with.

  The copy covers plain objects, arrays and typed arrays (a `Buffer` included), at any depth. A function, a class instance, a `Date`, a `Map` or a `Set` is still kept by reference. A value that refers to itself is copied with that shape.

  `snapshotsEqual` now compares values that refer to themselves. It walks each pair of objects once. Before, comparing two such values overflowed the stack unless both snapshots held the very same object, as two snapshots of one world did. Comparing data without such references is unchanged.

  <!-- symbols-ok: Date, Map, Set, Buffer -->

- 3fb709f: New `@flare-engine/testing/alloc` entry with `countAllocations`, a helper that returns how many heap objects a number of consecutive calls of a function create, for testing a hot path that is documented as zero-alloc. It runs under Bun only, because it reads JavaScriptCore's per-type object counts through `bun:jsc` (tested on Bun 1.3.11 and 1.4.5); the package root does not import it, so the other helpers are unaffected in other runners. Warm the path up first, then assert on a short window (200 calls by default). A long window can under-report, and an object the JIT removes because it never leaves its function is not counted (#750).
- Updated dependencies [260daea]
- Updated dependencies [7bcc3ba]
- Updated dependencies [7bcc3ba]
- Updated dependencies [260daea]
- Updated dependencies [260daea]
- Updated dependencies [1bd9f3f]
- Updated dependencies [5b58d0d]
  - @flare-engine/assets@0.5.2
  - @flare-engine/core@0.5.2
  - @flare-engine/ecs@0.5.2
  - @flare-engine/input@0.5.2
  - @flare-engine/render@0.5.2
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/assets@0.5.1
- @flare-engine/core@0.5.1
- @flare-engine/ecs@0.5.1
- @flare-engine/input@0.5.1
- @flare-engine/math@0.5.1
- @flare-engine/render@0.5.1

## 0.5.0

### Patch Changes

- a0c8c0f: **Fixed:** calling `end()` again on a `BenchSession` that has already restored `Math.random` is now
  a silent no-op. Previously the repeat call logged the "end() called out of order" `console.warn`,
  although nothing was out of order. An `end()` that really is out of order — another session's patch
  is installed on top — still warns and leaves `Math.random` untouched, and can still be called again
  later to restore.
- 52cbaf5: **Fixed:** `FakeClock.advance()` no longer runs a frame callback that an earlier callback in the
  same `advance()` cancelled with `cancelFrame()`, as a browser skips a frame callback cancelled
  before its turn. A callback requested during an `advance()` still waits for the next one. A
  `reset()` called from inside a callback now also stops the rest of that `advance()`; before, the
  callbacks already queued for it still ran.

  **Fixed:** `snapshotsEqual` no longer reports an index-keyed object as equal to an array when the
  object is the first argument: `{ 0: 1, 1: 2 }` against `[1, 2]` returned `true`, and `false` with
  the arguments swapped. It is `false` both ways now.

  **Docs:** the `FakeClock` usage comment said the first `advance()` after `loop.start()` runs one
  frame. It does not: that call only gives `GameLoop` its first timestamp, and the second `advance()`
  runs the first frame. The `snapshotsEqual` JSDoc now says primitives are compared with `Object.is`,
  so `NaN` equals `NaN` and `0` does not equal `-0`.

- Updated dependencies [0f940e0]
- Updated dependencies [52cbaf5]
- Updated dependencies [35ef71d]
- Updated dependencies [119138a]
- Updated dependencies [03ea65d]
- Updated dependencies [333fdb0]
- Updated dependencies [a676668]
- Updated dependencies [6dd0c9d]
- Updated dependencies [8c4ae4f]
- Updated dependencies [43f951f]
- Updated dependencies [737bb89]
- Updated dependencies [4bc54a5]
- Updated dependencies [e4c2c22]
- Updated dependencies [92789c3]
- Updated dependencies [bb37cad]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
- Updated dependencies [1d64629]
- Updated dependencies [cd21f4b]
  - @flare-engine/assets@0.5.0
  - @flare-engine/core@0.5.0
  - @flare-engine/ecs@0.5.0
  - @flare-engine/input@0.5.0
  - @flare-engine/math@0.5.0
  - @flare-engine/render@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
- Updated dependencies [ab40c8f]
- Updated dependencies [193822a]
- Updated dependencies [f7b0b67]
  - @flare-engine/math@0.4.19
  - @flare-engine/render@0.4.19
  - @flare-engine/ecs@0.4.19
  - @flare-engine/assets@0.4.19
  - @flare-engine/core@0.4.19
  - @flare-engine/input@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/assets@0.4.18
- @flare-engine/core@0.4.18
- @flare-engine/ecs@0.4.18
- @flare-engine/input@0.4.18
- @flare-engine/math@0.4.18
- @flare-engine/render@0.4.18

## 0.4.17

### Patch Changes

- Updated dependencies [4ccd239]
- Updated dependencies [a78517b]
  - @flare-engine/assets@0.4.17
  - @flare-engine/render@0.4.17
  - @flare-engine/core@0.4.17
  - @flare-engine/ecs@0.4.17
  - @flare-engine/input@0.4.17
  - @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/assets@0.4.16
- @flare-engine/core@0.4.16
- @flare-engine/ecs@0.4.16
- @flare-engine/input@0.4.16
- @flare-engine/math@0.4.16
- @flare-engine/render@0.4.16

## 0.4.15

### Patch Changes

- Updated dependencies [12d1b36]
  - @flare-engine/render@0.4.15
  - @flare-engine/assets@0.4.15
  - @flare-engine/core@0.4.15
  - @flare-engine/ecs@0.4.15
  - @flare-engine/input@0.4.15
  - @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- ea64817: Deprecations in `@flare-engine/ecs`. None of them changes behaviour in this release; 0.5.0 removes each one.

  - `ComponentDef.id` and `ComponentDef.bit`. A `World` no longer keys storage by them. `id` comes from a module-global counter, so it depends on import order and must never be persisted, and `bit` is `1 << id`, which wraps once 0.5.0 lifts the cap of 32 component types. Use the definition object itself as the key, for example a `Map<ComponentDef<unknown>, …>`.
  - `_resetComponentIds` (internal, test-only). Each `World` keys storage by the definition object, so isolating storage between tests needs no reset. It goes together with the global counter it resets.
  - `Query.requiredMask`, `Query.excludedMask`, `Query.matches` and calling `new Query(requiredMask, excludedMask)` directly. 0.5.0 sizes masks per `World` and takes the mask representation out of the public API. Build queries with `World.query` or `World.queryBuilder`, and test membership with `Query.has`.

  `@flare-engine/testing`: `serializeScene` cached its queries by `ComponentDef.id`, so two definitions sharing an `id` (two copies of `@flare-engine/ecs` in one process, or a hand-built definition) got the same query and entities holding only the second one were left out of the snapshot. It now caches by the definition object.

- Updated dependencies [ea64817]
- Updated dependencies [dc99446]
  - @flare-engine/ecs@0.4.14
  - @flare-engine/assets@0.4.14
  - @flare-engine/core@0.4.14
  - @flare-engine/input@0.4.14
  - @flare-engine/math@0.4.14
  - @flare-engine/render@0.4.14

## 0.4.13

### Patch Changes

- Updated dependencies [968f114]
- Updated dependencies [28b1b40]
- Updated dependencies [b12959f]
  - @flare-engine/assets@0.4.13
  - @flare-engine/render@0.4.13
  - @flare-engine/core@0.4.13
  - @flare-engine/ecs@0.4.13
  - @flare-engine/input@0.4.13
  - @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- Updated dependencies [750248a]
- Updated dependencies [e30c4fa]
- Updated dependencies [78d7f8e]
- Updated dependencies [d61c2a8]
- Updated dependencies [c4fdd87]
- Updated dependencies [9a25896]
- Updated dependencies [612f23c]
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
  - @flare-engine/assets@0.4.12
  - @flare-engine/core@0.4.12
  - @flare-engine/ecs@0.4.12
  - @flare-engine/input@0.4.12
  - @flare-engine/math@0.4.12
  - @flare-engine/render@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/assets@0.4.11
- @flare-engine/core@0.4.11
- @flare-engine/ecs@0.4.11
- @flare-engine/input@0.4.11
- @flare-engine/math@0.4.11
- @flare-engine/render@0.4.11

## 0.4.10

### Patch Changes

- a620305: Adds `createHeadlessContext(opts?)`: an RN-free, Skia-free stand-in for the React `GameContextValue`
  (minus `audio`, `renderer` and `batch`) for loop-harness tests. It builds on `createTestWorld` and
  adds a real `Camera2D` (optional `viewportWidth` / `viewportHeight`, both or neither), a
  `MockInputManager` and a resolve-`null` `AssetManager`, wired through `loop.onLateUpdate` as
  `GameView` does, a permissive `SpriteSheet` whose `getFrame` resolves every name to one 8×8 frame,
  and a caller-supplied `scenes` slot. `@flare-engine/assets` and `@flare-engine/render` become
  dependencies of the package.
- Updated dependencies [89cc4cc]
- Updated dependencies [be02a9c]
- Updated dependencies [dffe095]
- Updated dependencies [30fba17]
- Updated dependencies [1d79926]
- Updated dependencies [d2339b2]
  - @flare-engine/ecs@0.4.10
  - @flare-engine/input@0.4.10
  - @flare-engine/render@0.4.10
  - @flare-engine/assets@0.4.10
  - @flare-engine/core@0.4.10
  - @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/core@0.4.9
- @flare-engine/ecs@0.4.9
- @flare-engine/input@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/core@0.4.8
- @flare-engine/ecs@0.4.8
- @flare-engine/input@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/core@0.4.7
- @flare-engine/ecs@0.4.7
- @flare-engine/input@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/core@0.4.6
- @flare-engine/ecs@0.4.6
- @flare-engine/input@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/core@0.4.5
  - @flare-engine/ecs@0.4.5
  - @flare-engine/input@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/core@0.4.4
- @flare-engine/ecs@0.4.4
- @flare-engine/input@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/core@0.4.3
- @flare-engine/ecs@0.4.3
- @flare-engine/input@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/core@0.4.2
- @flare-engine/ecs@0.4.2
- @flare-engine/input@0.4.2
- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/core@0.4.1
- @flare-engine/ecs@0.4.1
- @flare-engine/input@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [3573ff6]
- Updated dependencies [4ac7c58]
- Updated dependencies [da81c97]
- Updated dependencies [9868562]
- Updated dependencies [fb5a0c5]
- Updated dependencies [c50c515]
- Updated dependencies [0ef1aec]
  - @flare-engine/input@0.4.0
  - @flare-engine/math@0.4.0
  - @flare-engine/ecs@0.4.0
  - @flare-engine/core@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [1645606]
  - @flare-engine/ecs@0.3.1
  - @flare-engine/core@0.3.1
  - @flare-engine/input@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- abdb991: README truth pass (ui / integration / tooling tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme` — all 41 packages green) and api-specs links are absolute.

  - Snippets corrected to the real API: `ui` `Button` takes `label` (not children); `react` `<VirtualJoystick onStateChange={…}>` inside a component (the empty-arrow parse error is gone); `devtools` `DevtoolsProvider` requires `snapshot`/`world`/`loop` and `useEntityInspector` exposes `entities` (not `components`); `testing` demonstrates the utility without the unavailable `expect` global; `ui-shop`/`iap`/`achievements` declare their context/store/gate placeholders with the real exported types (`NoopIAPProvider`, `AchievementsStore`, `canAccessContent`).
  - `create-flare-app` (private) had its showcase link pointed at flareengine.dev.

  (Root `README.md`/`CONTRIBUTING.md` also updated — status block to the 0.3.0 lockstep/October public flip, restricted-npm section removed, lockstep versioning story, flarerpg.org disambiguation, stub→shipping honesty for the tier-2 + haptics rows — but those are repo-root docs, not shipped in any tarball.)

### Patch Changes

- 47ad74f: ecs: add `World.removeQuery`, `World.forEachEntity`, and `World.entityCount` — query disposal plus zero-alloc entity iteration, so consumers no longer need a private-field cast to enumerate entities.

  testing: `serializeScene` now memoizes its per-component queries per world (`WeakMap`) instead of registering N+1 permanent queries on every call, and drops the redundant all-components query.

  devtools: `useEntityInspector` enumerates entities through `World.forEachEntity` instead of casting the world to a private `nextId` and scanning the id range.

- Updated dependencies [6a10aa9]
- Updated dependencies [d032b4b]
- Updated dependencies [47ad74f]
- Updated dependencies [076651e]
- Updated dependencies [65358b8]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
- Updated dependencies [2736317]
- Updated dependencies [268f246]
- Updated dependencies [a3c2376]
  - @flare-engine/math@0.3.0
  - @flare-engine/input@0.3.0
  - @flare-engine/ecs@0.3.0
  - @flare-engine/core@0.3.0

## 0.2.1

### Patch Changes

- `createBenchSession().end()` now warns when a session is ended out of LIFO order, instead of silently leaking a seeded `Math.random` into later tests.

- Updated dependencies []:
  - @flare-engine/input@0.2.1
  - @flare-engine/core@0.2.1
  - @flare-engine/ecs@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Add the bench-session harness and `defineSnapshot` projector.

## 0.1.0

### Minor Changes

- Initial release.
