import type {
  IAPProvider,
  Product,
  ProductId,
  PurchaseResult,
  Transaction,
  Unsubscribe,
} from '@flare-engine/iap';
import type {
  RevenueCatConfig,
  RevenueCatCustomerInfo,
  RevenueCatEntitlement,
  RevenueCatNonSubscriptionTransaction,
  RevenueCatPurchasesModule,
  RevenueCatStoreProduct,
} from './types.js';

// `Date.parse` returns NaN for a malformed ISO string, and `NaN ?? x` is `NaN` (NaN is
// neither null nor undefined) — so a bare `purchaseDateMillis ?? Date.parse(purchaseDate)`
// chain would let a malformed payload poison `purchasedAt`. Fold NaN to undefined first so
// the caller's own `?? Date.now()` fallback actually runs.
function parsePurchaseDateMillis(iso: string | undefined): number | undefined {
  if (iso === undefined) return undefined;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? undefined : ms;
}

function mapProductType(category?: string, type?: string): Product['type'] {
  const typ = (type ?? '').toLowerCase();
  const cat = (category ?? '').toLowerCase();
  if (typ === 'consumable') return 'consumable';
  if (typ === 'non_consumable') return 'non-consumable';
  if (typ.includes('subscription') || cat === 'subscription') return 'subscription';
  if (cat === 'non_subscription') return 'non-consumable';
  return undefined;
}

function mapProduct(p: RevenueCatStoreProduct): Product {
  return {
    id: p.identifier,
    title: p.title,
    description: p.description,
    priceDisplay: p.priceString,
    priceMicros: Math.round(p.price * 1e6),
    currency: p.currencyCode,
    type: mapProductType(p.productCategory, p.productType),
  };
}

type CatalogType = NonNullable<Product['type']>;

function findPurchaseTx(
  info: RevenueCatCustomerInfo,
  productId: string,
): RevenueCatNonSubscriptionTransaction | undefined {
  const txs = info.nonSubscriptionTransactions ?? [];
  for (let i = txs.length - 1; i >= 0; i--) {
    if (txs[i]!.productIdentifier === productId) return txs[i];
  }
  return undefined;
}

function txMillis(tx: RevenueCatNonSubscriptionTransaction | undefined): number | undefined {
  return tx?.purchaseDateMillis ?? parsePurchaseDateMillis(tx?.purchaseDate);
}

function entitlementMillis(ent: RevenueCatEntitlement): number | undefined {
  return ent.latestPurchaseDateMillis ?? parsePurchaseDateMillis(ent.latestPurchaseDate);
}

// The one id rule for an entitlement, shared by purchase, restore and onTransaction: the store
// transaction of its one-time product when the history holds one, else the product id and the
// entitlement's latest purchase date, which a renewal moves. Undefined when the entitlement
// carries no date; the caller then has nothing stable to build an id from.
function entitlementTxId(
  info: RevenueCatCustomerInfo,
  ent: RevenueCatEntitlement,
): string | undefined {
  const tx = findPurchaseTx(info, ent.productIdentifier);
  if (tx) return tx.transactionIdentifier;
  const at = entitlementMillis(ent);
  return at === undefined ? undefined : `${ent.productIdentifier}:${at}`;
}

// The active entitlement a purchased product unlocked. Play sells a subscription as
// `product:plan`, while the entitlement names the bare product and, where the SDK reports it,
// the plan apart. Of several matches the latest purchase wins.
function findEntitlement(
  info: RevenueCatCustomerInfo,
  productId: string,
): RevenueCatEntitlement | undefined {
  let found: RevenueCatEntitlement | undefined;
  for (const ent of Object.values(info.entitlements?.active ?? {})) {
    const product = ent.productIdentifier;
    const plan = ent.productPlanIdentifier;
    const matches =
      productId === product ||
      (plan ? productId === `${product}:${plan}` : productId.startsWith(`${product}:`));
    if (!matches) continue;
    if (found === undefined || (entitlementMillis(ent) ?? 0) > (entitlementMillis(found) ?? 0)) {
      found = ent;
    }
  }
  return found;
}

