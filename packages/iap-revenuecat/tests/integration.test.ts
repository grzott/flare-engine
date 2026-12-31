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

  describe('entitlements the store no longer reports as owned', () => {
    const catalog = createProductCatalog([{ productId: 'test_sku', grants: ['test_grant'] }]);
    const lapsed = {
      entitlements: {
        active: {},
        all: { test_ent: { identifier: 'test_ent', productIdentifier: 'test_sku' } },
      },
    };

    async function attached(config: Parameters<typeof createRevenueCatProvider>[0]) {
      const entitlementStore = createEntitlementStore(catalog, { initial: ['test_grant'] });
      entitlementStore.grant('gift');
      const provider = createRevenueCatProvider(config);
      entitlementStore.attachProvider(provider);
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      const changes = { count: 0 };
      entitlementStore.onChange.add(() => {
        changes.count++;
      });
      const listener = addListenerMock.mock.calls[0]![0];
      return { entitlementStore, provider, listener, changes };
    }

    test('anonymous id, update before any read: a saved entitlement stays', async () => {
      const { entitlementStore, listener, changes } = await attached(testConfig);

      listener({ entitlements: { active: {}, all: {} } });
      listener(lapsed);

      expect(entitlementStore.snapshot()).toEqual(['gift', 'test_grant']);
      expect(changes.count).toBe(0);
    });

    test('anonymous id, after a read, customer info with no history at all: a saved entitlement stays', async () => {
      const { entitlementStore, provider, listener, changes } = await attached(testConfig);

      await entitlementStore.restoreOnBoot(provider);
      listener({ entitlements: { active: {}, all: {} } });

      expect(entitlementStore.snapshot()).toEqual(['gift', 'test_grant']);
      expect(changes.count).toBe(0);
    });

    test('a failed read revokes nothing, and updates stay grant-only after it', async () => {
      getCustomerInfoMock.mockImplementation(async () => {
        throw new Error('network');
      });
      const { entitlementStore, provider, listener, changes } = await attached(testConfig);

      await entitlementStore.restoreOnBoot(provider);
      listener(lapsed);

      expect(entitlementStore.snapshot()).toEqual(['gift', 'test_grant']);
      expect(changes.count).toBe(0);
    });

    test('customer info without the entitlement: isEntitled turns false with one onChange, a direct grant stays', async () => {
      const { entitlementStore, listener, changes } = await attached({
        ...testConfig,
        appUserId: 'player-1',
      });

      listener({ entitlements: { active: {}, all: {} } });

      expect(entitlementStore.isEntitled('test_grant')).toBe(false);
      expect(entitlementStore.isEntitled('gift')).toBe(true);
      expect(changes.count).toBe(1);
    });

    test('anonymous id: the launch read itself reports a lapsed entitlement, and so does an update after it', async () => {
      getCustomerInfoMock.mockImplementation(async () => lapsed);
      const first = await attached(testConfig);

      await first.entitlementStore.restoreOnBoot(first.provider);

      expect(first.entitlementStore.snapshot()).toEqual(['gift']);
      expect(first.changes.count).toBe(1);

      clearSdkMocks();
      const second = await attached(testConfig);
      await second.entitlementStore.restoreOnBoot(second.provider);
      expect(second.entitlementStore.isEntitled('test_grant')).toBe(true);

      second.listener(lapsed);

      expect(second.entitlementStore.snapshot()).toEqual(['gift']);
      expect(second.changes.count).toBe(1);
    });

    test('an owned one-time product with no RevenueCat entitlement stays', async () => {
      const { entitlementStore, listener, changes } = await attached({
        ...testConfig,
        appUserId: 'player-1',
      });

      listener({
        entitlements: { active: {}, all: {} },
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'test_sku' },
        ],
      });

      expect(entitlementStore.isEntitled('test_grant')).toBe(true);
      expect(changes.count).toBe(0);
    });

    test('a refunded product, still in the history but with its entitlement no longer active, is revoked', async () => {
      const { entitlementStore, listener, changes } = await attached({
        ...testConfig,
        appUserId: 'player-1',
      });

      listener({
        ...lapsed,
        nonSubscriptionTransactions: [
          { transactionIdentifier: 't1', productIdentifier: 'test_sku' },
        ],
      });

      expect(entitlementStore.isEntitled('test_grant')).toBe(false);
      expect(changes.count).toBe(1);
    });

    test('one update that grants one product and drops another fires onChange once', async () => {
      const two = createProductCatalog([
        { productId: 'monthly', grants: ['pass'] },
        { productId: 'full_game', grants: ['full_game'] },
      ]);
      const entitlementStore = createEntitlementStore(two, { initial: ['pass'] });
      entitlementStore.attachProvider(
        createRevenueCatProvider({ ...testConfig, appUserId: 'player-1' }),
      );
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      let changeCount = 0;
      entitlementStore.onChange.add(() => {
        changeCount++;
      });

      addListenerMock.mock.calls[0]![0]({
        entitlements: {
          active: { full: { identifier: 'full', productIdentifier: 'full_game' } },
          all: {
            full: { identifier: 'full', productIdentifier: 'full_game' },
            pass: { identifier: 'pass', productIdentifier: 'monthly' },
          },
        },
      });

      expect(entitlementStore.snapshot()).toEqual(['full_game']);
      expect(changeCount).toBe(1);
    });

    test.each([
      ['listed as an active subscription', { activeSubscriptions: ['pass:monthly'] }],
      [
        'named by an active entitlement and its plan',
        {
          entitlements: {
            active: {
              pass: {
                identifier: 'pass',
                productIdentifier: 'pass',
                productPlanIdentifier: 'monthly',
              },
            },
          },
        },
      ],
    ])(
      'an Android subscription the catalog holds as product:plan, %s, stays',
      async (_name, info) => {
        const plans = createProductCatalog([{ productId: 'pass:monthly', grants: ['pass'] }]);
        const entitlementStore = createEntitlementStore(plans, { initial: ['pass'] });
        entitlementStore.attachProvider(
          createRevenueCatProvider({ ...testConfig, appUserId: 'player-1' }),
        );
        await waitFor(() => addListenerMock.mock.calls.length > 0);

        addListenerMock.mock.calls[0]![0](info);

        expect(entitlementStore.isEntitled('pass')).toBe(true);
      },
    );
  });

  describe('a store answer that is partial or late takes nothing away', () => {
    const three = createProductCatalog([
      { productId: 'a', grants: ['a_key'] },
      { productId: 'b', grants: ['b_key'] },
      { productId: 'c', grants: ['c_key'] },
    ]);
    const onlyC = {
      nonSubscriptionTransactions: [{ transactionIdentifier: 't1', productIdentifier: 'c' }],
    };

    async function attached(
      config: Parameters<typeof createRevenueCatProvider>[0],
      catalog = three,
      initial = ['a_key', 'b_key'],
    ) {
      const entitlementStore = createEntitlementStore(catalog, { initial });
      const provider = createRevenueCatProvider(config);
      entitlementStore.attachProvider(provider);
      await waitFor(() => addListenerMock.mock.calls.length > 0);
      return { entitlementStore, provider, listener: addListenerMock.mock.calls[0]![0] };
    }

    test('anonymous id, a launch read that lists only a new purchase: the saved entitlements stay', async () => {
      // A reinstall whose first read failed, then a purchase: the id holds that purchase only.
      getCustomerInfoMock.mockImplementation(async () => onlyC);
      const { entitlementStore, provider, listener } = await attached(testConfig);

      await entitlementStore.restoreOnBoot(provider);
      listener(onlyC);

      expect(entitlementStore.snapshot()).toEqual(['a_key', 'b_key', 'c_key']);
      expect(syncPurchasesMock).not.toHaveBeenCalled();
    });

    test('an empty appUserId: an empty update takes nothing away, and the launch read syncs', async () => {
      const { entitlementStore, provider, listener } = await attached({
        ...testConfig,
        appUserId: '',
      });

      listener({ entitlements: { active: {}, all: {} } });
      expect(entitlementStore.snapshot()).toEqual(['a_key', 'b_key']);

      await entitlementStore.restoreOnBoot(provider);
      expect(syncPurchasesMock).toHaveBeenCalledTimes(1);
      expect(entitlementStore.snapshot()).toEqual(['a_key', 'b_key']);
    });

    test('an Android plan the customer info does not name: the entitlement of product:plan stays', async () => {
      const plans = createProductCatalog([{ productId: 'sub:monthly', grants: ['pro'] }]);
      const { entitlementStore, listener } = await attached(
        { ...testConfig, appUserId: 'player-1', catalog: plans },
        plans,
        ['pro'],
      );

      listener({
        entitlements: { active: { pro: { identifier: 'pro', productIdentifier: 'sub' } } },
      });

      expect(entitlementStore.snapshot()).toEqual(['pro']);
    });

    test('a purchase granted from its result stays when the next update does not list it yet', async () => {
      const { entitlementStore, provider, listener } = await attached(
        { ...testConfig, appUserId: 'player-1' },
        createProductCatalog([{ productId: 'x', grants: ['x_key'] }]),
        [],
      );

      const result = await provider.purchase('x');
      if (result.transaction) entitlementStore.grantProduct(result.transaction.productId);
      listener({ entitlements: { active: {}, all: {} }, nonSubscriptionTransactions: [] });

      expect(entitlementStore.snapshot()).toEqual(['x_key']);
    });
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
