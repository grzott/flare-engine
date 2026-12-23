# @flare-engine/iap-revenuecat

Concrete `IAPProvider` adapter for [@flare-engine/iap](https://github.com/grzott/flare-engine/tree/main/packages/iap) backed by [RevenueCat](https://www.revenuecat.com/) (`react-native-purchases`).

## Install

```sh
bun add @flare-engine/iap-revenuecat react-native-purchases
```

## Usage

```tsx
import { createRevenueCatProvider } from '@flare-engine/iap-revenuecat';
import { IAPContext } from '@flare-engine/iap';

const provider = createRevenueCatProvider({
  apiKeyIos: 'appl_...',
  apiKeyAndroid: 'goog_...',
});

export function App() {
  return (
    <IAPContext.Provider value={provider}>
      {/* ... */}
    </IAPContext.Provider>
  );
}
```

`react-native-purchases` is a **peer dependency** and is never bundled into this package. The SDK is lazy-imported on first use, so platforms without it (e.g. web) are unaffected until `getProducts`, `purchase`, or `restore` is called.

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

`EntitlementStore.restoreOnBoot(provider)` from `@flare-engine/iap` calls `restore()`, so with this
adapter it runs that restore each time the app calls it at launch. `attachProvider(provider)` does
not restore: it grants from the customer info updates RevenueCat sends.

## Env-gated fallback

In CI or dev builds without RevenueCat keys, select `NoopIAPProvider` from
`@flare-engine/iap` instead of this adapter behind your own env flag, so nothing
touches the native SDK until real keys are present.
