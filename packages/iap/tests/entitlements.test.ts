import { describe, expect, test } from 'bun:test';
import {
  createEntitlementStore,
  createProductCatalog,
  type EntitlementKey,
  getCatalogEntry,
  getGrantsForProduct,
  type IAPProvider,
  NoopIAPProvider,
  type PurchaseResult,
  type Transaction,
} from '../src/index.js';

const catalog = createProductCatalog([
  {
    productId: 'game.full',
    grants: ['full_game', 'zones.4-8'],
    type: 'non-consumable',
  },
  {
    productId: 'game.cosmetic',
    grants: ['palette.alt'],
    type: 'non-consumable',
  },
  { productId: 'game.shards_small', grants: [], type: 'consumable' },
]);

describe('ProductCatalog', () => {
  test('getGrantsForProduct returns the entry grants', () => {
    expect(getGrantsForProduct(catalog, 'game.full')).toEqual(['full_game', 'zones.4-8']);
    expect(getGrantsForProduct(catalog, 'game.cosmetic')).toEqual(['palette.alt']);
  });

  test('getGrantsForProduct returns empty for unknown product', () => {
    expect(getGrantsForProduct(catalog, 'nonexistent')).toEqual([]);
  });

  test('getGrantsForProduct returns the entry grants array by identity', () => {
    for (const entry of catalog.entries) {
      expect(getGrantsForProduct(catalog, entry.productId)).toBe(entry.grants);
    }
  });

  test('getGrantsForProduct returns one shared frozen empty array for unknown products', () => {
    const a = getGrantsForProduct(catalog, 'nonexistent');
    const b = getGrantsForProduct(catalog, 'also-missing');
    expect(a).toHaveLength(0);
    expect(Object.isFrozen(a)).toBe(true);
    expect(b).toBe(a);
  });

  test('getCatalogEntry returns the entry or undefined', () => {
    expect(getCatalogEntry(catalog, 'game.full')?.type).toBe('non-consumable');
    expect(getCatalogEntry(catalog, 'missing')).toBeUndefined();
  });
});

