---
'@flare-engine/iap-revenuecat': patch
'@flare-engine/iap': patch
---

The RevenueCat adapter now reports store transactions from `restore()`, `onTransaction` and `purchase()`, not the entitlement list and the purchase history.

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
