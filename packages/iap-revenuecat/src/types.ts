import type { ProductCatalog } from '@flare-engine/iap';

export interface RevenueCatConfig {
  apiKeyIos: string;
  apiKeyAndroid: string;
  appUserId?: string;
  /** Passed verbatim as the react-native-purchases getProducts category/type argument
   *  (e.g. 'subs'/'inapp' or your SDK's PRODUCT_CATEGORY constant), which only Android reads.
   *  Undefined: on Android, products are looked up as 'SUBSCRIPTION' and then as
   *  'NON_SUBSCRIPTION', so a catalog can hold both; elsewhere the SDK default applies. */
  productCategory?: string;
  /** Observe errors that getProducts/restore otherwise swallow into []. On Android with no
   *  `productCategory`, getProducts also reports a failed one-time lookup here and still returns
   *  the subscriptions it found. */
  onError?: (err: unknown) => void;
  /** The game's catalog. The adapter reads only each entry's `type`, to tell a consumable from
   *  a product the player keeps. With it, `restore()` leaves out history entries of products
   *  typed `'consumable'`, and `onTransaction` also reports owned products typed
   *  `'non-consumable'` that have no RevenueCat entitlement. A product that is missing from the
   *  catalog, or has no `type`, is treated as one the player keeps. Without a catalog,
   *  `restore()` returns the whole one-time purchase history, consumables included. */
  catalog?: ProductCatalog;
}

/** Minimal interface for the react-native-purchases SDK methods we call.
 * Defined here so we don't hard-depend on its types at compile time. */
export interface RevenueCatPurchasesModule {
  configure(params: { apiKey: string; appUserID: string | null }): void;
  getProducts(ids: string[], type?: string): Promise<RevenueCatStoreProduct[]>;
  purchaseStoreProduct(product: RevenueCatStoreProduct): Promise<{
    customerInfo: RevenueCatCustomerInfo;
    /** The store transaction of this purchase. The SDK reports it for subscriptions too. */
    transaction?: RevenueCatNonSubscriptionTransaction | null;
  }>;
  restorePurchases(): Promise<RevenueCatCustomerInfo>;
  /** Reads the customer info without a store prompt. Optional, so a module typed before it was
   *  added still fits; `getOwnedProductIds` cannot tell what is owned without it. */
  getCustomerInfo?(): Promise<RevenueCatCustomerInfo>;
  /** Sends the purchases on the device to RevenueCat without a store prompt. Optional, like
   *  `getCustomerInfo`. */
  syncPurchases?(): Promise<void>;
  addCustomerInfoUpdateListener(listener: (info: RevenueCatCustomerInfo) => void): void;
  removeCustomerInfoUpdateListener(listener: (info: RevenueCatCustomerInfo) => void): void;
}

export interface RevenueCatStoreProduct {
  identifier: string;
  title: string;
  description: string;
  priceString: string;
  price: number;
  currencyCode: string;
  productCategory?: string;
  productType?: string;
}

export interface RevenueCatEntitlement {
  identifier: string;
  productIdentifier: string;
  /** The base plan that unlocked the entitlement. Android subscriptions only. */
  productPlanIdentifier?: string | null;
  // The real SDK field is `latestPurchaseDateMillis` — there is no bare `purchaseDateMillis`
  // on an entitlement (verified against react-native-purchases' own .d.ts; see provider.ts).
  latestPurchaseDateMillis?: number;
  expirationDate?: string | null;
  latestPurchaseDate?: string;
}

export interface RevenueCatNonSubscriptionTransaction {
  transactionIdentifier: string;
  productIdentifier: string;
  // hybrid-common's mappers emit this at runtime even though the SDK's own .d.ts only
  // declares the ISO `purchaseDate` string below — keep both and prefer the millis form.
  purchaseDateMillis?: number;
  purchaseDate?: string;
}

export interface RevenueCatCustomerInfo {
  originalPurchaseDate?: string | null;
  entitlements?: {
    all?: Record<string, RevenueCatEntitlement>;
    active?: Record<string, RevenueCatEntitlement>;
  };
  /** Product ids of the subscriptions that are active now. On Android each is `product:plan`. */
  activeSubscriptions?: string[];
  nonSubscriptionTransactions?: RevenueCatNonSubscriptionTransaction[];
}