function mapRestoreResults(
  info: RevenueCatCustomerInfo,
  typeOf: (productId: string) => CatalogType | undefined,
): readonly PurchaseResult[] {
  const results: PurchaseResult[] = [];
  const ids = new Set<string>();

  // An active entitlement is always returned, whatever type the catalog gives its product.
  for (const ent of Object.values(info.entitlements?.active ?? {})) {
    const id = entitlementTxId(info, ent) ?? `${ent.productIdentifier}:${Date.now()}`;
    if (ids.has(id)) continue;
    ids.add(id);
    results.push({
      status: 'purchased',
      transaction: {
        id,
        productId: ent.productIdentifier,
        purchasedAt: entitlementMillis(ent) ?? Date.now(),
        raw: ent,
      },
    });
  }

  // Only a product the catalog types as consumable is left out. An unknown or untyped product
  // stays: dropping it could withhold something the player paid for.
  for (const tx of info.nonSubscriptionTransactions ?? []) {
    if (typeOf(tx.productIdentifier) === 'consumable') continue;
    if (ids.has(tx.transactionIdentifier)) continue;
    ids.add(tx.transactionIdentifier);
    results.push({
      status: 'purchased',
      transaction: {
        id: tx.transactionIdentifier,
        productId: tx.productIdentifier,
        purchasedAt: txMillis(tx) ?? Date.now(),
        raw: tx,
      },
    });
  }

  return results;
}

// The products the player owns now. A product is left out only when the catalog types it as
// consumable; anything unknown counts as owned, so a partial catalog withholds nothing. A
// subscription is named by its bare product id and, on Android, also as `product:plan`, because
// a catalog may hold either form.
function ownedProductIds(
  info: RevenueCatCustomerInfo,
  typeOf: (productId: string) => CatalogType | undefined,
): ProductId[] {
  const owned = new Set<ProductId>();
  for (const id of info.activeSubscriptions ?? []) {
    owned.add(id);
    const plan = id.indexOf(':');
    if (plan > 0) owned.add(id.slice(0, plan));
  }
  for (const ent of Object.values(info.entitlements?.active ?? {})) {
    owned.add(ent.productIdentifier);
    if (ent.productPlanIdentifier) {
      owned.add(`${ent.productIdentifier}:${ent.productPlanIdentifier}`);
    }
  }
  for (const tx of info.nonSubscriptionTransactions ?? []) {
    if (typeOf(tx.productIdentifier) !== 'consumable') owned.add(tx.productIdentifier);
  }
  return [...owned];
}

