# @flare-engine/progression

## 0.5.4

### Patch Changes

- @flare-engine/math@0.5.4

## 0.5.3

### Patch Changes

- @flare-engine/math@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: The TSDoc of `createUnlockDag` said that a node whose prerequisite id is not in the graph can never be unlocked. That holds only while `cleared` contains graph ids alone: a requirement is satisfied exactly when its id is in `cleared`, so `isUnlocked(new Set(['ghost']), 'a')` is `true` for a node `a` that requires an unknown `ghost`. The TSDoc now says so. No behaviour changed.
- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/math@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [7662231]
  - @flare-engine/math@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/math@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/math@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/math@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/math@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- 76bde4a: The `createCollectibleRegistry` JSDoc stated two contradicting capstone rules. It now states what the code does: the capstone unlocks automatically once every id in `ids` is unlocked, `unlock(capstoneId)` also unlocks it directly, and a capstone that is also listed in `ids` behaves as an ordinary member of the set. Documentation only; behaviour is unchanged.
- Updated dependencies [c0c5f1a]
- Updated dependencies [ee7781a]
- Updated dependencies [2b3c047]
- Updated dependencies [e0be221]
- Updated dependencies [e3474bc]
- Updated dependencies [636a8eb]
  - @flare-engine/math@0.4.12

## 0.4.11

### Patch Changes

- b2b1402: Adds `createGameClock(config, state?)`: a 1440-minute game-day clock whose ordered segments each
  run at their own real-seconds-per-game-hour rate, with `update(dt)` landing exactly on every
  boundary it crosses, `advanceMinutes` / `skipTo` in game minutes, `pause` / `resume`,
  `hold` / `release` (stop at the next phase boundary), `onSegmentChange` / `onPhaseChange`
  callbacks, and a plain `serialize()` state that restores through the second argument.
- 8019b94: Internal refactor: `resolveTier` now delegates to `resolveTierIndex`, so the threshold scan and its last-wins tie rule live in one place. No behaviour or API change.
  - @flare-engine/math@0.4.11

## 0.4.10

### Patch Changes

- @flare-engine/math@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/math@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/math@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/math@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/math@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/math@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/math@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/math@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/math@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/math@0.4.1

## 0.4.0

### Patch Changes

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

### Patch Changes

- Updated dependencies [6a10aa9]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [8696136]
- Updated dependencies [84fd0a3]
  - @flare-engine/math@0.3.0

## 0.2.1

### Patch Changes

- Add drop-roll test coverage for a gated pity item under an open chance gate (test-only; no runtime or API change).

- Updated dependencies []:
  - @flare-engine/math@0.2.1

## 0.2.0

### Minor Changes

- Initial release — meta-progression primitives: upgrade tracks, drop-roll with pity, unlock DAG, tier resolution, and a collectible registry.
