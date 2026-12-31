---
'@flare-engine/iap': patch
'@flare-engine/iap-revenuecat': patch
---

`EntitlementStore` now revokes entitlements the store no longer reports as owned.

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
