import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
import type { ProductCatalog } from '@flare-engine/iap';
import type {
  RevenueCatCustomerInfo,
  RevenueCatEntitlement,
  RevenueCatNonSubscriptionTransaction,
  RevenueCatStoreProduct,
} from '../src/index.js';

import {
  addListenerMock,
  clearSdkMocks,
  configureMock,
  emptyCustomerInfo,
  getCustomerInfoMock,
  getProductsMock,
  platform,
  purchaseMock,
  purchasesSdk,
  removeListenerMock,
  restoreMock,
  storeProducts,
  syncPurchasesMock,
  testConfig,
  waitFor,
} from './support/mock-sdk.js';

mock.module('react-native-purchases', () => ({ default: purchasesSdk }));
mock.module('react-native', () => ({ Platform: platform }));

import { createRevenueCatProvider } from '../src/provider.js';

describe('createRevenueCatProvider', () => {
  beforeEach(() => {
    clearSdkMocks();
  });

  afterEach(() => {
    platform.OS = 'android';
  });

  test('getProducts calls configure once on first invocation and maps products', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const products = await provider.getProducts(['x']);

    expect(configureMock).toHaveBeenCalledTimes(1);
    expect(configureMock).toHaveBeenCalledWith({
      apiKey: 'android-key',
      appUserID: null,
    });
    expect(getProductsMock.mock.calls).toEqual([
      [['x'], 'SUBSCRIPTION'],
      [['x'], 'NON_SUBSCRIPTION'],
    ]);

    expect(products).toHaveLength(1);
    const p = products[0]!;
    expect(p.id).toBe('x');
    expect(p.title).toBe('X Title');
    expect(p.priceDisplay).toBe('$0.99');
    expect(p.priceMicros).toBe(990000);
    expect(p.currency).toBe('USD');
    expect(p.type).toBe('consumable');
  });

  describe('product category', () => {
    test('android, no productCategory: lists one-time products and subscriptions together', async () => {
      const provider = createRevenueCatProvider(testConfig);
      const products = await provider.getProducts(['x', 'sub']);

      expect(products.map((p) => [p.id, p.type])).toEqual([
        ['sub', 'subscription'],
        ['x', 'consumable'],
      ]);
      expect(getProductsMock.mock.calls.map((call) => call[1])).toEqual([
        'SUBSCRIPTION',
        'NON_SUBSCRIPTION',
      ]);
    });

    test('android, no productCategory: buys a one-time product', async () => {
      const provider = createRevenueCatProvider(testConfig);
      const result = await provider.purchase('x');

      expect(result.status).toBe('purchased');
      expect(getProductsMock.mock.calls).toEqual([
        [['x'], 'SUBSCRIPTION'],
        [['x'], 'NON_SUBSCRIPTION'],
      ]);
      expect(purchaseMock.mock.calls[0]![0]).toBe(storeProducts[0]);
    });

    test('android, no productCategory: a subscription is bought after one lookup', async () => {
      const provider = createRevenueCatProvider(testConfig);
      const result = await provider.purchase('sub');

      expect(result.status).toBe('purchased');
      expect(getProductsMock.mock.calls).toEqual([[['sub'], 'SUBSCRIPTION']]);
      expect(purchaseMock.mock.calls[0]![0]).toBe(storeProducts[1]);
    });

    test('android, no productCategory: a module that ignores the category lists each product once', async () => {
      const listEverything = async (): Promise<RevenueCatStoreProduct[]> => [...storeProducts];
      getProductsMock.mockImplementationOnce(listEverything);
      getProductsMock.mockImplementationOnce(listEverything);

      const provider = createRevenueCatProvider(testConfig);
      const products = await provider.getProducts(['x', 'sub']);

      expect(products.map((p) => p.id)).toEqual(['x', 'sub']);
    });

    test('android, no productCategory: a failed one-time lookup reports onError and keeps the subscriptions', async () => {
      const lookupError = new Error('billing unavailable');
      getProductsMock.mockImplementationOnce(async () => [storeProducts[1]!]);
      getProductsMock.mockImplementationOnce(async () => {
        throw lookupError;
      });
      const onErrorSpy = mock((_err: unknown) => {});

      const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });
      const products = await provider.getProducts(['x', 'sub']);

      expect(products.map((p) => [p.id, p.type])).toEqual([['sub', 'subscription']]);
      expect(onErrorSpy.mock.calls).toEqual([[lookupError]]);
    });

    test('android, no productCategory: a failed one-time lookup after no subscription was found lists nothing', async () => {
      const lookupError = new Error('billing unavailable');
      getProductsMock.mockImplementationOnce(async () => []);
      getProductsMock.mockImplementationOnce(async () => {
        throw lookupError;
      });
      const onErrorSpy = mock((_err: unknown) => {});

      const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });

      expect(await provider.getProducts(['x'])).toEqual([]);
      expect(onErrorSpy.mock.calls).toEqual([[lookupError]]);
    });

    test('android, no productCategory: a failed subscription lookup lists nothing and skips the one-time lookup', async () => {
      const lookupError = new Error('billing unavailable');
      getProductsMock.mockImplementationOnce(async () => {
        throw lookupError;
      });
      const onErrorSpy = mock((_err: unknown) => {});

      const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });

      expect(await provider.getProducts(['x', 'sub'])).toEqual([]);
      expect(onErrorSpy.mock.calls).toEqual([[lookupError]]);
      expect(getProductsMock).toHaveBeenCalledTimes(1);
    });

    test('android, no productCategory: purchase fails with the error of a failed one-time lookup', async () => {
      const lookupError = new Error('billing unavailable');
      getProductsMock.mockImplementationOnce(async () => []);
      getProductsMock.mockImplementationOnce(async () => {
        throw lookupError;
      });
      const onErrorSpy = mock((_err: unknown) => {});

      const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });
      const result = await provider.purchase('x');

      expect(result.status).toBe('failed');
      expect(result.error).toBe(lookupError);
      expect(onErrorSpy).not.toHaveBeenCalled();
      expect(purchaseMock).not.toHaveBeenCalled();
    });

    test('android, productCategory set: one lookup, with that category', async () => {
      const provider = createRevenueCatProvider({ ...testConfig, productCategory: 'inapp' });
      const products = await provider.getProducts(['x', 'sub']);
      const purchased = await provider.purchase('sub');

      expect(products.map((p) => p.id)).toEqual(['x']);
      expect(purchased.error?.message).toBe('Product not found: sub');
      expect(getProductsMock.mock.calls).toEqual([
        [['x', 'sub'], 'inapp'],
        [['sub'], 'inapp'],
      ]);
    });

    test('ios, no productCategory: one lookup, with no category', async () => {
      platform.OS = 'ios';
      const provider = createRevenueCatProvider(testConfig);
      const products = await provider.getProducts(['x', 'sub']);
      const purchased = await provider.purchase('x');

      expect(products.map((p) => p.id)).toEqual(['x', 'sub']);
      expect(purchased.status).toBe('purchased');
      expect(getProductsMock.mock.calls).toEqual([
        [['x', 'sub'], undefined],
        [['x'], undefined],
      ]);
    });
  });

  test.each([
    [32.99, 32990000],
    [64.99, 64990000],
    [16.49, 16490000],
  ])('a price of %p maps to exactly %p micros', async (price, micros) => {
    getProductsMock.mockImplementationOnce(async () => [{ ...storeProducts[1]!, price }]);

    const provider = createRevenueCatProvider(testConfig);
    const products = await provider.getProducts(['sub']);

    expect(products.map((p) => p.priceMicros)).toEqual([micros]);
  });

  test('configure uses the iOS key on ios and passes appUserId through', async () => {
    platform.OS = 'ios';
    const provider = createRevenueCatProvider({ ...testConfig, appUserId: 'u1' });
    await provider.getProducts(['x']);

    expect(configureMock).toHaveBeenCalledTimes(1);
    expect(configureMock).toHaveBeenCalledWith({ apiKey: 'ios-key', appUserID: 'u1' });
  });

  test('configure uses the Android key on android and passes appUserId through', async () => {
    const provider = createRevenueCatProvider({ ...testConfig, appUserId: 'u2' });
    await provider.getProducts(['x']);

    expect(configureMock).toHaveBeenCalledTimes(1);
    expect(configureMock).toHaveBeenCalledWith({ apiKey: 'android-key', appUserID: 'u2' });
  });

  describe('fakes typed as the exported RevenueCat SDK shapes', () => {
    const product: RevenueCatStoreProduct = {
      identifier: 'typed_sku',
      title: 'Typed SKU',
      description: 'typed',
      priceString: '€2.50',
      price: 2.5,
      currencyCode: 'EUR',
      productType: 'NON_CONSUMABLE',
    };
    const entitlement: RevenueCatEntitlement = {
      identifier: 'typed_ent',
      productIdentifier: 'typed_sku',
      latestPurchaseDateMillis: 1700000000000,
    };
    const tx: RevenueCatNonSubscriptionTransaction = {
      transactionIdentifier: 'txn_typed',
      productIdentifier: 'typed_sku',
      purchaseDateMillis: 1700000001000,
    };
    const info: RevenueCatCustomerInfo = {
      entitlements: { active: { typed_ent: entitlement } },
      nonSubscriptionTransactions: [tx],
    };

    test('getProducts maps a store product to a Product', async () => {
      getProductsMock.mockImplementationOnce(async () => [product]);

      const provider = createRevenueCatProvider(testConfig);
      const products = await provider.getProducts(['typed_sku']);

      expect(products).toEqual([
        {
          id: 'typed_sku',
          title: 'Typed SKU',
          description: 'typed',
          priceDisplay: '€2.50',
          priceMicros: 2500000,
          currency: 'EUR',
          type: 'non-consumable',
        },
      ]);
    });

    test('purchase buys the looked-up store product and maps its transaction', async () => {
      getProductsMock.mockImplementationOnce(async () => [product]);
      purchaseMock.mockImplementationOnce(async () => ({ customerInfo: info }));

      const provider = createRevenueCatProvider(testConfig);
      const purchased = await provider.purchase('typed_sku');

      expect(purchaseMock.mock.calls[0]![0]).toBe(product);
      expect(purchased.status).toBe('purchased');
      expect(purchased.transaction?.id).toBe('txn_typed');
      expect(purchased.transaction?.productId).toBe('typed_sku');
      expect(purchased.transaction?.purchasedAt).toBe(1700000001000);
      expect(purchased.transaction?.raw).toBe(info);
    });

    // Was two results, ids 'typed_ent' and 'txn_typed', for the one purchase of `typed_sku`.
    test('restore maps an active entitlement and its one-time transaction to one result', async () => {
      restoreMock.mockImplementationOnce(async () => info);

      const provider = createRevenueCatProvider(testConfig);
      const restored = await provider.restore();

      expect(
        restored.map((r) => [r.status, r.transaction?.id, r.transaction?.purchasedAt]),
      ).toEqual([['purchased', 'txn_typed', 1700000000000]]);
      expect(restored[0]?.transaction?.raw).toBe(entitlement);
    });

    test('restore maps active entitlements, then non-subscription transactions', async () => {
      const otherTx: RevenueCatNonSubscriptionTransaction = {
        ...tx,
        transactionIdentifier: 'txn_other',
        productIdentifier: 'other_sku',
      };
      restoreMock.mockImplementationOnce(async () => ({
        entitlements: { active: { typed_ent: entitlement } },
        nonSubscriptionTransactions: [otherTx],
      }));

      const provider = createRevenueCatProvider(testConfig);
      const restored = await provider.restore();

      expect(
        restored.map((r) => [r.status, r.transaction?.id, r.transaction?.purchasedAt]),
      ).toEqual([
        ['purchased', 'typed_sku:1700000000000', 1700000000000],
        ['purchased', 'txn_other', 1700000001000],
      ]);
      expect(restored[0]?.transaction?.raw).toBe(entitlement);
      expect(restored[1]?.transaction?.raw).toBe(otherTx);
    });
  });

  test.each([
    ['CONSUMABLE', 'NON_SUBSCRIPTION', 'consumable'],
    ['NON_CONSUMABLE', 'NON_SUBSCRIPTION', 'non-consumable'],
    ['AUTO_RENEWABLE_SUBSCRIPTION', 'SUBSCRIPTION', 'subscription'],
    ['AUTO_RENEWABLE_SUBSCRIPTION', undefined, 'subscription'],
    ['NON_RENEWABLE_SUBSCRIPTION', undefined, 'subscription'],
    [undefined, 'SUBSCRIPTION', 'subscription'],
    [undefined, 'NON_SUBSCRIPTION', 'non-consumable'],
    ['UNKNOWN', 'UNKNOWN', undefined],
    [undefined, undefined, undefined],
  ] as const)(
    'getProducts maps productType %p with productCategory %p to type %p',
    async (productType, productCategory, expected) => {
      getProductsMock.mockImplementationOnce(async () => [
        {
          identifier: 'x',
          title: 'X Title',
          description: 'X Desc',
          priceString: '$0.99',
          price: 0.99,
          currencyCode: 'USD',
          productCategory,
          productType,
        },
      ]);

      const provider = createRevenueCatProvider(testConfig);
      const products = await provider.getProducts(['x']);

      expect(products.map((p) => p.type)).toEqual([expected]);
    },
  );

  test('concurrent first getProducts+restore call configure exactly once', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const [products, restored] = await Promise.all([
      provider.getProducts(['x']),
      provider.restore(),
    ]);

    expect(configureMock).toHaveBeenCalledTimes(1);
    expect(products).toHaveLength(1);
    expect(restored.map((r) => r.transaction?.productId)).toContain('x');
  });

  test('a failed configure is retried on the next call, not permanently poisoned', async () => {
    configureMock.mockImplementationOnce(() => {
      throw new Error('configure failed');
    });
    const onErrorSpy = mock((_err: unknown) => {});

    const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });

    // First call: configure throws → no-throw contract surfaces [] via onError.
    const first = await provider.getProducts(['x']);
    expect(first).toEqual([]);
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(configureMock).toHaveBeenCalledTimes(1);

    // Second call: memo was cleared → configure runs again and succeeds.
    const second = await provider.getProducts(['x']);
    expect(second).toHaveLength(1);
    expect(configureMock).toHaveBeenCalledTimes(2);
  });

  test('concurrent first callers share one rejected configure, then retry succeeds', async () => {
    configureMock.mockImplementationOnce(() => {
      throw new Error('configure failed');
    });
    const onErrorSpy = mock((_err: unknown) => {});
    const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });

    // Both entrypoints share the one rejected configurePromise: no unhandled rejection,
    // each surfaces [] via its own onError, and configure ran exactly once for the pair.
    const [products, restored] = await Promise.all([
      provider.getProducts(['x']),
      provider.restore(),
    ]);
    expect(products).toEqual([]);
    expect(restored).toEqual([]);
    expect(configureMock).toHaveBeenCalledTimes(1);
    expect(onErrorSpy).toHaveBeenCalledTimes(2);

    // The shared failure cleared the memo exactly once → a later call retries and succeeds.
    const retry = await provider.getProducts(['x']);
    expect(retry).toHaveLength(1);
    expect(configureMock).toHaveBeenCalledTimes(2);
  });

  // The id was `originalPurchaseDate` here: one string for every purchase by that user.
  test('purchase with no store transaction and no entitlement: id is the product id and the current time, purchasedAt is now', async () => {
    const customerInfo: RevenueCatCustomerInfo = {
      originalPurchaseDate: '2024-01-01T00:00:00Z',
      entitlements: { all: {}, active: {} },
      nonSubscriptionTransactions: [],
    };
    purchaseMock.mockImplementationOnce(async () => ({ customerInfo }));

    const provider = createRevenueCatProvider(testConfig);
    const before = Date.now();
    const result = await provider.purchase('x');
    const after = Date.now();

    expect(result.status).toBe('purchased');
    expect(result.transaction?.id).toMatch(/^x:\d+$/);
    expect(Number(result.transaction?.id.slice(2))).toBeGreaterThanOrEqual(before);
    expect(Number(result.transaction?.id.slice(2))).toBeLessThanOrEqual(after);
    expect(result.transaction?.productId).toBe('x');
    expect(result.transaction?.purchasedAt).toBeGreaterThanOrEqual(before);
    expect(result.transaction?.purchasedAt).toBeLessThanOrEqual(after);
    expect(result.transaction?.raw).toBe(customerInfo);
  });

  test('purchase with no store transaction and no originalPurchaseDate: id is the product id and the current time', async () => {
    purchaseMock.mockImplementationOnce(async () => ({
      customerInfo: {
        originalPurchaseDate: null,
        entitlements: { all: {}, active: {} },
        nonSubscriptionTransactions: [],
      },
    }));

    const provider = createRevenueCatProvider(testConfig);
    const before = Date.now();
    const result = await provider.purchase('x');
    const after = Date.now();

    expect(result.status).toBe('purchased');
    expect(result.transaction?.id).toMatch(/^x:\d+$/);
    expect(Number(result.transaction?.id.slice(2))).toBeGreaterThanOrEqual(before);
    expect(Number(result.transaction?.id.slice(2))).toBeLessThanOrEqual(after);
  });

  test('purchase returns { status: cancelled } when userCancelled is true', async () => {
    purchaseMock.mockImplementationOnce(async () => {
      const err = Object.assign(new Error('User cancelled'), { userCancelled: true });
      throw err;
    });

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('cancelled');
    expect(result.transaction).toBeUndefined();
  });

  test('purchase returns { status: failed, error } on SDK error and does not throw', async () => {
    purchaseMock.mockImplementationOnce(async () => {
      throw new Error('network timeout');
    });

    const provider = createRevenueCatProvider(testConfig);
    // No-throw contract: must resolve (not reject) even on SDK error.
    const result = await provider.purchase('x');
    expect(result.status).toBe('failed');
    expect(result.error).toBeInstanceOf(Error);
    expect(result.transaction).toBeUndefined();
  });

  test('purchase fails with "Product not found" and never calls the store when it lists no product', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('unlisted');

    expect(result.status).toBe('failed');
    expect(result.error).toBeInstanceOf(Error);
    expect(result.error?.message).toBe('Product not found: unlisted');
    expect(getProductsMock).toHaveBeenCalledTimes(2);
    expect(result.transaction).toBeUndefined();
    expect(purchaseMock).not.toHaveBeenCalled();
  });

  test('purchase wraps a non-Error rejection in an Error', async () => {
    purchaseMock.mockImplementationOnce(async () => {
      throw 'boom';
    });

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('failed');
    expect(result.error).toBeInstanceOf(Error);
    expect(result.error?.message).toBe('boom');
  });

  test('purchase treats a rejection with userCancelled: false as failed, not cancelled', async () => {
    purchaseMock.mockImplementationOnce(async () => {
      throw { userCancelled: false };
    });

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('failed');
    expect(result.error).toBeInstanceOf(Error);
  });

  test('purchase resolves failed when getProducts rejects, without calling the store', async () => {
    const lookupError = new Error('lookup failed');
    getProductsMock.mockImplementationOnce(async () => {
      throw lookupError;
    });

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('failed');
    expect(result.error).toBe(lookupError);
    expect(purchaseMock).not.toHaveBeenCalled();
  });

  test('purchase resolves failed when configure throws, without touching the store', async () => {
    const configureError = new Error('configure failed');
    configureMock.mockImplementationOnce(() => {
      throw configureError;
    });

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('failed');
    expect(result.error).toBe(configureError);
    expect(getProductsMock).not.toHaveBeenCalled();
    expect(purchaseMock).not.toHaveBeenCalled();
  });

  test('onTransaction registers listener and unsubscribe removes it', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const unsub = provider.onTransaction(() => {});

    await waitFor(() => addListenerMock.mock.calls.length > 0);
    expect(addListenerMock).toHaveBeenCalledTimes(1);

    unsub();

    await waitFor(() => removeListenerMock.mock.calls.length > 0);
    expect(removeListenerMock).toHaveBeenCalledTimes(1);
    expect(removeListenerMock.mock.calls[0]![0]).toBe(addListenerMock.mock.calls[0]![0]);
  });

  test('expired entitlement is not re-granted on restore', async () => {
    restoreMock.mockImplementationOnce(async () => ({
      originalPurchaseDate: null,
      entitlements: {
        active: {
          ent_active: {
            identifier: 'ent_active',
            productIdentifier: 'x_active',
            latestPurchaseDateMillis: 1700000000000,
            expirationDate: null,
          },
        },
        all: {
          ent_active: {
            identifier: 'ent_active',
            productIdentifier: 'x_active',
            latestPurchaseDateMillis: 1700000000000,
            expirationDate: null,
          },
          ent_expired: {
            identifier: 'ent_expired',
            productIdentifier: 'x_expired',
            latestPurchaseDateMillis: 1600000000000,
            expirationDate: '2021-01-01T00:00:00Z',
          },
        },
      },
      nonSubscriptionTransactions: [],
    }));

    const provider = createRevenueCatProvider(testConfig);
    const results = await provider.restore();

    const productIds = results.map((r) => r.transaction?.productId);
    expect(productIds).toContain('x_active');
    expect(productIds).not.toContain('x_expired');
  });

  test('onError is called when getProducts throws', async () => {
    const onErrorSpy = mock((_err: unknown) => {});
    getProductsMock.mockImplementationOnce(async () => {
      throw new Error('SDK error');
    });

    const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });
    const result = await provider.getProducts(['x']);

    expect(result).toEqual([]);
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(onErrorSpy.mock.calls[0]![0]).toBeInstanceOf(Error);
  });

  test('onError is called when restore throws', async () => {
    const onErrorSpy = mock((_err: unknown) => {});
    restoreMock.mockImplementationOnce(async () => {
      throw new Error('restore error');
    });

    const provider = createRevenueCatProvider({ ...testConfig, onError: onErrorSpy });
    const result = await provider.restore();

    expect(result).toEqual([]);
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(onErrorSpy.mock.calls[0]![0]).toBeInstanceOf(Error);
  });

  test('purchase uses real transactionIdentifier from nonSubscriptionTransactions', async () => {
    purchaseMock.mockImplementationOnce(async () => ({
      customerInfo: {
        originalPurchaseDate: '2024-01-01T00:00:00Z',
        entitlements: { all: {}, active: {} },
        nonSubscriptionTransactions: [
          {
            transactionIdentifier: 'txn_real_123',
            productIdentifier: 'x',
            purchaseDateMillis: 1700000000000,
          },
        ],
      },
    }));

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.status).toBe('purchased');
    expect(result.transaction!.id).toBe('txn_real_123');
    expect(result.transaction!.purchasedAt).toBe(1700000000000);
  });

  // F085: the real SDK has no `purchaseDateMillis` on an entitlement — only
  // `latestPurchaseDateMillis`. This fixture uses the real field name, so it fails
  // against a reader that still looks for `purchaseDateMillis`.
  test('restore reads entitlement purchasedAt from latestPurchaseDateMillis', async () => {
    restoreMock.mockImplementationOnce(async () => ({
      originalPurchaseDate: null,
      entitlements: {
        active: {
          premium: {
            identifier: 'premium',
            productIdentifier: 'x',
            latestPurchaseDateMillis: 1650000000000,
            expirationDate: null,
          },
        },
        all: {},
      },
      nonSubscriptionTransactions: [],
    }));

    const provider = createRevenueCatProvider(testConfig);
    const results = await provider.restore();

    const purchased = results.find((r) => r.transaction?.productId === 'x');
    expect(purchased?.transaction?.purchasedAt).toBe(1650000000000);
  });

  // F085 hardening: hybrid-common's mappers emit `purchaseDateMillis` on a
  // StoreTransaction at runtime, but the SDK's own .d.ts only declares the ISO
  // `purchaseDate` string. When only the ISO form is present, fall back to it.
  test('purchase falls back to Date.parse(purchaseDate) when purchaseDateMillis is absent', async () => {
    purchaseMock.mockImplementationOnce(async () => ({
      customerInfo: {
        originalPurchaseDate: '2024-01-01T00:00:00Z',
        entitlements: { all: {}, active: {} },
        nonSubscriptionTransactions: [
          {
            transactionIdentifier: 'txn_iso_only',
            productIdentifier: 'x',
            purchaseDate: '2023-11-14T22:13:20.000Z',
          },
        ],
      },
    }));

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');

    expect(result.transaction!.id).toBe('txn_iso_only');
    expect(result.transaction!.purchasedAt).toBe(1700000000000);
  });

  // F085 hardening: `Date.parse` returns NaN for a malformed string, and `NaN ?? x`
  // is `NaN` (NaN is neither null nor undefined) — a bare `?? Date.parse(...)` chain
  // would let a malformed payload poison `purchasedAt` with NaN instead of falling
  // through to `Date.now()`.
  test('malformed purchaseDate does not leak NaN as purchasedAt', async () => {
    const before = Date.now();
    purchaseMock.mockImplementationOnce(async () => ({
      customerInfo: {
        originalPurchaseDate: null,
        entitlements: { all: {}, active: {} },
        nonSubscriptionTransactions: [
          {
            transactionIdentifier: 'txn_bad_date',
            productIdentifier: 'x',
            purchaseDate: 'not-a-date',
          },
        ],
      },
    }));

    const provider = createRevenueCatProvider(testConfig);
    const result = await provider.purchase('x');
    const after = Date.now();

    expect(Number.isNaN(result.transaction!.purchasedAt)).toBe(false);
    expect(result.transaction!.purchasedAt).toBeGreaterThanOrEqual(before);
    expect(result.transaction!.purchasedAt).toBeLessThanOrEqual(after);
  });

  test('restore dates a non-subscription transaction from its ISO purchaseDate, or now when that is malformed', async () => {
    restoreMock.mockImplementationOnce(async () => ({
      nonSubscriptionTransactions: [
        {
          transactionIdentifier: 'txn_iso_only',
          productIdentifier: 'x',
          purchaseDate: '2023-11-14T22:13:20.000Z',
        },
        {
          transactionIdentifier: 'txn_bad_date',
          productIdentifier: 'y',
          purchaseDate: 'not-a-date',
        },
      ],
    }));

    const provider = createRevenueCatProvider(testConfig);
    const before = Date.now();
    const results = await provider.restore();
    const after = Date.now();

    expect(results.map((r) => [r.status, r.transaction?.id, r.transaction?.productId])).toEqual([
      ['purchased', 'txn_iso_only', 'x'],
      ['purchased', 'txn_bad_date', 'y'],
    ]);
    expect(results[0]?.transaction?.purchasedAt).toBe(1700000000000);
    expect(results[1]?.transaction?.purchasedAt).toBeGreaterThanOrEqual(before);
    expect(results[1]?.transaction?.purchasedAt).toBeLessThanOrEqual(after);
  });

  test('restore dates an entitlement with no latestPurchaseDateMillis as now', async () => {
    restoreMock.mockImplementationOnce(async () => ({
      entitlements: {
        active: { premium: { identifier: 'premium', productIdentifier: 'x' } },
      },
    }));

    const provider = createRevenueCatProvider(testConfig);
    const before = Date.now();
    const results = await provider.restore();
    const after = Date.now();

    expect(results).toHaveLength(1);
    // Was the entitlement identifier, 'premium'.
    expect(results[0]?.transaction?.id).toMatch(/^x:\d+$/);
    expect(results[0]?.transaction?.purchasedAt).toBeGreaterThanOrEqual(before);
    expect(results[0]?.transaction?.purchasedAt).toBeLessThanOrEqual(after);
  });

  test('unsubscribe before SDK resolves prevents listener registration', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const cancelled: string[] = [];
    const later: string[] = [];
    const unsub = provider.onTransaction((tx) => cancelled.push(tx.productId));
    unsub(); // synchronously, before any microtasks run

    // The later subscription's SDK import resolves after the cancelled one's (imports settle in
    // call order), so once it has registered, the cancelled one has had its chance to.
    provider.onTransaction((tx) => later.push(tx.productId));
    await waitFor(() => addListenerMock.mock.calls.length > 0);

    const info = {
      entitlements: {
        active: { a: { identifier: 'a', productIdentifier: 'p', latestPurchaseDateMillis: 1 } },
      },
    };
    for (const [listener] of addListenerMock.mock.calls) {
      listener(info);
    }
    expect(later).toEqual(['p']);
    expect(cancelled).toEqual([]);
    expect(addListenerMock).toHaveBeenCalledTimes(1);
    expect(removeListenerMock).not.toHaveBeenCalled();
  });

  test('double-unsubscribe is idempotent and removes listener exactly once', async () => {
    const provider = createRevenueCatProvider(testConfig);
    const unsub = provider.onTransaction(() => {});

    await waitFor(() => addListenerMock.mock.calls.length > 0);
    expect(addListenerMock).toHaveBeenCalledTimes(1);

    unsub();
    await waitFor(() => removeListenerMock.mock.calls.length > 0);

    unsub(); // second call: registered is null → early return

    // A removal the second call scheduled would run before a subscription made after it.
    provider.onTransaction(() => {});
    await waitFor(() => addListenerMock.mock.calls.length > 1);
    expect(addListenerMock).toHaveBeenCalledTimes(2);

    expect(removeListenerMock).toHaveBeenCalledTimes(1);
  });

  test('onTransaction listener emits all active entitlements per update', async () => {
    const received: Array<{ productId: string; purchasedAt: number }> = [];
    const provider = createRevenueCatProvider(testConfig);
    provider.onTransaction((tx) => {
      received.push({ productId: tx.productId, purchasedAt: tx.purchasedAt });
    });

    await waitFor(() => addListenerMock.mock.calls.length > 0);

    const listener = addListenerMock.mock.calls[0]![0];
    listener({
      entitlements: {
        active: {
          ent1: {
            identifier: 'ent1',
            productIdentifier: 'prod1',
            latestPurchaseDateMillis: 1700000000000,
          },
          ent2: {
            identifier: 'ent2',
            productIdentifier: 'prod2',
            latestPurchaseDateMillis: 1700000001000,
          },
        },
      },
    });

    expect(received).toHaveLength(2);
    const prod1 = received.find((r) => r.productId === 'prod1');
    const prod2 = received.find((r) => r.productId === 'prod2');
    expect(prod1?.purchasedAt).toBe(1700000000000);
    expect(prod2?.purchasedAt).toBe(1700000001000);
  });

  describe('transactions are store transactions', () => {
    const catalog: ProductCatalog = {
      entries: [
        { productId: 'gems', grants: [], type: 'consumable' },
        { productId: 'skin', grants: ['skin'], type: 'non-consumable' },
        { productId: 'untyped', grants: ['untyped'] },
      ],
    };
    const history = (
      transactionIdentifier: string,
      productIdentifier: string,
    ): RevenueCatNonSubscriptionTransaction => ({
      transactionIdentifier,
      productIdentifier,
      purchaseDateMillis: 1700000000000,
    });
    const subscribed = (latestPurchaseDateMillis: number): RevenueCatCustomerInfo => ({
      originalPurchaseDate: '2024-01-01T00:00:00Z',
      entitlements: {
        active: {
          premium: { identifier: 'premium', productIdentifier: 'sub', latestPurchaseDateMillis },
        },
      },
      nonSubscriptionTransactions: [],
    });

    async function subscribe(
      provider: ReturnType<typeof createRevenueCatProvider>,
    ): Promise<{ ids: string[]; fire: (info: RevenueCatCustomerInfo) => void }> {
      const ids: string[] = [];
      const before = addListenerMock.mock.calls.length;
      provider.onTransaction((tx) => ids.push(tx.id));
      await waitFor(() => addListenerMock.mock.calls.length > before);
      return { ids, fire: addListenerMock.mock.calls[before]![0] };
    }

    // Paid content first: a filter that guesses must keep, never drop.
    test('restore with a catalog keeps every product the catalog does not mark consumable', async () => {
      restoreMock.mockImplementationOnce(async () => ({
        entitlements: {
          active: {
            vip: { identifier: 'vip', productIdentifier: 'gems', latestPurchaseDateMillis: 5 },
          },
        },
        nonSubscriptionTransactions: [
          history('t_unknown', 'not_in_catalog'),
          history('t_untyped', 'untyped'),
          history('t_skin', 'skin'),
        ],
      }));

      const provider = createRevenueCatProvider({ ...testConfig, catalog });
      const restored = await provider.restore();

      expect(restored.map((r) => [r.status, r.transaction?.productId])).toEqual([
        // An active entitlement is returned whatever type its product has.
        ['purchased', 'gems'],
        ['purchased', 'not_in_catalog'],
        ['purchased', 'untyped'],
        ['purchased', 'skin'],
      ]);
    });

    test('restore without a catalog still returns the whole one-time history', async () => {
      restoreMock.mockImplementationOnce(async () => ({
        nonSubscriptionTransactions: [history('t_gems', 'gems'), history('t_skin', 'skin')],
      }));

      const provider = createRevenueCatProvider(testConfig);
      const restored = await provider.restore();

      expect(restored.map((r) => r.transaction?.id)).toEqual(['t_gems', 't_skin']);
    });

    test('restore with a catalog leaves out a consumable in the history', async () => {
      restoreMock.mockImplementationOnce(async () => ({
        nonSubscriptionTransactions: [
          history('t_gems_1', 'gems'),
          history('t_skin', 'skin'),
          history('t_gems_2', 'gems'),
        ],
      }));

      const provider = createRevenueCatProvider({ ...testConfig, catalog });
      const restored = await provider.restore();

      expect(restored.map((r) => [r.transaction?.id, r.transaction?.productId])).toEqual([
        ['t_skin', 'skin'],
      ]);
    });

    test('restore returns a one-time product once when an entitlement also lists it', async () => {
      const tx = history('t_skin', 'skin');
      restoreMock.mockImplementationOnce(async () => ({
        entitlements: {
          active: {
            skin_ent: {
              identifier: 'skin_ent',
              productIdentifier: 'skin',
              latestPurchaseDateMillis: 1700000000000,
            },
          },
        },
        nonSubscriptionTransactions: [tx],
      }));

      const provider = createRevenueCatProvider(testConfig);
      const restored = await provider.restore();

      expect(restored.map((r) => [r.transaction?.id, r.transaction?.productId])).toEqual([
        ['t_skin', 'skin'],
      ]);
    });

    test('onTransaction: two updates with the same active set emit once', async () => {
      const { ids, fire } = await subscribe(createRevenueCatProvider(testConfig));

      fire(subscribed(1700000000000));
      fire(subscribed(1700000000000));

      expect(ids).toEqual(['sub:1700000000000']);
    });

    test('onTransaction: a renewal, with a later purchase date, emits again', async () => {
      const { ids, fire } = await subscribe(createRevenueCatProvider(testConfig));

      fire(subscribed(1700000000000));
      fire(subscribed(1702592000000));
      fire(subscribed(1702592000000));

      expect(ids).toEqual(['sub:1700000000000', 'sub:1702592000000']);
    });

    test('onTransaction: a second subscriber still receives the owned set', async () => {
      const provider = createRevenueCatProvider(testConfig);
      const first = await subscribe(provider);
      first.fire(subscribed(1700000000000));

      const second = await subscribe(provider);
      first.fire(subscribed(1700000000000));
      second.fire(subscribed(1700000000000));

      expect(first.ids).toEqual(['sub:1700000000000']);
      expect(second.ids).toEqual(['sub:1700000000000']);
    });

    test('onTransaction: an entitlement with no purchase date emits once', async () => {
      const { ids, fire } = await subscribe(createRevenueCatProvider(testConfig));
      const info: RevenueCatCustomerInfo = {
        entitlements: { active: { premium: { identifier: 'premium', productIdentifier: 'sub' } } },
      };

      fire(info);
      fire(info);

      expect(ids).toHaveLength(1);
      expect(ids[0]).toMatch(/^sub:\d+$/);
    });

    test('onTransaction: a transaction whose callback threw is reported again', async () => {
      const received: string[] = [];
      let fail = true;
      const provider = createRevenueCatProvider(testConfig);
      provider.onTransaction((tx) => {
        if (fail) throw new Error('save failed');
        received.push(tx.id);
      });
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      const fire = addListenerMock.mock.calls[0]![0];

      expect(() => fire(subscribed(1700000000000))).toThrow('save failed');
      fail = false;
      fire(subscribed(1700000000000));
      fire(subscribed(1700000000000));

      expect(received).toEqual(['sub:1700000000000']);
    });

    test('onTransaction with a catalog reports an owned non-consumable that has no entitlement, once', async () => {
      const received: [string, string, number][] = [];
      const provider = createRevenueCatProvider({ ...testConfig, catalog });
      provider.onTransaction((tx) => received.push([tx.id, tx.productId, tx.purchasedAt]));
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      const fire = addListenerMock.mock.calls[0]![0];
      const info: RevenueCatCustomerInfo = {
        entitlements: { active: {} },
        nonSubscriptionTransactions: [
          history('t_gems', 'gems'),
          history('t_skin', 'skin'),
          history('t_untyped', 'untyped'),
          history('t_unknown', 'not_in_catalog'),
        ],
      };

      fire(info);
      fire(info);

      // A consumable, or a product of unknown type, in the history is never reported here: it
      // would be credited again at every launch.
      expect(received).toEqual([['t_skin', 'skin', 1700000000000]]);
    });

    test('onTransaction without a catalog reports no history entry', async () => {
      const { ids, fire } = await subscribe(createRevenueCatProvider(testConfig));

      fire({ nonSubscriptionTransactions: [history('t_skin', 'skin')] });

      expect(ids).toEqual([]);
    });

    test('onTransaction reports a one-time product once when an entitlement also lists it', async () => {
      const { ids, fire } = await subscribe(createRevenueCatProvider({ ...testConfig, catalog }));

      fire({
        entitlements: {
          active: {
            skin_ent: {
              identifier: 'skin_ent',
              productIdentifier: 'skin',
              latestPurchaseDateMillis: 1700000000000,
            },
          },
        },
        nonSubscriptionTransactions: [history('t_skin', 'skin')],
      });

      expect(ids).toEqual(['t_skin']);
    });

    test('two purchases of a subscription get different ids', async () => {
      purchaseMock.mockImplementationOnce(async () => ({
        customerInfo: subscribed(1700000000000),
      }));
      purchaseMock.mockImplementationOnce(async () => ({
        customerInfo: subscribed(1702592000000),
      }));

      const provider = createRevenueCatProvider(testConfig);
      const first = await provider.purchase('sub');
      const second = await provider.purchase('sub');

      expect(first.transaction?.id).toBe('sub:1700000000000');
      expect(first.transaction?.purchasedAt).toBe(1700000000000);
      expect(second.transaction?.id).toBe('sub:1702592000000');
    });

    test('purchase of an Android plan id is matched to its entitlement by product and plan', async () => {
      const info: RevenueCatCustomerInfo = {
        entitlements: {
          active: {
            other: {
              identifier: 'other',
              productIdentifier: 'sub',
              productPlanIdentifier: 'yearly',
              latestPurchaseDateMillis: 1,
            },
            premium: {
              identifier: 'premium',
              productIdentifier: 'sub',
              productPlanIdentifier: 'monthly',
              latestPurchaseDateMillis: 1700000000000,
            },
          },
        },
      };
      getProductsMock.mockImplementationOnce(async () => [
        { ...storeProducts[1]!, identifier: 'sub:monthly' },
      ]);
      purchaseMock.mockImplementationOnce(async () => ({ customerInfo: info }));

      const provider = createRevenueCatProvider(testConfig);
      const result = await provider.purchase('sub:monthly');

      // The same id `onTransaction` reports for this entitlement.
      expect(result.transaction?.id).toBe('sub:1700000000000');
      expect(result.transaction?.productId).toBe('sub:monthly');
    });

    test("purchase prefers the store transaction the SDK's purchase result carries", async () => {
      purchaseMock.mockImplementationOnce(async () => ({
        customerInfo: subscribed(1700000000000),
        transaction: {
          transactionIdentifier: 'store_tx_1',
          productIdentifier: 'sub',
          purchaseDate: '2023-11-14T22:13:20.000Z',
        },
      }));

      const provider = createRevenueCatProvider(testConfig);
      const result = await provider.purchase('sub');

      expect(result.transaction?.id).toBe('store_tx_1');
      expect(result.transaction?.purchasedAt).toBe(1700000000000);
    });

    test('purchase ignores a purchase-result transaction with no id', async () => {
      purchaseMock.mockImplementationOnce(async () => ({
        customerInfo: subscribed(1700000000000),
        transaction: null,
      }));

      const provider = createRevenueCatProvider(testConfig);
      const result = await provider.purchase('sub');

      expect(result.transaction?.id).toBe('sub:1700000000000');
    });
  });

  describe('getOwnedProductIds: what the player owns, read without a prompt', () => {
    const premium: RevenueCatEntitlement = {
      identifier: 'premium',
      productIdentifier: 'full_game',
      latestPurchaseDateMillis: 1700000000000,
    };
    const ownsFullGame: RevenueCatCustomerInfo = {
      entitlements: { active: { premium }, all: { premium } },
      nonSubscriptionTransactions: [],
    };

    test('reads the customer info and never runs restorePurchases', async () => {
      getCustomerInfoMock.mockImplementation(async () => ownsFullGame);
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual(['full_game']);

      expect(configureMock).toHaveBeenCalledTimes(1);
      expect(getCustomerInfoMock).toHaveBeenCalledTimes(1);
      expect(syncPurchasesMock).not.toHaveBeenCalled();
      expect(restoreMock).not.toHaveBeenCalled();
    });

    test('reinstall with an anonymous id: an empty customer info is synced once, then read again', async () => {
      getCustomerInfoMock.mockImplementation(async () =>
        syncPurchasesMock.mock.calls.length > 0 ? ownsFullGame : emptyCustomerInfo,
      );
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual(['full_game']);

      expect(configureMock).toHaveBeenCalledWith({ apiKey: 'android-key', appUserID: null });
      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
      expect(getCustomerInfoMock).toHaveBeenCalledTimes(2);
      expect(restoreMock).not.toHaveBeenCalled();
    });

    test('anonymous id that owns nothing: an empty list after one sync, and no second sync on a later read', async () => {
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual([]);
      expect(await provider.getOwnedProductIds?.()).toEqual([]);

      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
      expect(restoreMock).not.toHaveBeenCalled();
    });

    test('with an appUserId nothing is synced: an empty customer info is an empty list', async () => {
      const onError = mock((_err: unknown) => {});
      const provider = createRevenueCatProvider({ ...testConfig, appUserId: 'user-1', onError });

      expect(await provider.getOwnedProductIds?.()).toEqual([]);

      expect(syncPurchasesMock).not.toHaveBeenCalled();
      expect(getCustomerInfoMock).toHaveBeenCalledTimes(1);
      expect(onError).not.toHaveBeenCalled();
    });

    test('a failed read is null, not an empty list, and goes to onError', async () => {
      const failure = new Error('network');
      getCustomerInfoMock.mockImplementation(async () => {
        throw failure;
      });
      const onError = mock((_err: unknown) => {});
      const provider = createRevenueCatProvider({ ...testConfig, onError });

      expect(await provider.getOwnedProductIds?.()).toBeNull();

      expect(onError).toHaveBeenCalledWith(failure);
      expect(restoreMock).not.toHaveBeenCalled();
    });

    test('a failed sync is null, not the empty list read before it', async () => {
      const failure = new Error('sync failed');
      syncPurchasesMock.mockImplementation(async () => {
        throw failure;
      });
      const onError = mock((_err: unknown) => {});
      const provider = createRevenueCatProvider({ ...testConfig, onError });

      expect(await provider.getOwnedProductIds?.()).toBeNull();
      expect(onError).toHaveBeenCalledWith(failure);

      // The sync did not happen, so the next read tries it again.
      syncPurchasesMock.mockImplementation(async () => {});
      expect(await provider.getOwnedProductIds?.()).toEqual([]);
      expect(syncPurchasesMock).toHaveBeenCalledTimes(2);
    });

    test('two reads started together share one sync', async () => {
      const provider = createRevenueCatProvider(testConfig);

      const reads = await Promise.all([
        provider.getOwnedProductIds?.(),
        provider.getOwnedProductIds?.(),
      ]);

      expect(reads).toEqual([[], []]);
      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
    });

    test('two reads started together, the shared sync fails: both are null and the next read syncs again', async () => {
      syncPurchasesMock.mockImplementation(async () => {
        throw new Error('sync failed');
      });
      const provider = createRevenueCatProvider(testConfig);

      const reads = await Promise.all([
        provider.getOwnedProductIds?.(),
        provider.getOwnedProductIds?.(),
      ]);
      expect(reads).toEqual([null, null]);
      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);

      syncPurchasesMock.mockImplementation(async () => {});
      expect(await provider.getOwnedProductIds?.()).toEqual([]);
      expect(syncPurchasesMock).toHaveBeenCalledTimes(2);
    });

    test('an empty appUserId is an anonymous id: configured as one, and an empty customer info is synced', async () => {
      const full: RevenueCatCustomerInfo = {
        entitlements: { active: { premium }, all: { premium } },
      };
      getCustomerInfoMock.mockImplementation(async () =>
        syncPurchasesMock.mock.calls.length > 0 ? full : emptyCustomerInfo,
      );
      const provider = createRevenueCatProvider({ ...testConfig, appUserId: '' });

      expect(await provider.getOwnedProductIds?.()).toEqual(['full_game']);

      expect(configureMock).toHaveBeenCalledWith({ apiKey: 'android-key', appUserID: null });
      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
    });

    test('a failed read after the sync is null', async () => {
      getCustomerInfoMock.mockImplementation(async () => {
        if (syncPurchasesMock.mock.calls.length > 0) throw new Error('network');
        return emptyCustomerInfo;
      });
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toBeNull();
    });

    test('a failed configure is null and goes to onError', async () => {
      const failure = new Error('configure failed');
      configureMock.mockImplementationOnce(() => {
        throw failure;
      });
      const onError = mock((_err: unknown) => {});
      const provider = createRevenueCatProvider({ ...testConfig, onError });

      expect(await provider.getOwnedProductIds?.()).toBeNull();
      expect(onError).toHaveBeenCalledWith(failure);
    });

    test('an SDK module with no getCustomerInfo: null, and restorePurchases is not used in its place', async () => {
      const { getCustomerInfo } = purchasesSdk;
      delete purchasesSdk.getCustomerInfo;
      try {
        const onError = mock((_err: unknown) => {});
        const provider = createRevenueCatProvider({ ...testConfig, onError });

        expect(await provider.getOwnedProductIds?.()).toBeNull();

        expect(onError).toHaveBeenCalledTimes(1);
        expect(restoreMock).not.toHaveBeenCalled();
      } finally {
        purchasesSdk.getCustomerInfo = getCustomerInfo;
      }
    });

    test('an SDK module with no syncPurchases, anonymous id, empty customer info: null, because a reinstall cannot be ruled out', async () => {
      const { syncPurchases } = purchasesSdk;
      delete purchasesSdk.syncPurchases;
      try {
        const provider = createRevenueCatProvider(testConfig);
        expect(await provider.getOwnedProductIds?.()).toBeNull();

        // What the customer info does show is still reported.
        getCustomerInfoMock.mockImplementation(async () => ownsFullGame);
        expect(await provider.getOwnedProductIds?.()).toEqual(['full_game']);
      } finally {
        purchasesSdk.syncPurchases = syncPurchases;
      }
    });

    test('the owned set: active entitlements, active subscriptions and the one-time history', async () => {
      const proMonthly: RevenueCatEntitlement = {
        identifier: 'pro',
        productIdentifier: 'pro',
        productPlanIdentifier: 'monthly',
      };
      const lapsed: RevenueCatEntitlement = { identifier: 'old', productIdentifier: 'old_sub' };
      getCustomerInfoMock.mockImplementation(async () => ({
        entitlements: { active: { premium, pro: proMonthly }, all: { premium, lapsed } },
        activeSubscriptions: ['club:yearly', 'ios_sub'],
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'full_game' },
          { transactionIdentifier: 't2', productIdentifier: 'skin' },
          { transactionIdentifier: 't3', productIdentifier: 'skin' },
        ],
      }));
      const provider = createRevenueCatProvider(testConfig);

      const owned = await provider.getOwnedProductIds?.();

      expect([...(owned ?? [])].sort()).toEqual([
        'club',
        'club:yearly',
        'full_game',
        'ios_sub',
        'pro',
        'pro:monthly',
        'skin',
      ]);
      expect(syncPurchasesMock).not.toHaveBeenCalled();
    });

    test('with a catalog a consumable in the history is not owned; an untyped or unknown product is', async () => {
      const catalog: ProductCatalog = {
        entries: [
          { productId: 'gems', grants: [], type: 'consumable' },
          { productId: 'full_game', grants: ['full_game'], type: 'non-consumable' },
          { productId: 'untyped', grants: ['untyped'] },
        ],
      };
      getCustomerInfoMock.mockImplementation(async () => ({
        entitlements: { active: {} },
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'gems' },
          { transactionIdentifier: 't2', productIdentifier: 'full_game' },
          { transactionIdentifier: 't3', productIdentifier: 'untyped' },
          { transactionIdentifier: 't4', productIdentifier: 'not_in_catalog' },
        ],
      }));
      const provider = createRevenueCatProvider({ ...testConfig, catalog });

      expect(await provider.getOwnedProductIds?.()).toEqual([
        'full_game',
        'untyped',
        'not_in_catalog',
      ]);
    });

    test('without a catalog the one-time history counts as owned, consumables included', async () => {
      getCustomerInfoMock.mockImplementation(async () => ({
        nonSubscriptionTransactions: [{ transactionIdentifier: 't1', productIdentifier: 'gems' }],
      }));
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual(['gems']);
    });

    test('a one-time product whose entitlement is listed but no longer active is not owned', async () => {
      getCustomerInfoMock.mockImplementation(async () => ({
        entitlements: {
          active: {},
          all: { full: { identifier: 'full', productIdentifier: 'full_game' } },
        },
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'full_game' },
          { transactionIdentifier: 't2', productIdentifier: 'soundtrack' },
        ],
      }));
      const provider = createRevenueCatProvider({ ...testConfig, appUserId: 'player-1' });

      expect(await provider.getOwnedProductIds?.()).toEqual(['soundtrack']);
    });

    test('restore leaves the same product out, so a restore button does not grant it back', async () => {
      restoreMock.mockImplementationOnce(async () => ({
        entitlements: {
          active: {},
          all: { full: { identifier: 'full', productIdentifier: 'full_game' } },
        },
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'full_game' },
          { transactionIdentifier: 't2', productIdentifier: 'soundtrack' },
        ],
      }));
      const provider = createRevenueCatProvider(testConfig);

      const results = await provider.restore();

      expect(results.map((r) => r.transaction?.productId)).toEqual(['soundtrack']);
    });

    test('a one-time product with an ended entitlement and an active one is owned', async () => {
      getCustomerInfoMock.mockImplementation(async () => ({
        entitlements: {
          active: { full: { identifier: 'full', productIdentifier: 'full_game' } },
          all: {
            full: { identifier: 'full', productIdentifier: 'full_game' },
            trial: { identifier: 'trial', productIdentifier: 'full_game' },
          },
        },
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'full_game' },
        ],
      }));
      const provider = createRevenueCatProvider(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual(['full_game']);
    });
  });

  describe('onOwnedChange: the whole owned set in one call', () => {
    type OwnedCall = [readonly string[], boolean];

    async function subscribe(config: Parameters<typeof createRevenueCatProvider>[0]) {
      const provider = createRevenueCatProvider(config);
      const calls: OwnedCall[] = [];
      const stop = provider.onOwnedChange?.((owned, complete) => {
        calls.push([owned, complete]);
      });
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      const listener = addListenerMock.mock.calls[0]![0];
      return { provider, calls, stop, listener };
    }

    const twoOwned: RevenueCatCustomerInfo = {
      entitlements: {
        active: {
          premium: { identifier: 'premium', productIdentifier: 'sub' },
          full: { identifier: 'full', productIdentifier: 'full_game' },
        },
      },
      nonSubscriptionTransactions: [
        { transactionIdentifier: 't1', productIdentifier: 'soundtrack' },
      ],
    };

    test('one update is one call with every owned product, not one call per entitlement', async () => {
      const { calls, listener } = await subscribe({ ...testConfig, appUserId: 'player-1' });

      listener(twoOwned);

      expect(calls).toEqual([[['sub', 'full_game', 'soundtrack'], true]]);
    });

    test('with an appUserId an update that shows nothing owned is complete', async () => {
      const { calls, listener } = await subscribe({ ...testConfig, appUserId: 'player-1' });

      listener(emptyCustomerInfo);

      expect(calls).toEqual([[[], true]]);
    });

    test('anonymous id, before any read: no update is complete', async () => {
      const { calls, listener } = await subscribe(testConfig);

      listener(emptyCustomerInfo);
      listener(twoOwned);

      expect(calls.map(([, complete]) => complete)).toEqual([false, false]);
    });

    test('anonymous id, after a read: complete only when the customer info shows a history', async () => {
      const { provider, calls, listener } = await subscribe(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual([]);
      // The read reports what it found: nothing, and no history, so not complete.
      expect(calls).toEqual([[[], false]]);

      listener(emptyCustomerInfo);
      listener(twoOwned);
      listener({
        entitlements: {
          active: {},
          all: { premium: { identifier: 'premium', productIdentifier: 'sub' } },
        },
      });

      expect(calls.slice(1)).toEqual([
        [[], false],
        [['sub', 'full_game', 'soundtrack'], true],
        [[], true],
      ]);
    });

    test('anonymous id, after a restore: an update with a history is complete', async () => {
      const { provider, calls, listener } = await subscribe(testConfig);

      await provider.restore();
      listener(twoOwned);

      expect(calls).toEqual([[['sub', 'full_game', 'soundtrack'], true]]);
    });

    test('anonymous id, a read that finds something and so does not sync: it may be a part of what the player owns, so no list is complete', async () => {
      const onlyNew: RevenueCatCustomerInfo = {
        nonSubscriptionTransactions: [{ transactionIdentifier: 't9', productIdentifier: 'new' }],
      };
      getCustomerInfoMock.mockImplementation(async () => onlyNew);
      const { provider, calls, listener } = await subscribe(testConfig);

      expect(await provider.getOwnedProductIds?.()).toEqual(['new']);
      listener(onlyNew);
      listener(twoOwned);

      expect(syncPurchasesMock).not.toHaveBeenCalled();
      expect(calls.map(([, complete]) => complete)).toEqual([false, false, false]);

      // A restore brings the purchases on the device to the id; lists are complete after it.
      await provider.restore();
      listener(twoOwned);
      expect(calls[3]).toEqual([['sub', 'full_game', 'soundtrack'], true]);
    });

    test('an empty appUserId is an anonymous id: an update before any sync is not complete', async () => {
      const { calls, listener } = await subscribe({ ...testConfig, appUserId: '' });

      listener(emptyCustomerInfo);
      listener(twoOwned);

      expect(calls.map(([, complete]) => complete)).toEqual([false, false]);
    });

    describe('an Android subscription the catalog holds as product:plan', () => {
      const plans: ProductCatalog = {
        entries: [
          { productId: 'pass:monthly', grants: ['pass'] },
          { productId: 'pass:yearly', grants: ['pass_plus'] },
        ],
      };
      const config = { ...testConfig, appUserId: 'player-1', catalog: plans };
      const active = { pass: { identifier: 'pass', productIdentifier: 'pass' } };

      test('customer info that names the product but no plan is not complete', async () => {
        const { calls, listener } = await subscribe(config);

        listener({ entitlements: { active } });

        expect(calls).toEqual([[['pass'], false]]);
      });

      test('with the plan named by the entitlement or by the active subscriptions it is complete', async () => {
        const { calls, listener } = await subscribe(config);

        listener({
          entitlements: {
            active: { pass: { ...active.pass, productPlanIdentifier: 'monthly' } },
          },
        });
        listener({ entitlements: { active }, activeSubscriptions: ['pass:monthly'] });

        expect(calls).toEqual([
          [['pass', 'pass:monthly'], true],
          [['pass:monthly', 'pass'], true],
        ]);
      });

      test('a catalog that holds the bare product id is complete without a plan', async () => {
        const { calls, listener } = await subscribe({
          ...config,
          catalog: { entries: [{ productId: 'pass', grants: ['pass'] }] },
        });

        listener({ entitlements: { active } });

        expect(calls).toEqual([[['pass'], true]]);
      });
    });

    describe('a product bought through purchase()', () => {
      const listsX: RevenueCatCustomerInfo = {
        nonSubscriptionTransactions: [{ transactionIdentifier: 't1', productIdentifier: 'x' }],
      };

      test('counts as owned until a customer info lists it, so an update older than the purchase takes nothing away', async () => {
        const { provider, calls, listener } = await subscribe({
          ...testConfig,
          appUserId: 'player-1',
        });

        expect((await provider.purchase('x')).status).toBe('purchased');
        listener(emptyCustomerInfo);
        listener(listsX);
        // Listed once, then gone: now the store says it is no longer owned.
        listener(emptyCustomerInfo);

        expect(calls).toEqual([
          [['x'], true],
          [['x'], true],
          [[], true],
        ]);
      });

      test('the launch read counts it as owned too', async () => {
        const provider = createRevenueCatProvider({ ...testConfig, appUserId: 'player-1' });

        await provider.purchase('x');

        expect(await provider.getOwnedProductIds?.()).toEqual(['x']);
      });

      test('a consumable, a cancelled purchase and a failed one are not kept', async () => {
        const { provider, calls, listener } = await subscribe({
          ...testConfig,
          appUserId: 'player-1',
          catalog: { entries: [{ productId: 'x', grants: [], type: 'consumable' }] },
        });

        await provider.purchase('x');
        purchaseMock.mockImplementationOnce(async () => {
          throw { userCancelled: true };
        });
        expect((await provider.purchase('sub')).status).toBe('cancelled');
        purchaseMock.mockImplementationOnce(async () => {
          throw new Error('declined');
        });
        expect((await provider.purchase('sub')).status).toBe('failed');
        listener(emptyCustomerInfo);

        expect(calls).toEqual([[[], true]]);
      });
    });

    test('a read that fails reports nothing and leaves later updates not complete', async () => {
      getCustomerInfoMock.mockImplementation(async () => {
        throw new Error('network');
      });
      const { provider, calls, listener } = await subscribe(testConfig);

      expect(await provider.getOwnedProductIds?.()).toBeNull();
      listener(twoOwned);

      expect(calls).toEqual([[['sub', 'full_game', 'soundtrack'], false]]);
    });

    test('a subscriber that throws does not turn a good read into a failed one', async () => {
      const errors: unknown[] = [];
      const provider = createRevenueCatProvider({
        ...testConfig,
        onError: (err) => errors.push(err),
      });
      const boom = new Error('listener failed');
      provider.onOwnedChange?.(() => {
        throw boom;
      });

      expect(await provider.getOwnedProductIds?.()).toEqual([]);
      expect(errors).toEqual([boom]);
    });

    test('unsubscribing removes the listener and stops the calls from a read', async () => {
      const { provider, calls, stop, listener } = await subscribe(testConfig);

      stop?.();
      await waitFor(() => removeListenerMock.mock.calls.length > 0);
      expect(removeListenerMock.mock.calls[0]?.[0]).toBe(listener);

      await provider.getOwnedProductIds?.();
      expect(calls).toEqual([]);
    });
  });
});
