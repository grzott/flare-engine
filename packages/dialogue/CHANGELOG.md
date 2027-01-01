# @flare-engine/dialogue

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: An action can now stop the runner or start another graph. When an `ActionHandler` or an `onAction` listener called `stop()` or `start(otherGraph)`, the walk that had reached the action carried on with the runner's new state:

  - After `stop()` on an action that leads to another node, a `TypeError` came out of the `start()`, `advance()` or `selectChoice()` that was running the walk.
  - After `stop()` on an action with `next: null`, the runner ended up `'ended'` instead of `'idle'` and `onEnd` fired with an empty graph id.
  - After `start(otherGraph)`, the old walk looked up its own next node id in the new graph once that graph's first line was out, and emitted a second line from it when the id existed there.

  The walk now stops at that node: it emits nothing more and `onEnd` does not fire for it. The same holds when the condition resolver or the `onError` hook calls `stop()` or `start()`, and the resolver is then not asked about the remaining branch arms or choice options of that node. A walk nobody interrupts is unchanged.

  One thing is as it was: when an `onAction` listener stops or replaces the walk, the `ActionHandler` is still called for that action once the listeners have returned, so the action's effect is not lost. After `stop()` it runs with the runner idle; after `start(otherGraph)` it runs when the other graph has already reached its first line or choice.

  `updateTextReveal` no longer shows half a surrogate pair. The cursor counts UTF-16 code units, so an emoji or another character outside the Basic Multilingual Plane was on screen as a lone surrogate for one step of the cursor before it completed. It now appears whole when the cursor reaches its first half, and a line that ends in such a character is `complete` at that moment. A character made of several code points (a flag, a ZWJ sequence, a letter with combining marks) still appears one code point at a time.

  <!-- symbols-ok: TypeError -->

  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
  - @flare-engine/events@0.5.0

## 0.4.19

### Patch Changes

- @flare-engine/events@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/events@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/events@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/events@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/events@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/events@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/events@0.4.13

## 0.4.12

### Patch Changes

- Updated dependencies [ad28054]
  - @flare-engine/events@0.4.12

## 0.4.11

### Patch Changes

- 435ef1f: The `ActionHandler` JSDoc now states that the runner ignores the handler's return value: a returned promise is not awaited, the runner continues to the action node's `next` before it settles, and nothing handles its rejection, so an async handler must catch its own errors. Documentation only; the type and the runner's behaviour are unchanged.
- 588713d: `updateTextReveal` now treats `punctuationDelay` as extra time: after a `.!?:;` the cursor holds
  for that many seconds and then resumes at `speed`, so the gap after a full stop is
  `1 / speed + punctuationDelay` as documented. Before, the gap was `punctuationDelay` on its own (a
  speed override). That shortened the documented extra delay by one character's time (about 0.117 s
  instead of 0.15 s at the default 30 cps) and made any text slower than about 6.7 cps speed up after
  punctuation. `TextRevealState` gains an optional
  internal `_pause` field; hand-built states without it keep working.
- 8017b7e: `updateTextReveal` no longer rebuilds `visibleText` when the revealed character count did not
  change, so a frame shorter than one character creates no new string. A caller that overwrites
  `visibleText` with another string of the same length now keeps it until the count changes.
  - @flare-engine/events@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/events@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/events@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/events@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/events@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/events@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/events@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/events@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/events@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/events@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/events@0.4.1

## 0.4.0

### Patch Changes

- @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/events@0.3.1

## 0.3.0

### Minor Changes

- 3a6640c: dialogue: dangling id diagnostics + cycle protection.

  Adds `DialogueError` (typed error class with `code`, `nodeId`, `missingId`, `chain` fields) and `DialogueErrorCode` union type exported from the package. An optional `onError` hook on `DialogueRunnerOptions` receives a `DialogueError` when a transition targets a node id that does not exist in the graph; without the hook a `console.warn` is logged naming the graph, missing id, and source node — both paths end the conversation as before.

  The recursive `processNode`/`processBranch`/`processAction` stack is replaced with a single iterative `run()` loop with a 1 000-step budget. A content-author cycle (`A→B→A` branch loop) now throws a typed `DialogueError` with `code: 'cycle'` and the last 12 visited node ids in `chain`, instead of overflowing the call stack with a `RangeError`.

  All pre-existing runner tests remain green; three new tests cover the `onError` hook, the default `console.warn` fallback, and the cycle-throws-`DialogueError` contract.

- 076651e: input-validation + prototype-safety hardening: hang guards (throw on non-positive frameDuration/maxPolyphony/fixedDt), Object.hasOwn prototype-safe lookups in dialogue graph/runner and localization manager/format, re-entrancy fixes for clock tickSchedules (splice-by-indexOf), coroutine update (undefined guard), and AppLifecycle background idempotency.
- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 68d22b2: README truth pass (features + platform tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`) and api-specs links are absolute (resolve on npmjs.com).

  - Snippets corrected to the real API where they had drifted: `animation` imports easings from `@flare-engine/math` (not `@flare-engine/animation`); `particles` uses `Color` objects, `speed`/`speedMax`, `direction`, config `gravityY`, and single-arg `update(dt)` (opacity fades via `start`/`endAlpha`, not `Color.a`); `pathfinding` `findPathJPS(grid, sx, sy, ex, ey)` returning `PathResult | null` with `path`/`cost`/`explored`; `dialogue` `createDialogueGraph`/`createDialogueRunner`/`createTextReveal` signatures + `ActionHandler(key)`; `debug` `StatsTracker` + `FpsWidget.update(stats)` + `TimeControl(clock)`; `errors` zero-arg `createConsoleTransport()`; `localization` real manager options; `scene` `Scene` requires `name`/`world`/`camera`.
  - Placeholders declared with real types; `haptics` marks its `expo-haptics` example `no-check` (uninstalled peer); `deep-links`/`share` import `Linking`/`Share` from `react-native`.

### Patch Changes

- Updated dependencies [6d439f7]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
  - @flare-engine/events@0.3.0

## 0.2.1

### Patch Changes

- Updated dependencies []:
  - @flare-engine/events@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
