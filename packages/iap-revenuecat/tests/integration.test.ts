// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import {
  addListenerMock,
  clearSdkMocks,
  platform,
  purchasesSdk,
  removeListenerMock,
  restoreMock,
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

  test('restore-on-boot: 2 prior purchases → both entitled, onChange fires per new grant', async () => {
    restoreMock.mockImplementationOnce(async () => ({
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
    // Two restored products, one new grant each: one emission per product, none per key.
    expect(changeCount).toBe(2);

    unsub();
  });
});
