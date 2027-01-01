# @flare-engine/iap

## 0.5.4

### Patch Changes

- @flare-engine/events@0.5.4

## 0.5.3

### Patch Changes

- e620cf7: `EntitlementStore.restoreOnBoot` no longer runs a store restore at launch with the RevenueCat adapter.

  Before, `restoreOnBoot` called `provider.restore()`. With `@flare-engine/iap-revenuecat` that is RevenueCat's `restorePurchases`, which RevenueCat says to call only from a user action: it can show the store's sign-in prompt and can move purchases between app user ids.

  What changed:

  - `IAPProvider` gains the optional `getOwnedProductIds()`. It resolves the product ids the player owns now, read without a store prompt. It resolves `null` when the provider could not tell, and an empty array only when the player owns nothing.
  - `restoreOnBoot` uses `getOwnedProductIds` when the provider has it, grants those products and does not call `restore()`. It only grants: a `null` or empty read takes nothing away. A provider without the method is restored as before.
  - The RevenueCat provider has `getOwnedProductIds`. It reads RevenueCat's `getCustomerInfo`. With no `appUserId` in the config and nothing owned in the answer, it calls RevenueCat's `syncPurchases` once per provider and reads again, so a reinstalled app whose anonymous id is new gets its purchases back. With an `appUserId` it does not sync. Reads started together share one sync. A failed read or sync goes to `onError` and resolves `null`.
  - An empty `appUserId` now counts as none. The adapter passed `''` on to RevenueCat's `configure`; it now passes `null`, so the SDK makes an anonymous id, and the launch read treats the id as anonymous.
  - The result holds the product ids of the active entitlements, the active subscriptions and the one-time purchases in the history, without the products the config's `catalog` types `'consumable'`. On Android a subscription is listed by its product id and as `product:plan`.
  - `RevenueCatPurchasesModule` gains the optional `getCustomerInfo` and `syncPurchases`, and `RevenueCatCustomerInfo` the optional `activeSubscriptions`. A module or a fake typed without them still fits; `getOwnedProductIds` then resolves `null`.

  What this changes for existing code:

  - With the RevenueCat adapter, `restoreOnBoot` no longer calls `restorePurchases`. The sync finds only what the device's store data holds, so keep a "Restore purchases" button that calls `restore()`.
  - A wrapper around an `IAPProvider` has to pass `getOwnedProductIds` on, or `restoreOnBoot` calls its `restore()` as before.
  - A hand-written `RevenueCatPurchasesModule` fake without `getCustomerInfo` makes `restoreOnBoot` grant nothing with this adapter. Add the method to the fake.

- a51addc: `EntitlementStore` now revokes entitlements the store no longer reports as owned.

  Before, the entitlement store only ever added keys. A subscription that lapsed or a purchase that was refunded stayed entitled until the process ended, and on every later launch when the game saved `snapshot()` and passed it back as `initial`.

  What changed:

  - `EntitlementStore` gains `reconcile(ownedProductIds)`. It makes the set match the products the player owns now, with at most one `onChange`: it grants their keys and revokes every other key the catalog grants. It keeps a key passed to `grant(key)`, a key the catalog does not know, and a key that a catalog entry typed `'consumable'` grants.
  - `IAPProvider` gains the optional `onOwnedChange(cb)`. The provider calls `cb(owned, complete)` with every product the player owns, each time it learns it. `complete` is `false` when the list may miss a product the player owns.
  - `attachProvider` subscribes to `onOwnedChange` when the provider has it, and not to `onTransaction`. A complete list goes to `reconcile`. A list that is not complete only grants. A provider without the method is attached as before.
  - The RevenueCat provider has `onOwnedChange`. It reports the whole owned set in one call for each customer info update and after each `getOwnedProductIds()` read. With an `appUserId` every list is complete. With an anonymous id a list is complete only after the purchases on the device have reached the id, through the sync of a `getOwnedProductIds()` read or through a `restore()`, and only when the customer info shows the id has a history: something owned, or an entitlement it once had. So a new anonymous id after a reinstall loses nothing that was saved. A failed read reports nothing.
  - A list is not complete when the config's `catalog` holds an Android subscription as `product:plan` and the customer info names the product but no plan.
  - A product bought through `purchase()` is listed as owned until a customer info lists it, so an update that is older than the purchase takes nothing away.
  - `getOwnedProductIds()` and `restore()` of the RevenueCat provider leave out a one-time product when RevenueCat lists its entitlement as no longer active, as after a refund. A product with another entitlement that is active is still reported.
  - Both READMEs and `docs/design/api-specs.md` say that saved entitlements are a cache and the store is the source of truth, and describe expiry and refunds.

  What this changes for existing code:

  - With the RevenueCat adapter, `attachProvider` can now take away a key. Listen to `onChange` and lock the content again.
  - With an anonymous id, call `restoreOnBoot(provider)` at launch after `attachProvider(provider)`. Without a read, nothing is revoked. The read syncs only when it finds nothing owned, so for an anonymous player who still owns something else, a lapsed or refunded product is revoked only after a `restore()`.
  - After a `restore()` the launch read does not sync again in that provider.
  - The TSDoc of `CatalogEntry.type` said the entitlement store ignores it. `reconcile` reads it, and the text now says so.
  - A key granted with `grant(key)`, saved and loaded through `initial` is no longer marked as direct. When the catalog also grants that key, `reconcile` can revoke it. Call `grant(key)` again after loading.
  - With the RevenueCat adapter, `attachProvider` now grants every owned one-time product, also one the catalog does not type. Before, it granted a one-time product with no entitlement only when the catalog typed it `'non-consumable'`. Type every consumable in the catalog you pass to the adapter.
  - A hand-written object typed `EntitlementStore` needs a `reconcile` method. A wrapper around an `IAPProvider` has to pass `onOwnedChange` on, or `attachProvider` only grants, as before.
  - Attach a RevenueCat entitlement to every product that can be refunded or can expire. A one-time product with no entitlement stays owned while it is in the purchase history.

