import { afterEach, beforeEach, describe, expect, mock, test } from 'bun:test';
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
  getProductsMock,
  platform,
  purchaseMock,
  purchasesSdk,
  removeListenerMock,
  restoreMock,
  storeProducts,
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

    test('restore maps active entitlements, then non-subscription transactions', async () => {
      restoreMock.mockImplementationOnce(async () => info);

      const provider = createRevenueCatProvider(testConfig);
      const restored = await provider.restore();

      expect(
        restored.map((r) => [r.status, r.transaction?.id, r.transaction?.purchasedAt]),
      ).toEqual([
        ['purchased', 'typed_ent', 1700000000000],
        ['purchased', 'txn_typed', 1700000001000],
      ]);
      expect(restored[0]?.transaction?.raw).toBe(entitlement);
      expect(restored[1]?.transaction?.raw).toBe(tx);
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

  test('purchase with no store transaction: id falls back to originalPurchaseDate, purchasedAt to now', async () => {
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
    expect(result.transaction?.id).toBe('2024-01-01T00:00:00Z');
    expect(result.transaction?.productId).toBe('x');
    expect(result.transaction?.purchasedAt).toBeGreaterThanOrEqual(before);
    expect(result.transaction?.purchasedAt).toBeLessThanOrEqual(after);
    expect(result.transaction?.raw).toBe(customerInfo);
  });

  test('purchase with no store transaction and no originalPurchaseDate: id is the current time as a string', async () => {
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
    expect(result.transaction?.id).toMatch(/^\d+$/);
    expect(Number(result.transaction?.id)).toBeGreaterThanOrEqual(before);
    expect(Number(result.transaction?.id)).toBeLessThanOrEqual(after);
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
    expect(results[0]?.transaction?.id).toBe('premium');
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
});
