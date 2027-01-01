# @flare-engine/localization

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4

## 0.5.3

### Patch Changes

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3

## 0.5.2

### Patch Changes

- 7bcc3ba: `LocalizationManager.t` pluralises a message taken from the fallback table with the fallback locale's rules. It used the active locale's rules for text in the fallback language: with an English fallback under an active `ru`, `{count, plural, one {# item} other {# items}}` gave "21 item"; under an active `fr` it gave "0 item" and "1.5 item". Those now read "21 items", "0 items" and "1.5 items". A message the active table has, and a key found in neither table, are formatted with the active locale as before.

  A plural count that is not a number no longer selects as 0. `formatMessage` read an empty or blank string as 0, so `{n, plural, =0 {none} other {# items}}` with `n: ''` gave "none". It now takes the `other` branch and renders `#` as nothing, as any other non-numeric string already did. The same holds for values outside `string | number` passed from untyped code: `null`, `false` and `[]` were read as 0 and `true` as 1. Any other object takes `other` as well, including a one-element array and an object with a `valueOf` method, which used to count as the number they convert to. A numeric string, with or without spaces around it, still reads as its number, and so do a `bigint` and a boxed number or string.

  A locale code that is a key of `Object.prototype` no longer finds something that is not a table or a plural rule:

  - `pluralCategory('constructor', n)`, also with a region as in `constructor-PL`, returned a `Number` object. It now uses the English rule, like any unknown locale.
  - After `setLocale('constructor')` or `setLocale('__proto__')`, `has()` was true for keys such as `name` and `toString`, and `t('name')` returned "Object". The manager now finds no table for such a locale, so `has()` and `t()` go to the fallback table and then to the raw key. The same holds for a fallback locale.
  - `setTable('__proto__', table)` replaced the prototype of the manager's table map. It now installs an ordinary table that `availableLocales()` lists.

  <!-- symbols-ok: __proto__, Object.prototype, valueOf -->

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1

## 0.5.0

### Patch Changes

- a0a6d82: **Fixed:** `pluralCategory` returns `many` for a whole million in `fr`, `es`, `it`, `pt` and `pt-PT`,
  as CLDR does ("1 million de joueurs"). It applies when the count is a non-zero integer multiple of
  1,000,000, of either sign; these locales never returned `many` before, so such a count was `other`.
  Every other count keeps its category, and `en`, `de`, `nl` and unknown locales are unchanged.

  A message with a `many` branch now renders it for those counts in those locales, through
  `formatMessage` and `LocalizationManager.t`. A message with no `many` branch still renders `other`.
  An exact `=1000000` branch still wins over both.

- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
  - @flare-engine/events@0.5.0

## 0.4.19

### Patch Changes

- c59cc96: `pluralCategory` now classifies negative and non-integer counts the way `Intl.PluralRules` does
  (#508). `formatMessage` and `LocalizationManager.t` pick their `plural` branch through it, so they
  change with it. No exported symbol or signature changes.

  - **Negative counts.** The sign is ignored, so `-n` gets the category of `n`. Before, the locale
    rule ran on the raw number: `pl -1` and `pl -2` gave `many` (now `one` and `few`), and `-1` gave
    `other` in `en`, `ru` and `ar` (now `one`).
  - **Non-integer counts.** In `pl`, `ru`, `uk` and `ar` every non-integer is `other`. Before, `pl 0.5`
    and `pl 1.5` gave `many`, and `ru 2.5` gave `few`.
  - **`fr`.** A count below 2 is `one`, so `0.5` and `1.5` are `one`; they were `other`.
  - **`pt`.** `pt` now uses the same rule as `fr` instead of the English one: `0`, `0.5` and `1.5` are
    `one`; they were `other`. `pt-PT` (also `pt_PT`, any case) keeps the English rule, as CLDR has it,
    so `pt-PT 0` is still `other`. Every other `pt-*` tag, `pt-BR` included, follows `pt`.
  - **`NaN` and the infinities** are `other` in every locale when `pluralCategory` is called directly;
    `pl` gave `many` for them. `formatMessage` already used `other` for a non-finite count.

  A locale tag is now looked up whole (lower-cased, `_` read as `-`) before its language subtag.
  `pt-pt` is the only regional entry, so no other tag resolves differently.

  A test compares every locale in the rule table, and `pt-PT`, with `Intl.PluralRules` over the
  integers -100 to 100 and ±0.5, ±1.5, ±2.5. Outside that range the rules are not checked against
  `Intl`. The rules stay hand-written; `Intl.PluralRules` is not used at runtime.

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

- Correct the `formatTimestamp` `timeStyle` JSDoc to match actual behavior: time is included only when `timeStyle` is explicitly provided or when the whole options argument is omitted; passing an options object without `timeStyle` yields a date-only result.

- Updated dependencies []:
  - @flare-engine/events@0.2.1

## 0.2.0

### Minor Changes

- Add `formatTimestamp` (XP9).

## 0.1.0

### Minor Changes

- Initial release.
