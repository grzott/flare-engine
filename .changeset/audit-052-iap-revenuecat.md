---
'@flare-engine/iap-revenuecat': patch
---

On Android, a provider created without `productCategory` now also asks for one-time products. `react-native-purchases` looks products up in one category per call and defaults to subscriptions, and the adapter passed no category, so a consumable or a non-consumable was asked for as a subscription. `getProducts` now looks the ids up as `'SUBSCRIPTION'` and then as `'NON_SUBSCRIPTION'` and returns both lists, subscriptions first. `purchase` looks the id up as a subscription and, when that finds nothing, as a one-time product, where it used to resolve `{ status: 'failed' }` with `Product not found`.

A `productCategory` you set is passed in one lookup, as before, and nothing changes on iOS, where the category is ignored. When the subscription lookup of `getProducts` rejects, the call reports to `onError` and resolves `[]`, as a failed lookup did before. When only the one-time lookup rejects, the call reports to `onError` and resolves the subscriptions it found, so a catalog of subscriptions lists what it listed before. This was verified against the SDK's JavaScript and the code of its Android bridge, not against Google Play on a device.

`Product.priceMicros` is now a whole number. It was the price times a million, unrounded, so a price of 32.99 came out as 32990000.000000004. It is rounded to the nearest micro.

The README has two new sections: one on product categories, and one that says `restore()` runs RevenueCat's `restorePurchases`, which RevenueCat says to call only from a user action, and that `restoreOnBoot` of `@flare-engine/iap` therefore runs it at launch.
