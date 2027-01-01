# @flare-engine/iap-revenuecat

## 0.5.4

### Patch Changes

- @flare-engine/iap@0.5.4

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

- Updated dependencies [e620cf7]
- Updated dependencies [a51addc]
- Updated dependencies [ae98432]
  - @flare-engine/iap@0.5.3

## 0.5.2

### Patch Changes

- 72b7b63: On Android, a provider created without `productCategory` now also asks for one-time products. `react-native-purchases` looks products up in one category per call and defaults to subscriptions, and the adapter passed no category, so a consumable or a non-consumable was asked for as a subscription. `getProducts` now looks the ids up as `'SUBSCRIPTION'` and then as `'NON_SUBSCRIPTION'` and returns both lists, subscriptions first. `purchase` looks the id up as a subscription and, when that finds nothing, as a one-time product, where it used to resolve `{ status: 'failed' }` with `Product not found`.

  A `productCategory` you set is passed in one lookup, as before, and nothing changes on iOS, where the category is ignored. When the subscription lookup of `getProducts` rejects, the call reports to `onError` and resolves `[]`, as a failed lookup did before. When only the one-time lookup rejects, the call reports to `onError` and resolves the subscriptions it found, so a catalog of subscriptions lists what it listed before. This was verified against the SDK's JavaScript and the code of its Android bridge, not against Google Play on a device.

  `Product.priceMicros` is now a whole number. It was the price times a million, unrounded, so a price of 32.99 came out as 32990000.000000004. It is rounded to the nearest micro.

  The README has two new sections: one on product categories, and one that says `restore()` runs RevenueCat's `restorePurchases`, which RevenueCat says to call only from a user action, and that `restoreOnBoot` of `@flare-engine/iap` therefore runs it at launch.

- Updated dependencies [72b7b63]
- Updated dependencies [1bd9f3f]
  - @flare-engine/iap@0.5.2

## 0.5.1

### Patch Changes

- @flare-engine/iap@0.5.1

## 0.5.0

### Patch Changes

- Updated dependencies [1879b05]
  - @flare-engine/iap@0.5.0

## 0.4.19

### Patch Changes

- Updated dependencies [dde3cbc]
  - @flare-engine/iap@0.4.19

## 0.4.18

### Patch Changes

- @flare-engine/iap@0.4.18

## 0.4.17

### Patch Changes

- @flare-engine/iap@0.4.17

## 0.4.16

### Patch Changes

- @flare-engine/iap@0.4.16

## 0.4.15

### Patch Changes

- @flare-engine/iap@0.4.15

## 0.4.14

### Patch Changes

- @flare-engine/iap@0.4.14

## 0.4.13

### Patch Changes

- @flare-engine/iap@0.4.13

## 0.4.12

### Patch Changes

- @flare-engine/iap@0.4.12

## 0.4.11

### Patch Changes

- Updated dependencies [607392b]
  - @flare-engine/iap@0.4.11

## 0.4.10

### Patch Changes

- be02a9c: Exports `RevenueCatStoreProduct`, `RevenueCatEntitlement`, `RevenueCatNonSubscriptionTransaction`
  and `RevenueCatCustomerInfo`, the SDK payload types the already-exported
  `RevenueCatPurchasesModule` exchanges, so a consumer can type a fake module. Nothing else changes.
  - @flare-engine/iap@0.4.10

## 0.4.9

### Patch Changes

- @flare-engine/iap@0.4.9

## 0.4.8

### Patch Changes

- @flare-engine/iap@0.4.8

## 0.4.7

### Patch Changes

- @flare-engine/iap@0.4.7

## 0.4.6

### Patch Changes

- @flare-engine/iap@0.4.6

## 0.4.5

### Patch Changes

- 8814ec2: Public release: every `@flare-engine/*` package is public on npm from this version, published from
  CI with npm provenance. No code changes; npm visibility is retroactive, so earlier versions are
  public too.
- Updated dependencies [8814ec2]
  - @flare-engine/iap@0.4.5

## 0.4.4

### Patch Changes

- @flare-engine/iap@0.4.4

## 0.4.3

### Patch Changes

- @flare-engine/iap@0.4.3

