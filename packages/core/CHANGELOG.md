# @flare-engine/core

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4
- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3
  - @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: **`CoroutineManager`**

  - A coroutine started after `clear()` inside a running coroutine body is kept. `update()` removed the finished coroutine by its old position, which after a `clear()` held one of the coroutines started since: that one was dropped without being closed, so it never resumed and its `finally` block never ran, or it was resumed in the update that started it. Now every coroutine started after the `clear()` stays and first resumes on the next `update()`.
  - A `finally` block that throws while its coroutine is closed no longer breaks the manager. After a cancel from inside the body, the throw left `update()` and the coroutines not yet reached were not advanced in that update; it is now swallowed and the coroutine stays `cancelled`, as it does for a throw from the body after a self-cancel. In `clear()`, the throw stopped the teardown and the remaining coroutines stayed registered and kept running; `clear()` now closes every coroutine and then throws the first error. `handle.cancel()` from outside still passes the error to its caller.

  **`Clock`**

  - A one-shot from `schedule()` is removed before its callback is called, and a `repeat()` gets its next interval before the call. A callback that threw was left due, so every later `update()` called it again, at once and whatever the interval, and while it kept throwing the timers scheduled before it never fired.
  - A timer created inside a callback starts counting on the next `update()` in every case. When the same callback had also cancelled a timer scheduled earlier, and the firing one-shot was the newest timer, the new timer was ticked in the same `update()`, so it could fire one frame early.

  **`GameLoop`**

  - After a handler throws out of a frame, `isRunning` is `false` and `start()` starts the loop again. The throw ends the frame chain, as before, but the loop kept reporting `isRunning` with no frame requested, and `start()` did nothing until `stop()` had been called. A loop that a handler restarted before it threw has a frame pending and stays running.
  - `start()` no longer leaves the loop marked as running when the frame request itself throws, as it does where `requestAnimationFrame` does not exist and no `tick` is set. A later `start()` requests a frame.
  - `stop()` on a loop with a `tick` and no `cancelTick` no longer calls the global `cancelAnimationFrame` with the id that `tick` returned. Where that global does not exist `stop()` threw a `ReferenceError`; where it does, it was handed an id that is not an animation frame handle. The frame `tick` has pending cannot be cancelled in that setup: the loop ignores it if it arrives while stopped, but a `start()` before it arrives leaves two frame chains running, so set `cancelTick` whenever you set `tick`. The TSDoc of `cancelTick` says so. `stop()` now goes by where the pending frame was requested, not by what is set when it is called: a frame requested from `requestAnimationFrame` before `tick` was assigned is cancelled with `cancelAnimationFrame`, where before it was handed to a `cancelTick` assigned since, and a frame requested from `tick` goes to `cancelTick` even after `tick` was unset.
  - Restarting the loop with `stop()` and `start()` inside an `onFixedUpdate` handler leaves `alpha` at 0. It was -1 for that frame, and the next fixed step was skipped.

  <!-- symbols-ok: requestAnimationFrame, cancelAnimationFrame, ReferenceError -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- 52cbaf5: **Fixed:** `AppLifecycle.foreground()` resumes the loop once per `background()` that paused it.
  Previously a second `foreground()` with no `background()` in between resumed the loop again, so a
  loop the game had paused with `loop.pause()` after returning to the foreground started running
  again. A `foreground()` that follows a `background()` behaves as before, and `onForeground` still
  fires on every call.
- 35ef71d: **Fixed:** a `Clock` timer is ticked at most once per `update`. When a `schedule()` or `repeat()`
  callback cancelled a timer scheduled earlier than itself, a timer the update had already ticked
  could be ticked a second time in the same update. A `repeat()` whose own callback did the
  cancelling lost an extra `dt` and could fire twice; a later-scheduled timer that had not fired yet lost
  an extra `dt` and could fire early. Timers that cancel nothing, or cancel only later-scheduled
  timers, behave as before.
- 119138a: **Fixed:** a coroutine that catches a rejected `yield Promise`, calls its own `handle.cancel()`
  inside that `catch`, and then throws ends `cancelled` only: `failed` stays `false` and `error` stays
  `undefined`; the thrown value is dropped. Previously its handle reported `cancelled` and `failed`
  both `true`, with `error` set to the thrown value. A body that cancels itself and then throws
  without a rejected Promise involved already ended `cancelled` only.

  **Docs:** the README's Coroutines section now says that a throw in the body ends the coroutine
  `failed` and does not escape `update()` or `start()`.