- ae98432: The RevenueCat adapter now reports store transactions from `restore()`, `onTransaction` and `purchase()`, not the entitlement list and the purchase history.

  Before, `restore()` returned every entry of the one-time purchase history, consumables included, and `onTransaction` called back for every active entitlement on every customer-info update, with the entitlement identifier as the `Transaction` id. A `purchase()` with no store transaction used the customer's original purchase date as the id, the same string for every purchase by that user. `EntitlementStore` hid this, because granting twice changes nothing. A game that credited a consumable or kept a ledger from these results got repeats and colliding ids.

  What changed:

  - `RevenueCatConfig` takes an optional `catalog`, a `ProductCatalog`. The adapter reads only the `type` of each `CatalogEntry`. With it, `restore()` leaves out history entries of products typed `'consumable'`. A product that is not in the catalog, or has no `type`, is still returned, and so is every active entitlement. Without a catalog `restore()` returns the whole one-time history as before, because the adapter cannot tell a consumable from a product the player keeps.
  - `restore()` returns each store transaction once. A one-time product that also unlocks an entitlement was returned twice and is now one result.
  - `onTransaction` reports each transaction id once per subscription to it. Two updates with the same active set call back once. A new subscriber still gets the whole owned set, so the owned set is reported again after a restart, and a store subscription is reported again when it renews. An id whose callback threw is reported again on the next update.
  - With a catalog, `onTransaction` also reports an owned product typed `'non-consumable'` that has no RevenueCat entitlement. It never reports a consumable, or a product of unknown type, from the history.
  - The `Transaction` id is the store's transaction id where the SDK gives one. `purchase()` now reads it from the `transaction` of the SDK's purchase result, which is there for subscriptions too, and then from the one-time history. Otherwise the id is the product id and the entitlement's latest purchase date, written `<productId>:<milliseconds>`, so two purchases of one subscription get different ids. With no such date it is the product id and the current time.
  - On Android, a purchased `product:plan` id is matched to the entitlement of that product and plan. `RevenueCatEntitlement` gains the optional `productPlanIdentifier` for this.

  Credit a consumable only from the `purchase()` result. The package README says so.

  What this changes for existing code:

  - Ids that were not store transaction ids have a new form. A ledger keyed on the old ids (an entitlement identifier, or the original purchase date) sees each of those purchases once more under its new id.
  - `restore()` and `onTransaction` have no store id for a subscription and use the date form, so one subscription purchase can have one id from `purchase()` and another from them.
  - With a catalog, a restore by a player whose history holds only consumables returns no result. `RestorePurchasesButton` then shows its empty text where it showed its success text.
  - After an entitlement was reported, the same entitlement with the same purchase date is not reported again to that subscriber, also when it lapsed and came back in between.

  `CatalogEntry.type` was documented as a UI hint that no logic reads. The entitlement store still ignores it; its TSDoc now says an adapter may read it.

  The return type of `purchaseStoreProduct` in `RevenueCatPurchasesModule` gains the optional `transaction`. A module or a fake that returns only `customerInfo` still fits.

  Widens: iap-revenuecat: RevenueCatPurchasesModule.purchaseStoreProduct