## 0.4.2

### Patch Changes

- @flare-engine/iap@0.4.2

## 0.4.1

### Patch Changes

- @flare-engine/iap@0.4.1

## 0.4.0

### Patch Changes

- 98bf004: PF-8: settle the published surface of `iap-revenuecat`, `ui-shop`, `ui`, `leaderboards` and
  `devtools` before the 0.4.0 freeze. Per ADR-0004.

  - `iap-revenuecat`'s structural `RevenueCatEntitlement` type declared a `purchaseDateMillis` field
    the real SDK never sends on an entitlement (verified against `react-native-purchases`' own
    `.d.ts` — it only has `latestPurchaseDateMillis`), so `purchasedAt` on a restored or
    transaction-streamed entitlement was always `Date.now()`, never the real purchase date. The
    adapter now reads `latestPurchaseDateMillis`. Store-transaction `purchasedAt` was already correct
    at runtime (hybrid-common's mappers do emit `purchaseDateMillis` there); the local type now also
    declares the SDK's ISO `purchaseDate` string and falls back to `Date.parse(purchaseDate)` when
    the millis field is absent, folding a malformed date to `undefined` first so it can't leak `NaN`
    past the final `Date.now()` fallback.
  - `ui-shop`'s `PaywallModal` called `entitlementStore.grant(entitlementKey)` instead of
    `grantProduct(productId)`, so a multi-entitlement product (e.g. a season pass) bought through the
    paywall granted only one key — the rest appeared only after the next restore, so the same
    purchase yielded a different entitlement set depending on which `ui-shop` component performed it.
    `PaywallModal` now calls `grantProduct(productId)`, matching `ShopScreen` and
    `RestorePurchasesButton`; the now-redundant `entitlementKey` prop is removed from
    `PaywallModalProps`.
  - `ui`'s `List` treated a `{items.map(...)}` child sitting alongside JSX siblings as a single item
    (a manual `Array.isArray` split only unwraps one level), so mapped children shared one visual
    slot with no gap between them. `List` now flattens `children` with `Children.toArray`, which also
    drops `null`/`undefined`/boolean the same way the old manual filter did.
  - `ui`'s `ShopPanel`/`ShopItem` — a second, unrelated shop-list component with zero consumers
    anywhere in the repo (`ui-shop`'s `ShopScreen` is the catalog/entitlement-aware one actually used)
    — is removed. This was flagged and deliberately left undecided once before
    (`package-findings-2026-07.md`); this row is the decision: keep the IAP-wired `ui-shop` surface,
    drop the lower-tier duplicate.
  - `leaderboards`' `MemoryLeaderboards` was a type alias adding nothing over `LeaderboardsProvider`.
    `createMemoryLeaderboards` now returns `LeaderboardsProvider` directly; the alias and its
    `index.ts` export are gone.
  - `devtools`' `DevtoolsContextValue` exposed `pause()` / `step()` / `resume()` directly, alongside
    the `scrubber` it was built from and the `useTimeScrub()` hook wrapping that same `scrubber` —
    three routes to one set of controls, and the direct context methods had no consumer (`<DevtoolsHUD>`
    and `<DevtoolsPanel>` both already use `useTimeScrub()`). `pause`/`step`/`resume` are removed from
    `DevtoolsContextValue`; `scrubber` and `useTimeScrub()` are unchanged.
  - @flare-engine/iap@0.4.0

## 0.3.1

### Patch Changes

- @flare-engine/iap@0.3.1

## 0.3.0

### Minor Changes

- b8bd067: restore maps active entitlements only (no re-granting expired); onTransaction listener lifecycle is leak-free + idempotent and emits every active entitlement; honest transaction id from the store transaction with a documented date fallback; getProducts takes an optional productCategory (fixes Android one-time empty catalog) + an onError hook on both getProducts/restore; peer deps drop phantom react and declare react-native >=0.79.0.
- 55d00a0: iap-revenuecat: configure exactly once under concurrent first calls.

  `ensureConfigured` gated on a boolean that flips only after two awaits (`getSDK()` +
  `import('react-native')`), so concurrent first callers — e.g. `Promise.all([getProducts(),
restore()])` — all passed the guard and each called `Purchases.configure`, which RevenueCat
  rejects as a double-configure. The boolean is replaced by a memoized `configurePromise`
  awaited by every entrypoint, so `configure` runs exactly once for all in-flight callers. A
  failed configure clears the memo so a later call retries (preserving the old flag's
  stay-unset-on-throw behavior). No API-surface change.

- 7c4f7cf: Packaging polish across all shipping manifests. Every package now declares `engines: { "node": ">=20" }`. Each package's `exports["."]` carries per-condition type declarations — ESM consumers (`import`) resolve `./dist/index.d.mts` and CommonJS consumers (`require`) resolve `./dist/index.d.ts`, so the declaration file always matches the resolved module format instead of an ESM import falling back to the CJS-flavored `.d.ts` (the `"."`-level `types` that previously shadowed the ESM condition is removed; the root `types` field is retained for legacy/`node10` resolution). The `@types/react` dev floor moves from `^18` to `^19` across the React-facing packages, matching the installed React 19 runtime. No runtime or public API surface changes.
- 376969a: Build toolchain modernized across all packages, with no runtime or public API changes. Every package is now bundled with `tsdown` (Rolldown-based, replacing the unmaintained `tsup`); dist output (`.js`/`.mjs`/`.d.ts`/`.d.mts` + sourcemaps) is byte-compatible, so `exports` maps and installed shape are unchanged. Lint runs on Biome 2, the TypeScript floor moves to 5.9 (with `erasableSyntaxOnly`, `noUncheckedSideEffectImports`, and `moduleDetection: "force"` added as guards), and Bun ambient types are removed from the shipped-source typecheck. The `@flare-engine/engine` README now documents that the engine is architecture-agnostic and imposes no React Native New Architecture requirement of its own.

### Patch Changes

- 8128b8b: tier-2 packages ship local providers with a written adapter-author contract, replacing the interface-only stubs and the "adapters land at 0.2.0" promises.

  - leaderboards adds `createMemoryLeaderboards(opts?)` — an in-memory `LeaderboardsProvider` (single local identity + `seed` competitors; best-score submit; descending ranking with insertion-order tie-break; sequential 1-based ranks).
  - achievements adds `createMemoryAchievements()` and `createStorageAchievements(store, opts?)` over a structural `AchievementsStore` `{ get, set }` (no storage dep). Defines the contract: progress is clamped to `[0,1]` and monotonic (non-finite → 0), `unlock(id)` fully unlocks, unlock latches `unlockedAt` once, re-unlock is a no-op; the storage variant hydrates lazily, persists per mutation, and serializes writes.
  - analytics adds `createMemoryAnalytics(opts?)` (bounded ring buffer with `getEvents`/`clear`, drop-oldest) and `createConsoleAnalytics(opts?)`, and wires the previously-dead `AnalyticsEvent` into a discriminated union (`track`/`identify`/`screen`) that the providers record. Note: `AnalyticsEvent`'s shape changed from the flat `{ name, props?, timestamp }` to the union — no runtime consumer existed at 0.2.1.
  - iap: correct the `Product.priceMicros` JSDoc from "cents" to micros (millionths of a unit; e.g. $0.99 → 990000), matching the field name and the RevenueCat adapter.
  - iap-revenuecat: strip the `.claude/skills` + private-repo recipe links from the README.

- Updated dependencies [b113ca3]
- Updated dependencies [ff62507]
- Updated dependencies [7c4f7cf]
- Updated dependencies [376969a]
- Updated dependencies [abdb991]
- Updated dependencies [8128b8b]
  - @flare-engine/iap@0.3.0

## 0.2.1

### Patch Changes

- Remove phantom `@flare-engine/*` dependencies that were declared in `package.json` but never imported from source (packaging hygiene; no runtime or API change). A new `check:deps` CI guardrail enforces that declared dependencies match actual imports and that the graph stays strictly downward-only.

- Updated dependencies []:
  - @flare-engine/iap@0.2.1

## 0.2.0

### Minor Changes

- Version bumped as part of the 0.2.0 lockstep release.

## 0.1.0

### Minor Changes

- Initial release.