describe('EntitlementStore', () => {
  test('isEntitled reflects granted keys', () => {
    const store = createEntitlementStore(catalog);
    expect(store.isEntitled('full_game')).toBe(false);
    store.grant('full_game');
    expect(store.isEntitled('full_game')).toBe(true);
  });

  test('grantProduct expands catalog grants', () => {
    const store = createEntitlementStore(catalog);
    store.grantProduct('game.full');
    expect(store.isEntitled('full_game')).toBe(true);
    expect(store.isEntitled('zones.4-8')).toBe(true);
    expect(store.isEntitled('palette.alt')).toBe(false);
  });

  test('grantProduct with unknown product is a no-op', () => {
    const store = createEntitlementStore(catalog);
    let changes = 0;
    store.onChange.add(() => changes++);
    store.grantProduct('nope');
    expect(changes).toBe(0);
    expect(store.snapshot()).toEqual([]);
  });

  test('onChange fires once per new grant bundle', () => {
    const store = createEntitlementStore(catalog);
    let changes = 0;
    store.onChange.add(() => changes++);

    store.grantProduct('game.full'); // +2 keys, 1 signal
    expect(changes).toBe(1);

    store.grantProduct('game.full'); // already granted, no signal
    expect(changes).toBe(1);

    store.grant('custom'); // +1, 1 signal
    expect(changes).toBe(2);
  });

  test('revoke removes the key and fires onChange', () => {
    const store = createEntitlementStore(catalog, { initial: ['palette.alt'] });
    let changes = 0;
    store.onChange.add(() => changes++);

    store.revoke('palette.alt');
    expect(store.isEntitled('palette.alt')).toBe(false);
    expect(changes).toBe(1);

    store.revoke('palette.alt'); // idempotent
    expect(changes).toBe(1);
  });

  test('snapshot returns a sorted copy', () => {
    const store = createEntitlementStore(catalog);
    store.grantProduct('game.full');
    store.grant('palette.alt');
    expect(store.snapshot()).toEqual(['full_game', 'palette.alt', 'zones.4-8']);
  });

  test('mutating a snapshot leaves the store unchanged', () => {
    const store = createEntitlementStore(catalog);
    store.grantProduct('game.full');

    const snapshot = store.snapshot() as EntitlementKey[];
    snapshot.push('injected');
    snapshot.length = 0;

    expect(store.isEntitled('injected')).toBe(false);
    expect(store.snapshot()).toEqual(['full_game', 'zones.4-8']);
  });

  test('grantProduct for a catalogued product with no grants emits no change', () => {
    const store = createEntitlementStore(catalog);
    let changes = 0;
    store.onChange.add(() => changes++);
    store.grantProduct('game.shards_small');
    expect(changes).toBe(0);
    expect(store.snapshot()).toEqual([]);
  });

  test('grantProduct grants an empty-string key, as grant() does', () => {
    const store = createEntitlementStore(createProductCatalog([{ productId: 'p', grants: [''] }]));
    let changes = 0;
    store.onChange.add(() => changes++);
    store.grantProduct('p');
    expect(store.isEntitled('')).toBe(true);
    expect(changes).toBe(1);
    expect(store.snapshot()).toEqual(['']);
  });

  test('initial seeds entitlements', () => {
    const store = createEntitlementStore(catalog, { initial: ['saved_key'] });
    expect(store.isEntitled('saved_key')).toBe(true);
  });

  test('restoreOnBoot grants entitlements from successful restores', async () => {
    const tx: Transaction = {
      id: 't1',
      productId: 'game.full',
      purchasedAt: 1,
    };
    const provider: IAPProvider = {
      async getProducts() {
        return [];
      },
      async purchase(): Promise<PurchaseResult> {
        return { status: 'cancelled' };
      },
      async restore(): Promise<readonly PurchaseResult[]> {
        return [
          { status: 'purchased', transaction: tx },
          { status: 'cancelled' },
          {
            status: 'purchased',
            transaction: {
              id: 't2',
              productId: 'game.cosmetic',
              purchasedAt: 2,
            },
          },
        ];
      },
      onTransaction() {
        return () => undefined;
      },
    };
    const store = createEntitlementStore(catalog);
    await store.restoreOnBoot(provider);
    expect(store.snapshot()).toEqual(['full_game', 'palette.alt', 'zones.4-8']);
  });

  test('restoreOnBoot grants only purchased results that carry a transaction', async () => {
    const cosmetic: Transaction = { id: 't2', productId: 'game.cosmetic', purchasedAt: 2 };
    const provider: IAPProvider = {
      ...NoopIAPProvider,
      async restore(): Promise<readonly PurchaseResult[]> {
        return [
          { status: 'failed', error: new Error('store unavailable') },
          { status: 'failed', transaction: cosmetic },
          { status: 'cancelled', transaction: cosmetic },
          { status: 'purchased' },
          {
            status: 'purchased',
            transaction: { id: 't1', productId: 'game.full', purchasedAt: 1 },
          },
        ];
      },
    };
    const store = createEntitlementStore(catalog);
    let changes = 0;
    store.onChange.add(() => changes++);

    await store.restoreOnBoot(provider);

    expect(store.snapshot()).toEqual(['full_game', 'zones.4-8']);
    expect(changes).toBe(1);
  });

  describe('restoreOnBoot with a provider that can read what the player owns', () => {
    function ownedReader(
      read: () => Promise<readonly string[] | null>,
    ): IAPProvider & { restoreCalls: number } {
      const provider = {
        ...NoopIAPProvider,
        restoreCalls: 0,
        async restore(): Promise<readonly PurchaseResult[]> {
          provider.restoreCalls++;
          return [
            {
              status: 'purchased',
              transaction: { id: 't2', productId: 'game.cosmetic', purchasedAt: 2 },
            },
          ];
        },
        getOwnedProductIds: read,
      };
      return provider;
    }

    test('a read that could not tell takes nothing away and does not fall back to restore()', async () => {
      const provider = ownedReader(async () => null);
      const store = createEntitlementStore(catalog, { initial: ['full_game', 'gift'] });
      let changes = 0;
      store.onChange.add(() => changes++);

      await store.restoreOnBoot(provider);

      expect(store.snapshot()).toEqual(['full_game', 'gift']);
      expect(changes).toBe(0);
      expect(provider.restoreCalls).toBe(0);
    });

    test('an empty read takes nothing away', async () => {
      const provider = ownedReader(async () => []);
      const store = createEntitlementStore(catalog, { initial: ['full_game', 'gift'] });
      let changes = 0;
      store.onChange.add(() => changes++);

      await store.restoreOnBoot(provider);

      expect(store.snapshot()).toEqual(['full_game', 'gift']);
      expect(changes).toBe(0);
      expect(provider.restoreCalls).toBe(0);
    });

    test('a partial read keeps what it does not name', async () => {
      const provider = ownedReader(async () => ['game.cosmetic']);
      const store = createEntitlementStore(catalog, { initial: ['full_game', 'zones.4-8'] });

      await store.restoreOnBoot(provider);

      expect(store.snapshot()).toEqual(['full_game', 'palette.alt', 'zones.4-8']);
    });

    test('grants the products the read names and never calls restore()', async () => {
      const provider = ownedReader(async () => ['game.full', 'not.in.catalog']);
      const store = createEntitlementStore(catalog);
      let changes = 0;
      store.onChange.add(() => changes++);

      await store.restoreOnBoot(provider);

      expect(store.snapshot()).toEqual(['full_game', 'zones.4-8']);
      expect(changes).toBe(1);
      expect(provider.restoreCalls).toBe(0);
    });

    test('a read that rejects takes nothing away, passes the error on and does not call restore()', async () => {
      const provider = ownedReader(async () => {
        throw new Error('store unavailable');
      });
      const store = createEntitlementStore(catalog, { initial: ['full_game'] });

      await expect(store.restoreOnBoot(provider)).rejects.toThrow('store unavailable');

      expect(store.snapshot()).toEqual(['full_game']);
      expect(provider.restoreCalls).toBe(0);
    });
  });

  test('attachProvider grants on transaction + unsubscribes cleanly', () => {
    let listener: ((tx: Transaction) => void) | null = null;
    const provider: IAPProvider = {
      async getProducts() {
        return [];
      },
      async purchase(): Promise<PurchaseResult> {
        return { status: 'cancelled' };
      },
      async restore() {
        return [];
      },
      onTransaction(cb) {
        listener = cb;
        return () => {
          listener = null;
        };
      },
    };
    const store = createEntitlementStore(catalog);
    const unsub = store.attachProvider(provider);
    expect(listener).not.toBeNull();

    listener!({ id: 't', productId: 'game.full', purchasedAt: 1 });
    expect(store.isEntitled('full_game')).toBe(true);

    unsub();
    expect(listener).toBeNull();
  });

  describe('reconcile: the store says what is owned', () => {
    test('a catalog key whose product is no longer owned is revoked, with one onChange', () => {
      const store = createEntitlementStore(catalog, {
        initial: ['full_game', 'zones.4-8', 'palette.alt'],
      });
      let changes = 0;
      store.onChange.add(() => changes++);

      store.reconcile(['game.cosmetic']);

      expect(store.snapshot()).toEqual(['palette.alt']);
      expect(changes).toBe(1);
    });

    test('a key granted directly stays, also when a catalog product grants the same key', () => {
      const store = createEntitlementStore(catalog, { initial: ['full_game'] });
      store.grant('gift');
      store.grant('palette.alt');
      store.grant('full_game');

      store.reconcile([]);

      expect(store.snapshot()).toEqual(['full_game', 'gift', 'palette.alt']);
    });

    test('an initial key the catalog does not know stays', () => {
      const store = createEntitlementStore(catalog, { initial: ['gift', 'palette.alt'] });

      store.reconcile([]);

      expect(store.snapshot()).toEqual(['gift']);
    });

    test('grants the owned products and revokes the rest in one onChange', () => {
      const store = createEntitlementStore(catalog, { initial: ['palette.alt'] });
      let changes = 0;
      store.onChange.add(() => changes++);

      store.reconcile(['game.full', 'not.in.catalog']);

      expect(store.snapshot()).toEqual(['full_game', 'zones.4-8']);
      expect(changes).toBe(1);
    });

    test('nothing to change emits nothing', () => {
      const store = createEntitlementStore(catalog, { initial: ['palette.alt', 'gift'] });
      let changes = 0;
      store.onChange.add(() => changes++);

      store.reconcile(['game.cosmetic']);

      expect(store.snapshot()).toEqual(['gift', 'palette.alt']);
      expect(changes).toBe(0);
    });

    test('a key that two products grant stays while one of them is owned', () => {
      const shared = createProductCatalog([
        { productId: 'pass.monthly', grants: ['pass'] },
        { productId: 'pass.yearly', grants: ['pass', 'yearly_badge'] },
      ]);
      const store = createEntitlementStore(shared, { initial: ['pass', 'yearly_badge'] });

      store.reconcile(['pass.monthly']);
      expect(store.snapshot()).toEqual(['pass']);

      store.reconcile([]);
      expect(store.snapshot()).toEqual([]);
    });

    test('a key that a consumable grants is never revoked: no store lists a consumable as owned', () => {
      const withConsumable = createProductCatalog([
        { productId: 'starter_pack', grants: ['starter_skin'], type: 'consumable' },
        { productId: 'game.full', grants: ['full_game'], type: 'non-consumable' },
      ]);
      const store = createEntitlementStore(withConsumable);
      store.grantProduct('starter_pack');
      store.grantProduct('game.full');

      store.reconcile([]);

      expect(store.snapshot()).toEqual(['starter_skin']);
    });

    test('revoke(key) forgets that the key was granted directly', () => {
      const store = createEntitlementStore(catalog);
      store.grant('palette.alt');
      store.revoke('palette.alt');
      store.grantProduct('game.cosmetic');

      store.reconcile([]);

      expect(store.isEntitled('palette.alt')).toBe(false);
    });
  });

  describe('attachProvider with a provider that reports the owned set', () => {
    type OwnedListener = (owned: readonly string[], complete: boolean) => void;

    function ownedReporter(): IAPProvider & {
      report: OwnedListener;
      transactionSubscriptions: number;
    } {
      let listener: OwnedListener | null = null;
      const provider = {
        ...NoopIAPProvider,
        transactionSubscriptions: 0,
        onTransaction() {
          provider.transactionSubscriptions++;
          return () => {};
        },
        onOwnedChange(cb: OwnedListener) {
          listener = cb;
          return () => {
            listener = null;
          };
        },
        report(owned: readonly string[], complete: boolean) {
          listener?.(owned, complete);
        },
      };
      return provider;
    }

    test('a list that may miss owned products only grants: paid content stays', () => {
      const provider = ownedReporter();
      const store = createEntitlementStore(catalog, { initial: ['full_game', 'zones.4-8'] });
      store.attachProvider(provider);

      provider.report([], false);
      expect(store.snapshot()).toEqual(['full_game', 'zones.4-8']);

      provider.report(['game.cosmetic'], false);
      expect(store.snapshot()).toEqual(['full_game', 'palette.alt', 'zones.4-8']);
    });

    test('a complete list is reconciled in one onChange, and a direct grant stays', () => {
      const provider = ownedReporter();
      const store = createEntitlementStore(catalog, { initial: ['full_game', 'zones.4-8'] });
      store.grant('gift');
      let changes = 0;
      store.onChange.add(() => changes++);
      store.attachProvider(provider);

      provider.report(['game.cosmetic'], true);

      expect(store.snapshot()).toEqual(['gift', 'palette.alt']);
      expect(changes).toBe(1);
      expect(provider.transactionSubscriptions).toBe(0);
    });

    test('detaching stops the updates', () => {
      const provider = ownedReporter();
      const store = createEntitlementStore(catalog, { initial: ['full_game'] });
      const detach = store.attachProvider(provider);

      detach();
      provider.report([], true);

      expect(store.isEntitled('full_game')).toBe(true);
    });
  });
});
