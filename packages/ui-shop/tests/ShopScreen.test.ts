// `@flare-engine/iap` resolves through its package exports to its built `dist/`, not its `src/`.
// `turbo test` builds it first; a direct `bun test` here runs against whatever dist is on disk.
import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { EntitlementStore, IAPProvider, Product, PurchaseResult } from '@flare-engine/iap';
import { createEntitlementStore, createProductCatalog } from '@flare-engine/iap';

import {
  beginRender,
  flushEffects,
  installShopMocks,
  jsxLog,
  resetHooks,
  seedState,
  setters,
  unmount,
} from './support/mock-react.js';
import { makeProvider } from './support/provider.js';
import { waitFor } from './support/wait-for.js';

// useState call order in ShopScreen.
const PRODUCTS = 0;
const LOAD_ERROR = 1;
const IN_FLIGHT = 2;
const ENTITLEMENT_TICK = 3;

/** Sets the state the next render reads, by name; the entitlement tick starts at 0. */
function seedShop(state: {
  products: readonly unknown[] | null;
  loadError?: Error;
  inFlight?: readonly string[];
}): void {
  const slots: unknown[] = [];
  slots[PRODUCTS] = state.products;
  slots[LOAD_ERROR] = state.loadError ?? null;
  slots[IN_FLIGHT] = new Set(state.inFlight ?? []);
  slots[ENTITLEMENT_TICK] = 0;
  seedState(slots);
}

/**
 * The in-flight set after each call of its setter, oldest first. The setter takes
 * updaters, so the recorded calls are replayed from the empty set a mount starts with.
 */
function inFlightHistory(): string[][] {
  let current: ReadonlySet<string> = new Set();
  return (setters[IN_FLIGHT]?.mock.calls ?? []).map(([update]) => {
    current = (update as (prev: ReadonlySet<string>) => ReadonlySet<string>)(current);
    return [...current];
  });
}

/** Label and disabled flag of every Button of the last render, in order. */
function buttonStates(): unknown[][] {
  return jsxLog.filter((e) => e.type === 'Button').map((e) => [e.props.label, e.props.disabled]);
}

const getProductsMock = mock(async (_ids: readonly string[]) => [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
  { id: 'game.cosmetic', title: 'Cosmetic', priceDisplay: '$0.99' },
]);
const purchaseMock = mock(
  async (id: string): Promise<PurchaseResult> => ({
    status: 'purchased',
    transaction: { id: 'tx1', productId: id, purchasedAt: 1 },
  }),
);

const fakeProvider = makeProvider({
  getProducts: getProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
});

// A second, distinct provider to simulate a Noop→concrete swap.
const secondGetProductsMock = mock(async (_ids: readonly string[]) => [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
]);
const secondProvider = makeProvider({
  getProducts: secondGetProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
});

// A provider whose fetch rejects, to exercise the onError latest-ref path.
const failGetProductsMock = mock(async (_ids: readonly string[]): Promise<never> => {
  throw new Error('fetch failed');
});
const failingProvider = makeProvider({
  getProducts: failGetProductsMock as unknown as IAPProvider['getProducts'],
  purchase: purchaseMock as unknown as IAPProvider['purchase'],
});

// Swappable so a test can change the provider identity between renders.
let currentProvider: IAPProvider = fakeProvider;

installShopMocks(() => currentProvider);

const { ShopScreen } = await import('../src/ShopScreen.js');

const catalog = createProductCatalog([
  { productId: 'game.full', grants: ['full_game'] },
  { productId: 'game.cosmetic', grants: ['palette.alt'] },
]);

const strings = {
  headingKey: 'shop.heading',
  emptyKey: 'shop.empty',
  loadingKey: 'shop.loading',
  errorKey: 'shop.error',
  ownedSectionKey: 'shop.owned',
  availableSectionKey: 'shop.available',
};