export function createRevenueCatProvider(config: RevenueCatConfig): IAPProvider {
  // Per-instance cache so multiple providers are independent (and tests are isolated).
  let sdkCache: RevenueCatPurchasesModule | null = null;
  let lookUpBothCategories = false;
  // Memoize the whole configure sequence, not a post-await boolean: a boolean flips
  // only after two awaits, so concurrent first callers (e.g. Promise.all([getProducts,
  // restore])) all pass the guard and double-call Purchases.configure (which RevenueCat
  // rejects). A shared promise makes configure run exactly once for all in-flight callers.
  let configurePromise: Promise<RevenueCatPurchasesModule> | null = null;
  // One sync per provider is enough: it only has to bring a reinstall's purchases to a fresh id.
  let synced = false;
  // The sync in flight, so that reads started together share it.
  let syncing: Promise<void> | null = null;
  // An empty `appUserId` is no id: the SDK is then configured without one.
  const anonymous = !config.appUserId;

  // The catalog is read through its plain `entries`, so `@flare-engine/iap` stays a type-only
  // import here.
  function catalogType(productId: string): CatalogType | undefined {
    for (const entry of config.catalog?.entries ?? []) {
      if (entry.productId === productId) return entry.type;
    }
    return undefined;
  }

  // Lazy-import keeps react-native-purchases off the module graph on platforms
  // (e.g., web) where it is not installed or not needed.
  async function getSDK(): Promise<RevenueCatPurchasesModule> {
    if (sdkCache) return sdkCache;
    const mod = await import('react-native-purchases');
    sdkCache = (mod.default ?? mod) as RevenueCatPurchasesModule;
    return sdkCache;
  }

  async function ensureConfigured(): Promise<RevenueCatPurchasesModule> {
    if (configurePromise === null) {
      configurePromise = (async () => {
        const Purchases = await getSDK();
        // react-native is also lazy-loaded so this module never hard-loads on web.
        const rn = await import('react-native');
        const apiKey = rn.Platform.OS === 'ios' ? config.apiKeyIos : config.apiKeyAndroid;
        // iOS ignores the type, so a second lookup there would only repeat the first.
        lookUpBothCategories = rn.Platform.OS === 'android' && config.productCategory === undefined;
        Purchases.configure({ apiKey, appUserID: config.appUserId || null });
        return Purchases;
      })();
    }
    const pending = configurePromise;
    try {
      return await pending;
    } catch (err) {
      // A failed configure must not poison every future call: clear the memo so a later
      // call retries (mirrors the old flag, which stayed false when configure threw).
      // Compare-and-clear: only null OUR attempt — a later caller may already have
      // installed a fresh promise, which must not be wiped out from under it.
      if (configurePromise === pending) configurePromise = null;
      throw err;
    }
  }

  // The SDK's `getProducts` defaults its type to SUBSCRIPTION, and the Android bridge asks Play
  // for one product type per call, so a one-time product is listed only under NON_SUBSCRIPTION.
  // Subscriptions are looked up first, as the SDK default always did; `subscriptionsSuffice`
  // stops there when that lookup lists anything, which is enough to find one product. A catalog
  // of subscriptions needed no second lookup before, so when that one rejects, the subscriptions
  // already listed are kept and the error goes to `onError`; with nothing to keep it is thrown.
  async function lookUpProducts(
    Purchases: RevenueCatPurchasesModule,
    ids: string[],
    subscriptionsSuffice: boolean,
  ): Promise<RevenueCatStoreProduct[]> {
    if (!lookUpBothCategories) return Purchases.getProducts(ids, config.productCategory);
    const subscriptions = await Purchases.getProducts(ids, 'SUBSCRIPTION');
    if (subscriptionsSuffice && subscriptions.length > 0) return subscriptions;
    let oneTime: RevenueCatStoreProduct[];
    try {
      oneTime = await Purchases.getProducts(ids, 'NON_SUBSCRIPTION');
    } catch (err) {
      if (subscriptions.length === 0) throw err;
      config.onError?.(err);
      return subscriptions;
    }
    // A module that ignores the type lists the same products twice.
    return subscriptions.concat(
      oneTime.filter((p) => !subscriptions.some((s) => s.identifier === p.identifier)),
    );
  }

  return {
    async getProducts(ids: readonly ProductId[]): Promise<readonly Product[]> {
      try {
        const Purchases = await ensureConfigured();
        const raw = await lookUpProducts(Purchases, [...ids], false);
        return raw.map(mapProduct);
      } catch (err) {
        config.onError?.(err);
        return [];
      }
    },

    async purchase(id: ProductId): Promise<PurchaseResult> {
      // No-throw contract: all paths return PurchaseResult rather than throw.
      try {
        const Purchases = await ensureConfigured();
        const products = await lookUpProducts(Purchases, [id], true);
        const product = products[0];
        if (!product) {
          return { status: 'failed', error: new Error(`Product not found: ${id}`) };
        }
        const { customerInfo, transaction } = await Purchases.purchaseStoreProduct(product);
        // The store's own transaction id first: from the purchase result, which carries one
        // for subscriptions too, else from the one-time history. The fallbacks are not store
        // ids: the entitlement's id rule, then the product id and the current time.
        const tx = transaction?.transactionIdentifier
          ? transaction
          : findPurchaseTx(customerInfo, id);
        const ent = tx ? undefined : findEntitlement(customerInfo, id);
        return {
          status: 'purchased',
          transaction: {
            id:
              tx?.transactionIdentifier ??
              (ent && entitlementTxId(customerInfo, ent)) ??
              `${id}:${Date.now()}`,
            productId: id,
            purchasedAt: txMillis(tx) ?? (ent && entitlementMillis(ent)) ?? Date.now(),
            raw: customerInfo,
          },
        };
      } catch (err) {
        if (
          err !== null &&
          typeof err === 'object' &&
          'userCancelled' in err &&
          (err as { userCancelled: unknown }).userCancelled === true
        ) {
          return { status: 'cancelled' };
        }
        return {
          status: 'failed',
          error: err instanceof Error ? err : new Error(String(err)),
        };
      }
    },

    async restore(): Promise<readonly PurchaseResult[]> {
      try {
        const Purchases = await ensureConfigured();
        const info = await Purchases.restorePurchases();
        return mapRestoreResults(info, catalogType);
      } catch (err) {
        config.onError?.(err);
        return [];
      }
    },

    // The launch-safe read: `getCustomerInfo`, never `restorePurchases`. A fresh anonymous id
    // owns nothing after a reinstall until the purchases on the device are synced to it, so an
    // empty answer for an anonymous id is synced once and read again. With an `appUserId`
    // nothing is synced: the customer info of that id is complete, and a sync could move another
    // account's purchases to it. Every failure is `null`, never an empty list.
    async getOwnedProductIds(): Promise<readonly ProductId[] | null> {
      try {
        const Purchases = await ensureConfigured();
        if (!Purchases.getCustomerInfo) throw new Error('Purchases.getCustomerInfo is missing');
        let owned = ownedProductIds(await Purchases.getCustomerInfo(), catalogType);
        if (owned.length === 0 && anonymous && !synced) {
          if (!Purchases.syncPurchases) throw new Error('Purchases.syncPurchases is missing');
          syncing ??= Purchases.syncPurchases();
          const pending = syncing;
          try {
            await pending;
            synced = true;
          } finally {
            // A failed sync is not kept: the next read tries again.
            if (syncing === pending) syncing = null;
          }
          owned = ownedProductIds(await Purchases.getCustomerInfo(), catalogType);
        }
        return owned;
      } catch (err) {
        config.onError?.(err);
        return null;
      }
    },

    onTransaction(cb: (tx: Transaction) => void): Unsubscribe {
      let cancelled = false;
      let registered: ((info: RevenueCatCustomerInfo) => void) | null = null;
      // Per subscription, not per provider: a second subscriber must still get the owned set.
      // An id is marked only after `cb` returned, so one whose callback threw comes again.
      const reported = new Set<string>();

      getSDK()
        .then((Purchases) => {
          if (cancelled) return; // pre-resolution unsubscribe → never register
          const listener = (info: RevenueCatCustomerInfo) => {
            for (const ent of Object.values(info.entitlements?.active ?? {})) {
              const id = entitlementTxId(info, ent);
              // With no date there is no stable id; the product alone marks it as reported.
              const key = id ?? `${ent.productIdentifier}:`;
              if (reported.has(key)) continue;
              cb({
                id: id ?? `${ent.productIdentifier}:${Date.now()}`,
                productId: ent.productIdentifier,
                purchasedAt: entitlementMillis(ent) ?? Date.now(),
                raw: info,
              });
              reported.add(key);
            }
            // An owned one-time product with no entitlement, but only when the catalog says it
            // is not a consumable: a consumable reported here would be credited at every launch.
            for (const tx of info.nonSubscriptionTransactions ?? []) {
              if (catalogType(tx.productIdentifier) !== 'non-consumable') continue;
              if (reported.has(tx.transactionIdentifier)) continue;
              cb({
                id: tx.transactionIdentifier,
                productId: tx.productIdentifier,
                purchasedAt: txMillis(tx) ?? Date.now(),
                raw: info,
              });
              reported.add(tx.transactionIdentifier);
            }
          };
          registered = listener;
          Purchases.addCustomerInfoUpdateListener(listener);
        })
        .catch(() => {});

      return () => {
        cancelled = true;
        const listener = registered;
        if (listener === null) return; // not registered yet (suppressed above) or already removed → idempotent
        registered = null;
        getSDK()
          .then((Purchases) => {
            Purchases.removeCustomerInfoUpdateListener(listener);
          })
          .catch(() => {});
      };
    },
  };
}