- 03ea65d: **Fixed:** a coroutine whose body throws ends `failed`, like one that lets a rejected
  `yield Promise` propagate: its handle reports `done` and `failed`, and `error` is the thrown value.
  **The throw no longer escapes `CoroutineManager.update()` or `start()`** — a game that relied on
  catching it around `update()` must check `handle.failed` instead. Previously the throw escaped
  `update()`, the coroutines not yet advanced in that update were skipped for that frame, and the
  next `update()` ended the handle as a clean finish (`failed: false`, `error: undefined`). A body
  that threw before its first `yield` made `start()` throw and return no handle; `start()` now
  returns a handle that is already `done` and `failed`.
- 333fdb0: **Fixed:** consecutive numeric waits in a `CoroutineManager` coroutine add up to the time they asked
  for. A wait ends on the first frame at or past its deadline, and the time that frame ran over used to
  be lost, so a loop of `yield 1 / 30` that should take 10 s took 12.5 s at 120 Hz and 10.4 s at
  144 Hz. The overshoot now comes off a numeric wait yielded right after it. An overshoot at least as
  long as that next wait is dropped, so one long frame never ends two waits.

  **A loop of numeric waits runs faster on screens where it lagged.** A spawner tuned by feel at 120 Hz
  spawns at the rate it was written for. A single wait, `yield undefined` and `yield Promise` behave
  as before.

- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/events@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19
  - @flare-engine/events@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/events@0.4.18
- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/events@0.4.17
- @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/events@0.4.16
- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/events@0.4.15
- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/events@0.4.14
- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/events@0.4.13
- @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- e30c4fa: The `AppLifecycle` class JSDoc claimed it bridges React Native `AppState` and auto-pauses / auto-resumes the loop. It subscribes to nothing: the host calls `background()`, `foreground()` and `memoryWarning()` itself. The JSDoc now says so, and attributes the post-resume timestamp reset to `GameLoop.resume()`, where it lives. Documentation only; behaviour is unchanged.

  <!-- symbols-ok: AppState -->

- 78d7f8e: `GameLoop` now hands the same frame callback to `requestAnimationFrame` (or a custom `tick`) on every frame, instead of creating a new closure per frame, so a running loop allocates nothing per frame for scheduling. Frame timing, the one-frame-chain guarantee and stop/start behaviour are unchanged.
- d61c2a8: `GameLoop` keeps a single frame chain when it is stopped or restarted from inside a frame handler. Before, calling `stop()` then `start()` inside a handler (for example in `onUpdate`) left two frame callbacks scheduled instead of one; and calling `stop()` inside a handler still scheduled one more frame, so a `start()` issued before that frame fired also left two scheduled. The frame callback now schedules the next frame only if the loop is still running and no frame is already pending.
- c4fdd87: Internal refactor: `Pool.acquire` and `Pool.tryAcquire` now share one private pop-or-create helper instead of two copies of the same body. No behaviour or API change.
- Updated dependencies [ad28054]
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/events@0.4.12
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- @flare-engine/events@0.4.11
- @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/events@0.4.10
- @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/events@0.4.9
- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/events@0.4.8
- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/events@0.4.7
- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/events@0.4.6
- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/events@0.4.5
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/events@0.4.4
- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/events@0.4.3
- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/events@0.4.2
- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/events@0.4.1
- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- fb5a0c5: PF-2b: settle the `core` coroutine contract and the `math` zero-alloc names before the freeze. Per
  ADR-0004.

  A coroutine now ends exactly one of three ways, and `CoroutineHandle` says which: completed,
  `cancelled`, or `failed` (all imply `done`; `cancelled` and `failed` are mutually exclusive).
  `cancel()` and `clear()` both set `cancelled` and close the generator, so a coroutine's `finally`
  blocks run on cancel and on scene teardown — `clear()` is a cancel from every coroutine's point of
  view — instead of leaking whatever they guard. A cancel issued from inside the running body is
  applied, and reports the same `cancelled` state, once the body next suspends. A rejected
  `yield Promise` is thrown into the generator: catch it and the coroutine keeps running, with the
  next yield dispatched as usual; let it propagate and the coroutine ends with the new
  `CoroutineHandle.failed` set and `CoroutineHandle.error` holding what the generator threw. Before,
  a rejection silently flipped `done` and dropped the reason, so asset and network failures inside
  coroutines vanished, and a cancelled coroutine was indistinguishable from a completed one. Failures
  are never re-raised as unhandled rejections; the handle is the channel.

  `Vec2.normalizeOut(dx, dy, speed, out)` is renamed `Vec2.scaleToLengthInto(dx, dy, length, out)` —
  it was the repo's only `…Out` zero-alloc name against nineteen `…Into` siblings, and it scales to
  `length` rather than normalising. `Vec2.turnVelocityToward` becomes `Vec2.turnVelocityTowardInto`
  for the same reason. Neither body changed: a bit-level sweep of 1.22M inputs (denormals, the 1e-6
  guard boundary, overflow magnitudes) shows zero mismatches against the old names, so `atan2`
  consumers see identical angles.

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0
  - @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/events@0.3.1
- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 076651e: input-validation + prototype-safety hardening: hang guards (throw on non-positive frameDuration/maxPolyphony/fixedDt), Object.hasOwn prototype-safe lookups in dialogue graph/runner and localization manager/format, re-entrancy fixes for clock tickSchedules (splice-by-indexOf), coroutine update (undefined guard), and AppLifecycle background idempotency.
- 65358b8: core + particles: loop alpha, pool caps, seeds.

  `GameLoop`: add `get alpha(): number` — post-step accumulator residual fraction `[0, 1)` for physics interpolation; returns exact `0` when no `fixedDt` was configured.

  `Pool<T>`: add optional `capacity` via `PoolOptions` ctor argument; add `tryAcquire(): T | null` which returns `null` at cap (zero allocation) — `acquire()` semantics unchanged (uncapped). Add `live` getter (currently-out-of-pool count). Dev-mode double-release guard (throws when `__DEV__` is true; zero cost in production).

  `ParticleEmitter`: **BREAKING** — second constructor argument changes from `maxParticles?: number` to `opts?: EmitterOptions` (`{ maxParticles?, seed? }`). `maxParticles` is now the enforced pool cap (wired into both `update()` and `burst()` via `tryAcquire`; stops spawning at cap, zero allocation past cap). Add `reseed(seed: number)` to restart the deterministic LCG sequence. Default seed remains `1`.

  `ParticlePool`: add `tryAcquire(): Particle | null`; pool capacity is now enforced via `core.Pool`.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

- 268f246: perf-10: stop evaluating an unresolvable global in the per-item hot loops.

  JSC has no inline cache for an unresolvable global identifier, so `typeof __DEV__ !== 'undefined' && __DEV__` costs ~270 ns **per evaluation** wherever `__DEV__` is undeclared. Measured on one machine over 1e6 evaluations: undeclared 272.5 ns, declared-false 0.7 ns, declared-true 1.2 ns, and a `globalThis` property read of an absent property 0.46 ns.

  Two hot sites now read `globalThis.__DEV__` as a property instead:

  `createFrameRenderer` — `fillXforms` evaluated the guard once per sprite per transform pass, nine times over under an outline effect. `render.flush 1000 sprites / 1 atlas` in the undeclared configuration measured 412-450 µs before and 56-88 µs after, which is the same band the declared configuration occupies.

  `Pool.release()` — once per released object, so roughly 300 evaluations a frame in a particle-heavy scene. The `Pool` **constructor** keeps the identifier form deliberately: it runs once per pool, and it is the site a bundler can constant-fold for dead-code elimination.

  React Native always defines `__DEV__`, so **RN apps were never affected and see no change**. This is a win for web/CanvasKit bundles and for any Node or Bun consumer. Runtime toggling of `globalThis.__DEV__` behaves exactly as before, and the guards remain truthiness checks, so no value that enabled a dev check before disables one now. The one behavioural difference: a bundler `define` that substitutes a bare `__DEV__` identifier no longer reaches these two sites — set `globalThis.__DEV__`, which is the contract api-specs already documents for non-RN runtimes.

  No public API, signature, or type changed.

- a3c2376: perf-3: add observability counters for allocation and transform diagnostics.

  `Pool<T>`: add `get created(): number` — cumulative factory calls from `acquire()`/`tryAcquire()` only; `prewarm()` excluded. Delta across a frame asserts zero steady-state allocation.

  `ParticlePool`: add `get created(): number` forwarding the internal `Pool`'s counter (prewarm excluded).

  `SpriteBatch`: add `get allocCount(): number` — cumulative `SpriteDrawCommand` allocations on pool-miss; 0 in steady state after warm-up.

  `Renderer.stats.drawCalls`: document as SpriteBatch flush-run count, NOT raw canvas call count; one flush run fans into 9 `drawAtlas` calls (outline), n `drawImageRect` calls (stretch), or n `drawRect` calls (zone-bg); equal to `stats.batchCount` when `SpriteBatch.flush` is the only writer (`recordDrawCall()`/`recordBatch()` are public and can diverge them).

  `resetXformCounters()` / `getXformCounters()`: `__DEV__`-gated rotated/unrotated branch counters for the `fillXforms` path in `createFrameRenderer`; counts stay 0 when `__DEV__` is falsy; reset is unconditional. They count transform writes, not sprites — an outlined run passes through `fillXforms` 9 times — and are process-global across all `createFrameRenderer` instances.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [6d439f7]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
  - @flare-engine/math@0.3.0
  - @flare-engine/events@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/events@0.2.1
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
