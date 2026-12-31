# @flare-engine/iap

In-app purchase interface + product catalog + entitlement store + content gates. Adapter-agnostic — wire a concrete `IAPProvider` (e.g. [`@flare-engine/iap-revenuecat`](https://github.com/grzott/flare-engine/tree/main/packages/iap-revenuecat)) at the app boundary. `ProductCatalog` binds product ids to entitlement keys; `EntitlementStore` reactively tracks granted entitlements; `canAccessContent(spec, store)` is a pure boolean gate for paywalled zones / DLC.

## Install

```sh
bun add @flare-engine/iap
```

Peer dep: `react` (for the context).

## Usage

```tsx
import {
  IAPContext,
  NoopIAPProvider,
  createProductCatalog,
  createEntitlementStore,
  canAccessContent,
} from '@flare-engine/iap';

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game'], type: 'non-consumable' },
]);
const store = createEntitlementStore(catalog);

function App() {
  return (
    <IAPContext.Provider value={NoopIAPProvider}>
      {/* …app… */}
    </IAPContext.Provider>
  );
}

function isZone4Unlocked(): boolean {
  return canAccessContent({ requiresEntitlement: 'full_game' }, store);
}
```

## Expiry and refunds

Saved entitlements are a cache; the store is the source of truth. A subscription can lapse and a
purchase can be refunded, so a `snapshot()` you saved and pass back as `initial` can be out of date.

`store.attachProvider(provider)` keeps the set current when the provider has `onOwnedChange`, as
`@flare-engine/iap-revenuecat` does. Each complete list of owned products goes to
`store.reconcile(ownedProductIds)`: it grants their keys and revokes every other key the catalog
grants, with one `onChange`. A list the provider marks as not complete only grants.

`reconcile` keeps a key passed to `grant(key)`, a key the catalog does not know, and a key that a
`'consumable'` product grants. A key from `grant(key)` that you saved and load through `initial`
is no longer marked as direct, so call `grant(key)` again after loading.

See [API spec](https://github.com/grzott/flare-engine/blob/main/docs/design/api-specs.md#flare-engineiap).

## License

Apache-2.0
