# @flare-engine/storage

## 0.5.4

## 0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: Three fixes to `createIndexedDbAdapter`, and four to the rest of the package.

  - **A second store name in one IndexedDB database now works.** The adapter opened every database at version 1 and created its store only when the database itself was created. A `storeName` that was not in an existing database was never created, and every call rejected with `NotFoundError`: with two adapters on one `dbName`, and for players who already had the database when a release changed `storeName`. The adapter now opens the database at the version it has and, when its store is missing, raises the version by one to create it. It therefore owns the version of its database: do not open the same database elsewhere with a fixed version. **Adding a store name to an existing database cannot be undone by rolling back:** it leaves the database at version 2 or higher, and 0.5.1 and earlier open it at version 1, which then fails with `VersionError` on every call, so a rolled-back app or an old cached bundle loses access to that database (the data stays intact for the newer build; a database with one store stays at version 1). Creating a store needs every other connection to the database closed, so an adapter now closes its own when another connection asks and opens again on its next call. While a connection that does not close is open (a tab still running an earlier build, or a connection other code opened), the calls of every adapter on that database that has no connection reject with an error that says the store is blocked, and work once it has closed and the store has been created. That includes an adapter of a store that already existed, which kept working beside such a tab before. The calls reject when the browser reports the block, or after one second without an answer from it, because Firefox does not report it when the connection that stays open is the older one; a connection that is closing but needs more than a second to finish a write causes the same rejection. Run in Chromium 159, Firefox 159 and WebKit 27.2: two stores in one database, three new stores opened at once beside a busy one, a database reopened after its version was raised, the blocked case with the other connection older and newer than the adapter's and in another tab, a call made before the block is known, and 0.5.1 failing to open a database a store was added to.
  - **`set`, `delete` and `clear` of the IndexedDB adapter resolve when the transaction completes, not when the request succeeds,** and reject with the transaction's error when it aborts. A write whose request succeeded and whose transaction then aborted used to resolve. This is tested against a model of IndexedDB, not against a browser that ran out of space. A hand-written IndexedDB double whose transactions have no `oncomplete` property still settles on the request.
  - **The IndexedDB adapter replaces a connection it has lost.** It kept one connection for its lifetime, so after the browser closed it every call rejected until the page was reloaded. The adapter now drops the connection on its `close` and `versionchange` events, and a call that finds the connection closed opens a new one and runs once more. Deleting the database while an adapter is open is no longer blocked by it, and the adapter works on the new, empty database afterwards (run in the same three browsers).
  - **`saveSlot` refuses data that `loadSlot` could not read back.** It validated the value it was given but stored its JSON, and JSON turns an `undefined` array element into `null` and drops a top-level `undefined`. With `s.array(s.optional(s.string()))`, `['sword', undefined]` was saved and then failed the same schema on every load. `saveSlot` now also runs the schema on the value as it reads back from JSON and rejects before anything is written. An `undefined` object field still saves and loads as before.
  - **`createMmkvAdapter` accepts an instance of `react-native-mmkv` 4,** which removes a key with `remove` and has no `delete`, so `delete` and `deleteSlot` threw on it and the instance did not type-check as `MMKVLike`. The adapter calls `remove` when the instance has one and `delete` otherwise, and the new exported type `MMKVLikeV4` describes the version 4 instance. `MMKVLike` is unchanged. The README shows `createMMKV()`. Checked against the type declarations of `react-native-mmkv` 4, not run on a device with it.
  - **`s.object`, `s.array`, `s.optional` and `s.union` accept a hand-written `Schema`.** They read an internal function that only schemas made by `s` have, so a schema with just `parse` and `safeParse` threw a `TypeError` from inside them, from `safeParse` too. They now call its `safeParse` and put its error under the field path. The same holds for a schema made by spreading one of `s` and replacing `safeParse`, as in `{ ...s.number(), safeParse }`: the combinators ran the check of the schema it was spread from and skipped the replacement, so a value it refuses was accepted inside them and is now refused.
  - **`Storage.importJSON` no longer clears the storage before it writes.** A write that failed part-way left the old keys deleted and only some of the imported ones stored. It now writes the imported entries first and then deletes the stored keys the payload does not have, so a failed write rejects with nothing deleted. The import is still not atomic: the keys written before the failure hold the imported values. Until the deletes run, the adapter holds the old keys and the imported ones together. A custom adapter sees `set` and `delete` calls where it saw one `clear`.

  Widens: storage: function createMmkvAdapter

  <!-- symbols-ok: NotFoundError, VersionError, createMMKV, TypeError -->

