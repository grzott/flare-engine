# @flare-engine/events

## 0.5.4

## 0.5.3

### Patch Changes

- 2acdb11: A `once` handler added during an emit now waits for the next emit, so a handler that subscribes itself again with `once` no longer keeps `emit` from returning.

  `Signal.once` and `EventEmitter.once` make a new subscription on every call, and `emit` visits handlers added while it runs. A handler that called `once` with itself, the usual way to say "run me again on the next event", was therefore called again and again inside the same `emit`, which never returned.

  What changes:

  - A subscription made with `once` during an emit first fires in the next emit that starts after the call. That can be a nested emit started later in the same handler.
  - This holds for every `once` called during an emit, not only for a handler that subscribes itself. Code that relied on such a handler running in the emit that was already in progress now sees it one emit later.
  - `Signal.add` and `EventEmitter.on` are unchanged: a handler added with them during an emit still runs in that same emit.

## 0.5.2

## 0.5.1

## 0.5.0

### Patch Changes

- 52cbaf5: **Docs:** the `Signal.emit` and `EventEmitter.emit` JSDoc no longer say "Zero-alloc on the hot
  path". Nothing measures that, and both take rest parameters. They now say what the code does:
  `emit` iterates the handler set live, with no per-emit copy. The README no longer says `Unsubscribe`
  returns are zero-alloc: every `on()`, `add()` and `once()` returns a new closure. No behaviour
  changes.
- 3f40973: **Fixed:** a handler removed and then added again during an emit stays subscribed. `Signal.add` and
  `EventEmitter.on` (for the same event) now cancel the handler's pending removal; before, the
  removal still ran when the outermost emit ended and the handler never fired again. Removing it
  again after the re-add still removes it.

  **Changed:** clearing during an emit follows the `remove` / `off` rule. `Signal.clear()`,
  `EventEmitter.removeAll()` and `removeAll(event)` called during an emit remove every handler
  subscribed at that moment once the outermost emit completes; until then those handlers still run,
  in that emit and in any nested emit. A handler added after the call stays subscribed. Before,
  `Signal.clear()` skipped the handlers the running emit had not reached yet. `EventEmitter.removeAll`
  already let the running emit finish, but an emit nested after it reached no handlers, and a handler
  added after it first ran on the next emit instead of in the running one. Outside an emit all three
  behave as before.

  **Docs:** a `once()` subscription is removed only through the `Unsubscribe` it returns.
  `remove(handler)` and `off(event, handler)` do not find it. No behaviour change.

## 0.4.19

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

### Patch Changes

- ad28054: A handler registered with `Signal.once` or `EventEmitter.once` now runs at most once when the same signal or event is emitted again from inside the emit that fires it. Before, the handler's removal was deferred until the outermost emit finished, so it was still subscribed during the nested emit: another handler that emitted once more made the `once` handler run twice, whichever of the two was registered first, and a `once` handler that emitted the same signal or event itself recursed until it threw `RangeError`. Handlers removed with `remove` or `off` during an emit are unchanged — they still run for that emit and any nested emit.

## 0.4.11

## 0.4.10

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

## 0.3.1

## 0.3.0

### Minor Changes

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

### Patch Changes

- 6d439f7: events: harden `emit()`. A depth counter plus `try/finally` replace the boolean re-entrancy flag, so a throwing handler no longer wedges deferred removal, a nested/re-entrant `emit()` no longer flushes the outer emit's pending removals early, and `EventEmitter.removeAll(event)` mid-emit no longer drops other events' deferred removals. Live-set iteration (added-during-emit runs the same emit) and the `emit` signatures are unchanged; the semantics are now documented on both classes and in the README.

## 0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