const copy = {
  'game.full': {
    titleKey: 't.full',
    descriptionKey: 'd.full',
    ctaKey: 'cta.full',
    ownedLabelKey: 'owned.full',
  },
  'game.cosmetic': {
    titleKey: 't.cos',
    descriptionKey: 'd.cos',
    ctaKey: 'cta.cos',
    ownedLabelKey: 'owned.cos',
  },
};

const localize = (k: string) => k;

const fakeProducts = [
  { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
  { id: 'game.cosmetic', title: 'Cosmetic', priceDisplay: '$0.99' },
];

const realProducts: readonly Product[] = [
  { id: 'game.full', title: 'Full Game', description: 'Everything', priceDisplay: '$4.99' },
];

/** A promise settled by hand, for a fetch still in flight when the screen moves on. */
function deferred<T>(): {
  promise: Promise<T>;
  resolve(value: T): void;
  reject(reason: unknown): void;
} {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** `fakeProvider` with its product fetch replaced; a new identity on every call. */
function providerFetching(getProducts: IAPProvider['getProducts']): IAPProvider {
  return { ...fakeProvider, getProducts };
}

/** One macrotask: every promise reaction queued so far has run. */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

/** Presses the rendered Button carrying `label`. */
function pressBuy(label: string): void {
  const button = jsxLog.find((e) => e.type === 'Button' && e.props.label === label);
  if (button === undefined) throw new Error(`no Button labelled ${label} was rendered`);
  (button.props.onPress as () => void)();
}

describe('ShopScreen', () => {
  beforeEach(() => {
    resetHooks();
    getProductsMock.mockClear();
    secondGetProductsMock.mockClear();
    failGetProductsMock.mockClear();
    purchaseMock.mockClear();
    currentProvider = fakeProvider;
  });

  test('calls provider.getProducts exactly once on mount', async () => {
    const store = createEntitlementStore(catalog);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();
    await flush();

    expect(getProductsMock).toHaveBeenCalledTimes(1);
    expect(getProductsMock).toHaveBeenCalledWith(['game.full', 'game.cosmetic']);

    // A re-render with the same catalog and provider leaves the fetch effect alone.
    beginRender();
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();
    await flush();

    expect(getProductsMock).toHaveBeenCalledTimes(1);
  });

  test('swapping the IAP provider refetches products and resets to loading', async () => {
    const store = createEntitlementStore(catalog);

    currentProvider = fakeProvider;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();
    await flush();
    expect(getProductsMock).toHaveBeenCalledTimes(1);
    expect(secondGetProductsMock).not.toHaveBeenCalled();

    // Only the provider identity changes; the effect's deps decide whether it re-runs.
    currentProvider = secondProvider;
    beginRender();
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();
    await flush();

    expect(secondGetProductsMock).toHaveBeenCalledTimes(1);
    expect(getProductsMock).toHaveBeenCalledTimes(1); // provider #1 not called again
    // Each fetch resets products to null before it stores its own result.
    expect(setters[PRODUCTS]?.mock.calls).toEqual([
      [null],
      [fakeProducts],
      [null],
      [[{ id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' }]],
    ]);
  });

  test('a resolved fetch stores the products after the loading reset', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    const fetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => fetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    flushEffects();

    expect(setters[PRODUCTS]?.mock.calls).toEqual([[null]]);
    expect(setters[LOAD_ERROR]?.mock.calls).toEqual([[null]]);

    fetch.resolve(realProducts);
    await flush();

    expect(setters[PRODUCTS]?.mock.calls).toEqual([[null], [realProducts]]);
    expect(setters[LOAD_ERROR]?.mock.calls).toEqual([[null]]);
    expect(onErrorSpy).not.toHaveBeenCalled();
  });

  test('a stale in-flight response from the previous provider is dropped after a swap', async () => {
    const store = createEntitlementStore(catalog);

    // Mount with a slow provider whose fetch is still pending when the provider changes.
    const slowFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => slowFetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();

    // Provider identity changes → re-render; the flush runs the old effect's cleanup, then the new fetch.
    const fastFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => fastFetch.promise);
    beginRender();
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();
    fastFetch.resolve(realProducts);
    await flush();

    // The slow response lands last; without the cancelled guard it would overwrite the real one.
    slowFetch.resolve([]);
    await flush();

    // One loading reset per fetch, then only the fast provider's products.
    expect(setters[PRODUCTS]?.mock.calls).toEqual([[null], [null], [realProducts]]);
  });

  test('a stale in-flight rejection is dropped: no load error, no onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    const slowFetch = deferred<readonly Product[]>();
    currentProvider = providerFetching(() => slowFetch.promise);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    flushEffects();

    unmount();
    slowFetch.reject(new Error('too late'));
    await flush();

    expect(setters[LOAD_ERROR]?.mock.calls).toEqual([[null]]);
    expect(onErrorSpy).not.toHaveBeenCalled();
  });

  test('fetch failure reaches the onError of the latest render, not the one the effect ran in', async () => {
    const store = createEntitlementStore(catalog);
    const firstOnError = mock((_e: Error) => {});
    const latestOnError = mock((_e: Error) => {});
    const fetch = deferred<readonly Product[]>();
    const getProducts = mock(() => fetch.promise);
    currentProvider = providerFetching(getProducts);

    ShopScreen({
      catalog,
      entitlementStore: store,
      copy,
      strings,
      localize,
      onError: firstOnError,
    });
    flushEffects();

    // Parent re-renders with a new inline callback. Catalog and provider are unchanged, so
    // the fetch effect does not re-run: the pending fetch still belongs to the first render.
    beginRender();
    ShopScreen({
      catalog,
      entitlementStore: store,
      copy,
      strings,
      localize,
      onError: latestOnError,
    });
    flushEffects();
    expect(getProducts).toHaveBeenCalledTimes(1);

    const failure = new Error('fetch failed');
    fetch.reject(failure);
    await flush();

    expect(latestOnError.mock.calls).toEqual([[failure]]);
    expect(firstOnError).not.toHaveBeenCalled();
    expect(setters[LOAD_ERROR]?.mock.calls).toEqual([[null], [failure]]);
  });

  test('a non-Error fetch rejection is wrapped in an Error for setLoadError and onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    currentProvider = providerFetching(() => Promise.reject('offline'));
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    flushEffects();
    await flush();

    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    const reported = onErrorSpy.mock.calls[0]?.[0];
    expect(reported).toBeInstanceOf(Error);
    expect(reported?.message).toBe('offline');
    expect(setters[LOAD_ERROR]?.mock.calls[1]?.[0]).toBe(reported);
  });

  test('a rejecting provider surfaces its error through onError', async () => {
    const store = createEntitlementStore(catalog);
    const onErrorSpy = mock((_e: Error) => {});
    currentProvider = failingProvider;
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError: onErrorSpy });
    flushEffects();
    await flush();

    expect(failGetProductsMock).toHaveBeenCalledTimes(1);
    expect(onErrorSpy).toHaveBeenCalledTimes(1);
    expect(onErrorSpy.mock.calls[0]?.[0]?.message).toBe('fetch failed');
  });

  test('load error renders only the danger error Label', () => {
    const store = createEntitlementStore(catalog);
    seedShop({ products: fakeProducts, loadError: new Error('fetch failed') });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([['danger', 'shop.error']]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('products=null renders only the muted loading Label', () => {
    const store = createEntitlementStore(catalog);
    seedShop({ products: null });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([
      ['muted', 'shop.loading'],
    ]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('an empty product list renders only the muted empty Label', () => {
    const store = createEntitlementStore(catalog);
    seedShop({ products: [] });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label');
    expect(labels.map((e) => [e.props.tone, e.props.children])).toEqual([['muted', 'shop.empty']]);
    expect(jsxLog.filter((e) => e.type === 'Button')).toHaveLength(0);
  });

  test('owned product gets disabled ghost Button; available product gets primary Button', () => {
    const store = createEntitlementStore(catalog, { initial: ['full_game'] });

    seedShop({ products: fakeProducts });

    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    const ownedBtns = buttons.filter((e) => e.props.disabled === true);
    const availBtns = buttons.filter(
      (e) => e.props.variant === 'primary' && e.props.disabled !== true,
    );

    expect(ownedBtns).toHaveLength(1);
    expect(availBtns).toHaveLength(1);
    expect(ownedBtns[0]?.props.label).toBe('owned.full');
    expect(ownedBtns[0]?.props.variant).toBe('ghost');
    expect(availBtns[0]?.props.label).toBe('cta.cos');
  });

  describe('products that share an entitlement', () => {
    const bundleCatalog = createProductCatalog([
      { productId: 'game.full', grants: ['full_game'] },
      { productId: 'game.bundle', grants: ['full_game', 'bonus_pass'] },
    ]);
    const bundleProducts = [
      { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
      { id: 'game.bundle', title: 'Bundle', priceDisplay: '$6.99' },
    ];

    test('a product stays available while one of its entitlements is still missing', () => {
      const store = createEntitlementStore(bundleCatalog, { initial: ['full_game'] });
      seedShop({ products: bundleProducts });
      ShopScreen({
        catalog: bundleCatalog,
        entitlementStore: store,
        copy: {},
        strings,
        localize,
      });

      expect(store.isEntitled('bonus_pass')).toBe(false);
      const buttons = jsxLog.filter((e) => e.type === 'Button');
      expect(buttons.map((e) => [e.props.variant, e.props.label, e.props.disabled])).toEqual([
        ['ghost', 'shop.owned', true],
        ['primary', '$6.99', false],
      ]);
    });

    test('it moves to the owned section once every entitlement it grants is held', () => {
      const store = createEntitlementStore(bundleCatalog, {
        initial: ['full_game', 'bonus_pass'],
      });
      seedShop({ products: bundleProducts });
      ShopScreen({
        catalog: bundleCatalog,
        entitlementStore: store,
        copy: {},
        strings,
        localize,
      });

      const buttons = jsxLog.filter((e) => e.type === 'Button');
      expect(buttons.map((e) => [e.props.variant, e.props.disabled])).toEqual([
        ['ghost', true],
        ['ghost', true],
      ]);
    });
  });

  test('a product that grants no entitlement is never owned', () => {
    const consumableCatalog = createProductCatalog([
      { productId: 'game.full', grants: ['full_game'] },
      { productId: 'coins.100', grants: [], type: 'consumable' },
    ]);
    const store = createEntitlementStore(consumableCatalog, { initial: ['full_game'] });
    seedShop({
      products: [
        { id: 'game.full', title: 'Full Game', priceDisplay: '$4.99' },
        { id: 'coins.100', title: '100 Coins', priceDisplay: '$0.99' },
      ],
    });
    ShopScreen({
      catalog: consumableCatalog,
      entitlementStore: store,
      copy: {},
      strings,
      localize,
    });

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    expect(buttons.map((e) => [e.props.variant, e.props.label, e.props.disabled])).toEqual([
      ['ghost', 'shop.owned', true],
      ['primary', '$0.99', false],
    ]);
  });

  test('CTA onPress: purchase → grantProduct on purchased status', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };

    seedShop({ products: fakeProducts });

    ShopScreen({ catalog, entitlementStore: patchedStore, copy, strings, localize });

    const cosBtn = jsxLog.find((e) => e.type === 'Button' && e.props.label === 'cta.cos');
    expect(typeof cosBtn?.props.onPress).toBe('function');

    (cosBtn!.props.onPress as () => void)();

    // handlePurchase ends by removing the product from the in-flight set it joined at the start.
    await waitFor(() => setters[IN_FLIGHT]?.mock.calls.length === 2);

    expect(purchaseMock).toHaveBeenCalledWith('game.cosmetic');
    expect(grantSpy).toHaveBeenCalledWith('game.cosmetic');
    expect(store.isEntitled('palette.alt')).toBe(true);
  });

  test('a purchased result is passed to onPurchase with the product id', async () => {
    const store = createEntitlementStore(catalog);
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    seedShop({ products: fakeProducts });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onPurchase, onError });

    pressBuy('cta.cos');
    await flush();

    expect(onPurchase.mock.calls).toEqual([
      [
        'game.cosmetic',
        {
          status: 'purchased',
          transaction: { id: 'tx1', productId: 'game.cosmetic', purchasedAt: 1 },
        },
      ],
    ]);
    expect(onError).not.toHaveBeenCalled();
    // Holds the product for the attempt, then nothing.
    expect(inFlightHistory()).toEqual([['game.cosmetic'], []]);
  });

  test('a cancelled purchase grants nothing and still reports the result to onPurchase', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    purchaseMock.mockImplementationOnce(async () => ({ status: 'cancelled' }));
    seedShop({ products: fakeProducts });
    ShopScreen({
      catalog,
      entitlementStore: patchedStore,
      copy,
      strings,
      localize,
      onPurchase,
      onError,
    });

    pressBuy('cta.cos');
    await flush();

    expect(purchaseMock.mock.calls).toEqual([['game.cosmetic']]);
    expect(grantSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('palette.alt')).toBe(false);
    expect(onPurchase.mock.calls).toEqual([['game.cosmetic', { status: 'cancelled' }]]);
    expect(onError).not.toHaveBeenCalled();
    expect(inFlightHistory()).toEqual([['game.cosmetic'], []]);
  });

  test('a failed purchase grants nothing and reports the failed result to onPurchase', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const declined = new Error('card declined');
    purchaseMock.mockImplementationOnce(async () => ({ status: 'failed', error: declined }));
    seedShop({ products: fakeProducts });
    ShopScreen({ catalog, entitlementStore: patchedStore, copy, strings, localize, onPurchase });

    pressBuy('cta.full');
    await flush();

    expect(purchaseMock.mock.calls).toEqual([['game.full']]);
    expect(grantSpy).not.toHaveBeenCalled();
    expect(store.isEntitled('full_game')).toBe(false);
    expect(onPurchase).toHaveBeenCalledTimes(1);
    expect(onPurchase.mock.calls[0]?.[0]).toBe('game.full');
    expect(onPurchase.mock.calls[0]?.[1]?.status).toBe('failed');
    expect(onPurchase.mock.calls[0]?.[1]?.error).toBe(declined);
  });

  test('a rejecting purchase reaches onError, grants nothing and clears the in-flight product', async () => {
    const store = createEntitlementStore(catalog);
    const grantSpy = mock((id: string) => store.grantProduct(id));
    const patchedStore: EntitlementStore = { ...store, grantProduct: grantSpy };
    const onPurchase = mock((_id: string, _r: PurchaseResult) => {});
    const onError = mock((_e: Error) => {});
    const offline = new Error('offline');
    purchaseMock.mockImplementationOnce(async () => {
      throw offline;
    });
    seedShop({ products: fakeProducts });
    ShopScreen({
      catalog,
      entitlementStore: patchedStore,
      copy,
      strings,
      localize,
      onPurchase,
      onError,
    });

    pressBuy('cta.cos');
    await flush();

    expect(onError.mock.calls).toEqual([[offline]]);
    expect(onPurchase).not.toHaveBeenCalled();
    expect(grantSpy).not.toHaveBeenCalled();
    expect(inFlightHistory()).toEqual([['game.cosmetic'], []]);
  });

  test('a non-Error purchase rejection is wrapped in an Error for onError', async () => {
    const store = createEntitlementStore(catalog);
    const onError = mock((_e: Error) => {});
    purchaseMock.mockImplementationOnce(() => Promise.reject('boom'));
    seedShop({ products: fakeProducts });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize, onError });

    pressBuy('cta.cos');
    await flush();

    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    expect(onError.mock.calls[0]?.[0]?.message).toBe('boom');
  });

  test('the in-flight product Button is disabled with the loading label; the other stays live', () => {
    const store = createEntitlementStore(catalog);
    seedShop({ products: fakeProducts, inFlight: ['game.cosmetic'] });
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });

    expect(buttonStates()).toEqual([
      ['cta.full', false],
      ['shop.loading', true],
    ]);
  });

  test('a second purchase leaves the first Button disabled until its own purchase settles', async () => {
    const store = createEntitlementStore(catalog);
    const full = deferred<PurchaseResult>();
    const cosmetic = deferred<PurchaseResult>();
    purchaseMock.mockImplementation((id: string) =>
      id === 'game.full' ? full.promise : cosmetic.promise,
    );
    const render = (): void => {
      beginRender();
      ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    };
    seedShop({ products: fakeProducts });
    render();

    try {
      pressBuy('cta.full');
      render();
      expect(buttonStates()).toEqual([
        ['shop.loading', true],
        ['cta.cos', false],
      ]);

      pressBuy('cta.cos');
      render();
      expect(buttonStates()).toEqual([
        ['shop.loading', true],
        ['shop.loading', true],
      ]);

      // The later purchase settles first: only its own Button comes back.
      cosmetic.resolve({ status: 'cancelled' });
      await flush();
      render();
      expect(buttonStates()).toEqual([
        ['shop.loading', true],
        ['cta.cos', false],
      ]);

      full.resolve({ status: 'cancelled' });
      await flush();
      render();
      expect(buttonStates()).toEqual([
        ['cta.full', false],
        ['cta.cos', false],
      ]);
      expect(purchaseMock.mock.calls).toEqual([['game.full'], ['game.cosmetic']]);
    } finally {
      purchaseMock.mockImplementation(async (id: string) => ({
        status: 'purchased',
        transaction: { id: 'tx1', productId: id, purchasedAt: 1 },
      }));
    }
  });

  test('products without copy fall back to the store title and price', () => {
    const store = createEntitlementStore(catalog, { initial: ['full_game'] });
    seedShop({ products: fakeProducts });
    ShopScreen({ catalog, entitlementStore: store, copy: {}, strings, localize });

    const labels = jsxLog.filter((e) => e.type === 'Label').map((e) => e.props.children);
    expect(labels).toContain('Full Game');
    expect(labels).toContain('Cosmetic');
    expect(labels).not.toContain('d.full');
    expect(labels).not.toContain('d.cos');

    const buttons = jsxLog.filter((e) => e.type === 'Button');
    const byVariant = (variant: string) => buttons.filter((e) => e.props.variant === variant);
    // Owned (ghost) falls back to the owned-section string, available (primary) to the price.
    expect(byVariant('ghost').map((e) => e.props.label)).toEqual(['shop.owned']);
    expect(byVariant('primary').map((e) => e.props.label)).toEqual(['$0.99']);
  });

  test('entitlementStore.onChange subscription triggers entitlementTick setter', () => {
    const store = createEntitlementStore(catalog);
    ShopScreen({ catalog, entitlementStore: store, copy, strings, localize });
    flushEffects();

    store.grantProduct('game.full');

    expect(setters[ENTITLEMENT_TICK]?.mock.calls).toHaveLength(1);

    // A different store: the subscription moves to it and leaves the old one.
    const nextStore = createEntitlementStore(catalog);
    beginRender();
    ShopScreen({ catalog, entitlementStore: nextStore, copy, strings, localize });
    flushEffects();

    store.grantProduct('game.cosmetic');
    expect(setters[ENTITLEMENT_TICK]?.mock.calls).toHaveLength(1);

    nextStore.grantProduct('game.full');
    expect(setters[ENTITLEMENT_TICK]?.mock.calls).toHaveLength(2);
  });
});