## 0.5.1

## 0.5.0

### Patch Changes

- a8287ea: **Docs:** the `runMigrations` JSDoc and the README now state an existing behaviour that the tests
  pin. No runtime code changes.

  - Only a missing version between two listed steps throws as a gap. A version with no step below the
    lowest or above the highest listed step is a bump that changes nothing:
    `runMigrations(d, 1, 3, [{ version: 3, migrate }])` runs the v3 step on v1-shaped data, and
    `runMigrations(d, 1, 3, [])` returns `d` unchanged.

- bb37cad: **Fixed:** `DocumentStore.load()` no longer rejects when the adapter's write fails. If `adapter.set`
  fails on first run or over a malformed document, `load()` returns the `parse(undefined)` then
  `onFirstRun` document unpersisted, and the write error is not reported. A failed read is unchanged:
  if `adapter.get` rejects or throws, `load()` rejects with that error, writes nothing and caches
  nothing, so `get()` still throws and `load()` can be called again. The documentation used to say
  `load()` never throws; it now names the failed read as the one adapter failure that rejects.
  `save()` and `importJSON()` still reject on a failed write, and a `parse` or `onFirstRun` that
  throws still rejects `load()`.

  **Fixed:** `s.number()` rejects `Infinity` and `-Infinity`. JSON writes both as `null`, so a value
  the schema accepted was saved as one it then refused to load. `createStorage().saveSlot` therefore
  rejects on such a value instead of writing it. The error for a non-finite number, `NaN` included,
  now reads `expected finite number, got Infinity` (or `-Infinity`, `NaN`); for `NaN` it used to read
  `expected number, got number`.

## 0.4.19

## 0.4.18

## 0.4.17

## 0.4.16

## 0.4.15

## 0.4.14

## 0.4.13

## 0.4.12

## 0.4.11

### Patch Changes

- bcf8bb1: `createStorageAchievements` no longer caches a failed hydration: when `store.get` rejects, that
  call rejects and the next call reads again, so a transient read error no longer strands every later
  `unlock` / `getState` / `getAll` on the stale rejection. A failed read writes nothing, so it cannot
  lead to the stored array being overwritten. `createIndexedDbAdapter` likewise retries
  a failed `indexedDB.open` on the next call instead of returning the same rejection forever.
- 1f1faf7: `createStorage` no longer writes a `__flare_version` key on `saveSlot`, and `createDocumentStore` no longer writes a `__flare_doc_version` key when it persists the document. Nothing in the package read either key: the version that drives migrations lives in each stored envelope, and those envelopes are unchanged, so existing data loads as before. Keys already present in a store are left in place, not deleted.

  <!-- symbols-ok: __flare_version, __flare_doc_version -->

- d2e8c85: The slot store and the document store now share one internal envelope type and guard. No behaviour
  or API change.

## 0.4.10

### Patch Changes

- ed70198: `saveSlot(name, data, header?)` takes an optional JSON-serialisable header, stored in the slot
  envelope beside `data` and omitted when not given, so a header-less save writes the same string as
  before and a save without one drops the slot's previous header; a header that `JSON.stringify`
  rejects fails the save before anything is written. `listSlotHeaders()` returns one `SlotHeader<H>`
  (`{ name, version, header }`) per slot from the envelope alone, running no migration and no
  schema: a malformed or unreadable slot lists as `version: null, header: null` without failing the
  others, and only a rejecting `adapter.keys()` rejects the call. `Storage` and `createStorage` gain
  a second generic `H = unknown`, inferred from the new `parseHeader` option, a `Sanitizer<H>` run on
  each stored header at list time to repair stale shapes (headers are not migrated). `loadSlot` and
  `listSlots` are unchanged.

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

- 2ae386c: storage: fix importJSON atomicity and runMigrations gap enforcement. `importJSON` now validates every entry is a string before calling `adapter.clear()`, so a corrupt payload leaves storage untouched. `runMigrations` now throws on version gaps in the migrations list and on a highest migration version that exceeds the target, matching the existing doc comment contract.

## 0.2.1

## 0.2.0

### Minor Changes

- Add the document store and value sanitizers (XP9).

## 0.1.0

### Minor Changes

- Initial release.
