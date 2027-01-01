# @flare-engine/ecs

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

- 7bcc3ba: `World.step()` no longer skips a system when a system calls `removeSystem` during the step. Removing the running system, or one that had already run, moved the next system into the slot just visited, so that system did not run in that step: with systems `once`, `move` and `render`, where `once` removes itself, the first step ran `once` and `render` only. Every remaining system now runs. A system removed during a step does not run again in it, and removing a later system still keeps it from running in that step.

  A query with no required component now holds entities spawned after it was built. `world.query()` with no arguments and a `queryBuilder()` with only `without(...)` match an entity that has no component, but `spawn()` did not tell queries about the new entity: it joined such a query only once a component was added to it or removed from it, while an entity spawned before the query was built was in it from the start. `spawn()` now adds the entity and the query's `onEntityAdded` fires then, not at the first `add`. `spawn()` walks the registered queries only while a query of this kind is registered; without one it does a single extra check.

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
- Updated dependencies [1bd9f3f]
  - @flare-engine/math@0.5.2
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1
- @flare-engine/math@0.5.1

## 0.5.0

### Minor Changes

- a676668: **Breaking:** `ComponentDef.id` and `ComponentDef.bit` are removed (#173, ADR-0012 row 2), both
  `@deprecated` since 0.4.14. A `ComponentDef` is now `{ name, create() }`, and the definition object
  itself is the key. Reading either member fails to compile, and so does a hand-built definition
  literal that still lists them.

  **Breaking:** `Query.requiredMask`, `Query.excludedMask`, the `Query` constructor and
  `Query.matches()` leave the public API (#173, ADR-0012 row 3), all `@deprecated` since 0.4.14.
  `Query` is now an abstract class: `new Query(…)` does not compile, and the published types carry no
  mask member. A query a `World` returns is still an `instanceof Query`.

  The 32-type cap is lifted. Masks are sized per `World`: a `World` registers a definition the first
  time it is used there and holds as many 32-bit mask words per entity as its registered types need,
  so a 33rd type neither throws from `defineComponent` nor from `World`. How many words a `World`
  holds is internal and not part of the contract. A `World` can grow past 32 types while entities and
  queries exist; both stay correct.

  **Migration:**

  - Key by the `ComponentDef` object, for example in a `Map<ComponentDef<unknown>, …>`, wherever you
    keyed by `id` or `bit`. Drop `id` and `bit` from any definition you build by hand.
  - Build queries with `world.query()` or `world.queryBuilder()`, and test membership with
    `query.has(entity)`.

  Three more things change with the representation:

  - A `World` gives a definition its mask bit in the order it first meets it. It no longer starts
    from the definition's own `bit`.
  - `QueryBuilder.build()` throws on a builder made with `new QueryBuilder(register)`. Such a builder
    used to OR each definition's `bit`; only a `World` can turn definitions into a `Query` now, so
    get the builder from `world.queryBuilder()`.
  - The `@internal` methods `Query._check` and `Query._remove`, which a `World` called, are no longer
    in the published types.

  <!-- symbols-ok: ComponentDef.id, ComponentDef.bit, Query.requiredMask, Query.excludedMask, Query.matches, Query._check, Query._remove -->
  <!-- Each is a member this changeset removes from the published surface of `@flare-engine/ecs`. -->

- 43f951f: **Breaking:** `_resetComponentIds` is removed (#172, ADR-0012 row 1). It was marked `@internal`,
  documented as for testing only, and `@deprecated` since 0.4.14. `@flare-engine/ecs` no longer
  exports it, so an import of it fails to compile.

  **Migration:** delete the call and its import. A `World` keys component storage by the
  `ComponentDef` object, so a new `World` per test starts with no component data.

  There is no id counter left to rewind: the same release removes `ComponentDef.id` and the cap on
  component definitions (#173, ADR-0012 rows 2 and 3), so a test can call `defineComponent` in its
  body as often as it likes.

  <!-- symbols-ok: ComponentDef.id -->
  <!-- `ComponentDef.id` is the member the #173 changeset removes in this same release. -->

- 737bb89: **Breaking:** `SystemDef._worldFn` is removed (#175, ADR-0012 row 4). It was `@deprecated` since
  0.4.10. `defineSystem` no longer returns it and the `SystemDef` type no longer has it, so reading
  it fails to compile, and untyped code reads `undefined`.

  **Migration:** replace `._worldFn` with `.worldFn` — the same function reference, so `addSystem`
  and `removeSystem` behave the same.

### Patch Changes

- 6dd0c9d: **Fixed:** a query stays correct when an `onEntityAdded` / `onEntityRemoved` handler changes the
  entity it is being told about (#762). The `World` notifies its queries in creation order; when a
  handler called `world.add` or `world.remove` on that same entity, the queries created after the
  handler's query were then settled against the components the entity held before the handler ran.
  A query could end up without an entity that matches it, or holding one that no longer does, and
  fire `onEntityAdded` / `onEntityRemoved` for that wrong result. In a `World` with more than 32
  component types this happened only when the handler's change was to one of the first 32 types
  registered.

  A handler that called `world.destroy` on that entity had the same cause: the queries created after
  the handler's query took the destroyed entity back and kept its id in `entities`.

  Handlers that leave the notified entity alone, including ones that change other entities, behave
  as before.

- 8c4ae4f: **Fixed:** a query created inside an `onEntityAdded` / `onEntityRemoved` handler is now right about
  the entity the handler was being told about when creating the query registers the `World`'s 33rd,
  65th, … component type, the first of a new block of 32 (#770). The `World` was still notifying its
  queries about that entity's change, went on to the new query, and checked it without the mask word
  the new type had just added. With the 33rd type, the query's requirement on that type was ignored,
  so a query on it took in an entity that lacks it and fired `onEntityAdded`. With the 65th and
  later, the check could read another entity's components in place of that word, so the query could
  take in an entity that lacks the type, or drop one that a `without()` on the type should keep.
  `world.has` was right throughout, and so was the new query for every other entity.

  Queries created outside a handler, and queries created in a handler on types the `World` already
  knows, behave as before.

- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
- Updated dependencies [b84db77]
- Updated dependencies [05daddc]
  - @flare-engine/events@0.5.0
  - @flare-engine/math@0.5.0

## 0.4.19

### Patch Changes

- 193822a: The package description on npm and the README now describe the storage the way `World` implements it (#514): numeric entities, components in a `Map` per `ComponentDef`, and queries matched by a bitmask per entity. The old wording, "archetype queries" and "Archetype-bitmask ECS", suggested archetype-table storage, which the package does not use. No code changes.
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

- ea64817: Deprecations in `@flare-engine/ecs`. None of them changes behaviour in this release; 0.5.0 removes each one.

  - `ComponentDef.id` and `ComponentDef.bit`. A `World` no longer keys storage by them. `id` comes from a module-global counter, so it depends on import order and must never be persisted, and `bit` is `1 << id`, which wraps once 0.5.0 lifts the cap of 32 component types. Use the definition object itself as the key, for example a `Map<ComponentDef<unknown>, …>`.
  - `_resetComponentIds` (internal, test-only). Each `World` keys storage by the definition object, so isolating storage between tests needs no reset. It goes together with the global counter it resets.
  - `Query.requiredMask`, `Query.excludedMask`, `Query.matches` and calling `new Query(requiredMask, excludedMask)` directly. 0.5.0 sizes masks per `World` and takes the mask representation out of the public API. Build queries with `World.query` or `World.queryBuilder`, and test membership with `Query.has`.

  `@flare-engine/testing`: `serializeScene` cached its queries by `ComponentDef.id`, so two definitions sharing an `id` (two copies of `@flare-engine/ecs` in one process, or a hand-built definition) got the same query and entities holding only the second one were left out of the snapshot. It now caches by the definition object.

- dc99446: `World` now keys component storage by the `ComponentDef` object instead of by its `id` and `bit`. A second copy of the package in one process (the CJS and ESM builds loaded together, or a duplicated install) numbers its definitions from 0 again, so its components used to share storage and query matches with the first copy's, with no error. They no longer do.

  Query masks for definitions from one copy are unchanged: `Query.requiredMask` and `excludedMask` are still the OR of each definition's `bit`. Only a definition whose `bit` another definition already holds in that `World` gets a different, free bit.

  Behaviour change, only where two definitions share an `id`: in practice two copies of the package, but also a hand-built `ComponentDef` or one defined after the internal `_resetComponentIds`. Built-in components from two copies (for example `Position` from each) are now separate components in one `World`. Code that relied on them sharing storage by accident will see two.

  Each `World` holds at most 32 component types and throws `A World holds at most 32 component types (registering "<name>")` on the 33rd. A definition takes a slot the first time it is passed to `add`, `query`, or a builder's `with` / `without`; `has`, `get` and `remove` never take one. A `query(...)`, `with(...)` or `without(...)` call that does not fit throws without taking any slot. `defineComponent` still allows 32 definitions per copy of the package.

  `World.destroy` now deletes only from the stores of the components the entity has, instead of from every store in the `World`.

  - @flare-engine/events@0.4.14
  - @flare-engine/math@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/events@0.4.13
- @flare-engine/math@0.4.13

## 0.4.12

### Patch Changes

- 9a25896: Internal refactor: `World` now runs query notification for `add`, `remove` and `destroy` through one shared private helper. No behaviour or API change.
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

- 89cc4cc: `SystemDef` gains `worldFn`, the public name for the wrapper to pass to `world.addSystem` /
  `removeSystem`; it is the same function reference as `_worldFn`, which is now `@deprecated` and stays
  until the next planned minor.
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

- 9868562: PF-2a: settle three `ecs` contracts before the freeze. Per ADR-0004.

  `Query.entities` is the zero-alloc walk — the live `readonly number[]` of matching ids, for an
  indexed loop. The built-in systems and the render system now use it; `for...of` stays as the
  convenience form, which allocates an iterator per loop and, on Hermes, a result object per entity.

  `QueryBuilder` takes the World's registration hook as a required constructor argument, so a bare
  `new QueryBuilder()` no longer compiles and `build()` always returns a query the world keeps
  populated. `world.queryBuilder()` is unchanged. The internal `_WorldQueryBuilder` subclass and
  `World._registerQuery` are gone.

  `definePrefab` documents that plain-object data is stored by reference and shared by every spawn
  (pass `() => T` for per-entity mutable state), and `Prefab.spawn(world)` drops the `overrides`
  parameter it never read.

- 0ef1aec: `Query` removal is now O(1). It was `indexOf` + `splice` — both O(n) — so churn cost grew with
  `entities x removals`; a single `Map<entityId, index>` now serves membership and position, and
  removal swaps the last element into the hole. Measured on the new `ecs.churn` bench rows
  (5%/step): the path was 14.5x steady-state iteration at 5000 entities before this.

  **Behaviour change, per ADR-0003:** removal no longer preserves the relative order of the
  remaining entities, and iteration order is now documented as explicitly unspecified. The array was
  previously documented "sorted" but never was — `_check` has always appended, so an entity that
  begins matching later landed after higher ids. The only consumer that reads the order is
  `render-system`, whose sort is stable on `z` alone, so query order is the tie-break between
  equal-`z` sprites: give overlapping sprites distinct `z` values, which was already the only
  supported way to control draw order.

- Updated dependencies [da81c97]
- Updated dependencies [fb5a0c5]
  - @flare-engine/math@0.4.0
  - @flare-engine/events@0.4.0

## 0.3.1

### Patch Changes

- 1645606: Add optional `query?` parameter to `createLifetimeSystem` and `createBoundsCullSystem`. When supplied, the system uses the caller's pre-registered `Query` instead of minting its own, eliminating duplicate query registration cost and allowing consumers to restrict the scanned entity set to a narrower component mask.
  - @flare-engine/events@0.3.1
  - @flare-engine/math@0.3.1

## 0.3.0

### Minor Changes

- 47ad74f: ecs: add `World.removeQuery`, `World.forEachEntity`, and `World.entityCount` — query disposal plus zero-alloc entity iteration, so consumers no longer need a private-field cast to enumerate entities.

  testing: `serializeScene` now memoizes its per-component queries per world (`WeakMap`) instead of registering N+1 permanent queries on every call, and drops the redundant all-components query.

  devtools: `useEntityInspector` enumerates entities through `World.forEachEntity` instead of casting the world to a private `nextId` and scanning the id range.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- 8696136: README truth pass (foundation + runtime + systems tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme`), api-specs links are absolute (resolve on npmjs.com), and private-game references are removed.

  - Snippets corrected to the real API where they had drifted: `SeededRNG.float(min, max)`; `defineComponent(name, () => defaults)`; `postfx` `create*` factories are `(id, uniforms)`; `render` `drawSprite`/`SpriteColor`; `loadCanvasKit(wasmUrl)`; `CollisionPair.entityA/entityB` + `createCollider(shape, opts)`; `events` `EventMap`-satisfying maps; `audio` `AudioContextLike`.
  - `storage`: the migration example now preserves player data across a version bump (was discarding it); the native MMKV adapter is shown as a structural peer (no `react-native-mmkv` dependency claim).
  - `render-web`: presentation uses the real `kit.MakeWebGLCanvasSurface(...)` rather than a placeholder duck-type.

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

- Add movement, lifetime, cull, and follower systems.

## 0.1.0

### Minor Changes

- Initial release.