- Updated dependencies [2acdb11]
  - @flare-engine/events@0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: `grantProduct` of the entitlement store now grants an empty-string entitlement key. A catalog entry with `grants: ['']` granted nothing and fired no `onChange`, while `grant('')` stores that key and `canAccessContent` checks `''` like any other key.

  The TSDoc of `restoreOnBoot` now says that it makes the call a "Restore purchases" button makes, and what that is with `@flare-engine/iap-revenuecat`. Its behaviour is unchanged.

- 1bd9f3f: The source of every package now compiles under TypeScript's isolatedDeclarations option: each export states its type instead of leaving it inferred. Nothing changes for a consumer. The published `.d.ts` and `.d.mts` files are byte for byte the same as before, and so is the built JavaScript of every package but `@flare-engine/render`. There, six shader sources that shared a hash helper through string interpolation now spell it out, and each exported string holds the same text as before (#829).
  - @flare-engine/events@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/events@0.5.1

## 0.5.0

### Patch Changes

- 1879b05: **Fixed:** `canAccessContent` treats only an `undefined` `requiresEntitlement` as not gated. An
  empty string was read as "no entitlement required" and returned `true` without asking the store; it
  is now checked like any other key, so `canAccessContent({ requiresEntitlement: '' }, store)` returns
  `store.isEntitled('')`, which is `false` unless `''` itself was granted. A spec with no
  `requiresEntitlement`, or with it set to `undefined`, still returns `true`.
- Updated dependencies [52cbaf5]
- Updated dependencies [3f40973]
  - @flare-engine/events@0.5.0

## 0.4.19

### Patch Changes

