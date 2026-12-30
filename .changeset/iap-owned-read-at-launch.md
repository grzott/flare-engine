---
'@flare-engine/iap': patch
'@flare-engine/iap-revenuecat': patch
---

`EntitlementStore.restoreOnBoot` no longer runs a store restore at launch with the RevenueCat adapter.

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
