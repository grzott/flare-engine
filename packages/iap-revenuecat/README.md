# @flare-engine/iap-revenuecat

Concrete `IAPProvider` adapter for [@flare-engine/iap](https://github.com/grzott/flare-engine/tree/main/packages/iap) backed by [RevenueCat](https://www.revenuecat.com/) (`react-native-purchases`).

## Install

```sh
bun add @flare-engine/iap-revenuecat react-native-purchases
```

## Usage

```tsx
import { createRevenueCatProvider } from '@flare-engine/iap-revenuecat';
import { createProductCatalog, IAPContext } from '@flare-engine/iap';

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game'], type: 'non-consumable' },
  { productId: 'gems.100', grants: [], type: 'consumable' },
]);

const provider = createRevenueCatProvider({
  apiKeyIos: 'appl_...',
  apiKeyAndroid: 'goog_...',
  catalog,
});

export function App() {
  return (
    <IAPContext.Provider value={provider}>
      {/* ... */}
    </IAPContext.Provider>
  );
}
```

`react-native-purchases` is a **peer dependency** and is never bundled into this package. The SDK is lazy-imported on first use, so platforms without it (e.g. web) are unaffected until `getProducts`, `purchase`, `restore` or `getOwnedProductIds` is called.

## Product categories

On Android, `react-native-purchases` looks products up in one category per call, and its default
is subscriptions. With no `productCategory` in the config, this adapter looks an id up as a
subscription and then as a one-time product, so one catalog can hold both: `getProducts` makes both
lookups, and `purchase` stops at the first that finds the product. Set `productCategory`
(`'SUBSCRIPTION'` or `'NON_SUBSCRIPTION'`) to make one lookup in that category only. iOS ignores
the category, so one lookup is made there.

When the one-time lookup of `getProducts` fails after the subscription lookup found products, the
error goes to `onError` and those subscriptions are returned. When the subscription lookup fails,
`getProducts` returns `[]`.

## Restoring purchases

`restore()` calls `Purchases.restorePurchases()`. RevenueCat's guidance is to call that only from
a user action, such as a "Restore purchases" button: it can show the store's sign-in prompt and can
transfer purchases from another app user id. See
[Restoring purchases](https://www.revenuecat.com/docs/getting-started/restoring-purchases).

Keep that button: it is the one path that reaches every purchase of the store account.

## Reading what the player owns at launch

`getOwnedProductIds()` reads the customer info with `Purchases.getCustomerInfo()`. It shows no
store prompt and never calls `restorePurchases()`, so it is safe at launch.
`EntitlementStore.restoreOnBoot(provider)` from `@flare-engine/iap` uses it with this adapter.
`attachProvider(provider)` does not read: it grants from the customer info updates RevenueCat sends.

After a reinstall an anonymous app user id is new and owns nothing yet. So when you set no
`appUserId` and the customer info shows nothing owned, the adapter calls `Purchases.syncPurchases()`
once, which sends the purchases on the device to RevenueCat without a prompt, and reads again. With
an `appUserId` it does not sync: the customer info of that id is already complete. An empty
`appUserId` counts as none, and the SDK is then configured with an anonymous id. Reads started
together share one sync.

The result is the product ids of the active entitlements, the active subscriptions and the one-time
purchases in the history, without the products your `catalog` types `'consumable'`. On Android a
subscription is listed by its product id and as `product:plan`. When the read or the sync fails,
the error goes to `onError` and the result is `null`, not an empty list, and `restoreOnBoot` then
changes nothing.

The sync finds only what the device's store data holds. A purchase it misses comes back when the
player uses the restore button.

## Transactions and consumables

Credit a consumable only from the `purchase()` result. `restore()` and `onTransaction` report what
the player owns, not each purchase.

Pass your `catalog` in the config and give each entry a `type`:

- `restore()` returns the active entitlements and the one-time purchases in the history, without
  the products typed `'consumable'`. A product that is not in the catalog, or has no `type`, is
  returned. Without a catalog, `restore()` returns the whole one-time history, consumables
  included, because the adapter cannot tell them apart.
- `onTransaction` reports each active entitlement, and each owned product typed
  `'non-consumable'` that has no RevenueCat entitlement. Each is reported once per subscription to
  `onTransaction`, so again after a restart, and a store subscription again when it renews.

`Transaction.id` is the store's transaction id where the SDK gives one: for a one-time purchase,
and from `purchase()` for a subscription. Where it gives none, the id is the product id and the
entitlement's latest purchase date, such as `premium_monthly:1700000000000`. `restore()` and
`onTransaction` use that form for a subscription, so one subscription purchase has one id from
`purchase()` and another from them.

## Env-gated fallback

In CI or dev builds without RevenueCat keys, select `NoopIAPProvider` from
`@flare-engine/iap` instead of this adapter behind your own env flag, so nothing
touches the native SDK until real keys are present.
