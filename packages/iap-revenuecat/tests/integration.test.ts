// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  addListenerMock,
  clearSdkMocks,
  emptyCustomerInfo,
  getCustomerInfoMock,
  platform,
  purchasesSdk,
  removeListenerMock,
  restoreMock,
  syncPurchasesMock,
  testConfig,
  waitFor,
} from './support/mock-sdk.js';

mock.module('react-native-purchases', () => ({ default: purchasesSdk }));
mock.module('react-native', () => ({ Platform: platform }));

import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';
import { createRevenueCatProvider } from '../src/provider.js';

describe('iap-revenuecat integration', () => {
  beforeEach(() => {
    clearSdkMocks();
  });

  test('attachProvider: a CustomerInfo update grants the entitlements of its product; detaching removes the listener', async () => {
    const catalog = createProductCatalog([{ productId: 'test_sku', grants: ['test_grant'] }]);
    const entitlementStore = createEntitlementStore(catalog);

    let changeCount = 0;
    const unsub = entitlementStore.onChange.add(() => {
      changeCount++;
    });

    const provider = createRevenueCatProvider(testConfig);
    const detach = entitlementStore.attachProvider(provider);

    await waitFor(() => addListenerMock.mock.calls.length > 0);
    expect(addListenerMock).toHaveBeenCalledTimes(1);
    expect(entitlementStore.isEntitled('test_grant')).toBe(false);

    const listener = addListenerMock.mock.calls[0]?.[0];
    listener?.({
      entitlements: {
        active: {
          test_ent: {
            identifier: 'test_ent',
            productIdentifier: 'test_sku',
            latestPurchaseDateMillis: 1700000000000,
          },
        },
      },
    });

    expect(entitlementStore.isEntitled('test_grant')).toBe(true);
    expect(changeCount).toBe(1);

    detach();
    await waitFor(() => removeListenerMock.mock.calls.length > 0);
    expect(removeListenerMock).toHaveBeenCalledTimes(1);
    expect(removeListenerMock.mock.calls[0]?.[0]).toBe(listener);

    unsub();
  });

  test('attachProvider with a typed catalog: an owned non-consumable with no RevenueCat entitlement is granted, a consumable in the history is not', async () => {
    const catalog = createProductCatalog([
      { productId: 'full_game', grants: ['full_game'], type: 'non-consumable' },
      { productId: 'gems', grants: ['gem_pack'], type: 'consumable' },
    ]);
    const entitlementStore = createEntitlementStore(catalog);
    let changeCount = 0;
    entitlementStore.onChange.add(() => {
      changeCount++;
    });

    const provider = createRevenueCatProvider({ ...testConfig, catalog });
    entitlementStore.attachProvider(provider);
    await waitFor(() => addListenerMock.mock.calls.length > 0);

    const listener = addListenerMock.mock.calls[0]?.[0];
    const info = {
      entitlements: { active: {} },
      nonSubscriptionTransactions: [
        { transactionIdentifier: 't_gems', productIdentifier: 'gems' },
        { transactionIdentifier: 't_full', productIdentifier: 'full_game' },
      ],
    };
    listener?.(info);
    listener?.(info);

    expect(entitlementStore.snapshot()).toEqual(['full_game']);
    expect(changeCount).toBe(1);
  });

  test('restore-on-boot after a reinstall with an anonymous id: the purchase comes back and restorePurchases never runs', async () => {
    // A fresh anonymous id owns nothing until the purchases on the device are synced to it.
    getCustomerInfoMock.mockImplementation(async () =>
      syncPurchasesMock.mock.calls.length === 0
        ? emptyCustomerInfo
        : {
            entitlements: {
              active: {
                full: {
                  identifier: 'full',
                  productIdentifier: 'full_game',
                  latestPurchaseDateMillis: 1700000000000,
                },
              },
            },
          },
    );
    const catalog = createProductCatalog([{ productId: 'full_game', grants: ['full_game'] }]);
    const entitlementStore = createEntitlementStore(catalog);

    await entitlementStore.restoreOnBoot(createRevenueCatProvider(testConfig));

    expect(entitlementStore.isEntitled('full_game')).toBe(true);
    expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
    expect(restoreMock).not.toHaveBeenCalled();
  });

  test.each([
    ['fails', new Error('network')],
    ['shows nothing', null],
  ])('restore-on-boot when the read %s: saved entitlements stay', async (_name, failure) => {
    if (failure) {
      getCustomerInfoMock.mockImplementation(async () => {
        throw failure;
      });
    }
    const catalog = createProductCatalog([{ productId: 'full_game', grants: ['full_game'] }]);
    const entitlementStore = createEntitlementStore(catalog, { initial: ['full_game', 'gift'] });
    let changeCount = 0;
    entitlementStore.onChange.add(() => {
      changeCount++;
    });

    await entitlementStore.restoreOnBoot(createRevenueCatProvider(testConfig));

    expect(entitlementStore.snapshot()).toEqual(['full_game', 'gift']);
    expect(changeCount).toBe(0);
    expect(restoreMock).not.toHaveBeenCalled();
  });

  test('restore-on-boot: 2 prior purchases → both entitled, onChange fires per new grant', async () => {
    getCustomerInfoMock.mockImplementation(async () => ({
      originalPurchaseDate: '2024-01-01T00:00:00Z',
      entitlements: {
        active: {
          sku1_ent: {
            identifier: 'sku1_ent',
            productIdentifier: 'sku1',
            latestPurchaseDateMillis: 1700000000000,
            expirationDate: null,
          },
          sku2_ent: {
            identifier: 'sku2_ent',
            productIdentifier: 'sku2',
            latestPurchaseDateMillis: 1700000001000,
            expirationDate: null,
          },
        },
      },
      nonSubscriptionTransactions: [],
    }));
    const catalog = createProductCatalog([
      { productId: 'sku1', grants: ['grant1'] },
      { productId: 'sku2', grants: ['grant2'] },
    ]);
    const entitlementStore = createEntitlementStore(catalog);

    let changeCount = 0;
    const unsub = entitlementStore.onChange.add(() => {
      changeCount++;
    });

    const provider = createRevenueCatProvider(testConfig);
    await entitlementStore.restoreOnBoot(provider);

    expect(entitlementStore.isEntitled('grant1')).toBe(true);
    expect(entitlementStore.isEntitled('grant2')).toBe(true);
    expect(restoreMock).not.toHaveBeenCalled();
    // Two owned products, one new grant each: one emission per product, none per key.
    expect(changeCount).toBe(2);

    unsub();
  });
});