- dde3cbc: Importing only a React-free export from these five packages no longer pulls `react` into the bundle
  (#506). Each package was published as a single `dist/index.mjs` that imported `react` and created
  its context (`LeaderboardsContext`, `AchievementsContext`, `AnalyticsContext`, `HapticsContext`,
  `IAPContext`) with an unannotated top-level `createContext` call, so that call and the `react`
  import stayed in a consumer's bundle even when the context was unused.

  Two changes:

  - The `createContext` call is annotated `/* @__PURE__ */`. On its own this removed the call from the
    bundle but left the `react` import behind.
  - The packages are now built one output file per source module (`dist/context.mjs`,
    `dist/provider.mjs`, … next to `dist/index.mjs`, and the same for CJS and the type declarations),
    so the module that imports `react` can be dropped as a whole.

  Checked with Bun's bundler against each package's built `dist/index.mjs`, with `react` external: a
  bundle importing only `createMemoryLeaderboards`, `createMemoryAchievements`,
  `createMemoryAnalytics`, `createWebVibrationProvider` or `createEntitlementStore` now has no `react`
  import and no `createContext` call. Other bundlers were not tested. A test in each package keeps it
  that way.

  The entry points in each package's `exports` map are unchanged; the extra files under `dist/` are
  not exported subpaths. No exported symbol or signature changes.

  <!-- React's function, named for context; not a Flare export. -->
  <!-- symbols-ok: createContext -->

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

- 607392b: Internal refactor: `getGrantsForProduct` now delegates to `getCatalogEntry`, so the catalog scan lives in one place, and `CatalogEntry.type` now derives its union from `Product.type` instead of repeating it. No behaviour or API change.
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

- ff62507: Peer-dependency floor bump + Skia decoupling across the React-facing packages, plus a new web frame-renderer export. Floors move to `react >=19` and `react-native >=0.79` (Skia 2.x requires RN 0.79, not 0.78) wherever those peers are declared. `@shopify/react-native-skia` moves to `>=2.0.0` where it is still required (`react`, `engine`), is dropped entirely as a peer from `render` and `assets` (both already inject a structural `*Like` Skia module and never import Skia), and becomes an **optional, type-only** peer of `shapes` (used only for the `import type` in `draw.ts`) and an **optional, injected** peer of `postfx` (Skia is passed in at runtime; the floor moves from `>=1.0.0` to `>=2.0.0`). `react-native-gesture-handler` is dropped as a peer from `input`, `react`, and `engine` (no runtime usage). `engine` gains `react-native-safe-area-context >=4.0.0` as a required peer, matching `<GameView>`'s inset resolution.

  `@flare-engine/render-web` additionally ships `createWebFrameRenderer(kit: CanvasKit): FrameRenderer` — the web/CanvasKit analog of `@flare-engine/react`'s `createSkiaFrameRenderer`, a thin composition `createFrameRenderer(createWebSkiaModule(kit))`; presentation (replaying `endFrame()` onto a surface and flushing) stays the consumer's responsibility. Also fixes the `render-web` on-screen post-FX surface so `resize()` correctly rebuilds the WebGL onscreen surface (`postfx-surface.ts`), preventing a stale-size onscreen target after a canvas resize.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.
- abdb991: README truth pass (ui / integration / tooling tiers): every `ts`/`tsx` example now typechecks against the workspace (enforced by `bun run check:readme` — all 41 packages green) and api-specs links are absolute.

  - Snippets corrected to the real API: `ui` `Button` takes `label` (not children); `react` `<VirtualJoystick onStateChange={…}>` inside a component (the empty-arrow parse error is gone); `devtools` `DevtoolsProvider` requires `snapshot`/`world`/`loop` and `useEntityInspector` exposes `entities` (not `components`); `testing` demonstrates the utility without the unavailable `expect` global; `ui-shop`/`iap`/`achievements` declare their context/store/gate placeholders with the real exported types (`NoopIAPProvider`, `AchievementsStore`, `canAccessContent`).
  - `create-flare-app` (private) had its showcase link pointed at flareengine.dev.

  (Root `README.md`/`CONTRIBUTING.md` also updated — status block to the 0.3.0 lockstep/October public flip, restricted-npm section removed, lockstep versioning story, flarerpg.org disambiguation, stub→shipping honesty for the tier-2 + haptics rows — but those are repo-root docs, not shipped in any tarball.)

### Patch Changes

- b113ca3: engine-wide: scrub private-game vocabulary from shipping JSDoc. Doc comments in a11y (`bridge.ts`), assets (`procedural-atlas.ts`), engine (`tier2-wiring.ts`), iap (`catalog.ts`/`entitlements.ts`), shapes (`types.ts`), share (`screenshot-scene.ts`), and ui (`dialogue-panel.tsx`/`main-menu-kit.tsx`/`shop-panel.tsx`) are rewritten project-neutral, so no game name, private repo URL, or internal phase/session numbers reach the published `.d.ts`. Comment-only — no API or behavior change.
- 8128b8b: tier-2 packages ship local providers with a written adapter-author contract, replacing the interface-only stubs and the "adapters land at 0.2.0" promises.

  - leaderboards adds `createMemoryLeaderboards(opts?)` — an in-memory `LeaderboardsProvider` (single local identity + `seed` competitors; best-score submit; descending ranking with insertion-order tie-break; sequential 1-based ranks).
  - achievements adds `createMemoryAchievements()` and `createStorageAchievements(store, opts?)` over a structural `AchievementsStore` `{ get, set }` (no storage dep). Defines the contract: progress is clamped to `[0,1]` and monotonic (non-finite → 0), `unlock(id)` fully unlocks, unlock latches `unlockedAt` once, re-unlock is a no-op; the storage variant hydrates lazily, persists per mutation, and serializes writes.
  - analytics adds `createMemoryAnalytics(opts?)` (bounded ring buffer with `getEvents`/`clear`, drop-oldest) and `createConsoleAnalytics(opts?)`, and wires the previously-dead `AnalyticsEvent` into a discriminated union (`track`/`identify`/`screen`) that the providers record. Note: `AnalyticsEvent`'s shape changed from the flat `{ name, props?, timestamp }` to the union — no runtime consumer existed at 0.2.1.
  - iap: correct the `Product.priceMicros` JSDoc from "cents" to micros (millionths of a unit; e.g. $0.99 → 990000), matching the field name and the RevenueCat adapter.
  - iap-revenuecat: strip the `.claude/skills` + private-repo recipe links from the README.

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
